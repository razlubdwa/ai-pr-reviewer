import type { ReviewMetrics } from "./metrics.ts";
import { CRITERION_KEYS, type ReviewResult } from "./review-schema.ts";

export const REVIEW_COMMENT_MARKER = "<!-- ai-cr-review -->";

const CRITERION_LABELS: Record<(typeof CRITERION_KEYS)[number], string> = {
  implementationCorrectness: "Implementation correctness",
  idiomaticity: "Idiomaticity",
  complexity: "Complexity",
  testRiskCoverage: "Tests and risk",
  documentation: "Documentation",
  securitySafety: "Security",
};

function formatCost(metrics: ReviewMetrics): string {
  if (metrics.costUsd === null) return "unavailable (provider returned no cost and the model has no fallback rate)";
  const amount = `$${metrics.costUsd.toFixed(6)}`;
  if (metrics.costSource === "estimated") return `${amount} (estimated from listed rates, not an OpenRouter invoice)`;
  if (metrics.costSource === "openrouter") return `${amount} (OpenRouter usage.cost)`;
  return amount;
}

export function formatReviewComment(input: {
  review: ReviewResult;
  metrics: ReviewMetrics;
  truncated: boolean;
}): string {
  const rows = CRITERION_KEYS.map((key) => {
    const criterion = input.review.criteria[key];
    return `- **${CRITERION_LABELS[key]}** (\`${key}\`): ${String(criterion.score)}/10 — ${criterion.rationale}`;
  });
  const truncation = input.truncated ? "\n\nThe diff sent to the model was truncated to the character limit.\n" : "\n";
  return [
    REVIEW_COMMENT_MARKER,
    `## AI review — ${input.review.verdict}`,
    "",
    "The agent verdict is preliminary. A human has the last word. This comment does not replace human review and is not part of the required `npm test` / `npm run check` gate.",
    "",
    `| | |`,
    `| --- | --- |`,
    `| Model | \`${input.metrics.model}\` |`,
    `| Input tokens | ${String(input.metrics.inputTokens)} |`,
    `| Output tokens | ${String(input.metrics.outputTokens)} |`,
    `| Total tokens | ${String(input.metrics.totalTokens)} |`,
    `| Cost | ${formatCost(input.metrics)} |`,
    `| Loop steps | ${String(input.metrics.stepCount)} |`,
    truncation,
    "### Criteria",
    "",
    ...rows,
    "",
    "### Model summary",
    "",
    input.review.summary.trim(),
    "",
  ].join("\n");
}

export function formatSkipComment(reason: string): string {
  return [
    REVIEW_COMMENT_MARKER,
    "## AI review — skipped",
    "",
    reason.trim(),
    "",
    "The check succeeds and does not block existing CI.",
    "",
  ].join("\n");
}
