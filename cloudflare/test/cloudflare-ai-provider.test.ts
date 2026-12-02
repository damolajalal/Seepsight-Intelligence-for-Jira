import { describe, expect, it, vi } from "vitest";
import { createCloudflareWorkersAIProvider } from "../src/cloudflare-ai-provider";
import { runGroundedReasoning, type GroundedEvidence } from "../src/reasoning";

const evidence: GroundedEvidence[] = [{
  findingId: "F-101",
  findingType: "Short delivery",
  severity: "High",
  evidence: "80 units received against 100 ordered.",
  sourceAnalysisId: "analysis-9",
}];

describe("optional Cloudflare Workers AI adapter", () => {
  it("sends only the supplied evidence and returns a grounded response", async () => {
    const run = vi.fn().mockResolvedValue({
      response: JSON.stringify({
        answer: "20 units are unaccounted for in the supplied receipt comparison.",
        citedFindingIds: ["F-101"],
        uncertainty: "Confirm with signed delivery documents.",
      }),
    });
    const provider = createCloudflareWorkersAIProvider({ run });
    const result = await runGroundedReasoning(provider, {
      question: "Explain the shortage",
      workspaceLabel: "Company A",
      evidence,
    });
    expect(result.status).toBe("accepted");
    expect(run).toHaveBeenCalledOnce();
    expect(run.mock.calls[0]?.[0]).toBe("@cf/meta/llama-3.1-8b-instruct-fp8-fast");
    const [, input] = run.mock.calls[0] as [string, { messages: Array<{ content: string }> }];
    const prompt = input.messages[1].content;
    expect(prompt).toContain("F-101");
    expect(prompt).toContain("80 units received");
    expect(prompt).not.toContain("OTHER-COMPANY");
  });

  it("rejects a model that cites an unauthorised finding", async () => {
    const provider = createCloudflareWorkersAIProvider({
      run: vi.fn().mockResolvedValue({
        response: JSON.stringify({
          answer: "A different supplier is involved.",
          citedFindingIds: ["OTHER-COMPANY-F-9"],
          uncertainty: "",
        }),
      }),
    });
    const result = await runGroundedReasoning(provider, {
      question: "What happened?",
      workspaceLabel: "Company A",
      evidence,
    });
    expect(result.status).toBe("rejected");
  });

  it("fails closed when model output is not valid JSON", async () => {
    const provider = createCloudflareWorkersAIProvider({
      run: vi.fn().mockResolvedValue({ response: "I think the supplier did it." }),
    });
    const result = await runGroundedReasoning(provider, {
      question: "Explain",
      workspaceLabel: "Company A",
      evidence,
    });
    expect(result.status).toBe("rejected");
  });
});
