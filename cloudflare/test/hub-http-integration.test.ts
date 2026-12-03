import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";

const testEnv = env as unknown as Env;
const bootstrapToken = "test-only-bootstrap-token-012345678901234567890123456789";

async function clearDatabase() {
  for (const table of [
    "a2a_tasks",
    "findings_snapshots",
    "jira_links",
    "pairing_codes",
    "hub_credentials",
    "audit_events",
    "tenants",
  ]) {
    await testEnv.DB.prepare(`DELETE FROM ${table}`).run();
  }
}

async function request(path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) {
  return worker.fetch(new Request(`https://worker.example${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), testEnv);
}

async function provision(externalCompanyId: string, displayName: string) {
  const response = await request("/api/v1/admin/tenants", "POST", {
    display_name: displayName,
    external_company_id: externalCompanyId,
  }, { Authorization: `Bearer ${bootstrapToken}` });
  expect(response.status).toBe(201);
  return await response.json() as {
    created: boolean;
    tenant_id: string;
    hub_ingestion_secret: string;
  };
}

function hubHeaders(tenantId: string, secret: string) {
  return {
    Authorization: `Bearer ${secret}`,
    "X-Seepsight-Tenant": tenantId,
  };
}

describe("Cloudflare Hub HTTP integration", () => {
  beforeEach(clearDatabase);

  it("provisions a tenant only with the bootstrap secret and stores no plaintext credential", async () => {
    const denied = await request("/api/v1/admin/tenants", "POST", {
      display_name: "Company A",
      external_company_id: "external-a",
    }, { Authorization: "Bearer wrong-bootstrap-token" });
    expect(denied.status).toBe(401);

    const created = await provision("external-a", "Company A");
    expect(created.created).toBe(true);
    expect(created.tenant_id).toBeTruthy();
    expect(created.hub_ingestion_secret).toHaveLength(43);

    const credential = await testEnv.DB.prepare(
      "SELECT secret_hash, expires_at FROM hub_credentials WHERE tenant_id = ?",
    ).bind(created.tenant_id).first<{ secret_hash: string; expires_at: string }>();
    expect(credential?.secret_hash).toBeTruthy();
    expect(credential?.secret_hash).not.toBe(created.hub_ingestion_secret);
    expect(credential?.expires_at).toBeTruthy();

    const repeated = await provision("external-a", "Company A Updated");
    expect(repeated.tenant_id).toBe(created.tenant_id);
    expect(repeated.hub_ingestion_secret).not.toBe(created.hub_ingestion_secret);
    const count = await testEnv.DB.prepare(
      "SELECT COUNT(*) AS count FROM tenants WHERE external_company_id = 'external-a'",
    ).first<{ count: number }>();
    expect(count?.count).toBe(1);
  });

  it("issues a one-time pairing code only to the matching tenant administrator", async () => {
    const company = await provision("external-a", "Company A");
    const other = await provision("external-b", "Company B");

    const crossTenant = await request("/api/v1/hub/pairing-codes", "POST", {}, hubHeaders(other.tenant_id, company.hub_ingestion_secret));
    expect(crossTenant.status).toBe(401);

    const issued = await request("/api/v1/hub/pairing-codes", "POST", {}, hubHeaders(company.tenant_id, company.hub_ingestion_secret));
    expect(issued.status).toBe(200);
    const payload = await issued.json() as { pairing_code: string; expires_in_seconds: number };
    expect(payload.pairing_code.length).toBeGreaterThanOrEqual(32);
    expect(payload.expires_in_seconds).toBe(600);

    const rows = await testEnv.DB.prepare(
      "SELECT code_hash, used_at FROM pairing_codes WHERE tenant_id = ?",
    ).bind(company.tenant_id).all<{ code_hash: string; used_at: string | null }>();
    expect(rows.results).toHaveLength(1);
    expect(rows.results[0].code_hash).not.toBe(payload.pairing_code);
    expect(rows.results[0].used_at).toBeNull();
  });

  it("accepts only completed findings, strips unapproved fields, and isolates tenant status", async () => {
    const company = await provision("external-a", "Company A");
    const other = await provision("external-b", "Company B");

    const incomplete = await request("/api/v1/hub/findings", "POST", {
      analysis_id: "analysis-incomplete",
      results_status: "running",
      findings: [],
    }, hubHeaders(company.tenant_id, company.hub_ingestion_secret));
    expect(incomplete.status).toBe(400);

    const synced = await request("/api/v1/hub/findings", "POST", {
      analysis_id: "analysis-a1",
      results_status: "complete",
      findings: [{
        finding_id: "F-1",
        finding_type: "short_delivery",
        severity: "high",
        evidence: "PO and receipt quantities differ",
        raw_invoice_document: "DO_NOT_STORE_THIS",
      }],
    }, hubHeaders(company.tenant_id, company.hub_ingestion_secret));
    expect(synced.status).toBe(200);
    expect(await synced.json()).toEqual({ accepted: true, analysis_id: "analysis-a1", finding_count: 1 });

    const stored = await testEnv.DB.prepare(
      "SELECT payload_json FROM findings_snapshots WHERE tenant_id = ?",
    ).bind(company.tenant_id).first<{ payload_json: string }>();
    expect(stored?.payload_json).toContain("F-1");
    expect(stored?.payload_json).not.toContain("DO_NOT_STORE_THIS");

    const statusA = await request("/api/v1/hub/status", "GET", undefined, hubHeaders(company.tenant_id, company.hub_ingestion_secret));
    const statusB = await request("/api/v1/hub/status", "GET", undefined, hubHeaders(other.tenant_id, other.hub_ingestion_secret));
    expect(statusA.status).toBe(200);
    expect(await statusA.json()).toMatchObject({
      linked_jira_accounts: 0,
      latest_analysis_id: "analysis-a1",
      finding_count: 1,
    });
    expect(await statusB.json()).toMatchObject({
      linked_jira_accounts: 0,
      latest_analysis_id: null,
      finding_count: 0,
    });
  });

  it("revokes only the authenticated tenant's Jira links and unused pairing codes", async () => {
    const company = await provision("external-a", "Company A");
    const other = await provision("external-b", "Company B");
    await testEnv.DB.batch([
      testEnv.DB.prepare(
        "INSERT INTO jira_links (id, tenant_id, cloud_id, account_id, installation_id, status) VALUES ('link-a', ?, 'cloud-a', 'user-a', 'install-a', 'active')",
      ).bind(company.tenant_id),
      testEnv.DB.prepare(
        "INSERT INTO jira_links (id, tenant_id, cloud_id, account_id, installation_id, status) VALUES ('link-b', ?, 'cloud-b', 'user-b', 'install-b', 'active')",
      ).bind(other.tenant_id),
    ]);

    const codeHash = "unused-pairing-hash";
    const credentialId = await testEnv.DB.prepare(
      "SELECT id FROM hub_credentials WHERE tenant_id = ?",
    ).bind(company.tenant_id).first<{ id: string }>();
    await testEnv.DB.prepare(
      "INSERT INTO pairing_codes (code_hash, tenant_id, created_by_credential_id, expires_at) VALUES (?, ?, ?, '2999-01-01 00:00:00')",
    ).bind(codeHash, company.tenant_id, credentialId!.id).run();

    const denied = await request("/api/v1/hub/revoke-all", "POST", {}, hubHeaders(other.tenant_id, company.hub_ingestion_secret));
    expect(denied.status).toBe(401);

    const revoked = await request("/api/v1/hub/revoke-all", "POST", {}, hubHeaders(company.tenant_id, company.hub_ingestion_secret));
    expect(revoked.status).toBe(200);
    expect(await revoked.json()).toEqual({ revoked: true, revoked_count: 1 });

    const links = await testEnv.DB.prepare(
      "SELECT tenant_id, status FROM jira_links ORDER BY tenant_id",
    ).all<{ tenant_id: string; status: string }>();
    const linkStatuses = Object.fromEntries(
      links.results.map((row) => [row.tenant_id, row.status]),
    );
    expect(linkStatuses).toEqual({
      [company.tenant_id]: "revoked",
      [other.tenant_id]: "active",
    });
    const remainingCodes = await testEnv.DB.prepare(
      "SELECT COUNT(*) AS count FROM pairing_codes WHERE tenant_id = ? AND used_at IS NULL",
    ).bind(company.tenant_id).first<{ count: number }>();
    expect(remainingCodes?.count).toBe(0);
  });
});
