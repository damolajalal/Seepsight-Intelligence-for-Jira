export interface Env {
  DB: D1Database;
  FORGE_APP_ID: string;
  HUB_INGESTION_PEPPER: string;
  BOOTSTRAP_TOKEN: string;
  ENVIRONMENT?: string;
  REASONING_ENABLED?: string;
  REASONING_MODEL?: string;
  AI?: {
    run(model: string, input: {
      messages: Array<{ role: "system" | "user"; content: string }>;
      max_tokens: number;
      temperature: number;
    }): Promise<unknown>;
  };
}

export interface ForgeIdentity {
  appId: string;
  cloudId: string;
  accountId?: string;
  installationId: string;
  apiBaseUrl: string;
}
