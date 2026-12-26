import { estimateTokensUsd } from "./models.ts";

export type CostSource = "openrouter" | "estimated" | "unavailable";

export interface ReviewMetrics {
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number | null;
  costSource: CostSource;
  stepCount: number;
}

export interface UsageLike {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export interface StepLike {
  usage?: UsageLike;
  providerMetadata?: unknown;
}

const openRouterCostSchema = {
  read(metadata: unknown): number | null {
    if (typeof metadata !== "object" || metadata === null) return null;
    const openrouter = (metadata as Record<string, unknown>).openrouter;
    if (typeof openrouter !== "object" || openrouter === null) return null;
    const usage = (openrouter as Record<string, unknown>).usage;
    if (typeof usage !== "object" || usage === null) return null;
    const cost = (usage as Record<string, unknown>).cost;
    return typeof cost === "number" && Number.isFinite(cost) ? cost : null;
  },
};

export function readOpenRouterCost(metadata: unknown): number | null {
  return openRouterCostSchema.read(metadata);
}

function tokenCount(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function summarizeRun(input: {
  model: string;
  usage?: UsageLike;
  providerMetadata?: unknown;
  steps?: StepLike[];
}): ReviewMetrics {
  const steps = input.steps ?? [];
  const usage = input.usage;
  const inputTokens = tokenCount(usage?.inputTokens);
  const outputTokens = tokenCount(usage?.outputTokens);
  const totalFromUsage = tokenCount(usage?.totalTokens);
  const totalTokens = totalFromUsage > 0 ? totalFromUsage : inputTokens + outputTokens;
  const stepCosts = steps.map((step) => readOpenRouterCost(step.providerMetadata));
  const everyStepPriced = steps.length > 0 && stepCosts.every((cost) => cost !== null);
  let costUsd: number | null = null;
  let costSource: CostSource = "unavailable";
  if (everyStepPriced) {
    costUsd = stepCosts.reduce<number>((sum, cost) => sum + (cost ?? 0), 0);
    costSource = "openrouter";
  } else {
    const topLevel = readOpenRouterCost(input.providerMetadata);
    if (topLevel !== null) {
      costUsd = topLevel;
      costSource = "openrouter";
    } else {
      const estimated = estimateTokensUsd(input.model, inputTokens, outputTokens);
      if (estimated !== null) {
        costUsd = estimated;
        costSource = "estimated";
      }
    }
  }
  return {
    model: input.model,
    inputTokens,
    outputTokens,
    totalTokens,
    costUsd,
    costSource,
    stepCount: steps.length,
  };
}

export function summedStepCostUsd(steps: StepLike[]): number | null {
  if (steps.length === 0) return null;
  const costs = steps.map((step) => readOpenRouterCost(step.providerMetadata));
  if (costs.some((cost) => cost === null)) return null;
  return costs.reduce<number>((sum, cost) => sum + (cost ?? 0), 0);
}

/** Hard ceiling for one review run. The Vercel AI SDK has no maxCost; a StopCondition enforces this. */
export const REVIEW_COST_CAP_USD = 0.05;

export function readCostCapUsd(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.REVIEW_COST_CAP_USD?.trim();
  if (!raw) return REVIEW_COST_CAP_USD;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : REVIEW_COST_CAP_USD;
}

export function costCapReached(accumulatedUsd: number | null, capUsd = REVIEW_COST_CAP_USD): boolean {
  return accumulatedUsd !== null && accumulatedUsd >= capUsd;
}
