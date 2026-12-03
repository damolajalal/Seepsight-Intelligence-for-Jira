import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

const db = (env as unknown as { DB: D1Database }).DB;
const future = "2999-01-01 00:00:00";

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
    await db.prepare(`DELETE FROM ${table}`).run();
  }
}

async function seedTenant(id: string, name: string) {
  await db.prepare(
    "INSERT INTO tenants (id, display_name, external_company_id, status) VALUES (?, ?, ?, 'active')",
  ).bind(id, name, `external-${id}`).run();
}

describe("local D1 security invariants", () => {
  beforeEach(clearDatabase);

  it("allows only one of two concurrent redemptions of a one-time pairing code", async () => {
    await seedTenant("tenant-a", "Company A");
    await db.prepare(
      "INSERT INTO hub_credentials (id, tenant_id, secret_hash, role, status, expires_at) VALUES ('cred-a', 'tenant-a', 'hash-a', 'admin', 'active', ?)",
    ).bind(future).run();
    await db.prepare(
      "INSERT INTO pairing_codes (code_hash, tenant_id, created_by_credential_id, expires_at) VALUES ('pair-hash', 'tenant-a', 'cred-a', ?)",
    ).bind(future).run();

    const redeem = (redemptionId: string) => db.batch([
      db.prepare(
        "UPDATE pairing_codes SET used_at = CURRENT_TIMESTAMP, redemption_id = ?, redeemed_cloud_id = 'cloud-a', redeemed_account_id = 'account-a' WHERE code_hash = 'pair-hash' AND tenant_id = 'tenant-a' AND used_at IS NULL AND expires_at > CURRENT_TIMESTAMP",
      ).bind(redemptionId),
      db.prepare(
        "INSERT INTO jira_links (id, tenant_id, cloud_id, account_id, installation_id, status) SELECT ?, tenant_id, 'cloud-a', 'account-a', 'install-a', 'active' FROM pairing_codes WHERE code_hash = 'pair-hash' AND redemption_id = ? ON CONFLICT(cloud_id, account_id, installation_id) DO UPDATE SET tenant_id = excluded.tenant_id, status = 'active' WHERE jira_links.tenant_id = excluded.tenant_id OR jira_links.status = 'revoked'",
      ).bind(`link-${redemptionId}`, redemptionId),
    ]);

    const [first, second] = await Promise.all([redeem("redemption-1"), redeem("redemption-2")]);
    const successfulClaims = [first, second].filter((batch) => Number(batch[0]?.meta?.changes) === 1);
    const links = await db.prepare("SELECT COUNT(*) AS count FROM jira_links").first<{ count: number }>();

    expect(successfulClaims).toHaveLength(1);
    expect(links?.count).toBe(1);
  });

  it("keeps findings snapshots isolated by tenant ID", async () => {
    await seedTenant("tenant-a", "Company A");
    await seedTenant("tenant-b", "Company B");
    await db.batch([
      db.prepare("INSERT INTO findings_snapshots (id, tenant_id, analysis_id, payload_json) VALUES ('snap-a', 'tenant-a', 'analysis-a', '{\"findings\":[{\"finding_id\":\"A-1\"}]}')"),
      db.prepare("INSERT INTO findings_snapshots (id, tenant_id, analysis_id, payload_json) VALUES ('snap-b', 'tenant-b', 'analysis-b', '{\"findings\":[{\"finding_id\":\"B-1\"}]}')"),
    ]);

    const companyA = await db.prepare(
      "SELECT payload_json FROM findings_snapshots WHERE tenant_id = ? ORDER BY received_at DESC LIMIT 1",
    ).bind("tenant-a").first<{ payload_json: string }>();

    expect(companyA?.payload_json).toContain("A-1");
    expect(companyA?.payload_json).not.toContain("B-1");
  });

  it("does not return stored Rovo tasks for revoked Jira accounts", async () => {
    await seedTenant("tenant-a", "Company A");
    await db.batch([
      db.prepare("INSERT INTO jira_links (id, tenant_id, cloud_id, account_id, installation_id, status) VALUES ('link-active', 'tenant-a', 'cloud-a', 'active-user', 'install-a', 'active')"),
      db.prepare("INSERT INTO jira_links (id, tenant_id, cloud_id, account_id, installation_id, status, revoked_at) VALUES ('link-revoked', 'tenant-a', 'cloud-a', 'revoked-user', 'install-a', 'revoked', CURRENT_TIMESTAMP)"),
      db.prepare("INSERT INTO a2a_tasks (id, context_id, tenant_id, cloud_id, account_id, installation_id, task_json) VALUES ('task-active', 'ctx-active', 'tenant-a', 'cloud-a', 'active-user', 'install-a', '{\"id\":\"task-active\"}')"),
      db.prepare("INSERT INTO a2a_tasks (id, context_id, tenant_id, cloud_id, account_id, installation_id, task_json) VALUES ('task-revoked', 'ctx-revoked', 'tenant-a', 'cloud-a', 'revoked-user', 'install-a', '{\"id\":\"task-revoked\"}')"),
    ]);

    const getTask = (taskId: string, accountId: string) => db.prepare(
      "SELECT t.task_json FROM a2a_tasks t JOIN jira_links l ON l.tenant_id = t.tenant_id AND l.cloud_id = t.cloud_id AND l.account_id = t.account_id AND l.installation_id = t.installation_id JOIN tenants company ON company.id = t.tenant_id AND company.status = 'active' WHERE t.id = ? AND t.cloud_id = ? AND t.account_id = ? AND t.installation_id = ? AND l.status = 'active' LIMIT 1",
    ).bind(taskId, "cloud-a", accountId, "install-a").first<{ task_json: string }>();

    expect(await getTask("task-active", "active-user")).not.toBeNull();
    expect(await getTask("task-revoked", "revoked-user")).toBeNull();
  });

  it("unlinks only the selected Jira account and installation", async () => {
    await seedTenant("tenant-a", "Company A");
    await db.batch([
      db.prepare("INSERT INTO jira_links (id, tenant_id, cloud_id, account_id, installation_id, status) VALUES ('link-one', 'tenant-a', 'cloud-a', 'user-one', 'install-a', 'active')"),
      db.prepare("INSERT INTO jira_links (id, tenant_id, cloud_id, account_id, installation_id, status) VALUES ('link-two', 'tenant-a', 'cloud-a', 'user-two', 'install-a', 'active')"),
    ]);

    await db.prepare(
      "UPDATE jira_links SET status = 'revoked', revoked_at = CURRENT_TIMESTAMP WHERE cloud_id = ? AND account_id = ? AND installation_id = ? AND status = 'active'",
    ).bind("cloud-a", "user-one", "install-a").run();

    const states = await db.prepare(
      "SELECT account_id, status FROM jira_links ORDER BY account_id",
    ).all<{ account_id: string; status: string }>();

    expect(states.results).toEqual([
      { account_id: "user-one", status: "revoked" },
      { account_id: "user-two", status: "active" },
    ]);
  });
});
