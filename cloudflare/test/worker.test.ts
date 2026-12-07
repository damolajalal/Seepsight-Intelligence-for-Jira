import { describe, expect, it } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";

const env = {
  FORGE_APP_ID: "ari:cloud:ecosystem::app/ab006578-58fa-4518-a6b9-67986c22a98a",
  HUB_INGESTION_PEPPER: "test-only-pepper-012345678901234567890123456789012345678901234567890123",
  BOOTSTRAP_TOKEN: "test-only-bootstrap-token-012345678901234567890123456789",
  DB: {} as D1Database,
} satisfies Env;

describe("Worker HTTP boundary", () => {
  it("exposes a non-sensitive health response", async () => {
    const response = await worker.fetch(new Request("https://worker.example/healthz"), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", service: "seepsight-rovo-api" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("keeps readiness separate from liveness and fails closed without secrets", async () => {
    const response = await worker.fetch(new Request("https://worker.example/readyz"), {
      ...env,
      BOOTSTRAP_TOKEN: "",
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Service configuration is incomplete." });
  });

  it("returns a harmless JSON response for the Forge remote resolver bootstrap", async () => {
    const response = await worker.fetch(new Request("https://worker.example/", { method: "POST" }), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ status: "ok", service: "seepsight-rovo-api" });
  });

  it("returns 404 for unknown routes", async () => {
    const response = await worker.fetch(new Request("https://worker.example/not-a-route"), env);
    expect(response.status).toBe(404);
  });

  it("answers preflight without granting an untrusted origin", async () => {
    const allowed = await worker.fetch(new Request("https://worker.example/a2a/json-rpc", {
      method: "OPTIONS", headers: { Origin: "https://example.atlassian.net" },
    }), env);
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get("access-control-allow-origin")).toBe("https://example.atlassian.net");
    const devSite = await worker.fetch(new Request("https://worker.example/a2a/json-rpc", {
      method: "OPTIONS", headers: { Origin: "https://seepsight-dev.jira-dev.com" },
    }), env);
    expect(devSite.headers.get("access-control-allow-origin")).toBe("https://seepsight-dev.jira-dev.com");

    const denied = await worker.fetch(new Request("https://worker.example/a2a/json-rpc", {
      method: "OPTIONS", headers: { Origin: "https://attacker.example" },
    }), env);
    expect(denied.status).toBe(204);
    expect(denied.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("rejects browser origins outside Atlassian domains", async () => {
    const response = await worker.fetch(new Request("https://worker.example/healthz", {
      headers: { Origin: "https://attacker.example" },
    }), env);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });
  it("fails closed on unauthenticated tenant, Hub, pairing, unlink, and A2A routes", async () => {
    const requests = [
      new Request("https://worker.example/api/v1/admin/tenants", { method: "POST", body: JSON.stringify({ display_name: "Example", external_company_id: "company-1" }) }),
      new Request("https://worker.example/api/v1/hub/pairing-codes", { method: "POST" }),
      new Request("https://worker.example/api/v1/hub/status", { method: "GET" }),
      new Request("https://worker.example/api/v1/hub/revoke-all", { method: "POST" }),
      new Request("https://worker.example/api/v1/hub/findings", { method: "POST", body: JSON.stringify({}) }),
      new Request("https://worker.example/api/v1/jira/pair", { method: "POST", body: JSON.stringify({ code: "invalid" }) }),
      new Request("https://worker.example/api/v1/jira/workspace", { method: "GET" }),
      new Request("https://worker.example/api/v1/jira/unlink", { method: "POST", body: JSON.stringify({}) }),
      new Request("https://worker.example/a2a/json-rpc", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: {} }) }),
    ];
    const responses = await Promise.all(requests.map((request) => worker.fetch(request, env)));
    expect(responses.map((response) => response.status)).toEqual([401, 401, 401, 401, 401, 401, 401, 401, 401]);
  });

  it("accepts a numeric Content-Length header before reaching the database", async () => {
    const body = JSON.stringify({ display_name: "Example", external_company_id: "company-1" });
    const response = await worker.fetch(new Request("https://worker.example/api/v1/admin/tenants", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.BOOTSTRAP_TOKEN}`,
        "Content-Type": "application/json",
        "Content-Length": String(new TextEncoder().encode(body).length),
      },
      body,
    }), env);
    // The test DB is intentionally a stub, so correct parsing proceeds to a
    // generic internal error rather than being rejected as an invalid length.
    expect(response.status).toBe(500);
  });

});
