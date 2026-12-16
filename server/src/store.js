import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const DEFAULT_DB_PATH = path.join(DATA_DIR, 'rich-rally.db');

let db = null;

function initSchema(conn) {
  conn.pragma('journal_mode = WAL');
  conn.pragma('foreign_keys = ON');
  conn.exec(`
    -- Authenticated Account & Guest Users (Rummikub-style seamless guest -> account upgrade)
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      nickname TEXT NOT NULL,
      auth_type TEXT NOT NULL DEFAULT 'guest',
      email TEXT UNIQUE,
      password_hash TEXT,
      wins INTEGER NOT NULL DEFAULT 0,
      games INTEGER NOT NULL DEFAULT 0,
      best_worth INTEGER NOT NULL DEFAULT 0,
      best_rounds INTEGER,
      diamonds INTEGER NOT NULL DEFAULT 120,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_matches (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      player_name TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'solo',
      room_code TEXT,
      win INTEGER NOT NULL,
      rounds INTEGER NOT NULL,
      net_worth INTEGER NOT NULL,
      world_id TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      relics_json TEXT NOT NULL,
      deck_size INTEGER NOT NULL,
      upgraded_count INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_user_matches_rank
      ON user_matches (win DESC, net_worth DESC, rounds ASC);
    CREATE INDEX IF NOT EXISTS idx_user_matches_user
      ON user_matches (user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS user_saves (
      user_id TEXT PRIMARY KEY,
      saved_at TEXT NOT NULL,
      round INTEGER NOT NULL,
      world_id TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    -- Legacy tables kept for backwards compatibility
    CREATE TABLE IF NOT EXISTS profiles (
      name TEXT PRIMARY KEY,
      wins INTEGER NOT NULL DEFAULT 0,
      games INTEGER NOT NULL DEFAULT 0,
      best_worth INTEGER NOT NULL DEFAULT 0,
      best_rounds INTEGER,
      diamonds INTEGER NOT NULL DEFAULT 120,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      player_name TEXT NOT NULL,
      win INTEGER NOT NULL,
      rounds INTEGER NOT NULL,
      net_worth INTEGER NOT NULL,
      world_id TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      relics_json TEXT NOT NULL,
      deck_size INTEGER NOT NULL,
      upgraded_count INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (player_name) REFERENCES profiles(name) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cloud_saves (
      player_name TEXT PRIMARY KEY,
      saved_at TEXT NOT NULL,
      round INTEGER NOT NULL,
      world_id TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      FOREIGN KEY (player_name) REFERENCES profiles(name) ON DELETE CASCADE
    );
  `);
}

export function getDB() {
  if (db) return db;
  const dbPath = process.env.DB_PATH || DEFAULT_DB_PATH;
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }
  db = new Database(dbPath);
  initSchema(db);
  return db;
}

export function getResolvedDBPath() {
  return process.env.DB_PATH || DEFAULT_DB_PATH;
}

export function closeDB() {
  if (db) {
    db.close();
    db = null;
  }
}

export function getDBInfo() {
  const conn = getDB();
  const counts = {
    users: conn.prepare('SELECT COUNT(*) AS c FROM users').get().c,
    matches: conn.prepare('SELECT COUNT(*) AS c FROM user_matches').get().c,
    saves: conn.prepare('SELECT COUNT(*) AS c FROM user_saves').get().c
  };
  return {
    engine: 'sqlite',
    path: getResolvedDBPath(),
    counts
  };
}

function mapUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    nickname: row.nickname,
    authType: row.auth_type,
    email: row.email ?? null,
    wins: row.wins,
    games: row.games,
    bestWorth: row.best_worth,
    bestRounds: row.best_rounds,
    diamonds: row.diamonds,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapUserMatch(row) {
  return {
    id: row.id,
    userId: row.user_id,
    playerName: row.player_name,
    mode: row.mode,
    roomCode: row.room_code,
    win: Boolean(row.win),
    rounds: row.rounds,
    netWorth: row.net_worth,
    worldId: row.world_id,
    difficulty: row.difficulty,
    relics: JSON.parse(row.relics_json || '[]'),
    deckSize: row.deck_size,
    upgradedCount: row.upgraded_count,
    createdAt: row.created_at
  };
}

