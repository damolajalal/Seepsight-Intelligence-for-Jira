import type { Env, ForgeIdentity } from "./types";

const JWKS_URL = "https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json";
const ISSUER = "forge/invocation-token";
const CLOCK_SKEW_SECONDS = 10;

type JwtHeader = { alg?: string; kid?: string; typ?: string };
type JwkSet = { keys?: Array<JsonWebKey & { kid?: string; alg?: string; use?: string }> };

function decodePart(part: string): Record<string, unknown> {
  const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return JSON.parse(atob(padded));
}

export async function verifyForgeToken(token: string, env: Env): Promise<ForgeIdentity> {
  if (!token || token.length > 16000) throw new Error("Invalid Forge token.");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Invalid Forge token.");
  const header = decodePart(parts[0]) as JwtHeader;
  const claims = decodePart(parts[1]);
  if (header.alg !== "RS256" || !header.kid) throw new Error("Unsupported Forge token.");
  const response = await fetch(JWKS_URL, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(5000), redirect: "error" });
  if (!response.ok) throw new Error("Atlassian signing keys are temporarily unavailable.");
  const jwks = await response.json() as JwkSet;
  const jwk = jwks.keys?.find((key) => key.kid === header.kid);
  if (!jwk) throw new Error("Unknown Forge signing key.");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const signaturePart = parts[2].replace(/-/g, "+").replace(/_/g, "/");
  const signaturePadded = signaturePart + "=".repeat((4 - signaturePart.length % 4) % 4);
  const signature = Uint8Array.from(atob(signaturePadded), (c) => c.charCodeAt(0));
  const signed = new TextEncoder().encode(parts[0] + "." + parts[1]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, signed);
  if (!valid) throw new Error("Forge token signature is invalid.");

  const now = Math.floor(Date.now() / 1000);
  const aud = claims.aud;
  const app = claims.app as Record<string, unknown> | undefined;
  const context = claims.context as Record<string, unknown> | undefined;
  const installation = app?.installation as Record<string, unknown> | undefined;
  const nestedInstallationId = installation?.id;
  const topLevelInstallationId = app?.installationId;
  const installationId = nestedInstallationId ?? topLevelInstallationId;
  const installationContexts = Array.isArray(installation?.contexts)
    ? installation.contexts as Array<Record<string, unknown>>
    : [];
  const contextCloudId = context?.cloudId;
  const jiraContext = installationContexts.find((item) => item.name === "jira");
  const installationCloudId = jiraContext?.cloudId;
  const installationApiBaseUrl = jiraContext?.apiBaseUrl;
  const cloudId = typeof contextCloudId === "string"
    ? contextCloudId
    : typeof installationCloudId === "string" ? installationCloudId : undefined;
  const accountId = claims.principal;
  const apiBaseUrl = app?.apiBaseUrl;
  const audienceOk = aud === env.FORGE_APP_ID || (Array.isArray(aud) && aud.includes(env.FORGE_APP_ID));

  if (claims.iss !== ISSUER || !audienceOk || app?.id !== env.FORGE_APP_ID ||
      typeof claims.exp !== "number" || claims.exp <= now - CLOCK_SKEW_SECONDS ||
      typeof claims.nbf !== "number" || claims.nbf > now + CLOCK_SKEW_SECONDS ||
      typeof claims.iat !== "number" || claims.iat > now + CLOCK_SKEW_SECONDS ||
      typeof cloudId !== "string" || (accountId !== undefined && typeof accountId !== "string") ||
      typeof installationId !== "string" || typeof apiBaseUrl !== "string" ||
      (typeof nestedInstallationId === "string" && typeof topLevelInstallationId === "string" && nestedInstallationId !== topLevelInstallationId) ||
      (typeof installationApiBaseUrl === "string" && installationApiBaseUrl !== apiBaseUrl)) {
    throw new Error("Forge identity claims are incomplete or invalid.");
  }
  const url = new URL(apiBaseUrl);
  if (url.protocol !== "https:" ||
      !["api.atlassian.com", "api.stg.atlassian.com"].includes(url.hostname) ||
      url.pathname !== `/ex/jira/${cloudId}` || url.search || url.hash ||
      (typeof contextCloudId === "string" && typeof installationCloudId === "string" && contextCloudId !== installationCloudId)) {
    throw new Error("Signed Jira API context is invalid.");
  }
  return { appId: env.FORGE_APP_ID, cloudId, accountId: typeof accountId === "string" ? accountId : undefined, installationId, apiBaseUrl };
}

export async function resolveJiraUser(token: string, identity: ForgeIdentity): Promise<string> {
  if (!token || token.length > 16000) throw new Error("Jira user token is required.");
  const response = await fetch(`${identity.apiBaseUrl}/rest/api/3/myself`, {
    headers: { authorization: `Bearer ${token}`, accept: "application/json" },
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("Jira user could not be verified.");
  const body = await response.json() as { accountId?: unknown };
  if (typeof body.accountId !== "string" || !body.accountId) throw new Error("Jira user identity is missing.");
  return body.accountId;
}
