# syntax=docker/dockerfile:1
# Builds the worker for linux/arm64 (Oracle Ampere A1) or any other target platform.

FROM node:24-bookworm-slim AS build
RUN corepack enable && corepack prepare pnpm@11.25.0 --activate
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm --filter @forkfirst/worker... build \
 && pnpm --filter @forkfirst/worker deploy --prod --legacy /out

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out ./
USER node
CMD ["node", "dist/index.js"]
