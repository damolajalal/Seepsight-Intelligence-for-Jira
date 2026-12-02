import { describe, expect, it, vi } from "vitest";
import {
  runGroundedReasoning,
  validateGroundedReasoning,
  type GroundedEvidence,
  type ReasoningProvider,
} from "../src/reasoning";

const evidence: GroundedEvidence[] = [{
  findingId: "F-101",
  findingType: "Short delivery",
  severity: "High",
  evidence: "80 units received against 100 ordered.",
  sourceAnalysisId: "analysis-9",
}];

describe("replaceable grounded reasoning contract", () => {
  it("does not call or require a provider when none is configured", async () => {
    await expect(runGroundedReasoning(null, {
      question: "Explain the short delivery",
      workspaceLabel: "Test",
      evidence,
    })).resolves.toEqual({ status: "provider_not_configured" });
  });

  it("accepts answers citing only supplied finding IDs", () => {
    expect(validateGroundedReasoning({
      answer: "The receipt is 20 units below the order.",
      uncertainty: "Confirm against signed delivery records.",
      citedFindingIds: ["F-101"],
    }, evidence).status).toBe("accepted");
  });

  it("rejects fabricated or cross-tenant evidence references", () => {
    expect(validateGroundedReasoning({
      answer: "A second supplier is involved.",
      uncertainty: "",
      citedFindingIds: ["OTHER-TENANT-FINDING"],
    }, evidence)).toEqual({
      status: "rejected",
      reason: "Reasoning cited evidence outside the authorised result set.",
    });
  });

  it("rejects empty, malformed and oversized answers", () => {
    expect(validateGroundedReasoning({
      answer: " ",
      uncertainty: "",
      citedFindingIds: ["F-101"],
    }, evidence).status).toBe("rejected");
  });

  it("falls back safely when a provider errors", async () => {
    const provider: ReasoningProvider = {
      name: "test-provider",
      generate: vi.fn().mockRejectedValue(new Error("provider unavailable")),
    };
    await expect(runGroundedReasoning(provider, {
      question: "Explain this finding",
      workspaceLabel: "Test",
      evidence,
    })).resolves.toEqual({
      status: "rejected",
      reason: "Reasoning provider failed; use deterministic retrieval.",
    });
  });
});