export function createUser({ id, nickname, authType = 'guest', email = null, passwordHash = null }) {
  const conn = getDB();
  const now = new Date().toISOString();
  conn.prepare(`
    INSERT INTO users (id, nickname, auth_type, email, password_hash, wins, games, best_worth, best_rounds, diamonds, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 0, 0, 0, NULL, 120, ?, ?)
  `).run(id, nickname, authType, email, passwordHash, now, now);
  return getUserById(id);
}

export function getUserById(id) {
  const conn = getDB();
  const row = conn.prepare(`
    SELECT id, nickname, auth_type, email, wins, games, best_worth, best_rounds, diamonds, created_at, updated_at
    FROM users WHERE id = ?
  `).get(id);
  return mapUser(row);
}

export function getUserAuthByEmail(email) {
  const conn = getDB();
  return conn.prepare(`
    SELECT id, nickname, auth_type, email, password_hash, wins, games, best_worth, best_rounds, diamonds, created_at, updated_at
    FROM users WHERE email = ?
  `).get(email) || null;
}

export function updateUserNickname(id, nickname) {
  const conn = getDB();
  const now = new Date().toISOString();
  conn.prepare('UPDATE users SET nickname = ?, updated_at = ? WHERE id = ?').run(nickname, now, id);
  return getUserById(id);
}

export function upgradeGuestToAccount({ id, nickname, email, passwordHash }) {
  const conn = getDB();
  const now = new Date().toISOString();
  const info = conn.prepare(`
    UPDATE users
    SET nickname = ?, auth_type = 'account', email = ?, password_hash = ?, updated_at = ?
    WHERE id = ? AND auth_type = 'guest'
  `).run(nickname, email, passwordHash, now, id);
  if (!info.changes) return null;
  return getUserById(id);
}

export function syncExternalUser({ id, nickname, authType = 'guest', email = null }) {
  const conn = getDB();
  const now = new Date().toISOString();
  const cleanEmail = email ? String(email).trim().toLowerCase() : null;
  const cleanName = String(nickname || '玩家').trim().slice(0, 20) || '玩家';
  const cleanType = authType === 'account' ? 'account' : 'guest';

  const tx = conn.transaction(() => {
    if (cleanEmail) {
      conn.prepare('UPDATE users SET email = NULL WHERE email = ? AND id != ?').run(cleanEmail, id);
    }
    const existing = conn.prepare('SELECT id FROM users WHERE id = ?').get(id);
    if (existing) {
      conn.prepare(`
        UPDATE users SET nickname = ?, auth_type = ?, email = ?, updated_at = ?
        WHERE id = ?
      `).run(cleanName, cleanType, cleanEmail, now, id);
    } else {
      conn.prepare(`
        INSERT INTO users (id, nickname, auth_type, email, password_hash, wins, games, best_worth, best_rounds, diamonds, created_at, updated_at)
        VALUES (?, ?, ?, ?, NULL, 0, 0, 0, NULL, 120, ?, ?)
      `).run(id, cleanName, cleanType, cleanEmail, now, now);
    }
    return getUserById(id);
  });

  return tx();
}

