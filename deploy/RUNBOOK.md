# Web deploy runbook

Target: the ForkFirst web app at `forkfirst.vyskatech.com`, on the Oracle Ampere host, behind Caddy and Cloudflare.
Steps marked **[KARAN]** need Karan's credentials, a DNS or account change, or his approval. Nothing here is run by
the repo itself.

## 0. What is in the repo

| File | Role |
| --- | --- |
| `apps/web/Dockerfile` | Web image (Next.js standalone, non-root, healthcheck on `/api/health`). |
| `docker-compose.yml` | Local stack plus the opt-in `web` service (profile `web`). |
| `deploy/Caddyfile.snippet` | Reverse proxy, TLS, security headers, zstd/gzip. |
| `packages/db/migrations/` | SQL migrations 0000 to 0006. |

## 1. Prerequisites

1. **[KARAN]** Host access to the Oracle VM (SSH key) and to the Cloudflare account for `vyskatech.com`.
2. **[KARAN]** Postgres 16 reachable from the host (local container or managed). Create the role and database; do not reuse a dev password.
3. Docker Engine with the Compose plugin and buildx on the host; Caddy 2.7 or newer (needed for `encode zstd`).
4. Create a host `.env` (mode 600, owner root or the deploy user, never committed) from `.env.example`. Fill it using section 3.

## 2. Ordered deploy steps

1. **Back up first.** Run the backup in section 6 once manually, and confirm the dump is copied to Cortex.
2. **Pull the code** at the tag you are deploying: `git -C /opt/forkfirst fetch --tags && git -C /opt/forkfirst checkout <tag>`.
3. **Build the image** (no push; the image lives on the host):
   `docker build -f apps/web/Dockerfile -t forkfirst-web:<tag> .`
   Keep the previous tag, which is the rollback target.
4. **Apply migrations** (section 4). They must succeed before the new web container starts.
5. **Start the web container:**
   `docker compose --profile web up -d web`
   Compose refuses to start if `DATABASE_URL` or `VALKEY_URL` is unset.
6. **Confirm the container is healthy:** `docker compose ps web` shows `healthy` within about 30 seconds.
7. **Install the Caddy snippet.** Copy `deploy/Caddyfile.snippet` to `/etc/caddy/forkfirst.snippet`, add `import /etc/caddy/forkfirst.snippet` to the main Caddyfile, and set `FORKFIRST_DOMAIN=forkfirst.vyskatech.com` in the Caddy service environment. Then run `caddy validate` and `systemctl reload caddy`.
8. **[KARAN]** Create the DNS record (section 5) and wait for it to resolve.
9. **Run the verification checklist** (section 7).
10. **Restart the worker** so it picks up any new env values: `docker compose up -d worker`. It also runs migrations on start, which is a no-op once step 4 has run.

## 3. Required environment

Set these in the host `.env`. The web container reads the same file, so the worker and web share one source. Values are never written to the repository.

