# Stage 1: Build Vite + Three.js frontend
FROM node:22-slim AS builder
WORKDIR /app

COPY package.json ./
COPY shared ./shared
COPY client/package.json client/package-lock.json ./client/
RUN npm --prefix client ci --registry=https://registry.npmmirror.com

COPY client ./client
RUN npm --prefix client run build

# Stage 2: Production Express + SQLite + WebSocket server
FROM node:22-slim
WORKDIR /app

COPY package.json ./
COPY shared ./shared
COPY server/package.json server/package-lock.json ./server/
RUN npm --prefix server ci --omit=dev --registry=https://registry.npmmirror.com

COPY server/src ./server/src
COPY --from=builder /app/client/dist ./client/dist

ENV NODE_ENV=production \
    PORT=3001 \
    DB_PATH=/app/data/rich-rally.db

RUN mkdir -p /app/data && chown -R node:node /app/data
USER node

EXPOSE 3001

HEALTHCHECK --interval=20s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/src/index.js"]
