import type { Env, ForgeIdentity } from "./types";
import { error, json, safeEqual, sha256Hex, sqliteTimestamp } from "./http";
import { resolveJiraUser, verifyForgeToken } from "./forge-auth";
import { retrieveFindings } from "./semantic";
import { createCloudflareWorkersAIProvider } from "./cloudflare-ai-provider";
import { runGroundedReasoning } from "./reasoning";

const ALLOWED_ORIGIN = /^https:\/\/([a-zA-Z0-9-]+\.atlassian\.net|[a-zA-Z0-9-]+\.apps\.atlassian\.net|[a-zA-Z0-9-]+\.jira-dev\.com)$/;

function corsHeaders(request: Request): Headers {
  const headers = new Headers();
  const origin = request.headers.get("origin") || "";
  if (ALLOWED_ORIGIN.test(origin)) {
    headers.set("access-control-allow-origin", origin);
    headers.set("vary", "Origin");
    headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
    headers.set("access-control-allow-headers", "Authorization, Content-Type, X-Forge-OAuth-User, X-Seepsight-Tenant");
    headers.set("access-control-max-age", "600");
  }
  return headers;
}

function withCors(response: Response, request: Request): Response {
  const headers = new Headers(response.headers);
  corsHeaders(request).forEach((value, key) => headers.set(key, value));
  return new Response(response.body, { status: response.status, headers });
}

class RequestBodyError extends Error {}

