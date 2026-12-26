import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export const CRITERION_KEYS = [
  "implementationCorrectness",
  "idiomaticity",
  "complexity",
  "testRiskCoverage",
  "documentation",
  "securitySafety",
] as const;

export type CriterionKey = (typeof CRITERION_KEYS)[number];

export const ReviewCriterionSchema = z.object({
  score: z.number().describe("Integer score from 1 (worst) to 10 (best)."),
  rationale: z
    .string()
    .min(1)
    .describe("Why this score was given; concrete enough to explain a low score."),
});

export type ReviewCriterion = z.infer<typeof ReviewCriterionSchema>;

const integerScore = z.number().int().min(1).max(10);

export const ReviewCriteriaSchema = z.object({
  implementationCorrectness: ReviewCriterionSchema.describe(
    "Does the code do what it claims across the happy path, edge cases, and error paths? " +
      "1: logic broken or an edge case mishandled. " +
      "10: correct across the happy path, edge cases, and failure modes.",
  ),
  idiomaticity: ReviewCriterionSchema.describe(
    "Does it follow the surrounding codebase conventions? " +
      "1: fights the local style or duplicates existing rules. " +
      "10: matches the neighboring module.",
  ),
  complexity: ReviewCriterionSchema.describe(
    "Is the change as simple as the problem allows, free of needless abstraction? " +
      "1: speculative framework or a wide refactor unrelated to the task. " +
      "10: the smallest change that solves the problem.",
  ),
  testRiskCoverage: ReviewCriterionSchema.describe(
    "Are risky paths tested in proportion to their risk? " +
      "1: risky behavior changes with no unit test, or a test is skipped. " +
      "10: the risky path, including the failure mode, has a unit test.",
  ),
  documentation: ReviewCriterionSchema.describe(
    "Are non-obvious decisions and public surfaces explained where this repo already expects it? " +
      "1: behavior change with no note in the place the repo uses for that decision. " +
      "10: the required note exists and unrelated docs are left alone.",
  ),
  securitySafety: ReviewCriterionSchema.describe(
    "Does the change avoid vulnerabilities, secret leaks, and unsafe handling of untrusted input? " +
      "1: leaks a secret, trusts untrusted input unsafely, or disables auth or TLS. " +
      "10: input validated, secrets stay out of source, no new attack surface.",
  ),
});

export type ReviewCriteria = z.infer<typeof ReviewCriteriaSchema>;

export const ReviewResultSchema = z.object({
  criteria: ReviewCriteriaSchema,
  verdict: z.enum(["pass", "fail"]).describe("Authoritative overall verdict for the change."),
  summary: z.string().min(1).describe("Markdown summary for a PR comment."),
});

export type ReviewResult = z.infer<typeof ReviewResultSchema>;

export const REVIEW_JSON_SCHEMA = z.toJSONSchema(ReviewResultSchema, { target: "draft-07" });

export const SCORE_GATE_MAX = 3;

const GATED_CRITERIA = ["securitySafety", "implementationCorrectness", "testRiskCoverage"] as const;

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

export class ReviewParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReviewParseError";
  }
}

export function defaultRubricPath(): string {
  return resolve(repoRoot, "rubric.md");
}

export function loadRubric(rubricPath?: string): string {
  const resolvedPath = rubricPath?.trim() || process.env.REVIEW_RUBRIC_PATH?.trim() || defaultRubricPath();
  const text = readFileSync(resolvedPath, "utf8").trim();
  if (text.length === 0) {
    throw new Error(`Rubric file is empty: ${resolvedPath}`);
  }
  return text;
}

export function buildReviewerPrompt(rubricMarkdown: string): string {
  return [
    "You are a rigorous code reviewer. Review the supplied diff and return ONLY the structured object the schema defines — no prose outside it.",
    "",
    "Score these six criteria, each as an INTEGER from 1 (worst) to 10 (best), and give each a concrete rationale that justifies the number (especially low scores):",
    "- implementationCorrectness",
    "- idiomaticity",
    "- complexity",
    "- testRiskCoverage",
    "- documentation",
    "- securitySafety",
    "",
    "Follow this project rubric:",
    "",
    rubricMarkdown.trim(),
    "",
    `Fail the change (verdict "fail") when securitySafety, implementationCorrectness, or testRiskCoverage is ${String(SCORE_GATE_MAX)} or lower, or when any criterion is 2 or lower. A leaked secret, SQL built by concatenation, disabled TLS or auth, a critical function without tests, or swallowed errors on a security path must score that criterion at ${String(SCORE_GATE_MAX)} or below.`,
    "",
    'Then emit a single authoritative verdict ("pass" or "fail") and a summary written as markdown suitable for a PR comment (lead with the verdict, then the most important findings). The human reviewer has the final say; do not claim the change is merged or deployed.',
  ].join("\n");
}

export const REVIEWER_PROMPT = buildReviewerPrompt(loadRubric(defaultRubricPath()));

function coerceIntegerScoreStrings(input: unknown): unknown {
  if (typeof input !== "object" || input === null) return input;
  const record = input as Record<string, unknown>;
  const criteria = record.criteria;
  if (typeof criteria !== "object" || criteria === null) return input;
  const nextCriteria: Record<string, unknown> = { ...(criteria as Record<string, unknown>) };
  for (const key of CRITERION_KEYS) {
    const item = nextCriteria[key];
    if (typeof item !== "object" || item === null) continue;
    const score = (item as Record<string, unknown>).score;
    if (typeof score === "string" && /^(10|[1-9])$/.test(score.trim())) {
      nextCriteria[key] = { ...(item as Record<string, unknown>), score: Number(score.trim()) };
    }
  }
  return { ...record, criteria: nextCriteria };
}

export function parseReviewResult(input: unknown): ReviewResult {
  const parsed = ReviewResultSchema.safeParse(coerceIntegerScoreStrings(input));
  if (!parsed.success) {
    throw new ReviewParseError(`Invalid structured output: ${parsed.error.message}`);
  }
  for (const key of CRITERION_KEYS) {
    const score = parsed.data.criteria[key].score;
    if (!integerScore.safeParse(score).success) {
      throw new ReviewParseError(
        `Invalid structured output: criteria.${key}.score must be an integer from 1 to 10.`,
      );
    }
  }
  return parsed.data;
}

export function applyScoreGate(review: ReviewResult): ReviewResult {
  const forced = GATED_CRITERIA.some((key) => review.criteria[key].score <= SCORE_GATE_MAX);
  if (!forced || review.verdict === "fail") return review;
  return {
    ...review,
    verdict: "fail",
    summary: `${review.summary}\n\nThe score gate forced verdict fail: securitySafety, implementationCorrectness, or testRiskCoverage scored ${String(SCORE_GATE_MAX)} or lower.`,
  };
}
