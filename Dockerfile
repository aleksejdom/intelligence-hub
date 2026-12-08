# ---------- 1) Frontend bauen ----------
FROM node:22-alpine AS web
WORKDIR /build/web
COPY web/package.json web/package-lock.json ./
RUN NODE_ENV=development npm ci --include=dev --no-audit --no-fund
COPY web/ ./
RUN NODE_ENV=production npx vite build

# ---------- 2) WordPress-Plugin als ZIP paketieren ----------
FROM alpine:3.21 AS plugin
RUN apk add --no-cache zip
WORKDIR /build
COPY wordpress-plugin/intelligence-hub-connector ./intelligence-hub-connector
RUN mkdir -p /out && zip -qr /out/intelligence-hub-connector.zip intelligence-hub-connector -x '*.DS_Store'

# ---------- 3) Laufzeit ----------
FROM node:22-alpine
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server/src ./server/src
COPY server/migrations ./server/migrations
COPY --from=web /build/web/dist ./web/dist
COPY --from=plugin /out/intelligence-hub-connector.zip ./web/dist/downloads/intelligence-hub-connector.zip
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "server/src/index.js"]
