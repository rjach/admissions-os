# The free test setup only (render.test.yaml). Never for real student data.
# Render's free plan has no private services, so each test service runs one
# app's nginx and its own copy of the API in the same container. The API
# listens on 127.0.0.1 and has no public address, as in production.
#
# Build from the repository root:  docker build -f config/render-test/Dockerfile .
# APP_NAME (web, admin or portal) picks the app when the container starts, so
# the three services share one image.

FROM node:24-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable && apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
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
COPY packages packages
COPY apps/api apps/api
COPY apps/web apps/web
COPY apps/admin apps/admin
COPY apps/portal apps/portal

RUN pnpm --filter @aos/api db:generate && pnpm --filter @aos/api build \
    && pnpm --filter @aos/web build \
    && pnpm --filter @aos/admin build \
    && pnpm --filter @aos/portal build
RUN pnpm --filter @aos/api deploy --prod --legacy /out \
    && cd /out && /repo/apps/api/node_modules/.bin/prisma generate --schema prisma/schema.prisma

# Debian, not the alpine image the apps use: Node and Prisma's engine come from a Debian image.
FROM nginxinc/nginx-unprivileged:1.29 AS run
USER root
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=build /out/node_modules /app/node_modules
COPY --from=build /out/dist /app/dist
COPY --from=build /out/package.json /app/package.json
COPY packs /app/packs
COPY --from=build /repo/apps/web/dist /srv/web/html
COPY --from=build /repo/apps/admin/dist /srv/admin/html
COPY --from=build /repo/apps/portal/dist /srv/portal/html
COPY apps/web/nginx.conf.template /srv/web/templates/default.conf.template
COPY apps/admin/nginx.conf.template /srv/admin/templates/default.conf.template
COPY apps/portal/nginx.conf.template /srv/portal/templates/default.conf.template
COPY apps/web/nginx-security-headers.conf /srv/web/security-headers.conf
COPY apps/admin/nginx-security-headers.conf /srv/admin/security-headers.conf
COPY apps/portal/nginx-security-headers.conf /srv/portal/security-headers.conf
COPY config/render-test/start.sh /app/start.sh
# The nginx templates name fixed paths. start.sh points /tmp/app at the chosen app.
RUN rm -rf /usr/share/nginx/html && mkdir -p /etc/nginx/snippets \
    && ln -s /tmp/app/html /usr/share/nginx/html \
    && ln -s /tmp/app/security-headers.conf /etc/nginx/snippets/security-headers.conf
USER nginx
WORKDIR /app
ENV NODE_ENV=production \
    PACKS_DIR=/app/packs \
    API_UPSTREAM=127.0.0.1:4000 \
    NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 \
    NGINX_ENVSUBST_TEMPLATE_DIR=/tmp/app/templates \
    NGINX_ENVSUBST_FILTER="^(API_UPSTREAM|NGINX_LOCAL_RESOLVERS)\$"
ENTRYPOINT ["bash", "/app/start.sh"]