| Variable | Source |
| --- | --- |
| `DATABASE_URL` | **[KARAN]** Postgres role created in section 1. Format `postgres://user:pass@host:5432/db`. Must be reachable from inside the container: a Postgres on the host is `host.docker.internal` or the compose network name, not `localhost`. |
| `VALKEY_URL` | Must be reachable from inside the container: `redis://valkey:6379` on the compose network. Not `localhost`. |
| `SITE_URL` | Set to `https://forkfirst.vyskatech.com`. |
| `PUBLIC_DOMAIN` | Set to `forkfirst.vyskatech.com`. |
| `AUTH_SECRET` | Generated on the host: `openssl rand -base64 32`. |
| `ALERT_LINK_SECRET` | Generated on the host: `openssl rand -base64 32` (at least 16 characters). |
| `SKILL_DATA_KEY` | Generated on the host: `openssl rand -base64 32`. Losing or changing it makes stored skills unreadable. Back it up with the database, in a separate place. |
| `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` | **[KARAN]** A GitHub OAuth App (not the maintainer App). Callback URL: `https://forkfirst.vyskatech.com/api/auth/callback/github`. Leave empty to hide GitHub sign-in. |
| `GITHUB_APP_SLUG`, `GITHUB_APP_WEBHOOK_SECRET` | **[KARAN]** The maintainer GitHub App, registered under his account or org. Webhook URL: `https://forkfirst.vyskatech.com/api/github/webhook`. The secret is chosen at registration. Permissions per README (read only). |
| `GITHUB_TOKEN` | **[KARAN]** Read-only token for the worker poller. One token per process. |
| `RESEND_API_KEY`, `ALERT_FROM_EMAIL` | **[KARAN]** Resend dashboard. The sender domain must be verified in Resend (DNS TXT and MX records). Both are needed for email. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` | **[KARAN]** BotFather. Username is without `@`. |
| `TELEGRAM_WEBHOOK_SECRET` | Generated on the host (random string, 1 to 256 characters of `A-Za-z0-9_-`). Sent to Telegram in `setWebhook`. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Generated once, locally: `npx web-push generate-vapid-keys`. Keep the private key only in `.env`. |
| `VAPID_SUBJECT` | **[KARAN]** A contact URI he controls, for example `mailto:...`. Not localhost. |
| `ADMIN_EMAILS` | **[KARAN]** Comma-separated emails allowed on `/admin`. Empty means nobody. |
| `GITHUB_API_URL` | Optional. Leave empty for `https://api.github.com`. |
| `SEARCH_REQUESTS_PER_MINUTE`, `LOG_LEVEL`, `POLL_LABELS` | Optional worker settings. Defaults are fine. |
| `WEB_PORT` | Optional. Host loopback port for the web container. Default 3000. |

Telegram webhook, once the app is up (**[KARAN]** approval, it contacts Telegram):
`curl -s "https://api.telegram.org/bot<TOKEN>/setWebhook" -d url=https://forkfirst.vyskatech.com/api/telegram/webhook -d secret_token=<TELEGRAM_WEBHOOK_SECRET>`

## 4. Migrations

Migrations are the SQL files in `packages/db/migrations/`, applied in this order. Each runs once and is recorded by Drizzle:

1. `0000_init.sql`
2. `0001_phase2_accounts_alerts.sql`
3. `0002_phase3_matching.sql`
4. `0003_phase4_github_app.sql`
5. `0004_phase5_skill_profiles.sql`
6. `0005_phase6_mcp_oauth.sql`
7. `0006_user_languages_prompted.sql`

Apply them with the worker image, which ships `packages/db/migrations` (the web image does not). Build it from the same tag first (`docker build -f apps/worker/Dockerfile -t forkfirst-worker:<tag> .`), then:

```sh
docker run --rm --env-file /opt/forkfirst/.env -e DATABASE_URL forkfirst-worker:<tag> \
  node -e "import('@forkfirst/db').then(async (m) => { const { db, pool } = m.createDb(process.env.DATABASE_URL); await m.runMigrations(db); await pool.end(); })"
```

Alternatively, the worker runs `runMigrations` on every start, so starting the worker also applies them. Use the explicit command above first. The web app never runs migrations. Run the migration step before the web container starts so the new code never meets an old schema.

**[KARAN]** Migrations are forward-only. Take a backup (section 6) immediately before this step.

## 5. DNS (Cloudflare)

**[KARAN]** In the `vyskatech.com` zone add:

| Type | Name | Content | Proxy |
| --- | --- | --- | --- |
| A | `forkfirst` | the Oracle VM public IPv4 | Proxied (orange cloud) |
| AAAA | `forkfirst` | the VM IPv6 address, if it has one | Proxied |

Set SSL/TLS mode to **Full (strict)**. Caddy's automatic certificate needs port 80 or 443 reachable from Cloudflare; ports are open on the VM and in its firewall. If that is not possible, use a Cloudflare Origin Certificate and point Caddy at it instead. The record must not be proxied before Caddy has its certificate, or the first certificate request can fail; create it unproxied, wait for the certificate, then enable the proxy.

## 6. Backup

