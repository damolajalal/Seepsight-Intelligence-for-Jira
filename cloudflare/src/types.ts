export interface Env {
  DB: D1Database;
  FORGE_APP_ID: string;
  HUB_INGESTION_PEPPER: string;
  BOOTSTRAP_TOKEN: string;
  ENVIRONMENT?: string;
}

export interface ForgeIdentity {
  appId: string;
  cloudId: string;
  accountId?: string;
  installationId: string;
  apiBaseUrl: string;
}
