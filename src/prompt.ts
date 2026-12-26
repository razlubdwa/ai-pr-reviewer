export const MAX_DIFF_CHARS = 40_000;

export interface PreparedDiff {
  text: string;
  truncated: boolean;
  originalChars: number;
}

export function prepareDiff(diff: string): PreparedDiff {
  const normalized = diff.replace(/\r\n/g, "\n").trim();
  if (normalized.length <= MAX_DIFF_CHARS) {
    return { text: normalized, truncated: false, originalChars: normalized.length };
  }
  const note = `\n\n[diff truncated to ${String(MAX_DIFF_CHARS)} characters]`;
  const budget = Math.max(0, MAX_DIFF_CHARS - note.length);
  return {
    text: `${normalized.slice(0, budget)}${note}`,
    truncated: true,
    originalChars: normalized.length,
  };
}

export function buildReviewPrompt(input: {
  diff: string;
  title?: string;
  body?: string;
}): { prompt: string; prepared: PreparedDiff } {
  const prepared = prepareDiff(input.diff);
  const title = input.title?.trim() || "(no title)";
  const body = input.body?.trim() || "(no description)";
  const prompt = [
    "Review this diff.",
    "",
    `PR title: ${title}`,
    "",
    "PR description:",
    body,
    "",
    prepared.truncated ? "The diff was truncated to the character limit." : "The diff is complete.",
    "",
    "```diff",
    prepared.text,
    "```",
  ].join("\n");
  return { prompt, prepared };
}
