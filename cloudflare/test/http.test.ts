import { describe, expect, it } from "vitest";
import { safeEqual, sha256Hex } from "../src/http";

describe("Cloudflare backend primitives", () => {
  it("hashes secrets using SHA-256", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("compares equal values without early character exit", () => {
    expect(safeEqual("same", "same")).toBe(true);
    expect(safeEqual("same", "sand")).toBe(false);
    expect(safeEqual("same", "same!")).toBe(false);
  });
});
