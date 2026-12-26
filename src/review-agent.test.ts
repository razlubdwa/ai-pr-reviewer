import { NoObjectGeneratedError, type LanguageModelUsage } from "ai";
import { describe, expect, it } from "vitest";
import {
  REVIEW_MAX_ATTEMPTS,
  REVIEW_MAX_OUTPUT_TOKENS,
  REVIEW_TIMEOUT_MS,
  classifyReviewProblem,
  isReviewTimeout,
  reviewAttemptLog,
} from "./review-agent.ts";

function usage(inputTokens: number, outputTokens: number): LanguageModelUsage {
  return {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    inputTokenDetails: { noCacheTokens: inputTokens, cacheReadTokens: undefined, cacheWriteTokens: undefined },
    outputTokenDetails: { textTokens: outputTokens, reasoningTokens: undefined },
  };
}

describe("review limits", () => {
  it("keeps the output token, timeout, and retry ceilings", () => {
    expect(REVIEW_MAX_OUTPUT_TOKENS).toBe(16_000);
    expect(REVIEW_TIMEOUT_MS).toBe(180_000);
    expect(REVIEW_MAX_ATTEMPTS).toBe(2);
  });
});

describe("classifyReviewProblem", () => {
  it("detects truncation from a step or result finishReason", () => {
    expect(classifyReviewProblem({ finishReason: "length" })).toBe("length");
    expect(classifyReviewProblem({ stepFinishReasons: ["stop", "length"] })).toBe("length");
    expect(classifyReviewProblem({ finishReason: "stop" })).toBeNull();
  });

  it("detects NoObjectGeneratedError with finishReason length", () => {
    const error = new NoObjectGeneratedError({
      message: "No object generated: could not parse the response",
      response: { id: "synthetic", timestamp: new Date(), modelId: "z-ai/glm-5.3-flash" },
      usage: usage(15113, 3629),
      finishReason: "length",
    });
    expect(classifyReviewProblem({ error })).toBe("length");
  });

  it("does not retry a plain parse error without length", () => {
    const error = new NoObjectGeneratedError({
      message: "No object generated: could not parse the response",
      response: { id: "synthetic", timestamp: new Date(), modelId: "z-ai/glm-5.3-flash" },
      usage: usage(10, 20),
      finishReason: "stop",
    });
    expect(classifyReviewProblem({ error })).toBeNull();
  });

  it("detects an SDK timeout and a timeout nested in cause", () => {
    const timeout = new DOMException("timeout of 180000ms exceeded", "TimeoutError");
    expect(isReviewTimeout(timeout)).toBe(true);
    expect(classifyReviewProblem({ error: timeout })).toBe("timeout");
    const wrapped = new Error("aborted", { cause: timeout });
    wrapped.name = "AbortError";
    expect(classifyReviewProblem({ error: wrapped })).toBe("timeout");
  });
});

describe("reviewAttemptLog", () => {
  it("retries once, then fails with a readable message", () => {
    const retry = reviewAttemptLog({ problem: "length", attempt: 1, maxAttempts: 2 });
    expect(retry.action).toBe("retry");
    expect(retry.message).toContain("Retrying once");
    expect(retry.message).toContain("16000");
    expect(retry.message).toContain("finishReason length");

    const fail = reviewAttemptLog({ problem: "timeout", attempt: 2, maxAttempts: 2 });
    expect(fail.action).toBe("fail");
    expect(fail.message).toContain("after 2 attempts");
    expect(fail.message).toContain("180 s");
  });
});
