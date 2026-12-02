/**
 * Lightweight, deterministic procurement-domain semantic retrieval.
 *
 * This is ontology-assisted lexical retrieval, not embeddings or an LLM.
 * It expands common business-language variants into shared procurement
 * concepts, then ranks only the tenant's already-authorised findings.
 */
const STOP_WORDS = new Set([
  "the","and","for","with","from","this","that","check","review","please",
  "could","would","what","when","where","which","into","your","our","more",
  "explain","details","detail","evidence","first","1st","second","2nd",
  "third","3rd","fourth","4th","last","those","above","previous","about",
  "show","tell","me","find","any","are","was","were","is","of","to","in",
  "on","a","an","it","as","at","by","be","do","does","did","has","have",
  "had","i","we","you","they","their","there","all","please"
]);

const CONCEPTS: Record<string, string[]> = {
  short_delivery: ["short delivery","under delivery","under-delivery","under delivered","underdelivered","short supplied","short supply","quantity shortage","missing quantity","less received","partial delivery","not fully delivered","receipt shortage"],
  price_variance: ["overcharge","overcharging","over charged","price creep","price increase","invoice price variance","inflated price","price inflation","excess price","overpriced","invoice higher","above po price","unit price variance","cost variance"],
  late_delivery: ["late delivery","delayed delivery","delivery delay","delayed shipment","shipment delay","overdue delivery","not delivered on time","delivery lateness","late shipment"],
  approval_delay: ["approval delay","slow approval","pending approval","stuck approval","approval bottleneck","long approval","awaiting approval","approval backlog"],
  supplier_decline: ["supplier decline","supplier deterioration","poor supplier performance","performance decline","supplier underperformance","worsening supplier","worse performance","performing worse","worsening performance","falling performance"],
  duplicate_payment: ["duplicate payment","paid twice","double payment","duplicate invoice","same invoice twice","repeated payment"],
  quality_issue: ["poor quality","substandard quality","quality failure","below specification","defective goods","nonconforming goods","damaged goods"],
  fraud_risk: ["fraud","suspicious activity","irregularity","procurement misconduct","collusion","kickback"]
};

function normalise(value: string): string {
  return value.toLowerCase().replace(/[_-]+/g, " ").replace(/[^a-z0-9./ ]/g, " ").replace(/\s+/g, " ").trim();
}

function tokens(value: string): Set<string> {
  return new Set(normalise(value).split(" ").filter((word) => word.length > 1 && !STOP_WORDS.has(word)));
}

function concepts(value: string): Set<string> {
  const text = normalise(value);
  const found = new Set<string>();
  for (const [concept, phrases] of Object.entries(CONCEPTS)) {
    if (phrases.some((phrase) => text.includes(normalise(phrase)))) found.add(concept);
  }
  return found;
}

export interface SemanticMatch<T> {
  finding: T;
  score: number;
  matched: string[];
  matchedConcepts: string[];
}

/** Return a small ranked set; scores are explainable and no finding is inferred. */
export function retrieveFindings<T extends Record<string, unknown>>(
  query: string,
  findings: T[],
  limit = 10
): SemanticMatch<T>[] {
  const queryTokens = tokens(query);
  const queryConcepts = concepts(query);
  const ranked = findings.map((finding) => {
    const text = Object.values(finding)
      .flatMap((value) => Array.isArray(value) ? value : [value])
      .filter((value) => typeof value === "string" || typeof value === "number")
      .join(" ");
    const findingTokens = tokens(text);
    const findingConcepts = concepts(text);
    const matched = [...queryTokens].filter((word) => findingTokens.has(word));
    const matchedConcepts = [...queryConcepts].filter((concept) => findingConcepts.has(concept));
    // A shared procurement concept carries more weight than a generic word.
    const score = matchedConcepts.length * 3 + matched.length;
    return { finding, score, matched, matchedConcepts };
  }).filter((item) => item.score >= 3);

  return ranked.sort((a, b) => b.score - a.score).slice(0, Math.max(1, Math.min(limit, 20)));
}
