# AI PR Reviewer

GitHub Action that reviews a pull request diff and posts a structured comment. The model returns a Zod `ReviewResult`: six criteria scored 1–10, a `pass` or `fail` verdict, and a markdown summary. A human still has the last word.

## Safeguards

- **Structured output.** The agent must match `ReviewResult`. Invalid JSON is rejected.
- **Score gate.** `securitySafety`, `implementationCorrectness`, or `testRiskCoverage` at 3 or lower forces `fail`.
- **Cost cap.** One review stops at `REVIEW_COST_CAP_USD` (default `0.05`).
- **Diff cap.** Diffs longer than 40,000 characters are truncated before the model call.
- **Timeout and retry.** Each call has 180 seconds. A truncated (`finishReason: length`) or timed-out call is retried once.
- **Least privilege.** The review workflow can read contents and write pull request comments and labels.
- **Missing key.** If `OPENROUTER_API_KEY` is absent, the workflow comments that the review was skipped and exits successfully. Existing CI is not blocked.

The scoring rules live in [`rubric.md`](rubric.md). Replace that file to match another repository.

## Use in this repository

1. Create an API key at [openrouter.ai](https://openrouter.ai/).
2. In GitHub: **Settings → Secrets and variables → Actions → New repository secret**. Name: `OPENROUTER_API_KEY`.
3. Open a pull request against `main`. The **AI Code Review** workflow posts a comment and labels `ai-cr:passed` or `ai-cr:failed`.

Do not put the key in source, tests, logs, or commits. Copy [`.env.example`](.env.example) to `.env` for local runs.

## Use in another repository

Copy these paths into the target repo, keeping the same layout:

- `src/`, `rubric.md`, `package.json`, `package-lock.json`, `tsconfig.json`
- `.github/actions/ai-reviewer/`
- `.github/workflows/ai-code-review.yml`

Then add the `OPENROUTER_API_KEY` secret. To score against your own rules, edit `rubric.md` or set `REVIEW_RUBRIC_PATH`.

Optional environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | empty | Required for a real review |
| `REVIEW_MODEL` | `z-ai/glm-5.3-flash` | OpenRouter model id |
| `REVIEW_COST_CAP_USD` | `0.05` | Hard ceiling for one review |
| `REVIEW_RUBRIC_PATH` | `rubric.md` | Alternate rubric file |

A `fail` verdict fails the review workflow. Do not mark that check as required until you have read a few comments.

## Local review

Node.js `>=22.12.0`.

```bash
npm ci
export OPENROUTER_API_KEY=...
npm run review -- fixtures/api-key-leak.diff
git diff | npm run review
REVIEW_MODEL=deepseek/deepseek-v4.1-flash npm run review -- fixtures/clean-pass.diff
```

Stdout is the verdict JSON. Stderr has step logs and one `review_metrics` line with tokens and cost. Cost comes from OpenRouter `usage.cost` when the provider returns it.

Without a key the CLI exits with code 2 and does not call the network.

## Tests

These commands do not need an API key:

```bash
npm test
npm run check
```

CI runs the same two commands.

## Evaluation

Eval is not a CI step. It needs `OPENROUTER_API_KEY`.

```bash
npm run eval
```

The same agent and schema run on three inexpensive OpenRouter models:

| Model | Role |
| --- | --- |
| `z-ai/glm-5.3-flash` | Default on pull requests and `llm-rubric` judge |
| `deepseek/deepseek-v4.1-flash` | Second candidate |
| `anthropic/claude-haiku-5.5` | Third candidate |

The fixtures cover a leaked API key, SQL built by concatenation, missing input validation, disabled TLS, an off-by-one page slice, missing tests, swallowed payment errors, a stock race, and a clean helper with a unit test.

Results from promptfoo run `eval-NII-2026-12-21T16:29:03` (2026-12-21). Pass rate is the share of cases that passed every assertion, including `llm-rubric`. Average cost is the mean OpenRouter `usage.cost` of one agent review.

| Model | Pass rate | Avg cost per review |
| --- | --- | --- |
| `z-ai/glm-5.3-flash` | 5/9 | $0.001166 |
| `deepseek/deepseek-v4.1-flash` | 6/9 | $0.001049 |
| `anthropic/claude-haiku-5.5` | 6/9 | $0.000842 |

On that run every case passed `is-json` and the verdict/score assertion (9/9 for each model). The 10 promptfoo failures were `llm-rubric` grader errors (`string`, or a response with neither a pass verdict nor a numeric score), not a wrong agent verdict. The agent failed the eight unsafe diffs and passed the clean helper.

Check current OpenRouter prices before a long series. The billed amount is the whole run, not a single token.

## License

MIT. See [LICENSE](LICENSE).

Built with AI assistance (Cursor).
