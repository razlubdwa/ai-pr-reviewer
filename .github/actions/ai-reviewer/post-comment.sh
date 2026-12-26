#!/usr/bin/env bash
set -euo pipefail

if [ -z "${COMMENT:-}" ] || [ ! -f "${COMMENT}" ]; then
  echo "Missing review comment file."
  exit 1
fi

repo="${GITHUB_REPOSITORY:?}"
pr="${PR:?}"
existing="$(gh api --paginate "repos/${repo}/issues/${pr}/comments" --jq '.[] | select(.body | contains("<!-- ai-cr-review -->")) | .id' | tail -n 1 || true)"

if [ -n "${existing}" ]; then
  COMMENT="$COMMENT" node --input-type=module -e 'import { readFileSync } from "node:fs"; const path = process.env.COMMENT; if (!path) process.exit(1); process.stdout.write(JSON.stringify({ body: readFileSync(path, "utf8") }));' \
    | gh api --method PATCH "repos/${repo}/issues/comments/${existing}" --input -
else
  gh pr comment "${pr}" --body-file "${COMMENT}"
fi

if [ "${SKIPPED:-}" = "true" ]; then
  echo "Review skipped. Verdict labels were not changed."
  exit 0
fi

gh label create "ai-cr:passed" --color 0E8A16 --description "AI review: pass" --force
gh label create "ai-cr:failed" --color B60205 --description "AI review: fail" --force
gh label create "ai-cr:review" --color 5319E7 --description "Re-run AI review" --force
gh pr edit "${pr}" --remove-label "ai-cr:passed" --remove-label "ai-cr:failed" --remove-label "ai-cr:review" || true

if [ "${VERDICT:-}" = "pass" ]; then
  gh pr edit "${pr}" --add-label "ai-cr:passed"
elif [ "${VERDICT:-}" = "fail" ]; then
  gh pr edit "${pr}" --add-label "ai-cr:failed"
else
  echo "Unknown verdict: ${VERDICT:-}"
  exit 1
fi