Nightly `pg_dump`, copied to Cortex. Run on the database host (or the host with the Postgres container). Write the dump, then copy it off the machine.

Script outline at `/usr/local/sbin/forkfirst-backup.sh` (mode 700):

```sh
#!/bin/sh
set -eu
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
OUT=/var/backups/forkfirst/forkfirst-$STAMP.dump
docker exec forkfirst-postgres pg_dump -U forkfirst -d forkfirst -Fc > "$OUT"
# **[KARAN]** Cortex destination and credentials (SSH key for a dedicated backup user on Cortex).
rsync -a --chmod=F600 "$OUT" "$CORTEX_BACKUP_DEST"
find /var/backups/forkfirst -name '*.dump' -mtime +14 -delete
```

Cron (UTC, 03:15): `15 3 * * * /usr/local/sbin/forkfirst-backup.sh >> /var/log/forkfirst-backup.log 2>&1`

- **[KARAN]** Provide `CORTEX_BACKUP_DEST` and the SSH key for the backup user. Do not place the key in the repo.
- Also back up the `.env` file (it holds `SKILL_DATA_KEY`) to a separate encrypted location. Without `SKILL_DATA_KEY`, the database dump does not restore stored skills.
- **[KARAN]** Test a restore once into a disposable database: `pg_restore -d <scratch db> <dump>`.

## 7. Rollback

1. Stop the new web container: `docker compose --profile web stop web`.
2. Re-tag and start the previous image: `docker tag forkfirst-web:<previous> forkfirst-web:current && docker compose --profile web up -d web`.
3. If the new release included a migration that the old code cannot read, restore the pre-deploy dump (section 6) into the database **only after** stopping the worker. **[KARAN]** This discards any data written since the dump, so decide before doing it.
4. Caddy needs no change unless the snippet itself changed; keep the old snippet file to restore it.

## 8. Post-deploy verification

Run from any machine outside the VM.

- [ ] `curl -sI https://forkfirst.vyskatech.com/` returns `200` and the security headers (HSTS, nosniff, Referrer-Policy).
- [ ] `curl -s https://forkfirst.vyskatech.com/api/health` returns `200` and `{"status":"ok"}`.
- [ ] `curl -s -o /dev/null -w '%{http_code}' https://forkfirst.vyskatech.com/sign-in` returns `200`.
- [ ] `curl -s -o /dev/null -w '%{http_code}' https://forkfirst.vyskatech.com/mcp` returns `401` with no token, and the `WWW-Authenticate` header is present. This needs `SKILL_DATA_KEY` set: without it the endpoint answers `503` by design (`mcpAvailable()`).
- [ ] `curl -s -o /dev/null -w '%{http_code}' https://forkfirst.vyskatech.com/.well-known/oauth-protected-resource/mcp` returns `200`.
- [ ] `docker compose ps` shows `web`, `worker`, `valkey` and `postgres` as healthy or running; `docker compose logs --tail=50 worker` shows no migration errors.
- [ ] **[KARAN]** Alert test with the fake transport, on a staging copy only, never on production with real channels: set `ALERT_TRANSPORT=fake` and `FAKE_OUTBOX_FILE=/tmp/outbox.jsonl` in a throwaway env, run the matcher once, and confirm the JSON-lines outbox records the send. Then remove `ALERT_TRANSPORT` from the production env. The fake transport must be off in production (the variable unset or any value other than `fake`).
- [ ] **[KARAN]** Real channel check (only after he approves): one test sign-in email through Resend, one Telegram `/start` to the bot.
- [ ] Caddy access log shows no cookie or token values (the filter in the snippet redacts them).

## 9. Approvals needed before the deploy

- [KARAN] Approve the release tag.
- [KARAN] Supply the production `DATABASE_URL`, Resend, Telegram, GitHub OAuth, GitHub App and `VAPID_SUBJECT` values.
- [KARAN] Create the Cloudflare DNS record and the GitHub OAuth callback.
- [KARAN] Approve the first migration run (forward-only).
- [KARAN] Approve the Cortex backup destination and key.
