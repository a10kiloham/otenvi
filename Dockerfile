# syntax=docker/dockerfile:1.7
# ---------- curl-impersonate (Chrome) binary + libs ----------
# The default (Alpine/musl) image's binary cannot run on Debian; the slim-bullseye variant is glibc and works on bookworm.
FROM lwthiker/curl-impersonate:0.6.1-chrome-slim-bullseye AS curlimp

# ---------- build ----------
FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@10.18.1 --activate
WORKDIR /src
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc tsconfig.base.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/zpl/package.json packages/zpl/
RUN pnpm install --frozen-lockfile --filter '!@inventory/mobile'
COPY packages ./packages
COPY apps/server ./apps/server
COPY apps/web ./apps/web
RUN pnpm --filter @inventory/web build && pnpm --filter @inventory/server build
# production node_modules for the server only (better-sqlite3, sharp natives)
RUN pnpm --filter @inventory/server deploy --prod /out/server --legacy

# ---------- runtime ----------
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=4949 DATA_DIR=/data
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tini wget sqlite3 libnss3 libbrotli1 zlib1g && rm -rf /var/lib/apt/lists/*
# curl-impersonate: binary, wrapper script (rewritten from ash to sh) and shared libs
COPY --from=curlimp /usr/local/bin/curl-impersonate-chrome /usr/local/bin/curl-impersonate-chrome
COPY --from=curlimp /usr/local/bin/curl_chrome116 /tmp/curl_chrome116.orig
COPY --from=curlimp /usr/local/lib/libcurl-impersonate-chrome.so* /usr/local/lib/
RUN ldconfig && sed 's|#!/usr/bin/env ash|#!/bin/sh|' /tmp/curl_chrome116.orig > /usr/local/bin/curl_chrome116 && chmod +x /usr/local/bin/curl_chrome116 && rm /tmp/curl_chrome116.orig \
    && curl_chrome116 --version | head -1
WORKDIR /app
COPY --from=build /out/server/node_modules ./node_modules
COPY --from=build /src/apps/server/dist ./dist
COPY --from=build /src/apps/server/src/db/migrations ./dist/migrations
COPY --from=build /src/apps/web/dist ./web
COPY --from=build /src/apps/server/package.json ./package.json
RUN mkdir -p /data && chown -R node:node /data /app
USER node
VOLUME ["/data"]
EXPOSE 4949
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:4949/api/health || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/main.js"]