export function recordUserMatch(userId, payload) {
  const conn = getDB();
  const user = getUserById(userId);
  if (!user) return null;

  const now = new Date().toISOString();
  const win = Boolean(payload.win);
  const rounds = Math.max(1, Number(payload.rounds || 1));
  const netWorth = Math.round(Number(payload.netWorth || 0));
  const mode = payload.mode === 'pvp' ? 'pvp' : 'solo';
  const roomCode = payload.roomCode ? String(payload.roomCode).slice(0, 12) : null;
  const worldId = String(payload.worldId || 'sunset');
  const difficulty = String(payload.difficulty || 'casual');
  const relics = Array.isArray(payload.relics) ? payload.relics : [];
  const deckSize = Number(payload.deckSize || 8);
  const upgradedCount = Number(payload.upgradedCount || 0);
  const rewardDiamonds = win ? (mode === 'pvp' ? 120 : 80) : 25;
  const id = `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const tx = conn.transaction(() => {
    conn.prepare(`
      INSERT INTO user_matches (
        id, user_id, player_name, mode, room_code, win, rounds, net_worth,
        world_id, difficulty, relics_json, deck_size, upgraded_count, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, user.id, user.nickname, mode, roomCode, win ? 1 : 0, rounds, netWorth,
      worldId, difficulty, JSON.stringify(relics), deckSize, upgradedCount, now
    );

    const bestWorth = Math.max(user.bestWorth || 0, netWorth);
    const bestRounds = win
      ? (user.bestRounds === null ? rounds : Math.min(user.bestRounds, rounds))
      : user.bestRounds;

    conn.prepare(`
      UPDATE users
      SET games = games + 1,
          wins = wins + ?,
          best_worth = ?,
          best_rounds = ?,
          diamonds = diamonds + ?,
          updated_at = ?
      WHERE id = ?
    `).run(win ? 1 : 0, bestWorth, bestRounds, rewardDiamonds, now, user.id);

    // Keep latest 500 matches
    conn.prepare(`
      DELETE FROM user_matches
      WHERE id NOT IN (SELECT id FROM user_matches ORDER BY created_at DESC LIMIT 500)
    `).run();

    return {
      match: mapUserMatch(conn.prepare('SELECT * FROM user_matches WHERE id = ?').get(id)),
      user: getUserById(user.id),
      rewardDiamonds
    };
  });

  return tx();
}

export function listUserMatches(userId, limit = 20) {
  const conn = getDB();
  const cap = Math.max(1, Math.min(50, Number(limit) || 20));
  return conn.prepare(`
    SELECT * FROM user_matches WHERE user_id = ? ORDER BY created_at DESC LIMIT ?
  `).all(userId, cap).map(mapUserMatch);
}

export function getLeaderboard(limit = 15) {
  const conn = getDB();
  const cap = Math.max(1, Math.min(50, Number(limit) || 15));
  const topPlayers = conn.prepare(`
    SELECT id, nickname, auth_type, wins, games, best_worth, best_rounds, diamonds
    FROM users
    WHERE games > 0
    ORDER BY wins DESC, best_worth DESC, games DESC
    LIMIT ?
  `).all(cap).map(r => ({
    id: r.id,
    name: r.nickname,
    authType: r.auth_type,
    wins: r.wins,
    games: r.games,
    winRate: r.games ? Math.round((r.wins / r.games) * 100) : 0,
    bestWorth: r.best_worth,
    bestRounds: r.best_rounds,
    diamonds: r.diamonds
  }));

  const recentMatches = conn.prepare(`
    SELECT * FROM user_matches
    ORDER BY win DESC, net_worth DESC, rounds ASC
    LIMIT ?
  `).all(cap).map(mapUserMatch);

  return { topPlayers, recentMatches };
}

export function saveUserCloudSlot(userId, snapshot) {
  const conn = getDB();
  const now = new Date().toISOString();
  const round = Number(snapshot?.round || 1);
  const worldId = String(snapshot?.worldId || 'sunset');
  const difficulty = String(snapshot?.difficulty || 'casual');
  const snapshotJson = JSON.stringify(snapshot);

  conn.prepare(`
    INSERT INTO user_saves (user_id, saved_at, round, world_id, difficulty, snapshot_json)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      saved_at = excluded.saved_at,
      round = excluded.round,
      world_id = excluded.world_id,
      difficulty = excluded.difficulty,
      snapshot_json = excluded.snapshot_json
  `).run(userId, now, round, worldId, difficulty, snapshotJson);

  return { userId, savedAt: now, round, worldId, difficulty, snapshot };
}

export function getUserCloudSlot(userId) {
  const conn = getDB();
  const row = conn.prepare('SELECT * FROM user_saves WHERE user_id = ?').get(userId);
  if (!row) return null;
  return {
    userId: row.user_id,
    savedAt: row.saved_at,
    round: row.round,
    worldId: row.world_id,
    difficulty: row.difficulty,
    snapshot: JSON.parse(row.snapshot_json)
  };
}

export function deleteUserCloudSlot(userId) {
  const conn = getDB();
  const res = conn.prepare('DELETE FROM user_saves WHERE user_id = ?').run(userId);
  return res.changes > 0;
}
