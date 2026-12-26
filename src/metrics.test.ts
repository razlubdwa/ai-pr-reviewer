import { describe, expect, it } from "vitest";
import { costCapReached, readCostCapUsd, readOpenRouterCost, REVIEW_COST_CAP_USD, summarizeRun } from "./metrics.ts";
import { estimateEvalRunUsd } from "./models.ts";
import { costCapStop } from "./review-agent.ts";

describe("readOpenRouterCost", () => {
  it("reads step cost from providerMetadata", () => {
    expect(readOpenRouterCost({ openrouter: { usage: { cost: 0.0012 } } })).toBe(0.0012);
  });

  it("returns null when cost is missing", () => {
    expect(readOpenRouterCost({ openrouter: { usage: {} } })).toBeNull();
    expect(readOpenRouterCost(null)).toBeNull();
  });
});

describe("summarizeRun", () => {
  it("sums cost across steps", () => {
    const metrics = summarizeRun({
      model: "z-ai/glm-5.3-flash",
      usage: { inputTokens: 100, outputTokens: 40, totalTokens: 140 },
      steps: [
        { usage: { inputTokens: 80, outputTokens: 20 }, providerMetadata: { openrouter: { usage: { cost: 0.0002 } } } },
        { usage: { inputTokens: 20, outputTokens: 20 }, providerMetadata: { openrouter: { usage: { cost: 0.0003 } } } },
      ],
    });
    expect(metrics.costUsd).toBeCloseTo(0.0005);
    expect(metrics.costSource).toBe("openrouter");
    expect(metrics.stepCount).toBe(2);
    expect(metrics.totalTokens).toBe(140);
  });

  it("falls back to top-level cost when a step has no price", () => {
    const metrics = summarizeRun({
      model: "z-ai/glm-5.3-flash",
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
      providerMetadata: { openrouter: { usage: { cost: 0.0004 } } },
      steps: [{ providerMetadata: {} }, { providerMetadata: { openrouter: { usage: { cost: 0.0004 } } } }],
    });
    expect(metrics.costUsd).toBe(0.0004);
    expect(metrics.costSource).toBe("openrouter");
  });

  it("estimates cost from rates when OpenRouter returns no price", () => {
    const metrics = summarizeRun({
      model: "deepseek/deepseek-v4.1-flash",
      usage: { inputTokens: 1_000_000, outputTokens: 0, totalTokens: 1_000_000 },
      steps: [{}],
    });
    expect(metrics.costSource).toBe("estimated");
    expect(metrics.costUsd).toBeCloseTo(0.045);
  });
});

describe("cost cap", () => {
  it("stops the loop after the ceiling", () => {
    const stop = costCapStop(REVIEW_COST_CAP_USD);
    const below = stop({
      steps: [{ providerMetadata: { openrouter: { usage: { cost: 0.01 } } } }] as never,
    });
    const above = stop({
      steps: [{ providerMetadata: { openrouter: { usage: { cost: 0.05 } } } }] as never,
    });
    expect(below).toBe(false);
    expect(above).toBe(true);
    expect(costCapReached(null)).toBe(false);
  });

  it("reads REVIEW_COST_CAP_USD from the environment", () => {
    expect(readCostCapUsd({})).toBe(0.05);
    expect(readCostCapUsd({ REVIEW_COST_CAP_USD: "0.02" })).toBe(0.02);
    expect(readCostCapUsd({ REVIEW_COST_CAP_USD: "nope" })).toBe(0.05);
  });
});

describe("estimateEvalRunUsd", () => {
  it("keeps the estimate of one run below the per-review ceiling times the matrix", () => {
    const estimate = estimateEvalRunUsd();
    expect(estimate.totalUsd).toBeGreaterThan(0);
    expect(estimate.totalUsd).toBeLessThan(0.05);
    expect(estimate.ceilingUsd).toBe(0.05);
  });
});
