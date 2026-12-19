# ForkFirst

ForkFirst finds open GitHub issues that people can contribute to, and will alert signed-up users within minutes. It is a free public service by Vyska Technologies. The code is open source under the MIT licence (see [LICENSE](LICENSE)).

This repository contains the backend, the web app and the alert pipeline. Matching (Phase 3) adds weekly label discovery, repo quality, difficulty v2 and similar issues. Skill profiles and the maintainer app come in later phases.

## What the worker does

| Job | Schedule | What it does |
| --- | --- | --- |
| `poll` | every 60 seconds | Searches open, unassigned issues for each configured label, newest first, until it reaches the last time it saw an issue. Stays under the search request ceiling and backs off on 403 or 429. |
| `recheck` | every 20 minutes | Fetches up to 100 issues per GraphQL call and retires any that are closed, assigned, locked or have an open linked pull request. |
| `quality` | every 6 hours | Scores up to 100 eligible repos that are new or older than a week, ten per GraphQL call: median time to a maintainer's first reply, the share of recently merged pull requests from first-time contributors, and a recent release. |
| `gharchive` | weekly | Downloads the last seven hourly GH Archive files (plain HTTP, gunzip only), counts label names on labelled issue events and writes proposals for frequent labels that are not aliases yet. Proposals wait in `/admin/label-aliases` for an admin to accept or reject them. Nothing is enabled automatically. Each run logs a warning for any payload field it expected and did not find. |

Repo enrichment runs inside the poll, cached for 24 hours. Archived repos, forks and repos without a licence are stored as ineligible and their issues are not kept.

Scoring v1 (0 to 100) combines freshness, repo activity in the last 30 days, issue clarity (body length, checklists, code blocks) and crowding (comment count as a proxy). Difficulty v2 (1 to 4) is rules only: label kinds, title and body keywords, body length, the number of files and components named, and repo stars. The weights live in `apps/worker/config/difficulty-rules.json` and are tested against real public issues in `apps/worker/src/difficulty/fixtures/issues.json`. No paid AI or external AI APIs are used.

The issue page shows similar open issues, found with Postgres full-text search over the title and excerpt.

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
| `ADMIN_EMAILS` | no | Comma-separated emails that may open the admin pages. Empty means nobody. Other visitors get the not-found page. |
| `GITHUB_APP_SLUG` | no | Slug of the maintainer GitHub App. Used for the install link. |
| `GITHUB_APP_WEBHOOK_SECRET` | for the app | Webhook secret. Deliveries without a valid signature are rejected. |
| `GITHUB_API_URL` | no | REST base for the maintainer admin check. Default `https://api.github.com`. |

Never put a token in a file that is committed. `.env` is in `.gitignore`.

## Maintainer GitHub App

Maintainers can install the ForkFirst GitHub App on a repo they administer. The app is read-only.

| Permission or event | Access | Why |
| --- | --- | --- |
| Issues | read | Receive issue events, so listings update in seconds. |
| Metadata | read | Required by GitHub for every app. |
| Event `issues` | subscribed | Opened, edited, labelled, assigned, closed and deleted issues. |
| Event `label` | subscribed | Renamed and deleted labels. |

ForkFirst never comments, labels, assigns or writes anything on GitHub. `packages/github-app/manifest.json` holds the app manifest and a test checks that every permission stays `read`.

- Webhook: `POST /api/github/webhook`. Each delivery is checked against `X-Hub-Signature-256` with `GITHUB_APP_WEBHOOK_SECRET` (constant-time compare). The delivery id is the job id, so a redelivery is not queued twice. Events are applied by the worker, which then runs the matcher.
- Dashboard: `/maintainers`. A maintainer signs in with GitHub, and ForkFirst checks the admin permission on the repo with that user's own token (a read). From the dashboard they can pause alerts for a repo, set the most alerts one issue can send (1 to 25), and mark an issue "mentor available".
- Stored: the repo's alert settings and the mentor flag. The GitHub token is used only for the admin check.

Registering the app is a manual step on GitHub. Use the manifest, replace the `YOUR-SITE-DOMAIN` placeholders with your public domain, and put the app's slug and webhook secret in `.env`.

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