async function bodyJson(request: Request, maxBytes = 256_000): Promise<Record<string, unknown>> {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new RequestBodyError("Content-Type must be application/json.");
  }
  const rawLength = request.headers.get("content-length");
  if (rawLength && (!/^\d+$/.test(rawLength) || Number(rawLength) > maxBytes)) {
    throw new RequestBodyError("Request body is too large or has an invalid length.");
  }
  if (!request.body) throw new RequestBodyError("A JSON request body is required.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new RequestBodyError("Request body is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new RequestBodyError("A valid JSON request body is required.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new RequestBodyError("A JSON object is required.");
  return value as Record<string, unknown>;
}


function randomToken(bytes = 32): string {
  const raw = crypto.getRandomValues(new Uint8Array(bytes));
  let binary = "";
  raw.forEach((value) => { binary += String.fromCharCode(value); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function provisionTenant(request: Request, env: Env): Promise<Response> {
  const auth = request.headers.get("authorization") || "";
  const supplied = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!env.BOOTSTRAP_TOKEN || env.BOOTSTRAP_TOKEN.length < 32 ||
      !env.HUB_INGESTION_PEPPER || env.HUB_INGESTION_PEPPER.length < 32) {
    return error("Workspace provisioning secrets are not configured securely.", 503);
  }
  if (!supplied || supplied.length > 256 || !safeEqual(supplied, env.BOOTSTRAP_TOKEN)) {
    return error("Administrator bootstrap authentication is required.", 401);
  }
  const payload = await bodyJson(request, 8000);
  const displayName = payload.display_name;
  const externalCompanyId = payload.external_company_id;
  if (typeof displayName !== "string" || !displayName.trim() || displayName.length > 120 ||
      typeof externalCompanyId !== "string" || !externalCompanyId.trim() || externalCompanyId.length > 128) {
    return error("A workspace name and verified company reference are required.");
  }
  const existing = await env.DB.prepare(
    "SELECT id, status FROM tenants WHERE external_company_id = ? LIMIT 1",
  ).bind(externalCompanyId).first<{ id: string; status: string }>();
  if (existing?.status === "suspended") return error("This Seepsight workspace is suspended.", 403);

  const tenantId = existing?.id || crypto.randomUUID();
  const credentialId = crypto.randomUUID();
  const ingestionSecret = randomToken(32);
  const pepperedHash = await sha256Hex(ingestionSecret + env.HUB_INGESTION_PEPPER);
  const credentialExpiresAt = sqliteTimestamp(new Date(Date.now() + 15 * 60 * 1000));
  const statements = existing ? [
    env.DB.prepare("UPDATE tenants SET display_name = ? WHERE id = ? AND status = 'active'").bind(displayName.trim(), tenantId),
    env.DB.prepare("INSERT INTO hub_credentials (id, tenant_id, secret_hash, role, status, expires_at) VALUES (?, ?, ?, 'admin', 'active', ?)").bind(credentialId, tenantId, pepperedHash, credentialExpiresAt),
    env.DB.prepare("INSERT INTO audit_events (id, tenant_id, event_type, metadata_json) VALUES (?, ?, 'tenant.admin_credential_issued', ?)").bind(crypto.randomUUID(), tenantId, JSON.stringify({ credential_id: credentialId, expires_at: credentialExpiresAt })),
  ] : [
    env.DB.prepare("INSERT INTO tenants (id, display_name, external_company_id, status) VALUES (?, ?, ?, 'active')").bind(tenantId, displayName.trim(), externalCompanyId.trim()),
    env.DB.prepare("INSERT INTO hub_credentials (id, tenant_id, secret_hash, role, status, expires_at) VALUES (?, ?, ?, 'admin', 'active', ?)").bind(credentialId, tenantId, pepperedHash, credentialExpiresAt),
    env.DB.prepare("INSERT INTO audit_events (id, tenant_id, event_type, metadata_json) VALUES (?, ?, 'tenant.provisioned', ?)").bind(crypto.randomUUID(), tenantId, JSON.stringify({ credential_id: credentialId, expires_at: credentialExpiresAt })),
  ];
  await env.DB.batch(statements);
  await pruneTenantData(env, tenantId);
  return json({
    created: true,
    tenant_id: tenantId,
    display_name: displayName.trim(),
    hub_ingestion_secret: ingestionSecret,
    warning: "Use this secret immediately on the server for the requested Hub operation. It is shown only once; never put it in browser code or source control.",
  }, 201);
}

async function issuePairingCode(request: Request, env: Env): Promise<Response> {
  const tenantId = request.headers.get("x-seepsight-tenant") || "";
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(authorization);
  if (!tenantId || !match || !env.HUB_INGESTION_PEPPER || env.HUB_INGESTION_PEPPER.length < 32) return error("Valid workspace administrator credentials are required.", 401);
  const secretHash = await sha256Hex(match[1] + env.HUB_INGESTION_PEPPER);
  const credential = await env.DB.prepare(
    "SELECT id, tenant_id FROM hub_credentials WHERE secret_hash = ? AND role = 'admin' AND status = 'active' AND expires_at > CURRENT_TIMESTAMP LIMIT 1",
  ).bind(secretHash).first<{ id: string; tenant_id: string }>();
  if (!credential || credential.tenant_id !== tenantId) return error("Workspace administrator credentials are invalid.", 401);
  const tenant = await env.DB.prepare("SELECT id FROM tenants WHERE id = ? AND status = 'active'").bind(tenantId).first();
  if (!tenant) return error("Workspace is unavailable.", 403);
  const code = randomToken(24);
  const codeHash = await sha256Hex(code + env.HUB_INGESTION_PEPPER);
  const expiresAtDate = new Date(Date.now() + 10 * 60 * 1000);
  const expiresAt = expiresAtDate.toISOString();
  const expiresAtDb = sqliteTimestamp(expiresAtDate);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM pairing_codes WHERE tenant_id = ? AND used_at IS NULL").bind(tenantId),
    env.DB.prepare(
      "INSERT INTO pairing_codes (code_hash, tenant_id, created_by_credential_id, expires_at) VALUES (?, ?, ?, ?)",
    ).bind(codeHash, tenantId, credential.id, expiresAtDb),
  ]);
  await env.DB.prepare(
    "INSERT INTO audit_events (id, tenant_id, event_type, metadata_json) VALUES (?, ?, 'jira.pairing_code_issued', ?)",
  ).bind(crypto.randomUUID(), tenantId, JSON.stringify({ expires_at: expiresAt })).run();
  await pruneTenantData(env, tenantId);
  return json({ pairing_code: code, expires_at: expiresAt, expires_in_seconds: 600 });
}

async function pairJiraAccount(request: Request, env: Env): Promise<Response> {
  const bearer = request.headers.get("authorization") || "";
  if (!bearer.startsWith("Bearer ")) return error("Forge identity is required.", 401);
  let identity;
  try {
    identity = await verifyForgeToken(bearer.slice(7), env);
  } catch (e) {
    return error(e instanceof Error ? e.message : "Forge identity verification failed.", 401);
  }
  const userToken = request.headers.get("x-forge-oauth-user") || "";
  if (!userToken) return error("A signed-in Jira user token is required.", 401);
  let accountId: string;
  try {
    accountId = await resolveJiraUser(userToken, identity);
  } catch {
    return error("The signed-in Jira account could not be verified.", 401);
  }
  if (identity.accountId && identity.accountId !== accountId) return error("Jira account context does not match the signed-in user.", 401);
  if (!env.HUB_INGESTION_PEPPER || env.HUB_INGESTION_PEPPER.length < 32) return error("Pairing service is not configured.", 503);
  const payload = await bodyJson(request, 4000);
  const code = payload.code;
  if (typeof code !== "string" || code.length < 24 || code.length > 128) return error("A valid one-time pairing code is required.");
  const codeHash = await sha256Hex(code + env.HUB_INGESTION_PEPPER);
  const pairing = await env.DB.prepare(
    "SELECT tenant_id FROM pairing_codes WHERE code_hash = ? AND used_at IS NULL AND expires_at > CURRENT_TIMESTAMP LIMIT 1",
  ).bind(codeHash).first<{ tenant_id: string }>();
  if (!pairing) return error("Pairing code is invalid, expired, or already used.", 400);
  const activeTenant = await env.DB.prepare("SELECT id FROM tenants WHERE id = ? AND status = 'active'").bind(pairing.tenant_id).first();
  if (!activeTenant) return error("This Seepsight workspace is unavailable.", 403);
  const existing = await env.DB.prepare(
    "SELECT tenant_id, status FROM jira_links WHERE cloud_id = ? AND account_id = ? AND installation_id = ? LIMIT 1",
  ).bind(identity.cloudId, accountId, identity.installationId).first<{ tenant_id: string; status: string }>();
  if (existing?.status === "active" && existing.tenant_id !== pairing.tenant_id) {
    return error("This Jira account is already linked to another Seepsight workspace. Disconnect it first.", 409);
  }
  const usedAt = sqliteTimestamp(new Date());
  const redemptionId = crypto.randomUUID();
  const results = await env.DB.batch([
    env.DB.prepare(
      "UPDATE pairing_codes SET used_at = ?, redemption_id = ?, redeemed_cloud_id = ?, redeemed_account_id = ? WHERE code_hash = ? AND tenant_id = ? AND used_at IS NULL AND expires_at > ?",
    ).bind(usedAt, redemptionId, identity.cloudId, accountId, codeHash, pairing.tenant_id, usedAt),
    env.DB.prepare(
      "INSERT INTO jira_links (id, tenant_id, cloud_id, account_id, installation_id, status) SELECT ?, tenant_id, ?, ?, ?, 'active' FROM pairing_codes WHERE code_hash = ? AND redemption_id = ? ON CONFLICT(cloud_id, account_id, installation_id) DO UPDATE SET tenant_id = excluded.tenant_id, status = 'active', linked_at = CURRENT_TIMESTAMP, revoked_at = NULL WHERE jira_links.tenant_id = excluded.tenant_id OR jira_links.status = 'revoked'",
    ).bind(crypto.randomUUID(), identity.cloudId, accountId, identity.installationId, codeHash, redemptionId),
    env.DB.prepare(
      "INSERT INTO audit_events (id, tenant_id, cloud_id, account_id, event_type, metadata_json) SELECT ?, ?, ?, ?, 'jira.account_paired', ? WHERE EXISTS (SELECT 1 FROM jira_links WHERE cloud_id = ? AND account_id = ? AND installation_id = ? AND tenant_id = ? AND status = 'active')",
    ).bind(crypto.randomUUID(), pairing.tenant_id, identity.cloudId, accountId, JSON.stringify({ installation_id: identity.installationId }), identity.cloudId, accountId, identity.installationId, pairing.tenant_id),
  ]);
  if (!results[0]?.meta?.changes) return error("Pairing code has already been used or expired.", 409);
  if (!results[1]?.meta?.changes) return error("This Jira account is already linked to another active Seepsight workspace.", 409);
  await pruneTenantData(env, pairing.tenant_id);
  const tenant = await env.DB.prepare("SELECT display_name FROM tenants WHERE id = ? AND status = 'active'").bind(pairing.tenant_id).first<{ display_name: string }>();
  if (!tenant) return error("Workspace is unavailable.", 403);
  return json({ linked: true, company_name: tenant.display_name, role: "linked_member" });
}

async function jiraContext(request: Request, env: Env): Promise<Response> {
  const bearer = request.headers.get("authorization") || "";
  const userToken = request.headers.get("x-forge-oauth-user") || "";
  if (!bearer.startsWith("Bearer ") || !userToken) return error("Forge user authentication is required.", 401);
  try {
    const identity = await verifyForgeToken(bearer.slice(7), env);
    const accountId = await resolveJiraUser(userToken, identity);
    if (identity.accountId && identity.accountId !== accountId) {
      return error("Jira account context does not match the signed-in user.", 401);
    }
    const row = await env.DB.prepare(
      "SELECT t.display_name FROM jira_links l JOIN tenants t ON t.id = l.tenant_id WHERE l.cloud_id = ? AND l.account_id = ? AND l.installation_id = ? AND l.status = 'active' AND t.status = 'active' LIMIT 1",
    ).bind(identity.cloudId, accountId, identity.installationId).first<{ display_name: string }>();
    if (!row) return json({ linked: false });
    return json({ linked: true, company_name: row.display_name });
  } catch (e) {
    return error(e instanceof Error ? e.message : "Jira identity could not be verified.", 401);
  }
}


async function jiraWorkspace(request: Request, env: Env): Promise<Response> {
  const bearer = request.headers.get("authorization") || "";
  if (!bearer.startsWith("Bearer ")) return error("Forge identity is required.", 401);
  let identity: ForgeIdentity;
  try {
    identity = await verifyForgeToken(bearer.slice(7), env);
  } catch (e) {
    return error(e instanceof Error ? e.message : "Forge identity verification failed.", 401);
  }
  if (!identity.accountId) return error("The signed-in Jira account could not be verified.", 401);
  const link = await env.DB.prepare(
    "SELECT l.tenant_id, t.display_name FROM jira_links l JOIN tenants t ON t.id = l.tenant_id WHERE l.cloud_id = ? AND l.account_id = ? AND l.installation_id = ? AND l.status = 'active' AND t.status = 'active' LIMIT 1",
  ).bind(identity.cloudId, identity.accountId, identity.installationId)
    .first<{ tenant_id: string; display_name: string }>();
  if (!link) return json({ linked: false, mode: "preview" });
  const snapshot = await env.DB.prepare(
    "SELECT analysis_id, received_at, payload_json FROM findings_snapshots WHERE tenant_id = ? ORDER BY received_at DESC LIMIT 1",
  ).bind(link.tenant_id).first<{ analysis_id: string; received_at: string; payload_json: string }>();
  if (!snapshot) {
    return json({ linked: true, mode: "live", has_snapshot: false, company_name: link.display_name,
      analysis_id: null, synced_at: null, findings: [], analysis_tables: {}, analysis_context: {} });
  }
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(snapshot.payload_json) as Record<string, unknown>;
  } catch {
    return error("The latest Seepsight snapshot could not be read.", 500);
  }
  return json({
    linked: true, mode: "live", has_snapshot: true, company_name: link.display_name,
    analysis_id: snapshot.analysis_id, synced_at: snapshot.received_at,
    findings: Array.isArray(payload.findings) ? payload.findings : [],
    analysis_tables: payload.analysis_tables && typeof payload.analysis_tables === "object" ? payload.analysis_tables : {},
    analysis_context: payload.analysis_context && typeof payload.analysis_context === "object" ? payload.analysis_context : {},
  });
}

