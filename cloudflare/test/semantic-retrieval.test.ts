import { describe, expect, it } from "vitest";
import { rankProcurementFindings } from "../src/semantic-retrieval";

describe("procurement semantic retrieval", () => {
  const findings = [
    {
      finding_id: "F-SHORT",
      finding_type: "Short delivery",
      evidence: "Supplier invoiced and was paid for 100 units but only 82 units were received.",
      supplier_names: ["Northstar Supplies"],
    },
    {
      finding_id: "F-PRICE",
      finding_type: "Invoice price above PO",
      evidence: "The supplier charged a higher unit price than the approved purchase order.",
      supplier_names: ["Cedarline"],
    },
    {
      finding_id: "F-APPROVAL",
      finding_type: "Slow approvals",
      evidence: "Purchase requests remained pending approval beyond the expected period.",
    },
  ];

  it("matches plain-language non-delivery questions to short-delivery findings", () => {
    const result = rankProcurementFindings(
      "Which suppliers were paid for goods they haven't fully delivered?",
      findings,
    );
    expect(result[0]?.finding.finding_id).toBe("F-SHORT");
    expect(result[0]?.matchedConcepts).toContain("short_delivery");
  });

  it("matches everyday overcharging language to price findings", () => {
    const result = rankProcurementFindings("Who is charging us more than the agreed PO price?", findings);
    expect(result[0]?.finding.finding_id).toBe("F-PRICE");
    expect(result[0]?.matchedConcepts).toContain("price_variance");
  });

  it("matches approval bottleneck language to approval findings", () => {
    const result = rankProcurementFindings("Show requests stuck waiting for sign-off", findings);
    expect(result[0]?.finding.finding_id).toBe("F-APPROVAL");
  });

  it("does not invent a match when no procurement concept or meaningful term matches", () => {
    expect(rankProcurementFindings("Tell me about office birthdays", findings)).toEqual([]);
  });

  it("returns no results for an empty query", () => {
    expect(rankProcurementFindings("   ", findings)).toEqual([]);
  });
});
