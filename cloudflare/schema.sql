PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active','suspended')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS hub_credentials (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  secret_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('active','revoked')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_hub_credentials_tenant ON hub_credentials(tenant_id, status);

CREATE TABLE IF NOT EXISTS jira_links (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  cloud_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  installation_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active','revoked')),
  linked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TEXT,
  UNIQUE(cloud_id, account_id, installation_id)
);
CREATE INDEX IF NOT EXISTS idx_jira_links_identity ON jira_links(cloud_id, account_id, installation_id, status);

CREATE TABLE IF NOT EXISTS findings_snapshots (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  analysis_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(tenant_id, analysis_id)
);
CREATE INDEX IF NOT EXISTS idx_findings_latest ON findings_snapshots(tenant_id, received_at DESC);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  cloud_id TEXT,
  account_id TEXT,
  event_type TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audit_tenant_created ON audit_events(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS a2a_tasks (
  id TEXT NOT NULL,
  context_id TEXT,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  cloud_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  installation_id TEXT NOT NULL,
  task_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(id, cloud_id, account_id, installation_id)
);
CREATE INDEX IF NOT EXISTS idx_a2a_tasks_scope ON a2a_tasks(cloud_id, account_id, installation_id, created_at DESC);