async function unlinkJiraAccount(request: Request, env: Env): Promise<Response> {
  const bearer = request.headers.get("authorization") || "";
  const userToken = request.headers.get("x-forge-oauth-user") || "";
  if (!bearer.startsWith("Bearer ") || !userToken) return error("Forge user authentication is required.", 401);
  let identity: ForgeIdentity;
  let accountId: string;
  try {
    identity = await verifyForgeToken(bearer.slice(7), env);
    accountId = await resolveJiraUser(userToken, identity);
  } catch {
    return error("The signed-in Jira account could not be verified.", 401);
  }
  if (identity.accountId && identity.accountId !== accountId) return error("Jira account context does not match the signed-in user.", 401);

  const link = await env.DB.prepare(
    "SELECT tenant_id FROM jira_links WHERE cloud_id = ? AND account_id = ? AND installation_id = ? AND status = 'active' LIMIT 1",
  ).bind(identity.cloudId, accountId, identity.installationId).first<{ tenant_id: string }>();
  if (!link) return json({ linked: false, revoked: false });

  const result = await env.DB.prepare(
    "UPDATE jira_links SET status = 'revoked', revoked_at = CURRENT_TIMESTAMP WHERE cloud_id = ? AND account_id = ? AND installation_id = ? AND status = 'active'",
  ).bind(identity.cloudId, accountId, identity.installationId).run();
  if (result.meta.changes) {
    await env.DB.prepare(
      "INSERT INTO audit_events (id, tenant_id, cloud_id, account_id, event_type, metadata_json) VALUES (?, ?, ?, ?, 'jira.account_unlinked', ?)",
    ).bind(crypto.randomUUID(), link.tenant_id, identity.cloudId, accountId, JSON.stringify({ installation_id: identity.installationId })).run();
  }
  return json({ linked: false, revoked: result.meta.changes > 0 });
}


