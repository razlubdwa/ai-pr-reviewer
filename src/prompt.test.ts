import { describe, expect, it } from "vitest";
import { MAX_DIFF_CHARS, buildReviewPrompt, prepareDiff } from "./prompt.ts";

describe("prepareDiff", () => {
  it("keeps a short diff", () => {
    const prepared = prepareDiff("diff --git a/a.ts b/a.ts\n");
    expect(prepared.truncated).toBe(false);
    expect(prepared.text).toContain("diff --git");
  });

  it("truncates a diff above the limit", () => {
    const prepared = prepareDiff("x".repeat(MAX_DIFF_CHARS + 25));
    expect(prepared.truncated).toBe(true);
    expect(prepared.text.length).toBeLessThanOrEqual(MAX_DIFF_CHARS);
    expect(prepared.text.length).toBeLessThan(prepared.originalChars);
    expect(prepared.text).toContain("truncated");
  });
});

describe("buildReviewPrompt", () => {
  it("includes title, body, and diff", () => {
    const { prompt } = buildReviewPrompt({
      diff: "diff --git a/a.ts b/a.ts\n+const n = 1;\n",
      title: "Fix empty input",
      body: "Guard the empty string.",
    });
    expect(prompt).toContain("Fix empty input");
    expect(prompt).toContain("Guard the empty string.");
    expect(prompt).toContain("+const n = 1;");
  });
});
