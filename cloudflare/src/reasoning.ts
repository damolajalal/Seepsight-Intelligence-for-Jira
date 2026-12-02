/**
 * Replaceable, evidence-grounded LLM provider contract.
 *
 * No provider is configured or called by this Worker today. The deterministic
 * semantic retrieval engine remains the active production path. A future
 * free-tier provider can implement this contract without changing A2A,
 * tenant authorisation, or evidence retrieval.
 */

export interface GroundedEvidence {
  findingId: string;
  findingType: string;
  severity: string;
  evidence: string;
  sourceAnalysisId: string;
}

export interface ReasoningRequest {
  question: string;
  workspaceLabel: string;
  evidence: GroundedEvidence[];
}

export interface GroundedReasoning {
  answer: string;
  citedFindingIds: string[];
  uncertainty: string;
}

export interface ReasoningProvider {
  readonly name: string;
  generate(request: ReasoningRequest): Promise<GroundedReasoning>;
}

export type ReasoningOutcome =
  | { status: "provider_not_configured" }
  | { status: "rejected"; reason: string }
  | { status: "accepted"; result: GroundedReasoning };

/**
 * Treat provider output as untrusted. Only accept citations to supplied
 * findings; never allow a model to introduce a new finding or source.
 */
export function validateGroundedReasoning(
  result: GroundedReasoning,
  evidence: GroundedEvidence[]
): ReasoningOutcome {
  if (!result || typeof result.answer !== "string" ||
      typeof result.uncertainty !== "string" ||
      !Array.isArray(result.citedFindingIds)) {
    return { status: "rejected", reason: "Invalid reasoning response shape." };
  }

  const answer = result.answer.trim();
  const uncertainty = result.uncertainty.trim();
  if (!answer || answer.length > 6000 || uncertainty.length > 1200) {
    return { status: "rejected", reason: "Reasoning response is empty or exceeds limits." };
  }

  const allowed = new Set(evidence.map((item) => item.findingId));
  const citations = [...new Set(result.citedFindingIds)];
  if (citations.length === 0 || citations.length > 20 ||
      citations.some((id) => typeof id !== "string" || !allowed.has(id))) {
    return { status: "rejected", reason: "Reasoning cited evidence outside the authorised result set." };
  }

  return {
    status: "accepted",
    result: { answer, uncertainty, citedFindingIds: citations },
  };
}

/** No network call is made when a provider has not explicitly been supplied. */
export async function runGroundedReasoning(
  provider: ReasoningProvider | null,
  request: ReasoningRequest
): Promise<ReasoningOutcome> {
  if (!provider) return { status: "provider_not_configured" };
  if (!request.question.trim() || request.question.length > 8000 ||
      request.evidence.length === 0 || request.evidence.length > 20) {
    return { status: "rejected", reason: "Reasoning request is empty or exceeds evidence limits." };
  }

  try {
    const result = await provider.generate(request);
    return validateGroundedReasoning(result, request.evidence);
  } catch {
    return { status: "rejected", reason: "Reasoning provider failed; use deterministic retrieval." };
  }
}
