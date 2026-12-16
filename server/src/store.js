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

    CREATE INDEX IF NOT EXISTS idx_matches_rank
      ON matches (win DESC, net_worth DESC, rounds ASC);
    CREATE INDEX IF NOT EXISTS idx_matches_player
      ON matches (player_name, created_at DESC);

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

export function closeDB() {
  if (db) {
    db.close();
    db = null;
  }
}

export function getDBInfo() {
  const conn = getDB();
  const counts = {
    profiles: conn.prepare('SELECT COUNT(*) AS c FROM profiles').get().c,
    matches: conn.prepare('SELECT COUNT(*) AS c FROM matches').get().c,
    saves: conn.prepare('SELECT COUNT(*) AS c FROM cloud_saves').get().c
  };
  return {
    engine: 'sqlite',
    path: process.env.DB_PATH || DEFAULT_DB_PATH,
    counts
  };
}

function normalizeName(playerName) {
  return String(playerName || '小福').trim().slice(0, 20) || '小福';
}

function mapProfile(row) {
  if (!row) return null;
  return {
    name: row.name,
    wins: row.wins,
    games: row.games,
    bestWorth: row.best_worth,
    bestRounds: row.best_rounds,
    diamonds: row.diamonds,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapMatch(row) {
  return {
    id: row.id,
    playerName: row.player_name,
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

export function getOrCreateProfile(playerName) {
  const name = normalizeName(playerName);
  const conn = getDB();
  const existing = conn.prepare('SELECT * FROM profiles WHERE name = ?').get(name);
  if (existing) return mapProfile(existing);

  const now = new Date().toISOString();
  conn.prepare(`
    INSERT INTO profiles (name, wins, games, best_worth, best_rounds, diamonds, created_at, updated_at)
    VALUES (?, 0, 0, 0, NULL, 120, ?, ?)
  `).run(name, now, now);
  return mapProfile(conn.prepare('SELECT * FROM profiles WHERE name = ?').get(name));
}

export function recordMatch({ playerName, win, rounds, netWorth, worldId, difficulty, relics = [], deckSize = 8, upgradedCount = 0 }) {
  const name = normalizeName(playerName);
  const conn = getDB();

  const tx = conn.transaction(() => {
    const prof = getOrCreateProfile(name);
    const isWin = Boolean(win);
    const roundsNum = Math.max(1, Math.round(Number(rounds) || 1));
    const worthNum = Math.max(0, Math.round(Number(netWorth) || 0));
    const diffStr = String(difficulty || 'casual');
    const worldStr = String(worldId || 'sunset');
    const addDiamonds = isWin ? (diffStr === 'master' ? 120 : diffStr === 'normal' ? 80 : 50) : 15;
    const nextBestRounds = isWin
      ? (prof.bestRounds === null ? roundsNum : Math.min(prof.bestRounds, roundsNum))
      : prof.bestRounds;
    const now = new Date().toISOString();

    conn.prepare(`
      UPDATE profiles
      SET wins = wins + ?,
          games = games + 1,
          best_worth = MAX(best_worth, ?),
          best_rounds = ?,
          diamonds = diamonds + ?,
          updated_at = ?
      WHERE name = ?
    `).run(isWin ? 1 : 0, worthNum, nextBestRounds, addDiamonds, now, name);

    const matchId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const cleanRelics = Array.isArray(relics) ? relics.slice(0, 14) : [];
    const dSize = Math.max(1, Number(deckSize) || 8);
    const upCnt = Math.max(0, Number(upgradedCount) || 0);

    conn.prepare(`
      INSERT INTO matches (id, player_name, win, rounds, net_worth, world_id, difficulty, relics_json, deck_size, upgraded_count, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(matchId, name, isWin ? 1 : 0, roundsNum, worthNum, worldStr, diffStr, JSON.stringify(cleanRelics), dSize, upCnt, now);

    const updatedProfile = mapProfile(conn.prepare('SELECT * FROM profiles WHERE name = ?').get(name));
    const insertedMatch = mapMatch(conn.prepare('SELECT * FROM matches WHERE id = ?').get(matchId));
    return { profile: updatedProfile, match: insertedMatch };
  });

  return tx();
}

export function getLeaderboard(limit = 20) {
  const conn = getDB();
  const lim = Math.min(50, Math.max(1, Number(limit) || 20));
  const recentMatches = conn.prepare(`
    SELECT * FROM matches
    ORDER BY win DESC, net_worth DESC, rounds ASC, created_at DESC
    LIMIT ?
  `).all(lim).map(mapMatch);

  const topPlayers = conn.prepare(`
    SELECT * FROM profiles
    ORDER BY wins DESC, best_worth DESC, updated_at DESC
    LIMIT ?
  `).all(lim).map(mapProfile);

  return { topPlayers, recentMatches };
}

export function saveCloudSlot(playerName, snapshot) {
  const name = normalizeName(playerName);
  const conn = getDB();
  getOrCreateProfile(name);

  const now = new Date().toISOString();
  const round = Math.max(1, Number(snapshot?.round) || 1);
  const worldId = String(snapshot?.worldId || 'sunset');
  const difficulty = String(snapshot?.difficulty || 'casual');

  conn.prepare(`
    INSERT INTO cloud_saves (player_name, saved_at, round, world_id, difficulty, snapshot_json)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(player_name) DO UPDATE SET
      saved_at = excluded.saved_at,
      round = excluded.round,
      world_id = excluded.world_id,
      difficulty = excluded.difficulty,
      snapshot_json = excluded.snapshot_json
  `).run(name, now, round, worldId, difficulty, JSON.stringify(snapshot));

  return { playerName: name, savedAt: now, round, worldId, difficulty, snapshot };
}

export function getCloudSlot(playerName) {
  const name = normalizeName(playerName);
  const conn = getDB();
  const row = conn.prepare('SELECT * FROM cloud_saves WHERE player_name = ?').get(name);
  if (!row) return null;
  return {
    playerName: row.player_name,
    savedAt: row.saved_at,
    round: row.round,
    worldId: row.world_id,
    difficulty: row.difficulty,
    snapshot: JSON.parse(row.snapshot_json)
  };
}

export function deleteCloudSlot(playerName) {
  const name = normalizeName(playerName);
  const conn = getDB();
  const info = conn.prepare('DELETE FROM cloud_saves WHERE player_name = ?').run(name);
  return info.changes > 0;
}
