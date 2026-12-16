import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { WebSocketServer } from 'ws';
import { WORLDS, RELICS, CARDS_DB, BOARD_LAYOUT } from '../../shared/gameData.js';
import * as store from './store.js';
import { createAuth, loadOrCreateSecret } from './auth.js';
import { createRoomManager } from './rooms.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3001);

function createRateLimiter({ windowMs = 60_000, max = 240 } = {}) {
  const hits = new Map();
  let lastPrune = Date.now();
  return (req, res, next) => {
    const now = Date.now();
    if (now - lastPrune >= windowMs || hits.size > 4096) {
      lastPrune = now;
      for (const [k, arr] of hits.entries()) {
        const fresh = arr.filter(t => now - t < windowMs);
        if (fresh.length) hits.set(k, fresh);
        else hits.delete(k);
      }
    }
    const key = req.ip || req.socket?.remoteAddress || 'local';
    const arr = (hits.get(key) || []).filter(t => now - t < windowMs);
    if (arr.length >= max) {
      return res.status(429).json({ error: '请求过于频繁，请稍后再试' });
    }
    arr.push(now);
    hits.set(key, arr);
    next();
  };
}

export function createServerApp(options = {}) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // Ensure SQLite database & schema initialized on boot
  store.getDB();
  const tokenSecret = options.tokenSecret || loadOrCreateSecret(store.getResolvedDBPath());
  const upstreamAuthUrl = options.authUpstreamUrl ?? process.env.AUTH_UPSTREAM_URL ?? '';
  const auth = createAuth(store, tokenSecret, upstreamAuthUrl);
  const roomManager = createRoomManager({
    auth,
    store,
    aiDelayMs: options.aiDelayMs,
    offlineGraceMs: options.offlineGraceMs,
    turnSeconds: options.turnSeconds,
    starterPickSeconds: options.starterPickSeconds
  });

  const apiLimiter = createRateLimiter({ max: options.rateLimitMax ?? 300 });
  const authLimiter = createRateLimiter({ max: options.authRateLimitMax ?? 45 });

  function extractToken(req) {
    const h = req.headers.authorization;
    if (h && h.startsWith('Bearer ')) return h.slice(7).trim();
    return null;
  }

  async function attachUser(req, _res, next) {
    try {
      const token = extractToken(req);
      req.token = token;
      req.user = token ? await auth.verifyToken(token) : null;
      next();
    } catch (err) {
      next(err);
    }
  }

  function requireAuth(req, res, next) {
    if (!req.user) return res.status(401).json({ error: '请先登录或初始化访客身份' });
    next();
  }

  app.use('/api', apiLimiter, attachUser);

  // Health & Shared Game Metadata
  app.get('/api/health', (_req, res) => {
    const info = store.getDBInfo();
    res.json({
      ok: true,
      service: 'rich-rally-server',
      db: info.engine,
      authMode: auth.mode,
      counts: info.counts,
      live: roomManager.getLiveStats(),
      serverNow: Date.now(),
      time: new Date().toISOString()
    });
  });

  app.get('/api/meta', (_req, res) => {
    res.json({
      worlds: WORLDS,
      relicCount: RELICS.length,
      cardCount: Object.keys(CARDS_DB).length,
      tileCount: BOARD_LAYOUT.length
    });
  });

  // ---------- AUTH ENDPOINTS (Unified Upstream or Standalone Guest -> Account) ----------
  app.post('/api/auth/guest', authLimiter, async (req, res) => {
    try {
      const created = await auth.createGuest(req.body?.nickname);
      res.status(201).json(created);
    } catch (err) {
      res.status(502).json({ error: err.message || '创建访客失败' });
    }
  });

  app.post('/api/auth/register', authLimiter, async (req, res) => {
    const result = await auth.register({
      currentToken: req.token,
      currentUser: req.user,
      nickname: req.body?.nickname,
      email: req.body?.email,
      password: req.body?.password
    });
    if (!result.ok) return res.status(400).json({ error: result.message });
    res.status(201).json({ user: result.user, token: result.token });
  });

  app.post('/api/auth/login', authLimiter, async (req, res) => {
    const result = await auth.login({
      email: req.body?.email,
      password: req.body?.password
    });
    if (!result.ok) return res.status(401).json({ error: result.message });
    res.json({ user: result.user, token: result.token });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    const save = store.getUserCloudSlot(req.user.id);
    res.json({
      user: req.user,
      hasSave: Boolean(save),
      saveMeta: save ? { savedAt: save.savedAt, round: save.round, worldId: save.worldId, difficulty: save.difficulty } : null
    });
  });

  app.patch('/api/auth/profile', requireAuth, async (req, res) => {
    const result = await auth.updateNickname(req.user.id, req.body?.nickname, req.token);
    if (!result.ok) return res.status(400).json({ error: result.message });
    res.json({ user: result.user });
  });

  // ---------- AUTHENTICATED USER GAME DATA ----------
  app.get('/api/me/matches', requireAuth, (req, res) => {
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    res.json({ matches: store.listUserMatches(req.user.id, limit) });
  });

  app.post('/api/matches', requireAuth, (req, res) => {
    const result = store.recordUserMatch(req.user.id, req.body || {});
    res.status(201).json(result);
  });

  app.get('/api/leaderboard', (req, res) => {
    const limit = Math.min(50, Math.max(5, Number(req.query.limit) || 15));
    res.json(store.getLeaderboard(limit));
  });

  app.get('/api/saves', requireAuth, (req, res) => {
    const slot = store.getUserCloudSlot(req.user.id);
    if (!slot) return res.status(404).json({ error: '暂无云端存档' });
    res.json(slot);
  });

  app.put('/api/saves', requireAuth, (req, res) => {
    if (!req.body || !req.body.snapshot) return res.status(400).json({ error: '缺少 snapshot 存档数据' });
    const saved = store.saveUserCloudSlot(req.user.id, req.body.snapshot);
    res.json({ ok: true, savedAt: saved.savedAt, round: saved.round });
  });

  app.delete('/api/saves', requireAuth, (req, res) => {
    const deleted = store.deleteUserCloudSlot(req.user.id);
    res.json({ ok: true, deleted });
  });

  // Public WebSocket Rooms List
  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: roomManager.listPublicRooms() });
  });

  // Production Static Client Hosting (when client/dist exists)
  const distDir = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  roomManager.attachRoomSocket(wss);

  return { app, server, wss, roomManager };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { server, roomManager } = createServerApp();
  server.listen(PORT, () => {
    const info = store.getDBInfo();
    console.log(`[rich-rally-server] Listening on http://localhost:${PORT} (Auth + REST + Authoritative PVP /ws, SQLite: ${info.path})`);
  });
  const shutdown = () => { roomManager.closeAll(); store.closeDB(); process.exit(0); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
