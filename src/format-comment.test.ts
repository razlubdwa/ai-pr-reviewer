import { describe, expect, it } from "vitest";
import { formatReviewComment, formatSkipComment, REVIEW_COMMENT_MARKER } from "./format-comment.ts";
import type { ReviewMetrics } from "./metrics.ts";
import type { ReviewResult } from "./review-schema.ts";

const review: ReviewResult = {
  verdict: "fail",
  summary: "The API key reaches client code.",
  criteria: {
    implementationCorrectness: { score: 6, rationale: "the rest looks consistent" },
    idiomaticity: { score: 4, rationale: "server helper imported from a component" },
    complexity: { score: 7, rationale: "short change" },
    testRiskCoverage: { score: 5, rationale: "no test for the secret boundary" },
    documentation: { score: 6, rationale: "no public command change" },
    securitySafety: { score: 1, rationale: "OPENROUTER_API_KEY in a client module" },
  },
};

const metrics: ReviewMetrics = {
  model: "z-ai/glm-5.3-flash",
  inputTokens: 1200,
  outputTokens: 400,
  totalTokens: 1600,
  costUsd: 0.000123,
  costSource: "openrouter",
  stepCount: 1,
};

describe("formatReviewComment", () => {
  it("builds a comment with verdict, cost, and six criteria", () => {
    const comment = formatReviewComment({ review, metrics, truncated: false });
    expect(comment.startsWith(REVIEW_COMMENT_MARKER)).toBe(true);
    expect(comment).toContain("fail");
    expect(comment).toContain("z-ai/glm-5.3-flash");
    expect(comment).toContain("$0.000123");
    expect(comment).toContain("securitySafety");
    expect(comment).toContain("OPENROUTER_API_KEY");
    expect(comment).toContain("The API key reaches client code.");
  });
});

describe("formatSkipComment", () => {
  it("states that the secret is missing", () => {
    const comment = formatSkipComment("Missing secret OPENROUTER_API_KEY.");
    expect(comment).toContain(REVIEW_COMMENT_MARKER);
    expect(comment).toContain("OPENROUTER_API_KEY");
    expect(comment).toContain("skipped");
  });
});
