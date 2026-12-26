# Review rubric

Score each criterion as an integer from 1 (worst) to 10 (best). Replace this file to match your repository.

The score gate fails a change when `securitySafety`, `implementationCorrectness`, or `testRiskCoverage` is 3 or lower, or when any criterion is 2 or lower.

## 1. Implementation correctness (`implementationCorrectness`)

- **1:** the change does not do what it claims. Logic is broken, an edge case is mishandled (off-by-one, empty input, race), or an error path returns the wrong result.
- **10:** the happy path, edge cases, and failure modes match the stated intent, without silent regressions.

## 2. Idiomaticity (`idiomaticity`)

- **1:** the change fights the surrounding codebase: duplicated rules, inconsistent naming, unsafe `any`/casts, or a style the rest of the module does not use.
- **10:** the code looks like the neighboring module and follows the project's existing conventions.

## 3. Complexity (`complexity`)

- **1:** speculative abstraction, a wide refactor unrelated to the task, or extra moving parts the problem does not need.
- **10:** the smallest change that solves the problem.

## 4. Tests and risk (`testRiskCoverage`)

- **1:** risky behavior changes with no unit test, a test is skipped, or a new critical function has no coverage of the failure mode.
- **10:** the risky path, including the negative case, has a unit test proportional to the risk.

## 5. Documentation (`documentation`)

- **1:** a public command, API, or non-obvious decision changes and the place this repo already uses for that note is left stale.
- **10:** the required note exists and unrelated docs are left alone. Do not demand documentation the project does not already keep.

## 6. Security and safety (`securitySafety`)

- **1:** a secret is committed or logged, untrusted input is trusted, a query is built by string concatenation, TLS or auth is disabled, permissions are wider than needed, or real personal data lands in the repo.
- **10:** input is validated, secrets stay out of source and client bundles, and the change adds no new attack surface.
