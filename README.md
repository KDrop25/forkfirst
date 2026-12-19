# ForkFirst

ForkFirst finds open GitHub issues that people can contribute to, and will alert signed-up users within minutes. It is a free public service by Vyska Technologies. The code is open source under the MIT licence (see [LICENSE](LICENSE)).

This repository currently contains the backend (Phase 1): the database schema, the GitHub poller, the label normaliser, repo enrichment, the re-check job and scoring v1. The web app, alerts and skill profiles come in later phases.

## What the worker does

| Job | Schedule | What it does |
| --- | --- | --- |
| `poll` | every 60 seconds | Searches open, unassigned issues for each configured label, newest first, until it reaches the last time it saw an issue. Stays under the search request ceiling and backs off on 403 or 429. |
| `recheck` | every 20 minutes | Fetches up to 100 issues per GraphQL call and retires any that are closed, assigned, locked or have an open linked pull request. |

Repo enrichment runs inside the poll, cached for 24 hours. Archived repos, forks and repos without a licence are stored as ineligible and their issues are not kept.

Scoring v1 (0 to 100) combines freshness, repo activity in the last 30 days, issue clarity (body length, checklists, code blocks) and crowding (comment count as a proxy). Difficulty v1 (1 to 4) comes from labels and simple keyword rules. No paid AI or external AI APIs are used.

The worker never comments on, labels or writes to GitHub. It reads public data with a token you provide.

## Stack

- TypeScript monorepo: pnpm 11 workspaces, Node 24
- `apps/worker`: BullMQ jobs on Valkey
- `packages/db`: Drizzle ORM on Postgres 16, SQL migrations in `packages/db/migrations`
- `packages/github`: Octokit with the throttling and retry plugins
- Docker Compose with linux/arm64 images (target: Oracle Ampere A1)

## Quick start

Local development:

```sh
corepack enable
pnpm install
cp .env.example .env          # then edit it
pnpm typecheck
pnpm test
```

Full stack with Docker (arm64):

```sh
cp .env.example .env          # set POSTGRES_PASSWORD and GITHUB_TOKEN
docker compose up -d --build
docker compose logs -f worker
```

Compose starts Postgres 16, Valkey 8 and the worker. The worker runs migrations and seeds label aliases on start.

## Environment variables

Every variable is listed in [.env.example](.env.example).

| Variable | Required | Purpose |
| --- | --- | --- |
| `PUBLIC_DOMAIN` | no (Phase 2) | Domain the web app runs on. Read from env, never hard-coded. |
| `POSTGRES_USER` | compose only | Postgres user. Default `forkfirst`. |
| `POSTGRES_PASSWORD` | compose only | Postgres password. Compose refuses to start without it. |
| `POSTGRES_DB` | compose only | Postgres database name. Default `forkfirst`. |
| `DATABASE_URL` | yes, when running the worker outside Docker | Postgres connection string. Compose builds this for the worker. |
| `VALKEY_URL` | yes | Valkey (Redis protocol) URL for BullMQ. Compose sets it to the `valkey` service. |
| `GITHUB_TOKEN` | yes for polling | Read-only GitHub token. Use one token per process. Never rotate or pool tokens. |
| `POLL_LABELS` | no | Comma-separated labels to search. Defaults to the nine labels in `apps/worker/src/config.ts`. |
| `SEARCH_REQUESTS_PER_MINUTE` | no | Search request ceiling, 1 to 25. Default 24. |
| `LOG_LEVEL` | no | `debug`, `info`, `warn` or `error`. Default `info`. |

Never put a token in a file that is committed. `.env` is in `.gitignore`.

## Tests

```sh
pnpm test                                   # unit tests, no network
pnpm -F @forkfirst/worker test:integration  # live poll; needs GITHUB_TOKEN and DATABASE_URL
```

The integration test writes to the database it is given (it truncates the poll tables first), so point it at a disposable database. Without `GITHUB_TOKEN` it is skipped and says why.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Good first contributions are label aliases in `packages/db/src/seed.ts` and rules with tests in `apps/worker/src`. Report security issues as described in [SECURITY.md](SECURITY.md).

## Licence

MIT. See [LICENSE](LICENSE).
