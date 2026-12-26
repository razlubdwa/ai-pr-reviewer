#!/usr/bin/env bash
set -euo pipefail

comment="${REVIEW_COMMENT_OUT:?missing REVIEW_COMMENT_OUT}"
{
  echo "comment-path=${comment}"
} >> "$GITHUB_OUTPUT"

reviewer_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"

write_skip() {
  local reason="$1"
  REASON="$reason" COMMENT_PATH="$comment" node --input-type=module <<'EOF'
import { writeFileSync } from "node:fs";
const reason = process.env.REASON ?? "";
const path = process.env.COMMENT_PATH;
if (!path) {
  process.stderr.write("Missing comment path\n");
  process.exit(1);
}
const body = [
  "<!-- ai-cr-review -->",
  "## AI review — skipped",
  "",
  reason.trim(),
  "",
  "The check succeeds and does not block existing CI (`npm test`, `npm run check`).",
  "",
].join("\n");
writeFileSync(path, body);
EOF
  echo "skipped=true" >> "$GITHUB_OUTPUT"
  echo "verdict=" >> "$GITHUB_OUTPUT"
}

if [ -z "${OPENROUTER_API_KEY:-}" ]; then
  echo "Missing secret OPENROUTER_API_KEY. AI review skipped and does not block CI. Add the key in Settings → Secrets and variables → Actions. See README.md."
  write_skip "Missing secret \`OPENROUTER_API_KEY\` in Settings → Secrets and variables → Actions. After the key is added, the next pull request event or the \`ai-cr:review\` label will run the review. See \`README.md\`."
  exit 0
fi

if [ ! -s "${REVIEW_DIFF_PATH:-}" ]; then
  echo "Empty diff. AI review skipped; the model was not called."
  write_skip "The diff against the base branch is empty (or only excluded files remained, for example a lockfile). The model was not called."
  exit 0
fi

if [ -z "${REVIEW_RUBRIC_PATH:-}" ]; then
  unset REVIEW_RUBRIC_PATH
fi

(
  cd "$reviewer_root"
  npx tsx src/cli.ts
)

verdict="$(REVIEW_OUT="$REVIEW_OUT" node --input-type=module <<'EOF'
import { readFileSync } from "node:fs";
const path = process.env.REVIEW_OUT;
if (!path) {
  process.stderr.write("Missing REVIEW_OUT\n");
  process.exit(1);
}
const data = JSON.parse(readFileSync(path, "utf8"));
const verdict = data.review?.verdict;
if (verdict !== "pass" && verdict !== "fail") {
  process.stderr.write("Agent result is missing a pass or fail verdict\n");
  process.exit(1);
}
process.stdout.write(verdict);
EOF
)"

echo "skipped=false" >> "$GITHUB_OUTPUT"
echo "verdict=${verdict}" >> "$GITHUB_OUTPUT"
