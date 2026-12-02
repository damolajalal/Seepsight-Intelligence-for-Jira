export type ProcurementFinding = Record<string, unknown>;

export interface RankedFinding {
  finding: ProcurementFinding;
  score: number;
  matchedTerms: string[];
  matchedConcepts: string[];
}

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "but", "by", "can", "could",
  "did", "do", "does", "for", "from", "get", "give", "has", "have", "how", "i",
  "in", "into", "is", "it", "its", "me", "my", "of", "on", "or", "our", "please",
  "show", "tell", "that", "the", "their", "them", "there", "these", "this", "those",
  "to", "us", "was", "we", "were", "what", "when", "where", "which", "who", "why",
  "with", "would", "you", "your", "explain", "review", "check", "details", "detail",
]);

// A small, deterministic procurement vocabulary. This runs locally in the Worker:
// no external embedding API, model key, or additional paid service is required.
const CONCEPTS: Record<string, string[]> = {
  short_delivery: [
    "short delivery", "short delivered", "under delivery", "under delivered",
    "under-delivered", "partial delivery", "quantity shortfall", "quantity shortage",
    "received less", "less than ordered", "not fully delivered", "haven t fully delivered",
    "goods not delivered", "goods not received", "paid for goods not received",
    "paid but not received", "missing goods", "missing quantity", "delivery shortage",
  ],
  price_variance: [
    "price variance", "price increase", "price creep", "overcharge", "overcharged",
    "inflated price", "inflated invoice", "invoice higher", "charged more",
    "above purchase order", "above po price", "unit price discrepancy", "excess pricing",
    "cost escalation", "supplier charging more", "charging us more", "charging more", "price above po", "higher than po", "more than po", "agreed po price",
  ],
  approval_delay: [
    "approval delay", "delayed approval", "slow approval", "pending approval",
    "approval bottleneck", "approval backlog", "long approval time", "approval ageing",
    "approval aging", "slow approvals", "pending approvals", "stuck for approval", "waiting for approval", "stuck waiting for sign off", "waiting for sign off", "sign off backlog", "sign off delay",
  ],
  supplier_decline: [
    "supplier decline", "declining supplier", "supplier performance decline",
    "poor supplier performance", "supplier deterioration", "delivery reliability",
    "worsening supplier", "supplier rating dropped", "performance dropping",
  ],
  late_delivery: [
    "late delivery", "delayed delivery", "delivery delay", "delivered late",
    "overdue delivery", "missed delivery date", "late shipment",
  ],
};

function normalise(value: string): string {
  return value.toLowerCase()
    .replace(/['’]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function words(value: string): string[] {
  return normalise(value).split(" ").filter((word) => word.length > 1 && !STOP_WORDS.has(word));
}

function containsPhrase(text: string, phrase: string): boolean {
  return (" " + text + " ").includes(" " + normalise(phrase) + " ");
}

function conceptsIn(value: string): string[] {
  const text = normalise(value);
  return Object.entries(CONCEPTS)
    .filter(([, aliases]) => aliases.some((alias) => containsPhrase(text, alias)))
    .map(([concept]) => concept);
}

function flattenFinding(finding: ProcurementFinding): string {
  return Object.values(finding)
    .flatMap((value) => Array.isArray(value) ? value : [value])
    .filter((value) => typeof value === "string" || typeof value === "number")
    .join(" ");
}

export function rankProcurementFindings(
  query: string,
  findings: ProcurementFinding[],
  limit = 10,
): RankedFinding[] {
  const normalQuery = normalise(query);
  if (!normalQuery || !findings.length) return [];

  const queryWords = new Set(words(query));
  const queryConcepts = conceptsIn(query);

  return findings.map((finding) => {
    const text = flattenFinding(finding);
    const normalText = normalise(text);
    const findingWords = new Set(words(text));
    const matchedTerms = [...queryWords].filter((word) => findingWords.has(word));
    const findingConcepts = conceptsIn(text);
    const matchedConcepts = queryConcepts.filter((concept) => findingConcepts.includes(concept));

    // Concept matches carry more weight than shared generic words.
    const score = matchedConcepts.length * 5 + matchedTerms.length;
    return { finding, score, matchedTerms, matchedConcepts };
  })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, Math.min(limit, 20)));
}
