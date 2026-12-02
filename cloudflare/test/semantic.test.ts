import { describe, expect, it } from "vitest";
import { retrieveFindings } from "../src/semantic";

const findings = [
  { finding_id: "F-1", finding_type: "Short delivery", evidence: "Supplier delivered 80 units against 100 ordered; missing quantity recorded." },
  { finding_id: "F-2", finding_type: "Invoice price variance", evidence: "Invoice unit price exceeds the approved purchase order price." },
  { finding_id: "F-3", finding_type: "Late delivery", evidence: "Goods arrived after the agreed delivery date." },
  { finding_id: "F-4", finding_type: "Supplier performance decline", evidence: "Supplier reliability and fulfilment performance deteriorated." },
];

describe("procurement semantic retrieval", () => {
  it("matches business-language variants for short delivery", () => {
    const result = retrieveFindings("supplier underdelivered and some quantity was missing", findings);
    expect(result[0]?.finding.finding_id).toBe("F-1");
    expect(result[0]?.matchedConcepts).toContain("short_delivery");
  });

  it("matches overcharging language to invoice price variance", () => {
    const result = retrieveFindings("was the supplier overcharging us?", findings);
    expect(result[0]?.finding.finding_id).toBe("F-2");
    expect(result[0]?.matchedConcepts).toContain("price_variance");
  });

  it("matches delayed shipment wording to late delivery", () => {
    const result = retrieveFindings("show delayed shipment risks", findings);
    expect(result[0]?.finding.finding_id).toBe("F-3");
  });

  it("matches worsening supplier reliability to supplier decline", () => {
    const result = retrieveFindings("which vendor is performing worse?", findings);
    expect(result[0]?.finding.finding_id).toBe("F-4");
  });

  it("does not invent a match for unrelated wording", () => {
    expect(retrieveFindings("tell me a joke about football", findings)).toHaveLength(0);
  });
});
