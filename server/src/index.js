import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { WebSocketServer } from 'ws';
import { WORLDS, RELICS, CARDS_DB, BOARD_LAYOUT } from '../../shared/gameData.js';
import {
  getDB,
  closeDB,
  getDBInfo,
  getOrCreateProfile,
  recordMatch,
  getLeaderboard,
  saveCloudSlot,
  getCloudSlot,
  deleteCloudSlot
} from './store.js';
import { attachRoomSocket, listPublicRooms } from './rooms.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3001);

export function createServerApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // Ensure SQLite database & schema initialized on boot
  getDB();

  // Health & Shared Game Metadata
  app.get('/api/health', (_req, res) => {
    const info = getDBInfo();
    res.json({
      ok: true,
      service: 'rich-rally-server',
      db: info.engine,
      counts: info.counts,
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

  // Player Profile
  app.get('/api/profile/:name', (req, res) => {
    const profile = getOrCreateProfile(req.params.name);
    const save = getCloudSlot(profile.name);
    res.json({
      profile,
      hasSave: Boolean(save),
      saveMeta: save ? { savedAt: save.savedAt, round: save.round, worldId: save.worldId, difficulty: save.difficulty } : null
    });
  });

  // Match Result Submission
  app.post('/api/matches', (req, res) => {
    const result = recordMatch(req.body || {});
    res.status(201).json(result);
  });

  // Leaderboard
  app.get('/api/leaderboard', (req, res) => {
    const limit = Math.min(50, Math.max(5, Number(req.query.limit) || 15));
    res.json(getLeaderboard(limit));
  });

  // Cloud Save / Load
  app.get('/api/saves/:name', (req, res) => {
    const slot = getCloudSlot(req.params.name);
    if (!slot) return res.status(404).json({ error: '暂无云端存档' });
    res.json(slot);
  });

  app.put('/api/saves/:name', (req, res) => {
    if (!req.body || !req.body.snapshot) return res.status(400).json({ error: '缺少 snapshot 存档数据' });
    const saved = saveCloudSlot(req.params.name, req.body.snapshot);
    res.json({ ok: true, savedAt: saved.savedAt, round: saved.round });
  });

  app.delete('/api/saves/:name', (req, res) => {
    const deleted = deleteCloudSlot(req.params.name);
    res.json({ ok: true, deleted });
  });

  // Public WebSocket Rooms List
  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: listPublicRooms() });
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
  attachRoomSocket(wss);

  return { app, server, wss };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { server } = createServerApp();
  server.listen(PORT, () => {
    const info = getDBInfo();
    console.log(`[rich-rally-server] Listening on http://localhost:${PORT} (REST + WebSocket /ws, SQLite: ${info.path})`);
  });
  process.on('SIGINT', () => { closeDB(); process.exit(0); });
  process.on('SIGTERM', () => { closeDB(); process.exit(0); });
}
