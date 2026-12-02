import type { Env } from "./types";
import { error, json, sha256Hex } from "./http";
import { resolveJiraUser, verifyForgeToken } from "./forge-auth";

const ALLOWED_ORIGIN = /^https:\/\/([a-zA-Z0-9-]+\.atlassian\.net|[a-zA-Z0-9-]+\.apps\.atlassian\.net)$/;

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

async function bodyJson(request: Request, maxBytes = 256_000): Promise<Record<string, unknown>> {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > maxBytes) throw new Error("Request body is too large.");
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) throw new Error("Request body is too large.");
  const value = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("A JSON object is required.");
  return value as Record<string, unknown>;
}

async function hubIngest(request: Request, env: Env): Promise<Response> {
  const tenantId = request.headers.get("x-seepsight-tenant") || "";
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9._~-]{32,200})$/.exec(authorization);
  if (!tenantId || tenantId.length > 128 || !match || !env.HUB_INGESTION_PEPPER) return error("Valid Hub credentials are required.", 401);
  const secretHash = await sha256Hex(match[1] + env.HUB_INGESTION_PEPPER);
  const credential = await env.DB.prepare(
    "SELECT tenant_id FROM hub_credentials WHERE secret_hash = ? AND status = 'active' LIMIT 1",
  ).bind(secretHash).first<{ tenant_id: string }>();
  if (!credential || credential.tenant_id !== tenantId) return error("Hub credentials are invalid.", 401);
  const tenant = await env.DB.prepare("SELECT id FROM tenants WHERE id = ? AND status = 'active'").bind(tenantId).first();
  if (!tenant) return error("Workspace is unavailable.", 403);

  const payload = await bodyJson(request);
  const analysisId = payload.analysis_id;
  const findings = payload.findings;
  if (typeof analysisId !== "string" || !analysisId.trim() || analysisId.length > 160 ||
      payload.results_status !== "complete" || !Array.isArray(findings) || findings.length > 500) {
    return error("Only a completed analysis with up to 500 findings can be synced.");
  }
  const allowed = findings.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Invalid finding.");
    const row = item as Record<string, unknown>;
    const clean: Record<string, unknown> = {};
    for (const key of ["finding_id", "finding_type", "entity", "severity", "affected_orders", "leakage", "orders_held", "first_seen", "last_seen", "po_ids", "supplier_count", "supplier_names", "evidence"]) {
      const value = row[key];
      if (typeof value === "string") clean[key] = value.slice(0, 2000);
      else if (typeof value === "number" && Number.isFinite(value)) clean[key] = value;
      else if (typeof value === "boolean" || value === null) clean[key] = value;
      else if (Array.isArray(value)) clean[key] = value.slice(0, 50).map((v) => typeof v === "string" ? v.slice(0, 300) : typeof v === "number" ? v : null);
    }
    return clean;
  });
  const id = await sha256Hex(tenantId + ":" + analysisId);
  await env.DB.prepare(
    "INSERT INTO findings_snapshots (id, tenant_id, analysis_id, payload_json) VALUES (?, ?, ?, ?) ON CONFLICT(tenant_id, analysis_id) DO UPDATE SET payload_json = excluded.payload_json, received_at = CURRENT_TIMESTAMP",
  ).bind(id, tenantId, analysisId, JSON.stringify({ findings: allowed })).run();
  await env.DB.prepare(
    "INSERT INTO audit_events (id, tenant_id, event_type, metadata_json) VALUES (?, ?, 'hub.findings_synced', ?)",
  ).bind(crypto.randomUUID(), tenantId, JSON.stringify({ analysis_id: analysisId, finding_count: allowed.length })).run();
  return json({ accepted: true, analysis_id: analysisId, finding_count: allowed.length });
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
  const fail = (code: number, message: string) => json({ jsonrpc: "2.0", id: requestId, error: { code, message } });
  if (payload.jsonrpc !== "2.0" || typeof payload.method !== "string") return fail(-32600, "Invalid JSON-RPC request.");
  const params = payload.params;
  if (!params || typeof params !== "object" || Array.isArray(params)) return fail(-32602, "Invalid method parameters.");
  const p = params as Record<string, unknown>;

  if (payload.method === "SendMessage") {
    const message = p.message as Record<string, unknown> | undefined;
    if (!message || !Array.isArray(message.parts)) return fail(-32602, "A valid A2A message is required.");
    const link = await env.DB.prepare(
      "SELECT l.tenant_id, t.display_name FROM jira_links l JOIN tenants t ON t.id = l.tenant_id WHERE l.cloud_id = ? AND l.account_id = ? AND l.installation_id = ? AND l.status = 'active' AND t.status = 'active' LIMIT 1",
    ).bind(identity.cloudId, accountId, identity.installationId).first<{ tenant_id: string; display_name: string }>();
    if (!link) {
      const taskId = crypto.randomUUID();
      const contextId = typeof message.contextId === "string" ? message.contextId : crypto.randomUUID();
      const text = "This Jira account is not linked to an active Seepsight workspace. No company findings were accessed. Ask a Seepsight workspace administrator to complete account pairing. No Jira issue was changed.";
      const task = { id: taskId, contextId, status: { state: "TASK_STATE_COMPLETED", message: { role: "ROLE_AGENT", taskId, contextId, parts: [{ type: "text", text }] } } };
      return json({ jsonrpc: "2.0", id: requestId, result: { task } });
    }
    const snapshot = await env.DB.prepare(
      "SELECT analysis_id, payload_json FROM findings_snapshots WHERE tenant_id = ? ORDER BY received_at DESC LIMIT 1",
    ).bind(link.tenant_id).first<{ analysis_id: string; payload_json: string }>();
    const allFindings = snapshot ? (JSON.parse(snapshot.payload_json).findings as Record<string, unknown>[]) : [];
    const instruction = message.parts.map((part) => part && typeof part === "object" && typeof (part as Record<string, unknown>).text === "string" ? (part as Record<string, string>).text : "").join(" ").slice(0, 4000);
    const issue = message.parts.map((part) => part && typeof part === "object" ? (part as Record<string, unknown>).data : null).find((data) => data && typeof data === "object" && (data as Record<string, unknown>).issue);
    const issueData = issue && typeof issue === "object" ? (issue as Record<string, unknown>).issue as Record<string, unknown> : {};
    const fields = issueData.fields && typeof issueData.fields === "object" ? issueData.fields as Record<string, unknown> : {};
    const query = (instruction + " " + String(fields.summary || "") + " " + String(fields.description || "")).toLowerCase();
    const words = new Set(query.match(/[a-z0-9][a-z0-9._/-]*/g) || []);
    const stop = new Set(["the","and","for","with","from","this","that","check","review","please","could","would","what","when","where","which","into","your","our"]);
    const selected = allFindings.map((finding) => {
      const haystack = Object.values(finding).flatMap((v) => Array.isArray(v) ? v : [v]).filter((v) => typeof v === "string" || typeof v === "number").join(" ").toLowerCase();
      const terms = new Set(haystack.match(/[a-z0-9][a-z0-9._/-]*/g) || []);
      const matched = [...words].filter((word) => word.length > 1 && !stop.has(word) && terms.has(word));
      return { finding, matched };
    }).filter((item) => item.matched.length).sort((a,b) => b.matched.length-a.matched.length).slice(0,10);
    const rendered = selected.length ? selected.map((item) => `- ${String(item.finding.finding_id || "Finding")}: ${String(item.finding.finding_type || "Procurement finding")} — ${String(item.finding.entity || "Entity not specified")}; severity: ${String(item.finding.severity || "not supplied")}; matched terms: ${item.matched.join(", ")}`).join("\n") : "No exact keyword match was found in the latest synced findings. This does not establish that the issue is clear.";
    const taskId = crypto.randomUUID();
    const contextId = typeof message.contextId === "string" ? message.contextId : crypto.randomUUID();
    const responseText = `Seepsight Procurement Intelligence\nWorkspace: ${link.display_name}\nSource: latest completed Seepsight analysis ${snapshot?.analysis_id || "(none synced)"}\nMatching: literal keyword overlap only; not semantic reasoning.\nRequest: ${instruction || "No text supplied"}\n\n${rendered}\n\nThese are risk indicators, not confirmed losses. No Jira issue or workflow data was changed.`;
    const task = { id: taskId, contextId, status: { state: "TASK_STATE_COMPLETED", message: { role: "ROLE_AGENT", taskId, contextId, parts: [{ type: "text", text: responseText }] } } };
    await env.DB.prepare("INSERT INTO a2a_tasks (id, context_id, tenant_id, cloud_id, account_id, installation_id, task_json) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(taskId, contextId, link.tenant_id, identity.cloudId, accountId, identity.installationId, JSON.stringify(task)).run();
    await env.DB.prepare("INSERT INTO audit_events (id, tenant_id, cloud_id, account_id, event_type, metadata_json) VALUES (?, ?, ?, ?, 'rovo.message', ?)").bind(crypto.randomUUID(), link.tenant_id, identity.cloudId, accountId, JSON.stringify({ task_id: taskId, matched_count: selected.length })).run();
    return json({ jsonrpc: "2.0", id: requestId, result: { task } });
  }

  if (payload.method === "GetTask" || payload.method === "CancelTask") {
    const taskId = p.id;
    if (typeof taskId !== "string" || !taskId || taskId.length > 128) return fail(-32602, "A valid task ID is required.");
    const row = await env.DB.prepare("SELECT task_json FROM a2a_tasks WHERE id = ? AND cloud_id = ? AND account_id = ? AND installation_id = ? LIMIT 1").bind(taskId, identity.cloudId, accountId, identity.installationId).first<{ task_json: string }>();
    if (!row) return fail(-32001, "Task not found");
    if (payload.method === "CancelTask") return fail(-32002, "Task is not cancelable");
    return json({ jsonrpc: "2.0", id: requestId, result: JSON.parse(row.task_json) });
  }
  return fail(-32601, "Method not found.");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return withCors(new Response(null, { status: 204 }), request);
    let response: Response;
    try {
      if (url.pathname === "/healthz" && request.method === "GET") response = json({ status: "ok", service: "seepsight-rovo-api" });
      else if (url.pathname === "/api/v1/hub/findings" && request.method === "POST") response = await hubIngest(request, env);
      else if (url.pathname === "/a2a/json-rpc" && request.method === "POST") response = await a2a(request, env);
      else response = error("Not found.", 404);
    } catch (e) {
      response = error(e instanceof Error ? e.message : "Request failed.", 400);
    }
    return withCors(response, request);
  },
};
