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
      .replace(/=/g, "").replace(/\\+/g, "-").replace(/\\//g, "_");
    const payload = btoa(JSON.stringify({ iss: "forge/invocation-token" }))
      .replace(/=/g, "").replace(/\\+/g, "-").replace(/\\//g, "_");
    await expect(verifyForgeToken(`${header}.${payload}.signature`, env))
      .rejects.toThrow("Unsupported Forge token.");
  });
});
