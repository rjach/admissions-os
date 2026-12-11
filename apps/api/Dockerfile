# Build from the repository root:  docker build -f apps/api/Dockerfile .

# ---------- build: compile, then assemble a production-only folder ----------
FROM node:24-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable && apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /repo

# Manifests first, so the dependency layer is reused until a dependency changes.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/admin/package.json apps/admin/
COPY apps/portal/package.json apps/portal/
COPY packages/shared/package.json packages/shared/
COPY packages/ui/package.json packages/ui/
RUN pnpm install --frozen-lockfile

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api

RUN pnpm --filter @aos/api db:generate && pnpm --filter @aos/api build

# `deploy` copies the package with production dependencies only. The Prisma
# client is generated code, so it is generated again inside that folder.
RUN pnpm --filter @aos/api deploy --prod --legacy /out \
    && cd /out && /repo/apps/api/node_modules/.bin/prisma generate --schema prisma/schema.prisma

# ---------- run: no compiler, no dev dependencies, no root ----------
FROM node:24-slim AS run
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/dist ./dist
COPY --from=build --chown=node:node /out/package.json ./package.json
# Country rules are data read at start-up; the server refuses to start if they fail validation.
COPY --chown=node:node packs ./packs
ENV PACKS_DIR=/app/packs
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