async function pruneTenantData(env: Env, tenantId: string): Promise<void> {
  // Keep only the newest findings snapshot, last 100 tasks, and last 500 audit
  // events per tenant. Expired/used pairing codes and revoked credentials are
  // removed after a one-day recovery window to bound D1 Free storage.
  await env.DB.batch([
    env.DB.prepare("DELETE FROM findings_snapshots WHERE tenant_id = ? AND id NOT IN (SELECT id FROM findings_snapshots WHERE tenant_id = ? ORDER BY received_at DESC LIMIT 1)").bind(tenantId, tenantId),
    env.DB.prepare("DELETE FROM a2a_tasks WHERE tenant_id = ? AND rowid NOT IN (SELECT rowid FROM a2a_tasks WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100)").bind(tenantId, tenantId),
    env.DB.prepare("DELETE FROM audit_events WHERE tenant_id = ? AND rowid NOT IN (SELECT rowid FROM audit_events WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 500)").bind(tenantId, tenantId),
    env.DB.prepare("DELETE FROM pairing_codes WHERE tenant_id = ? AND created_at < datetime('now', '-1 day')").bind(tenantId),
    env.DB.prepare("DELETE FROM hub_credentials WHERE tenant_id = ? AND (status = 'revoked' OR expires_at <= CURRENT_TIMESTAMP) AND NOT EXISTS (SELECT 1 FROM pairing_codes p WHERE p.created_by_credential_id = hub_credentials.id)").bind(tenantId),
  ]);
}

async function hubIngest(request: Request, env: Env): Promise<Response> {
  const tenantId = request.headers.get("x-seepsight-tenant") || "";
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9._~-]{32,200})$/.exec(authorization);
  if (!tenantId || tenantId.length > 128 || !match || !env.HUB_INGESTION_PEPPER || env.HUB_INGESTION_PEPPER.length < 32) return error("Valid Hub credentials are required.", 401);
  const secretHash = await sha256Hex(match[1] + env.HUB_INGESTION_PEPPER);
  const credential = await env.DB.prepare(
    "SELECT tenant_id FROM hub_credentials WHERE secret_hash = ? AND status = 'active' AND expires_at > CURRENT_TIMESTAMP LIMIT 1",
  ).bind(secretHash).first<{ tenant_id: string }>();
  if (!credential || credential.tenant_id !== tenantId) return error("Hub credentials are invalid.", 401);
  const tenant = await env.DB.prepare("SELECT id FROM tenants WHERE id = ? AND status = 'active'").bind(tenantId).first();
  if (!tenant) return error("Workspace is unavailable.", 403);

  const payload = await bodyJson(request);
  const analysisId = payload.analysis_id;
  const findings = payload.findings;
  if (typeof analysisId !== "string" || !analysisId.trim() || analysisId.length > 160 ||
      payload.results_status !== "complete" || !Array.isArray(findings) || findings.length > 100) {
    return error("Only a completed analysis with up to 100 findings can be synced.");
  }
  if (findings.some((item) => !item || typeof item !== "object" || Array.isArray(item))) {
    return error("Each finding must be a JSON object.");
  }
  const allowed = findings.map((item) => {
    const row = item as Record<string, unknown>;
    const clean: Record<string, unknown> = {};
    for (const key of ["finding_id", "finding_type", "entity", "severity", "affected_orders", "leakage", "orders_held", "currency", "first_seen", "last_seen", "po_ids", "supplier_count", "supplier_names", "evidence"]) {
      const value = row[key];
      if (typeof value === "string") clean[key] = value.slice(0, key === "evidence" ? 900 : 180);
      else if (typeof value === "number" && Number.isFinite(value)) clean[key] = value;
      else if (typeof value === "boolean" || value === null) clean[key] = value;
      else if (Array.isArray(value)) {
        const limit = key === "po_ids" ? 20 : key === "supplier_names" ? 10 : 10;
        clean[key] = value.slice(0, limit).map((v) =>
          typeof v === "string" ? v.slice(0, 120) : typeof v === "number" && Number.isFinite(v) ? v : null
        );
      }
    }
    return clean;
  });
  const safeValue = (value: unknown, depth = 0): unknown => {
    if (value === null || typeof value === "boolean") return value;
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value === "string") return value.slice(0, 2000);
    if (Array.isArray(value)) return depth >= 3 ? [] : value.slice(0, 40).map((item) => safeValue(item, depth + 1));
    if (value && typeof value === "object" && depth < 3) {
      const source = value as Record<string, unknown>;
      const clean: Record<string, unknown> = {};
      for (const key of Object.keys(source).slice(0, 80)) {
        if (/^[A-Za-z0-9_. -]{1,80}$/.test(key)) clean[key] = safeValue(source[key], depth + 1);
      }
      return clean;
    }
    return null;
  };
  const tableLimits: Record<string, number> = {
    evidence: 250, exposure: 150, monthly: 120, supplier_month: 200,
    commodity_month: 200, risk: 200, explanations: 100, scorecard: 100,
  };
  const rawTables = payload.analysis_tables && typeof payload.analysis_tables === "object"
    ? payload.analysis_tables as Record<string, unknown> : {};
  const analysisTables: Record<string, unknown[]> = {};
  for (const [name, limit] of Object.entries(tableLimits)) {
    const rows = rawTables[name];
    analysisTables[name] = Array.isArray(rows)
      ? rows.slice(0, limit).filter((row) => row && typeof row === "object" && !Array.isArray(row))
        .map((row) => safeValue(row) as Record<string, unknown>)
      : [];
  }
  const rawContext = payload.analysis_context && typeof payload.analysis_context === "object"
    ? payload.analysis_context as Record<string, unknown> : {};
  const analysisContext: Record<string, unknown> = {};
  for (const key of ["company_name", "currency", "kind", "dataset_group_id"]) {
    if (typeof rawContext[key] === "string") analysisContext[key] = (rawContext[key] as string).slice(0, 180);
  }
  const snapshotPayload = { findings: allowed, analysis_tables: analysisTables, analysis_context: analysisContext };
  if (new TextEncoder().encode(JSON.stringify(snapshotPayload)).length > 180_000) {
    return error("The completed analysis snapshot is too large to sync. Reduce the supporting tables and retry.", 413);
  }
  const id = await sha256Hex(tenantId + ":" + analysisId);
  await env.DB.prepare(
    "INSERT INTO findings_snapshots (id, tenant_id, analysis_id, payload_json) VALUES (?, ?, ?, ?) ON CONFLICT(tenant_id, analysis_id) DO UPDATE SET payload_json = excluded.payload_json, received_at = CURRENT_TIMESTAMP",
  ).bind(id, tenantId, analysisId, JSON.stringify(snapshotPayload)).run();
  await env.DB.prepare(
    "INSERT INTO audit_events (id, tenant_id, event_type, metadata_json) VALUES (?, ?, 'hub.findings_synced', ?)",
  ).bind(crypto.randomUUID(), tenantId, JSON.stringify({ analysis_id: analysisId, finding_count: allowed.length })).run();
  await pruneTenantData(env, tenantId);
  return json({ accepted: true, analysis_id: analysisId, finding_count: allowed.length });
}



