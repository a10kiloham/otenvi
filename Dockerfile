# syntax=docker/dockerfile:1.7
# ---------- curl-impersonate (lexiforest build: current Chrome/Firefox/Safari profiles, --impersonate flag) ----------
FROM debian:bookworm-slim AS curlimp
ARG TARGETARCH
ARG CURL_IMPERSONATE_VERSION=v2.2.3
# sha256 of the x86_64 tarball; other architectures are downloaded unverified
ARG CURL_IMPERSONATE_SHA256_AMD64=ca7c8aae49e33260d3a2400db16c7737aaf04692d606a843502056b42990f989
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/* \
    && case "$TARGETARCH" in arm64) ARCH=aarch64 ;; *) ARCH=x86_64 ;; esac \
    && curl -fsSL -o /tmp/ci.tar.gz "https://github.com/lexiforest/curl-impersonate/releases/download/${CURL_IMPERSONATE_VERSION}/curl-impersonate-${CURL_IMPERSONATE_VERSION}.${ARCH}-linux-gnu.tar.gz" \
    && if [ "$ARCH" = x86_64 ]; then echo "${CURL_IMPERSONATE_SHA256_AMD64}  /tmp/ci.tar.gz" | sha256sum -c -; fi \
    && mkdir -p /opt/curl-impersonate && tar -xzf /tmp/ci.tar.gz -C /opt/curl-impersonate && rm /tmp/ci.tar.gz \
    && /opt/curl-impersonate/curl-impersonate --version | head -1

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
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tini wget sqlite3 && rm -rf /var/lib/apt/lists/*
# curl-impersonate binary + the per-browser wrapper scripts (the server reads the wrapper names to list profiles)
COPY --from=curlimp /opt/curl-impersonate/curl-impersonate /opt/curl-impersonate/curl_* /usr/local/bin/
RUN curl-impersonate --version | head -1 && curl-impersonate --impersonate chrome150 --version >/dev/null
WORKDIR /app
COPY --from=build /out/server/node_modules ./node_modules
COPY --from=build /src/apps/server/dist ./dist
COPY --from=build /src/apps/server/src/db/migrations ./dist/migrations
# the scripts in dist/scripts look for the migrations from the working directory
RUN ln -s dist/migrations migrations
# photos of the sample catalogue (node dist/scripts/seed-demo.js)
COPY --from=build /src/apps/server/demo ./demo
COPY --from=build /src/apps/web/dist ./web
COPY --from=build /src/apps/server/package.json ./package.json
RUN mkdir -p /data && chown -R node:node /data /app
USER node
VOLUME ["/data"]
EXPOSE 4949
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:4949/api/health || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/main.js"]
