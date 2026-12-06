# Build from the repository root:  docker build -f apps/website/Dockerfile .
# The public marketing site. Independent of the staff app, the admin app and the shared packages.

# ---------- build ----------
FROM node:24-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY apps/website/package.json apps/website/
RUN pnpm install --frozen-lockfile --filter @aos/website

COPY tsconfig.base.json ./
# Country figures are read from the packs at build time and compiled into the pages.
COPY packs packs
COPY apps/website apps/website
RUN pnpm --filter @aos/website build

# ---------- run: the standalone server only, no compiler, no root ----------
FROM node:24-slim AS run
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/website/dist/standalone ./
COPY --from=build --chown=node:node /repo/apps/website/dist/static ./apps/website/dist/static
COPY --from=build --chown=node:node /repo/apps/website/public ./apps/website/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/robots.txt').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/website/server.js"]
