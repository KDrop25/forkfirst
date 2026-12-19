# Contributing to ForkFirst

Thanks for helping. ForkFirst is MIT licensed and free to use.

## Set up

Requirements: Node 24, pnpm 11 (`corepack enable`), and Docker if you want the full stack.

```sh
pnpm install
cp .env.example .env        # fill in GITHUB_TOKEN for the live tests
pnpm typecheck
pnpm test
```

Live tests (`pnpm -F @forkfirst/worker test:integration`) need `GITHUB_TOKEN` and a disposable `DATABASE_URL`. They are skipped with a reason when either is missing.

## Make a change

1. Open an issue first for anything bigger than a typo or a one-line fix.
2. Create a branch, keep the diff small, and add or update tests for the behaviour you change.
3. Run `pnpm typecheck && pnpm test` before you push.
4. Open a pull request using the template. Describe what changed and how you tested it.

## Good places to start

- Label aliases in `packages/db/src/seed.ts`: add a spelling that real repos use.
- Difficulty weights in `apps/worker/config/difficulty-rules.json`. Each weight is a plain number, and `pnpm -F @forkfirst/worker test` checks the rules against the real-issue fixtures in `apps/worker/src/difficulty/fixtures/issues.json`.
- Scoring rules in `apps/worker/src/score.ts` and repo quality in `apps/worker/src/quality/score.ts`, with tests next to them.
- Framework hints in `packages/github/src/repo.ts`.

## Rules for contributions

- Never commit secrets, tokens, personal data or real email addresses. Use `.env.example` for new variables.
- No paid AI or external AI API calls in the pipeline.
- Do not add an alert or notification channel beyond the three the product defines.
- Keep the worker read-only with respect to GitHub: it never comments, labels or writes to repos.

By contributing you agree that your work is released under the MIT licence.
