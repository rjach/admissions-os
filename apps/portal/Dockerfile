# Build from the repository root:  docker build -f apps/portal/Dockerfile .

# ---------- build ----------
FROM node:24-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /repo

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
COPY packages/ui packages/ui
COPY apps/portal apps/portal

# The size check runs in the image build, so an over-budget bundle cannot be shipped.
RUN pnpm --filter @aos/portal build && pnpm --filter @aos/portal size

# ---------- run: static files behind nginx, as a non-root user ----------
FROM nginxinc/nginx-unprivileged:1.29-alpine AS run
# The entrypoint writes conf.d/default.conf from the template, replacing only
# these two names: API_UPSTREAM, which each deployment sets, and the DNS
# servers it reads from /etc/resolv.conf. Without API_UPSTREAM the container
# refuses to start (require-api-upstream.sh, executable in git).
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 \
    NGINX_ENVSUBST_FILTER="^(API_UPSTREAM|NGINX_LOCAL_RESOLVERS)\$"
COPY config/nginx/require-api-upstream.sh /docker-entrypoint.d/05-require-api-upstream.sh
COPY apps/portal/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY apps/portal/nginx-security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /repo/apps/portal/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:8080/healthz || exit 1
