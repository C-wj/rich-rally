# Stage 1: Build Vite + Three.js frontend
FROM node:22-slim AS client-builder
WORKDIR /app

COPY package.json ./
COPY shared ./shared
COPY client/package.json client/package-lock.json ./client/
RUN npm --prefix client ci --registry=https://registry.npmmirror.com

COPY client ./client
RUN npm --prefix client run build

# Stage 2: Build server dependencies (includes native better-sqlite3 build tools)
FROM node:22-slim AS server-builder
WORKDIR /app

RUN sed -i 's|deb.debian.org|mirrors.cloud.tencent.com|g' /etc/apt/sources.list.d/debian.sources 2>/dev/null || true \
    && sed -i 's|deb.debian.org|mirrors.cloud.tencent.com|g' /etc/apt/sources.list 2>/dev/null || true \
    && apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY server/package.json server/package-lock.json ./server/
RUN npm_config_disturl=https://npmmirror.com/mirrors/node npm --prefix server ci --omit=dev --registry=https://registry.npmmirror.com

# Stage 3: Clean production runtime
FROM node:22-slim
WORKDIR /app

COPY package.json ./
COPY shared ./shared
COPY server/package.json ./server/
COPY --from=server-builder /app/server/node_modules ./server/node_modules
COPY server/src ./server/src
COPY --from=client-builder /app/client/dist ./client/dist

ENV NODE_ENV=production \
    PORT=3001 \
    DB_PATH=/app/data/rich-rally.db

RUN mkdir -p /app/data && chown -R node:node /app/data
USER node

EXPOSE 3001

HEALTHCHECK --interval=20s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/src/index.js"]
