export interface EmbeddingAI {
  run(model: string, input: { text: string[] }): Promise<{ data?: number[][] }>;
}

export interface SemanticFinding {
  finding: Record<string, unknown>;
  score: number;
}

function findingText(finding: Record<string, unknown>): string {
  const values = [
    finding.finding_type,
    finding.entity,
    finding.severity,
    finding.evidence,
    ...(Array.isArray(finding.supplier_names) ? finding.supplier_names : []),
    ...(Array.isArray(finding.po_ids) ? finding.po_ids : []),
  ];
  return values
    .filter((value): value is string | number => typeof value === "string" || typeof value === "number")
    .map((value) => String(value).slice(0, 700))
    .join(" | ")
    .slice(0, 3000);
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) throw new Error("Embedding dimensions do not match.");
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Embedding contains invalid values.");
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (!normA || !normB) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Rank the company's already-authorised, allowlisted findings by meaning.
 * No raw datasets or cross-tenant search are involved.
 */
export async function rankFindingsSemantically(
  ai: EmbeddingAI,
  query: string,
  findings: Record<string, unknown>[],
): Promise<SemanticFinding[]> {
  if (!query.trim() || !findings.length) return [];
  if (findings.length > 100) throw new Error("Semantic retrieval is limited to 100 findings.");

  const inputs = [query.slice(0, 4000), ...findings.map(findingText)];
  const result = await ai.run("@cf/baai/bge-small-en-v1.5", { text: inputs });
  const vectors = result?.data;
  if (!Array.isArray(vectors) || vectors.length !== inputs.length) {
    throw new Error("The embedding service returned an incomplete result.");
  }
  const queryVector = vectors[0];
  if (!Array.isArray(queryVector)) throw new Error("The query embedding is unavailable.");

  return findings.map((finding, index) => ({
    finding,
    score: cosineSimilarity(queryVector, vectors[index + 1] || []),
  })).sort((a, b) => b.score - a.score);
}
