import { describe, expect, it } from "vitest";
import {
  applyScoreGate,
  buildReviewerPrompt,
  CRITERION_KEYS,
  loadRubric,
  parseReviewResult,
  REVIEW_JSON_SCHEMA,
  REVIEWER_PROMPT,
  ReviewParseError,
  type ReviewResult,
} from "./review-schema.ts";

function criterion(score: number, rationale = "rationale") {
  return { score, rationale };
}

function review(overrides?: Partial<ReviewResult>): ReviewResult {
  const base: ReviewResult = {
    criteria: {
      implementationCorrectness: criterion(8),
      idiomaticity: criterion(8),
      complexity: criterion(8),
      testRiskCoverage: criterion(8),
      documentation: criterion(8),
      securitySafety: criterion(8),
    },
    verdict: "pass",
    summary: "Looks good.",
  };
  return {
    ...base,
    ...overrides,
    criteria: { ...base.criteria, ...overrides?.criteria },
  };
}

describe("parseReviewResult", () => {
  it("accepts a complete result", () => {
    expect(parseReviewResult(review())).toEqual(review());
  });

  it("coerces an integer score given as text", () => {
    const input = review();
    const raw = {
      ...input,
      criteria: {
        ...input.criteria,
        securitySafety: { score: "9", rationale: "secret stays server-side" },
      },
    };
    expect(parseReviewResult(raw).criteria.securitySafety.score).toBe(9);
  });

  it("rejects a score outside 1-10 and a fraction", () => {
    expect(() => parseReviewResult(review({ criteria: { ...review().criteria, complexity: criterion(0) } }))).toThrow(
      ReviewParseError,
    );
    expect(() => parseReviewResult(review({ criteria: { ...review().criteria, complexity: criterion(11) } }))).toThrow(
      ReviewParseError,
    );
    expect(() =>
      parseReviewResult(review({ criteria: { ...review().criteria, complexity: criterion(1.5) } })),
    ).toThrow(ReviewParseError);
  });

  it("rejects an unknown verdict", () => {
    expect(() => parseReviewResult({ ...review(), verdict: "maybe" })).toThrow(ReviewParseError);
  });
});

describe("applyScoreGate", () => {
  it("keeps pass when gated scores are above the threshold", () => {
    const gated = applyScoreGate(review());
    expect(gated.verdict).toBe("pass");
  });

  it("forces fail when security scores 3", () => {
    const gated = applyScoreGate(
      review({
        criteria: {
          ...review().criteria,
          securitySafety: criterion(3, "API key committed in source"),
        },
      }),
    );
    expect(gated.verdict).toBe("fail");
    expect(gated.summary).toContain("score gate");
  });

  it("does not append the gate when the model already failed", () => {
    const original = review({
      verdict: "fail",
      criteria: { ...review().criteria, testRiskCoverage: criterion(2, "missing test") },
      summary: "Missing unit test.",
    });
    expect(applyScoreGate(original)).toEqual(original);
  });
});

describe("prompt and schema contract", () => {
  it("loads the six criteria from rubric.md", () => {
    const rubric = loadRubric();
    const prompt = buildReviewerPrompt(rubric);
    for (const key of CRITERION_KEYS) {
      expect(REVIEWER_PROMPT).toContain(key);
      expect(prompt).toContain(key);
      expect(rubric).toContain(key);
    }
    expect(REVIEWER_PROMPT).toContain("secret");
    expect(REVIEWER_PROMPT).not.toMatch(/NIP|GUS|packages\/domain|10x/i);
  });

  it("exposes JSON Schema with verdict and criteria", () => {
    const schema = REVIEW_JSON_SCHEMA as {
      properties?: {
        criteria?: { properties?: Record<string, unknown> };
      };
    };
    expect(REVIEW_JSON_SCHEMA).toMatchObject({
      type: "object",
      properties: {
        verdict: { enum: ["pass", "fail"] },
        criteria: { type: "object" },
        summary: { type: "string" },
      },
    });
    const criteriaSchema = schema.properties?.criteria?.properties ?? {};
    for (const key of CRITERION_KEYS) {
      expect(criteriaSchema).toHaveProperty(key);
    }
  });
});
