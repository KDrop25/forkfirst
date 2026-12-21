# syntax=docker/dockerfile:1
# Web app image: Next.js standalone server, non-root. Multi-arch (linux/amd64 and linux/arm64); no platform pin.
# Build from the repository root:  docker build -f apps/web/Dockerfile -t forkfirst-web .

FROM node:24-bookworm-slim AS build
ENV npm_config_fetch_retries=5 \
    npm_config_fetch_retry_maxtimeout=120000
RUN corepack enable && corepack prepare pnpm@11.25.0 --activate
WORKDIR /repo
COPY . .
# The build-time DATABASE_URL is a placeholder: Next evaluates route modules, which read it, but the pool connects lazily,
# so nothing is contacted during the build. The real value comes from the environment at run time and is not baked in.
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile \
 && DATABASE_URL=postgres://build:build@127.0.0.1:5432/build pnpm --filter @forkfirst/web... build \
 && cp -r apps/web/public apps/web/.next/standalone/apps/web/public \
 && mkdir -p apps/web/.next/standalone/apps/web/.next \
 && cp -r apps/web/.next/static apps/web/.next/standalone/apps/web/.next/static

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
WORKDIR /app
# server.js and its traced node_modules. Owned by root so the app user cannot rewrite its own code.
COPY --from=build --chown=root:root /repo/apps/web/.next/standalone ./
# Read from disk at run time (skills catalogue and quizzes) and not traced by Next, so copied to the same path.
COPY --from=build --chown=root:root /repo/packages/skills/data ./packages/skills/data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "apps/web/server.js"]
