/** Default review model on a pull request. Cheapest of the three evaluated models. */
export const DEFAULT_REVIEW_MODEL = "z-ai/glm-5.3-flash";

export interface ModelRate {
  id: string;
  label: string;
  /** USD per 1M input tokens. */
  inputPerMillion: number;
  /** USD per 1M output tokens. */
  outputPerMillion: number;
}

/**
 * Three inexpensive models from three providers, one OpenRouter key.
 * The non-flash `z-ai/glm-5.3` output price is about 3.60 USD / 1M, so evals use the flash variant.
 */
export const EVAL_MODELS: readonly ModelRate[] = [
  {
    id: "z-ai/glm-5.3-flash",
    label: "glm-5.3-flash",
    inputPerMillion: 0.0285,
    outputPerMillion: 0.0923,
  },
  {
    id: "deepseek/deepseek-v4.1-flash",
    label: "deepseek-v4.1-flash",
    inputPerMillion: 0.045,
    outputPerMillion: 0.5,
  },
  {
    id: "anthropic/claude-haiku-5.5",
    label: "haiku-5.5",
    inputPerMillion: 0.1,
    outputPerMillion: 0.5,
  },
];

export const ASSUMED_REVIEW_INPUT_TOKENS = 3500;
export const ASSUMED_REVIEW_OUTPUT_TOKENS = 900;
export const ASSUMED_GRADER_INPUT_TOKENS = 2000;
export const ASSUMED_GRADER_OUTPUT_TOKENS = 300;
export const EVAL_CASE_COUNT = 9;

export function rateForModel(modelId: string): ModelRate | undefined {
  return EVAL_MODELS.find((rate) => rate.id === modelId);
}

export function estimateTokensUsd(modelId: string, inputTokens: number, outputTokens: number): number | null {
  const rate = rateForModel(modelId);
  if (!rate) return null;
  return (inputTokens * rate.inputPerMillion + outputTokens * rate.outputPerMillion) / 1_000_000;
}

export interface EvalCostEstimate {
  agentUsd: number;
  graderUsd: number;
  totalUsd: number;
  ceilingUsd: number;
}

/** Estimate of one promptfoo run. This is not an eval result. */
export function estimateEvalRunUsd(): EvalCostEstimate {
  let agentUsd = 0;
  for (const rate of EVAL_MODELS) {
    const perCall = estimateTokensUsd(rate.id, ASSUMED_REVIEW_INPUT_TOKENS, ASSUMED_REVIEW_OUTPUT_TOKENS);
    agentUsd += EVAL_CASE_COUNT * (perCall ?? 0);
  }
  const grader = EVAL_MODELS[0];
  const graderPerCall =
    grader === undefined
      ? 0
      : (estimateTokensUsd(grader.id, ASSUMED_GRADER_INPUT_TOKENS, ASSUMED_GRADER_OUTPUT_TOKENS) ?? 0);
  const graderCalls = EVAL_MODELS.length * EVAL_CASE_COUNT;
  const graderUsd = graderCalls * graderPerCall;
  return {
    agentUsd,
    graderUsd,
    totalUsd: agentUsd + graderUsd,
    ceilingUsd: 0.05,
  };
}
