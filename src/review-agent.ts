import { openrouter } from "@openrouter/ai-sdk-provider";
import { isStepCount, NoObjectGeneratedError, Output, ToolLoopAgent, type StopCondition } from "ai";
import {
  costCapReached,
  readCostCapUsd,
  readOpenRouterCost,
  REVIEW_COST_CAP_USD,
  summarizeRun,
  type ReviewMetrics,
} from "./metrics.ts";
import { DEFAULT_REVIEW_MODEL } from "./models.ts";
import { buildReviewPrompt } from "./prompt.ts";
import {
  applyScoreGate,
  buildReviewerPrompt,
  loadRubric,
  parseReviewResult,
  ReviewResultSchema,
  type ReviewResult,
} from "./review-schema.ts";

export interface ReviewInput {
  diff: string;
  title?: string;
  body?: string;
  model?: string;
  rubricPath?: string;
}

export interface ReviewRun {
  review: ReviewResult;
  metrics: ReviewMetrics;
  truncated: boolean;
}

/** Output token ceiling for one call. A lower limit truncates JSON and ends with `finishReason: length`. */
export const REVIEW_MAX_OUTPUT_TOKENS = 16_000;

/** Time limit for one agent call. */
export const REVIEW_TIMEOUT_MS = 180_000;

/** First attempt plus one retry after `length` or timeout. */
export const REVIEW_MAX_ATTEMPTS = 2;

export type ReviewAttemptProblem = "length" | "timeout";

export function isReviewTimeout(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const named = error as { name?: unknown; message?: unknown; cause?: unknown };
  if (named.name === "TimeoutError") return true;
  if (named.name === "AbortError" && typeof named.message === "string" && /timeout/i.test(named.message)) return true;
  return named.cause !== undefined && isReviewTimeout(named.cause);
}

export function classifyReviewProblem(input: {
  error?: unknown;
  finishReason?: string;
  stepFinishReasons?: readonly string[];
}): ReviewAttemptProblem | null {
  const reasons = [input.finishReason, ...(input.stepFinishReasons ?? [])];
  if (reasons.includes("length")) return "length";
  if (NoObjectGeneratedError.isInstance(input.error) && input.error.finishReason === "length") return "length";
  if (input.error !== undefined && isReviewTimeout(input.error)) return "timeout";
  return null;
}

export function reviewProblemText(problem: ReviewAttemptProblem): string {
  if (problem === "length") {
    return `model output was truncated (finishReason length) at the ${String(REVIEW_MAX_OUTPUT_TOKENS)} output-token limit`;
  }
  return `the call exceeded the ${String(REVIEW_TIMEOUT_MS / 1000)} s limit`;
}

export function reviewAttemptLog(input: {
  problem: ReviewAttemptProblem;
  attempt: number;
  maxAttempts: number;
}): { action: "retry" | "fail"; message: string } {
  const detail = reviewProblemText(input.problem);
  if (input.attempt < input.maxAttempts) {
    return {
      action: "retry",
      message: `Attempt ${String(input.attempt)}/${String(input.maxAttempts)} did not produce ReviewResult: ${detail}. Retrying once.`,
    };
  }
  return {
    action: "fail",
    message: `Review stopped after ${String(input.maxAttempts)} attempts: ${detail}.`,
  };
}

export function costCapStop(capUsd = REVIEW_COST_CAP_USD): StopCondition<Record<string, never>> {
  return ({ steps }) => {
    const costs = steps.map((step) => readOpenRouterCost(step.providerMetadata));
    if (costs.some((cost) => cost === null)) return false;
    const total = costs.reduce<number>((sum, cost) => sum + (cost ?? 0), 0);
    return costCapReached(total, capUsd);
  };
}

function logStep(
  index: number,
  step: {
    usage: { inputTokens: number | undefined; outputTokens: number | undefined };
    finishReason: string;
    providerMetadata: unknown;
  },
  stderr: (line: string) => void,
): void {
  const cost = readOpenRouterCost(step.providerMetadata);
  const costLabel = cost === null ? "n/a" : cost.toFixed(6);
  stderr(
    `step ${String(index)}: ${String(step.usage.inputTokens ?? 0)} in / ${String(step.usage.outputTokens ?? 0)} out (${step.finishReason}) cost=${costLabel}\n`,
  );
}

export async function reviewDiff(
  input: ReviewInput,
  stderr: (line: string) => void = (line) => {
    process.stderr.write(line);
  },
): Promise<ReviewRun> {
  const modelId = input.model?.trim() || DEFAULT_REVIEW_MODEL;
  const { prompt, prepared } = buildReviewPrompt(input);
  if (prepared.text.length === 0) {
    throw new Error("Empty diff. The model was not called.");
  }

  const instructions = buildReviewerPrompt(loadRubric(input.rubricPath));
  const agent = new ToolLoopAgent({
    model: openrouter(modelId, { usage: { include: true } }),
    instructions,
    output: Output.object({ schema: ReviewResultSchema }),
    stopWhen: [isStepCount(2), costCapStop(readCostCapUsd())],
    maxOutputTokens: REVIEW_MAX_OUTPUT_TOKENS,
  });

  for (let attempt = 1; attempt <= REVIEW_MAX_ATTEMPTS; attempt += 1) {
    let stepIndex = 0;
    try {
      const result = await agent.generate({
        prompt,
        timeout: { totalMs: REVIEW_TIMEOUT_MS },
        onStepEnd: (step) => {
          stepIndex += 1;
          logStep(stepIndex, step, stderr);
        },
      });
      const problem = classifyReviewProblem({
        finishReason: result.finishReason,
        stepFinishReasons: result.steps.map((step) => step.finishReason),
      });
      if (problem === null) {
        const review = applyScoreGate(parseReviewResult(result.output));
        const metrics = summarizeRun({
          model: modelId,
          usage: result.usage,
          providerMetadata: result.providerMetadata,
          steps: result.steps.map((step) => ({
            usage: step.usage,
            providerMetadata: step.providerMetadata,
          })),
        });
        stderr(`${JSON.stringify({ event: "review_metrics", ...metrics })}\n`);
        return { review, metrics, truncated: prepared.truncated };
      }
      settleAttempt(problem, attempt, stderr);
    } catch (error) {
      const problem = classifyReviewProblem({ error });
      if (problem === null) throw error;
      settleAttempt(problem, attempt, stderr);
    }
  }

  throw new Error(`Review stopped after ${String(REVIEW_MAX_ATTEMPTS)} attempts.`);
}

function settleAttempt(problem: ReviewAttemptProblem, attempt: number, stderr: (line: string) => void): void {
  const decision = reviewAttemptLog({ problem, attempt, maxAttempts: REVIEW_MAX_ATTEMPTS });
  if (decision.action === "retry") {
    stderr(`${decision.message}\n`);
    return;
  }
  throw new Error(decision.message);
}