async function revokeAllJiraLinks(request: Request, env: Env): Promise<Response> {
  const tenantId = request.headers.get("x-seepsight-tenant") || "";
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9._~-]{32,200})$/.exec(authorization);
  if (!tenantId || tenantId.length > 128 || !match ||
      !env.HUB_INGESTION_PEPPER || env.HUB_INGESTION_PEPPER.length < 32) {
    return error("Valid Hub administrator credentials are required.", 401);
  }
  const secretHash = await sha256Hex(match[1] + env.HUB_INGESTION_PEPPER);
  const credential = await env.DB.prepare(
    "SELECT tenant_id FROM hub_credentials WHERE secret_hash = ? AND role = 'admin' AND status = 'active' AND expires_at > CURRENT_TIMESTAMP LIMIT 1",
  ).bind(secretHash).first<{ tenant_id: string }>();
  if (!credential || credential.tenant_id !== tenantId) return error("Hub administrator credentials are invalid.", 401);
  const tenant = await env.DB.prepare("SELECT id FROM tenants WHERE id = ? AND status = 'active'")
    .bind(tenantId).first();
  if (!tenant) return error("Workspace is unavailable.", 403);

  const results = await env.DB.batch([
    env.DB.prepare(
      "UPDATE jira_links SET status = 'revoked', revoked_at = CURRENT_TIMESTAMP WHERE tenant_id = ? AND status = 'active'",
    ).bind(tenantId),
    env.DB.prepare("DELETE FROM pairing_codes WHERE tenant_id = ? AND used_at IS NULL").bind(tenantId),
  ]);
  const revokedCount = Number(results[0]?.meta?.changes || 0);
  await env.DB.prepare(
    "INSERT INTO audit_events (id, tenant_id, event_type, metadata_json) VALUES (?, ?, 'jira.all_accounts_revoked', ?)",
  ).bind(crypto.randomUUID(), tenantId, JSON.stringify({ revoked_count: revokedCount })).run();
  await pruneTenantData(env, tenantId);
  return json({ revoked: true, revoked_count: revokedCount });
}

async function hubStatus(request: Request, env: Env): Promise<Response> {
  const tenantId = request.headers.get("x-seepsight-tenant") || "";
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9._~-]{32,200})$/.exec(authorization);
  if (!tenantId || tenantId.length > 128 || !match ||
      !env.HUB_INGESTION_PEPPER || env.HUB_INGESTION_PEPPER.length < 32) {
    return error("Valid Hub credentials are required.", 401);
  }
  const secretHash = await sha256Hex(match[1] + env.HUB_INGESTION_PEPPER);
  const credential = await env.DB.prepare(
    "SELECT tenant_id FROM hub_credentials WHERE secret_hash = ? AND role = 'admin' AND status = 'active' AND expires_at > CURRENT_TIMESTAMP LIMIT 1",
  ).bind(secretHash).first<{ tenant_id: string }>();
  if (!credential || credential.tenant_id !== tenantId) return error("Hub credentials are invalid.", 401);

  const tenant = await env.DB.prepare("SELECT id FROM tenants WHERE id = ? AND status = 'active'")
    .bind(tenantId).first();
  if (!tenant) return error("Workspace is unavailable.", 403);

  const [links, snapshot] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS count FROM jira_links WHERE tenant_id = ? AND status = 'active'")
      .bind(tenantId).first<{ count: number }>(),
    env.DB.prepare("SELECT analysis_id, received_at, payload_json FROM findings_snapshots WHERE tenant_id = ? ORDER BY received_at DESC LIMIT 1")
      .bind(tenantId).first<{ analysis_id: string; received_at: string; payload_json: string }>(),
  ]);
  let findingCount = 0;
  if (snapshot) {
    try {
      const payload = JSON.parse(snapshot.payload_json) as { findings?: unknown[] };
      findingCount = Array.isArray(payload.findings) ? payload.findings.length : 0;
    } catch {
      return error("The latest findings snapshot could not be read.", 500);
    }
  }
  return json({
    linked_jira_accounts: Number(links?.count || 0),
    latest_analysis_id: snapshot?.analysis_id || null,
    latest_sync_at: snapshot?.received_at || null,
    finding_count: findingCount,
  });
}

function completedTask(taskId: string, contextId: string, text: string) {
  return {
    id: taskId,
    contextId,
    status: {
      state: "TASK_STATE_COMPLETED",
      message: {
        role: "ROLE_AGENT",
        parts: [{ text }],
        messageId: crypto.randomUUID(),
        taskId,
        contextId,
      },
      timestamp: new Date().toISOString(),
    },
  };
}

