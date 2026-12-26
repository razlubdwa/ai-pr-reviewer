import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MISSING_API_KEY_MESSAGE, redactSecrets, runReviewCli } from "./cli.ts";
import type { ReviewRun } from "./review-agent.ts";

const run: ReviewRun = {
  review: {
    verdict: "pass",
    summary: "OK",
    criteria: {
      implementationCorrectness: { score: 8, rationale: "logic holds" },
      idiomaticity: { score: 8, rationale: "matches neighbors" },
      complexity: { score: 8, rationale: "small change" },
      testRiskCoverage: { score: 8, rationale: "has a test" },
      documentation: { score: 8, rationale: "no public API change" },
      securitySafety: { score: 9, rationale: "no secret in the diff" },
    },
  },
  metrics: {
    model: "z-ai/glm-5.3-flash",
    inputTokens: 10,
    outputTokens: 20,
    totalTokens: 30,
    costUsd: 0.00001,
    costSource: "openrouter",
    stepCount: 1,
  },
  truncated: false,
};

describe("runReviewCli", () => {
  it("exits 2 with a message when the key is missing", async () => {
    let stderr = "";
    let called = false;
    const code = await runReviewCli({
      env: {},
      argv: [],
      stdin: "diff --git a/a.ts b/a.ts\n",
      stdout: () => undefined,
      stderr: (chunk) => {
        stderr += chunk;
      },
      review: () => {
        called = true;
        return Promise.resolve(run);
      },
    });
    expect(code).toBe(2);
    expect(called).toBe(false);
    expect(stderr).toContain(MISSING_API_KEY_MESSAGE);
    expect(stderr).toContain("OPENROUTER_API_KEY");
  });

  it("prints review JSON and writes the comment without calling the network", async () => {
    const dir = mkdtempSync(join(tmpdir(), "review-cli-"));
    const diffPath = join(dir, "change.diff");
    const outPath = join(dir, "review.json");
    const commentPath = join(dir, "comment.md");
    writeFileSync(diffPath, "diff --git a/a.ts b/a.ts\n+const value = 1;\n");
    let stdout = "";
    const code = await runReviewCli({
      env: {
        OPENROUTER_API_KEY: "synthetic-openrouter-key-not-real",
        REVIEW_OUT: outPath,
        REVIEW_COMMENT_OUT: commentPath,
        REVIEW_PR_TITLE: "Test",
      },
      argv: ["--diff", diffPath],
      stdin: "",
      stdout: (chunk) => {
        stdout += chunk;
      },
      stderr: () => undefined,
      review: (input) => {
        expect(input.diff).toContain("+const value = 1;");
        expect(input.title).toBe("Test");
        return Promise.resolve(run);
      },
    });
    expect(code).toBe(0);
    expect(JSON.parse(stdout).verdict).toBe("pass");
    expect(JSON.parse(readFileSync(outPath, "utf8")).metrics.costUsd).toBe(0.00001);
    expect(readFileSync(commentPath, "utf8")).toContain("logic holds");
  });

  it("strips the key from an error message", () => {
    const secret = "synthetic-openrouter-key-not-real";
    expect(redactSecrets(`request failed for ${secret}`, [secret])).toBe("request failed for [redacted]");
  });
});
