import { describe, expect, it, vi } from "vitest";
import { rankFindingsSemantically } from "../src/semantic";

describe("semantic procurement retrieval", () => {
  it("ranks findings by embedding similarity rather than literal word overlap", async () => {
    const ai = {
      run: vi.fn().mockResolvedValue({
        data: [
          [1, 0],
          [0.2, 0.98],
          [0.99, 0.1],
        ],
      }),
    };
    const findings = [
      { finding_id: "F-1", finding_type: "late delivery", evidence: "Goods arrived after promised date." },
      { finding_id: "F-2", finding_type: "short delivery", evidence: "Supplier delivered fewer units than invoiced." },
    ];

    const ranked = await rankFindingsSemantically(ai, "supplier billed for goods not received", findings);

    expect(ranked[0].finding.finding_id).toBe("F-2");
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score);
    expect(ai.run).toHaveBeenCalledWith("@cf/baai/bge-small-en-v1.5", {
      text: expect.arrayContaining(["supplier billed for goods not received"]),
    });
  });

  it("rejects incomplete or mismatched embedding responses", async () => {
    const ai = { run: vi.fn().mockResolvedValue({ data: [[1, 0]] }) };
    await expect(rankFindingsSemantically(ai, "late delivery", [{ finding_id: "F-1" }]))
      .rejects.toThrow("incomplete result");
  });

  it("enforces the bounded finding count", async () => {
    const ai = { run: vi.fn() };
    const findings = Array.from({ length: 101 }, (_, index) => ({ finding_id: String(index) }));
    await expect(rankFindingsSemantically(ai, "query", findings))
      .rejects.toThrow("limited to 100");
    expect(ai.run).not.toHaveBeenCalled();
  });
});
