import { describe, expect, it, vi } from "vitest";
import { verifyForgeToken } from "../src/forge-auth";
import type { Env } from "../src/types";

const env = {
  FORGE_APP_ID: "ari:cloud:ecosystem::app/ab006578-58fa-4518-a6b9-67986c22a98a",
  HUB_INGESTION_PEPPER: "test-only-pepper",
  BOOTSTRAP_TOKEN: "test-only-bootstrap-token",
  DB: {} as D1Database,
} satisfies Env;

describe("Forge Invocation Token validation", () => {
  it("rejects malformed tokens before making a network request", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await expect(verifyForgeToken("not-a-jwt", env)).rejects.toThrow("Invalid Forge token.");
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("rejects tokens using an unsupported signing algorithm", async () => {
    const header = btoa(JSON.stringify({ alg: "none", kid: "test-key" }))
      .replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
    const payload = btoa(JSON.stringify({ iss: "forge/invocation-token" }))
      .replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
    await expect(verifyForgeToken(`${header}.${payload}.signature`, env))
      .rejects.toThrow("Unsupported Forge token.");
  });
  it("accepts a valid Atlassian-signed lifecycle token without a user principal", async () => {
    const pair = await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    );
    const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey) as JsonWebKey & { kid?: string };
    jwk.kid = "unit-test-key";
    const encode = (value: string | Uint8Array) => {
      const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
      let binary = "";
      bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
      return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
    };
    const header = encode(JSON.stringify({ alg: "RS256", kid: "unit-test-key", typ: "JWT" }));
    const now = Math.floor(Date.now() / 1000);
    const claims = encode(JSON.stringify({
      iss: "forge/invocation-token",
      aud: env.FORGE_APP_ID,
      iat: now,
      nbf: now - 5,
      exp: now + 300,
      app: {
        id: env.FORGE_APP_ID,
        installation: {
          id: "ari:cloud:ecosystem::installation/test-installation",
          contexts: [{ name: "jira", cloudId: "test-cloud", apiBaseUrl: "https://api.atlassian.com/ex/jira/test-cloud" }],
        },
        apiBaseUrl: "https://api.atlassian.com/ex/jira/test-cloud",
      },
      context: { cloudId: "test-cloud" },
    }));
    const signed = `${header}.${claims}`;
    const signature = new Uint8Array(await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      pair.privateKey,
      new TextEncoder().encode(signed),
    ));
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ keys: [jwk] }), { status: 200, headers: { "content-type": "application/json" } }),
    );
    const identity = await verifyForgeToken(`${signed}.${encode(signature)}`, env);
    expect(identity.cloudId).toBe("test-cloud");
    expect(identity.installationId).toContain("test-installation");
    expect(identity.accountId).toBeUndefined();
    fetchMock.mockRestore();
  });

  it("accepts the official Atlassian staging API host used by development sites", async () => {
    const pair = await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    );
    const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey) as JsonWebKey & { kid?: string };
    jwk.kid = "staging-key";
    const encode = (value: string | Uint8Array) => {
      const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
      let binary = "";
      bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
      return btoa(binary).replace(/=/g, "").replace(/\\+/g, "-").replace(/\\//g, "_");
    };
    const now = Math.floor(Date.now() / 1000);
    const header = encode(JSON.stringify({ alg: "RS256", kid: "staging-key" }));
    const claims = encode(JSON.stringify({
      iss: "forge/invocation-token", aud: env.FORGE_APP_ID, iat: now, nbf: now - 1, exp: now + 60,
      app: {
        id: env.FORGE_APP_ID,
        installationId: "ari:cloud:ecosystem::installation/staging",
        apiBaseUrl: "https://api.stg.atlassian.com/ex/jira/staging-cloud",
        installation: { id: "ari:cloud:ecosystem::installation/staging", contexts: [{ name: "jira", cloudId: "staging-cloud", apiBaseUrl: "https://api.stg.atlassian.com/ex/jira/staging-cloud" }] },
      },
      context: { cloudId: "staging-cloud" },
    }));
    const signed = `${header}.${claims}`;
    const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(signed)));
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ keys: [jwk] }), { status: 200 }),
    );
    const identity = await verifyForgeToken(`${signed}.${encode(signature)}`, env);
    expect(identity.apiBaseUrl).toBe("https://api.stg.atlassian.com/ex/jira/staging-cloud");
    fetchMock.mockRestore();
  });

});