async function a2a(request: Request, env: Env): Promise<Response> {
  const bearer = request.headers.get("authorization") || "";
  const userToken = request.headers.get("x-forge-oauth-user") || "";
  if (!bearer.startsWith("Bearer ") || !userToken) return error("Forge identity is required.", 401);
  let identity;
  let accountId: string;
  try {
    identity = await verifyForgeToken(bearer.slice(7), env);
    accountId = await resolveJiraUser(userToken, identity);
  } catch (e) {
    return error(e instanceof Error ? e.message : "Forge identity verification failed.", 401);
  }
  let payload: Record<string, unknown>;
  try { payload = await bodyJson(request, 128_000); } catch (e) { return error(e instanceof Error ? e.message : "Invalid request."); }
  const requestId = payload.id ?? null;
  const fail = (code: number, message: string, data?: unknown) => json({
    jsonrpc: "2.0", id: requestId, error: { code, message, ...(data === undefined ? {} : { data }) },
  });
  if (payload.id === undefined || payload.id === null ||
      (typeof payload.id !== "string" && (typeof payload.id !== "number" || !Number.isFinite(payload.id))) ||
      payload.jsonrpc !== "2.0" || typeof payload.method !== "string") {
    return fail(-32600, "Invalid JSON-RPC request.");
  }
  const params = payload.params;
  if (!params || typeof params !== "object" || Array.isArray(params)) return fail(-32602, "Invalid method parameters.");
  const p = params as Record<string, unknown>;

  if (payload.method === "SendMessage") {
    const message = p.message as Record<string, unknown> | undefined;
    if (!message || message.role !== "ROLE_USER" ||
        typeof message.messageId !== "string" || !message.messageId || message.messageId.length > 128 ||
        !Array.isArray(message.parts) || message.parts.length < 1 || message.parts.length > 8 ||
        !message.parts.some((part) => part && typeof part === "object" &&
          (typeof (part as Record<string, unknown>).text === "string" ||
           ((part as Record<string, unknown>).data && typeof (part as Record<string, unknown>).data === "object")))) {
      return fail(-32602, "A valid A2A user message is required.");
    }
    const invocationData = message.parts
      .filter((part) => part && typeof part === "object")
      .map((part) => (part as Record<string, unknown>).data)
      .find((data) => data && typeof data === "object") as Record<string, unknown> | undefined;
    if (typeof invocationData?.userAccountId === "string" && invocationData.userAccountId !== accountId) {
      return fail(-32000, "The invoking Jira user does not match the authenticated user.");
    }
    if (message.contextId !== undefined &&
        (typeof message.contextId !== "string" || message.contextId.length > 128)) {
      return fail(-32602, "Invalid A2A context ID.");
    }
    const link = await env.DB.prepare(
      "SELECT l.tenant_id, t.display_name FROM jira_links l JOIN tenants t ON t.id = l.tenant_id WHERE l.cloud_id = ? AND l.account_id = ? AND l.installation_id = ? AND l.status = 'active' AND t.status = 'active' LIMIT 1",
    ).bind(identity.cloudId, accountId, identity.installationId).first<{ tenant_id: string; display_name: string }>();
    if (!link) {
      const taskId = crypto.randomUUID();
      const contextId = typeof message.contextId === "string" ? message.contextId : crypto.randomUUID();
      const text = "This Jira account is not linked to an active Seepsight workspace. No company findings were accessed. Ask a Seepsight workspace administrator to complete account pairing. No Jira issue was changed.";
      const task = completedTask(taskId, contextId, text);
      return json({ jsonrpc: "2.0", id: requestId, result: { task } });
    }
    const snapshot = await env.DB.prepare(
      "SELECT analysis_id, payload_json FROM findings_snapshots WHERE tenant_id = ? ORDER BY received_at DESC LIMIT 1",
    ).bind(link.tenant_id).first<{ analysis_id: string; payload_json: string }>();
    const allFindings = snapshot ? (JSON.parse(snapshot.payload_json).findings as Record<string, unknown>[]) : [];
    const dataParts = message.parts
      .filter((part) => part && typeof part === "object")
      .map((part) => (part as Record<string, unknown>).data)
      .filter((data) => data && typeof data === "object") as Array<Record<string, unknown>>;
    const issueData = dataParts.find((data) => data.issue)?.issue as Record<string, unknown> | undefined;
    const issue = issueData || {};
    const fields = issue.fields && typeof issue.fields === "object" ? issue.fields as Record<string, unknown> : {};
    const comment = dataParts.find((data) => data.comment)?.comment as Record<string, unknown> | undefined;
    const automation = dataParts.find((data) => data.automation)?.automation as Record<string, unknown> | undefined;
    const instruction = [
      ...message.parts.map((part) => part && typeof part === "object" && typeof (part as Record<string, unknown>).text === "string" ? (part as Record<string, string>).text : ""),
      typeof comment?.body === "string" ? comment.body : "",
      typeof automation?.prompt === "string" ? automation.prompt : "",
    ].filter(Boolean).join(" ").slice(0, 4000);
    const query = (instruction + " " + String(fields.summary || "").slice(0, 2000) + " " + String(fields.description || "").slice(0, 4000)).slice(0, 8000).toLowerCase();
    const wantsOverview = /\b(summarize|summarise|overview|latest|all|overall|current|top|what should|next steps|verify next)\b/i.test(instruction);
    let previousFindingIds: string[] = [];
    if (typeof message.contextId === "string") {
      const previousTask = await env.DB.prepare(
        "SELECT task_json FROM a2a_tasks WHERE context_id = ? AND tenant_id = ? AND cloud_id = ? AND account_id = ? AND installation_id = ? ORDER BY created_at DESC LIMIT 1",
      ).bind(message.contextId, link.tenant_id, identity.cloudId, accountId, identity.installationId).first<{ task_json: string }>();
      if (previousTask) {
        try {
          const prior = JSON.parse(previousTask.task_json) as Record<string, unknown>;
          const priorStatus = prior.status as Record<string, unknown> | undefined;
          const priorMessage = priorStatus?.message as Record<string, unknown> | undefined;
          const priorParts = Array.isArray(priorMessage?.parts) ? priorMessage.parts : [];
          const priorText = priorParts.map((part) => part && typeof part === "object" && typeof (part as Record<string, unknown>).text === "string" ? String((part as Record<string, unknown>).text) : "").join("\n");
          previousFindingIds = Array.from(priorText.matchAll(/^- ([A-Za-z0-9_-]+):/gm), (match) => match[1]).slice(0, 10);
        } catch {
          previousFindingIds = [];
        }
      }
    }
    const followupRequested = /\b(more|explain|details|detail|evidence|first|1st|second|2nd|third|3rd|fourth|4th|last|that|those|above|previous)\b/i.test(instruction);
    let contextFindingIds: string[] = [];
    if (!wantsOverview && followupRequested && previousFindingIds.length) {
      if (/\b(second|2nd)\b/i.test(instruction)) contextFindingIds = previousFindingIds.slice(1, 2);
      else if (/\b(third|3rd)\b/i.test(instruction)) contextFindingIds = previousFindingIds.slice(2, 3);
      else if (/\b(fourth|4th)\b/i.test(instruction)) contextFindingIds = previousFindingIds.slice(3, 4);
      else if (/\blast\b/i.test(instruction)) contextFindingIds = previousFindingIds.slice(-1);
      else if (/\b(those|above|previous)\b/i.test(instruction)) contextFindingIds = previousFindingIds;
      else contextFindingIds = previousFindingIds.slice(0, 1);
    }
    const candidates = retrieveFindings(query, allFindings);
    const exactMatches = candidates;
    const useConversationContext = !wantsOverview && exactMatches.length === 0 && contextFindingIds.length > 0;
    const selectionPool = wantsOverview || useConversationContext
      ? allFindings.map((finding) => ({ finding, score: 0, matched: [] as string[], matchedConcepts: [] as string[] }))
      : candidates;
    const selected = selectionPool.filter((item) =>
      wantsOverview || item.score > 0 ||
      (useConversationContext && contextFindingIds.includes(String(item.finding.finding_id)))
    ).sort((a, b) => {
      if (wantsOverview) {
        const rank = (value: unknown) => value === "High" ? 3 : value === "Medium" ? 2 : value === "Low" ? 1 : 0;
        const severityDifference = rank(b.finding.severity) - rank(a.finding.severity);
        if (severityDifference) return severityDifference;
        return Number(b.finding.leakage || 0) - Number(a.finding.leakage || 0);
      }
      if (useConversationContext) return contextFindingIds.indexOf(String(a.finding.finding_id)) - contextFindingIds.indexOf(String(b.finding.finding_id));
      return b.score - a.score;
    }).slice(0, 10);
    const rendered = selected.length ? selected.map((item) => {
      const finding = item.finding;
      const currency = typeof finding.currency === "string" ? finding.currency : "";
      const leakage = Number(finding.leakage || 0);
      const valueUnderReview = Number(finding.orders_held || 0);
      const amountText = leakage > 0
        ? `; potential exposure: ${currency} ${leakage.toLocaleString("en-US")}`
        : valueUnderReview > 0
          ? `; value under review: ${currency} ${valueUnderReview.toLocaleString("en-US")} (not a confirmed loss)`
          : "";
      const orderIds = Array.isArray(finding.po_ids)
        ? finding.po_ids.filter((value) => typeof value === "string").slice(0, 20).join(", ")
        : "";
      const supplierNames = Array.isArray(finding.supplier_names)
        ? finding.supplier_names.filter((value) => typeof value === "string").slice(0, 10).join(", ")
        : "";
      const evidence = typeof finding.evidence === "string" ? finding.evidence.slice(0, 1200) : "No evidence text was supplied.";
      const dates = [finding.first_seen, finding.last_seen].filter((value) => typeof value === "string").join(" to ");
      return [
        `- ${String(finding.finding_id || "Finding")}: ${String(finding.finding_type || "Procurement finding")} — ${String(finding.entity || "Entity not specified")}`,
        `  Severity: ${String(finding.severity || "not supplied")}; affected orders: ${String(finding.affected_orders ?? "not supplied")}${amountText}`,
        supplierNames ? `  Suppliers: ${supplierNames}` : "",
        orderIds ? `  Purchase orders: ${orderIds}` : "",
        dates ? `  Dates: ${dates}` : "",
        `  Evidence: ${evidence}`,
        `  Matched terms: ${item.matchedConcepts.length ? item.matchedConcepts.join(", ") : item.matched.length ? item.matched.join(", ") : useConversationContext ? "previous conversation reference" : "overview selection"}`,
      ].filter(Boolean).join("\n");
    }).join("\n") : "No sufficiently relevant match was found in the latest synced findings. This does not establish that the issue is clear.";
    const taskId = crypto.randomUUID();
    const contextId = typeof message.contextId === "string" ? message.contextId : crypto.randomUUID();
    let responseText = `Seepsight Procurement Intelligence\nWorkspace: ${link.display_name}\nSource: latest completed Seepsight analysis ${snapshot?.analysis_id || "(none synced)"}\nMatching: deterministic procurement-concept and term retrieval; not an LLM assessment.\nRequest: ${instruction || "No text supplied"}\n\n${rendered}\n\nThese are risk indicators, not confirmed losses. No Jira issue or workflow data was changed.`;
    // LLM use is doubly opt-in. The default Wrangler config has no AI binding
    // and no REASONING_ENABLED flag, so no inference request can be made.
    if (env.REASONING_ENABLED === "true" && env.AI && selected.length > 0) {
      const provider = createCloudflareWorkersAIProvider(env.AI, env.REASONING_MODEL || "@cf/meta/llama-3.1-8b-instruct-fp8-fast");
      const outcome = await runGroundedReasoning(provider, {
        question: instruction || "Summarise the selected procurement findings.",
        workspaceLabel: link.display_name,
        evidence: selected.map((item) => ({
          findingId: String(item.finding.finding_id || ""),
          findingType: String(item.finding.finding_type || "Procurement finding"),
          severity: String(item.finding.severity || "not supplied"),
          evidence: typeof item.finding.evidence === "string" ? item.finding.evidence.slice(0, 1200) : "No evidence text was supplied.",
          sourceAnalysisId: String(snapshot?.analysis_id || ""),
        })).filter((item) => item.findingId.length > 0),
      });
      if (outcome.status === "accepted") {
        responseText = [
          "Seepsight Procurement Intelligence",
          `Workspace: ${link.display_name}`,
          `Source analysis: ${snapshot?.analysis_id || "(none synced)"}`,
          "Reasoning: Cloudflare Workers AI; answer validated against the selected findings below.",
          "",
          outcome.result.answer,
          `Cited findings: ${outcome.result.citedFindingIds.join(", ")}`,
          `Uncertainty: ${outcome.result.uncertainty || "Not specified by the model."}`,
          "",
          rendered,
          "",
          "These are risk indicators, not confirmed losses. Verify source records before taking action. No Jira issue or workflow data was changed.",
        ].join("\n");
      }
    }
    const task = completedTask(taskId, contextId, responseText);
    await env.DB.prepare("INSERT INTO a2a_tasks (id, context_id, tenant_id, cloud_id, account_id, installation_id, task_json) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(taskId, contextId, link.tenant_id, identity.cloudId, accountId, identity.installationId, JSON.stringify(task)).run();
    await env.DB.prepare("INSERT INTO audit_events (id, tenant_id, cloud_id, account_id, event_type, metadata_json) VALUES (?, ?, ?, ?, 'rovo.message', ?)").bind(crypto.randomUUID(), link.tenant_id, identity.cloudId, accountId, JSON.stringify({ task_id: taskId, matched_count: selected.length })).run();
    await pruneTenantData(env, link.tenant_id);
    return json({ jsonrpc: "2.0", id: requestId, result: { task } });
  }

  if (payload.method === "GetTask" || payload.method === "CancelTask") {
    const taskId = p.id;
    if (typeof taskId !== "string" || !taskId || taskId.length > 128) return fail(-32602, "A valid task ID is required.");
    const row = await env.DB.prepare("SELECT t.task_json FROM a2a_tasks t JOIN jira_links l ON l.tenant_id = t.tenant_id AND l.cloud_id = t.cloud_id AND l.account_id = t.account_id AND l.installation_id = t.installation_id JOIN tenants company ON company.id = t.tenant_id AND company.status = 'active' WHERE t.id = ? AND t.cloud_id = ? AND t.account_id = ? AND t.installation_id = ? AND l.status = 'active' LIMIT 1").bind(taskId, identity.cloudId, accountId, identity.installationId).first<{ task_json: string }>();
    if (!row) return fail(-32001, "Task not found", [{
      "@type": "type.googleapis.com/google.rpc.ErrorInfo",
      reason: "TASK_NOT_FOUND",
      domain: "a2a-protocol.org",
      metadata: { taskId },
    }]);
    if (payload.method === "CancelTask") return fail(-32002, "Task is not cancelable", [{
      "@type": "type.googleapis.com/google.rpc.ErrorInfo",
      reason: "TASK_NOT_CANCELABLE",
      domain: "a2a-protocol.org",
      metadata: { taskId },
    }]);
    return json({ jsonrpc: "2.0", id: requestId, result: JSON.parse(row.task_json) });
  }
  return fail(-32601, "Method not found.");
}


async function readiness(env: Env): Promise<Response> {
  if (!env.FORGE_APP_ID || !env.BOOTSTRAP_TOKEN || env.BOOTSTRAP_TOKEN.length < 32 ||
      !env.HUB_INGESTION_PEPPER || env.HUB_INGESTION_PEPPER.length < 32) {
    return error("Service configuration is incomplete.", 503);
  }
  try {
    await env.DB.prepare("SELECT 1 FROM tenants LIMIT 1").first();
    await env.DB.prepare("SELECT 1 FROM a2a_tasks LIMIT 1").first();
    return json({ status: "ready", service: "seepsight-rovo-api" });
  } catch {
    return error("The database is not ready. Apply the D1 schema and retry.", 503);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return withCors(new Response(null, { status: 204 }), request);
    let response: Response;
    try {
      if (url.pathname === "/" && (request.method === "GET" || request.method === "POST")) response = json({ status: "ok", service: "seepsight-rovo-api" });
      else if (url.pathname === "/healthz" && request.method === "GET") response = json({ status: "ok", service: "seepsight-rovo-api" });
      else if (url.pathname === "/readyz" && request.method === "GET") response = await readiness(env);
      else if (url.pathname === "/api/v1/admin/tenants" && request.method === "POST") response = await provisionTenant(request, env);
      else if (url.pathname === "/api/v1/hub/pairing-codes" && request.method === "POST") response = await issuePairingCode(request, env);
      else if (url.pathname === "/api/v1/hub/status" && request.method === "GET") response = await hubStatus(request, env);
      else if (url.pathname === "/api/v1/hub/revoke-all" && request.method === "POST") response = await revokeAllJiraLinks(request, env);
      else if (url.pathname === "/api/v1/hub/findings" && request.method === "POST") response = await hubIngest(request, env);
      else if (url.pathname === "/api/v1/jira/pair" && request.method === "POST") response = await pairJiraAccount(request, env);
      else if (url.pathname === "/api/v1/jira/context" && request.method === "GET") response = await jiraContext(request, env);
      else if (url.pathname === "/api/v1/jira/workspace" && request.method === "GET") response = await jiraWorkspace(request, env);
      else if (url.pathname === "/api/v1/jira/unlink" && request.method === "POST") response = await unlinkJiraAccount(request, env);
      else if (url.pathname === "/a2a/json-rpc" && request.method === "POST") response = await a2a(request, env);
      else response = error("Not found.", 404);
    } catch (e) {
      response = e instanceof RequestBodyError
        ? error(e.message, 400)
        : error("The request could not be processed. Please try again.", 500);
    }
    return withCors(response, request);
  },
};
