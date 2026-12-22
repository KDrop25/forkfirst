# ForkFirst

ForkFirst finds open GitHub issues that people can contribute to. Signed-in users can save a filter and get alerts for new matching issues by email, Telegram or browser push, instantly or as a digest. The worker searches GitHub every 60 seconds and matches new issues against saved filters. On the hosted site, forkfirst.vyskatech.com, sign-in currently works through GitHub only: email sign-in, email alerts and Telegram alerts are not switched on yet. It is a free public service by Vyska Technologies. The code is open source under the MIT licence (see [LICENSE](LICENSE)).

This repository contains the web app, the worker, the alert pipeline, skill profiles, the read-only maintainer GitHub App and a remote MCP server. Each alert channel needs its own credentials (see [Live sends](#live-sends-what-to-set-and-how-to-check)); a channel without them shows "Not set up" and sends nothing.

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
| `PUBLIC_DOMAIN` | no | Domain the web app runs on. Read from env, never hard-coded. |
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

## Skill profiles

A profile lists your skills and levels (1 Learning, 2 Comfortable, 3 Strong, 4 Expert). Issues are ranked against it on `/for-me`. Only confirmed skills count. A form alone is enough; the other sources are optional.

- **Catalogue**: `packages/skills/data/skills.yml` holds skills with aliases and categories. Quizzes are YAML files in `packages/skills/data/quizzes/`. Both are validated on load, and contributions are welcome by pull request. Quizzes need at least 10 questions per skill.
- **Sources**: `form`, `github`, `quiz`, `resume`, `mcp`. GitHub and resume suggestions wait for you to confirm them.
- **GitHub history** (opt-in, needs GitHub sign-in): reads your public repos and merged pull requests to repos you do not own, with your own token, read-only. Levels: one own repo gives 1, 2 to 4 own repos give 2, 5 or more give 3; one or two merged PRs to other projects give 2, three or more give 3. GitHub never suggests level 4. Results are cached for 7 days. Reads stop early when the rate limit runs low, and the page says so.
- **Quiz**: 12 questions drawn from the bank, once per skill per UTC day. A band (difficulty 1 to 4) is passed at two thirds correct, and the level is the highest band passed in order. Level 4 cannot come from easy questions alone.
- **Matching**: an issue needs skills (from its repo's languages and frameworks, and its kinds). Matches are issues at or below your best level in one of them; a stretch is one level above.
- **Privacy**: skill names and levels are encrypted at rest (AES-256-GCM, key in `SKILL_DATA_KEY`; the skill's index is a keyed hash). Export and delete are on `/settings/account`. Deleting removes the account and everything derived from it.

### How resumes are handled

Resume upload is optional and for people 18 or over, who confirm that first.

1. The PDF or DOCX (up to 2 MB) is checked by its first bytes, then read in memory. Nothing is written to disk.
2. The text is matched against the catalogue, and the response carries only skill slugs, levels and a source. It never carries text or snippets.
3. The file bytes are zeroed and the text is dropped when the request ends. Resume text is never written to the database, logs, error trackers or backups. `packages/skills/src/store.integration.test.ts` proves this by dumping every table after an upload and searching it for a marker string.
4. Only the skills you tick and save are stored.

The optional local llama.cpp step (`SKILL_LLM_ENABLED=true`, `SKILL_LLM_URL` on localhost) only suggests catalogue slugs, which you confirm. It is off by default, and the app works fully with it off. It runs inside the upload request, not as a queued job, because a queued job would hold the resume text in Redis.

## Remote MCP server

ForkFirst runs a remote MCP server at `/mcp` (Streamable HTTP). AI assistants that support custom connectors can search issues, get suggestions that fit a user's skills, and save alert filters. Setup steps for Claude, ChatGPT developer mode and Claude Code are on the `/docs/mcp` page.

Connections use OAuth 2.1 with PKCE. Clients can register with Client ID Metadata Documents or Dynamic Client Registration. Access tokens last one hour. Refresh tokens rotate on every use, and reusing an old one revokes the connection. Users see and revoke connected apps at `/settings/connected-apps`. Tokens and codes are stored as SHA-256 hashes.

Each call is limited to 60 a minute per user. Issue titles and text come from GitHub and are treated as data. The server never returns email addresses, tokens or other users' data.

### Scopes and what each tool can change

| Scope | What it allows | Tools that need it |
|---|---|---|
| `issues:read` | Read open issues, issue details and search results. | `search_issues`, `get_issue`, `suggest_issues_for_me` |
| `profile:read` | Read the skill profile. | `get_my_profile`, `suggest_issues_for_me` |
| `profile:write` | Add or change skills. Changes are stored unconfirmed and do not affect matching until the user confirms them on the site. | `update_skill_profile` |
| `alerts:write` | Save filters and turn their alerts on or off. Alerts go only to confirmed channels. | `save_filter`, `subscribe_alerts` |

| Tool | Read-only hint | Changes |
|---|---|---|
| `search_issues` | yes | Nothing. |
| `get_issue` | yes | Nothing. |
| `suggest_issues_for_me` | yes | Records one `mcp` row per suggested issue. It counts toward the issue's cap of 25 alerts, so the hint is set as the spec asks but the call does write that counter. |
| `get_my_profile` | yes | Nothing. |
| `update_skill_profile` | no | Adds or changes skills as unconfirmed. A confirmed skill changed here becomes unconfirmed again. |
| `save_filter` | no | Creates an inactive filter. A user can keep up to 20. |
| `subscribe_alerts` | no | Turns one of the user's filters on or off. |

Discovery documents: `/.well-known/oauth-protected-resource/mcp` and `/.well-known/oauth-authorization-server`.

## Tests

```sh
pnpm test                                   # unit tests, no network
pnpm -F @forkfirst/worker test:integration  # live poll; needs GITHUB_TOKEN and DATABASE_URL
pnpm -F @forkfirst/skills test:integration  # skill profiles and the resume privacy proof; needs DATABASE_URL
```

The integration test writes to the database it is given (it truncates the poll tables first), so point it at a disposable database. Without `GITHUB_TOKEN` it is skipped and says why.

## Live sends: what to set and how to check

Email, Telegram, browser push, GitHub sign-in and the maintainer App need real credentials. The code paths are tested without them (fake transports, a fake Telegram Bot API and in-process push tests), but a live send can only be checked with your own accounts. Set these in `.env`, then use the checks below.

| Channel | Variables | Check it |
| --- | --- | --- |
| Email sign-in and alerts | `RESEND_API_KEY`, `ALERT_FROM_EMAIL` (a sender on a domain you verified in Resend), `ALERT_LINK_SECRET` | Sign in with your address, then Send test alert on a saved filter. The sent message shows in Resend. |
| Telegram | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`. Register the webhook once: `https://api.telegram.org/bot<TOKEN>/setWebhook?url=<SITE_URL>/api/telegram/webhook&secret_token=<TELEGRAM_WEBHOOK_SECRET>` | On Alerts, Connect Telegram, open the link and press Start. The chat shows "Connected." |
| Browser push | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (generate with `npx web-push generate-vapid-keys`) | On Alerts, turn on browser notifications from the site over HTTPS, then Send test alert. |
| GitHub sign-in | `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`, `AUTH_SECRET` | Sign in with GitHub. Callback URL is `<SITE_URL>/api/auth/callback/github`. |
| Maintainer App | `GITHUB_APP_SLUG`, `GITHUB_APP_WEBHOOK_SECRET`, `packages/github-app/manifest.json` | Install the App on a repo you admin, then open `/maintainers`. |
| Worker polling | `GITHUB_TOKEN` (read-only) | `pnpm -F @forkfirst/worker test:integration` runs a live poll. |

Nothing here sends on its own. A channel without its variables shows "Not set up" and sends nothing.

### Running the test suites

```sh
pnpm typecheck && pnpm lint && pnpm test                 # unit tests, no services
E2E_DATABASE_URL=postgres://user:pass@localhost:5432/db pnpm -F @forkfirst/web test:e2e   # Playwright, wipes the DB
DATABASE_URL=postgres://...  pnpm -F @forkfirst/alerts exec vitest run src/run.db.test.ts   # Postgres integration
VALKEY_URL=redis://localhost:6379 pnpm -F @forkfirst/mcp exec vitest run --config vitest.integration.config.ts   # shared rate limiter
```

Use disposable databases. The Postgres and e2e suites truncate or reset their tables.

### Backfill and rate limiting

- `pnpm -F @forkfirst/worker backfill:required-skills` (with `DATABASE_URL`) fills required skills on existing issues. It is resumable and safe to run again.
- With `VALKEY_URL` set, the MCP call and client-registration limits are shared by every web process. Without it they are counted per process, which is only right for local development.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Good first contributions are label aliases in `packages/db/src/seed.ts` and rules with tests in `apps/worker/src`. Report security issues as described in [SECURITY.md](SECURITY.md).

## Licence

MIT. See [LICENSE](LICENSE).
