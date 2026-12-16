import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const DEFAULT_DB = {
  profiles: {},
  matches: [],
  saves: {}
};

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function loadDB() {
  ensureDir();
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(DEFAULT_DB, null, 2), 'utf8');
    return structuredClone(DEFAULT_DB);
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      profiles: parsed.profiles || {},
      matches: Array.isArray(parsed.matches) ? parsed.matches : [],
      saves: parsed.saves || {}
    };
  } catch {
    return structuredClone(DEFAULT_DB);
  }
}

export function saveDB(db) {
  ensureDir();
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

export function getOrCreateProfile(playerName) {
  const name = String(playerName || '小福').trim().slice(0, 20) || '小福';
  const db = loadDB();
  if (!db.profiles[name]) {
    db.profiles[name] = {
      name,
      wins: 0,
      games: 0,
      bestWorth: 0,
      bestRounds: null,
      diamonds: 120,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    saveDB(db);
  }
  return db.profiles[name];
}

export function recordMatch({ playerName, win, rounds, netWorth, worldId, difficulty, relics = [], deckSize = 8, upgradedCount = 0 }) {
  const name = String(playerName || '小福').trim().slice(0, 20) || '小福';
  const db = loadDB();
  if (!db.profiles[name]) {
    db.profiles[name] = {
      name, wins: 0, games: 0, bestWorth: 0, bestRounds: null, diamonds: 120,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
  }
  const prof = db.profiles[name];
  prof.games += 1;
  if (win) {
    prof.wins += 1;
    prof.diamonds += difficulty === 'master' ? 120 : difficulty === 'normal' ? 80 : 50;
    if (prof.bestRounds === null || rounds < prof.bestRounds) prof.bestRounds = rounds;
  } else {
    prof.diamonds += 15;
  }
  const worthNum = Math.max(0, Math.round(Number(netWorth) || 0));
  if (worthNum > prof.bestWorth) prof.bestWorth = worthNum;
  prof.updatedAt = new Date().toISOString();

  const entry = {
    id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    playerName: name,
    win: Boolean(win),
    rounds: Math.max(1, Math.round(Number(rounds) || 1)),
    netWorth: worthNum,
    worldId: String(worldId || 'sunset'),
    difficulty: String(difficulty || 'casual'),
    relics: Array.isArray(relics) ? relics.slice(0, 14) : [],
    deckSize: Math.max(1, Number(deckSize) || 8),
    upgradedCount: Math.max(0, Number(upgradedCount) || 0),
    createdAt: new Date().toISOString()
  };

  db.matches.unshift(entry);
  if (db.matches.length > 200) db.matches.length = 200;
  saveDB(db);
  return { profile: prof, match: entry };
}

export function getLeaderboard(limit = 20) {
  const db = loadDB();
  const rankedMatches = [...db.matches]
    .sort((a, b) => (Number(b.win) - Number(a.win)) || (b.netWorth - a.netWorth) || (a.rounds - b.rounds))
    .slice(0, limit);
  const topPlayers = Object.values(db.profiles)
    .sort((a, b) => (b.wins - a.wins) || (b.bestWorth - a.bestWorth))
    .slice(0, limit);
  return { topPlayers, recentMatches: rankedMatches };
}

export function saveCloudSlot(playerName, snapshot) {
  const name = String(playerName || '小福').trim().slice(0, 20) || '小福';
  const db = loadDB();
  db.saves[name] = {
    playerName: name,
    savedAt: new Date().toISOString(),
    round: snapshot?.round || 1,
    worldId: snapshot?.worldId || 'sunset',
    difficulty: snapshot?.difficulty || 'casual',
    snapshot
  };
  saveDB(db);
  return db.saves[name];
}

export function getCloudSlot(playerName) {
  const name = String(playerName || '小福').trim().slice(0, 20) || '小福';
  const db = loadDB();
  return db.saves[name] || null;
}

export function deleteCloudSlot(playerName) {
  const name = String(playerName || '小福').trim().slice(0, 20) || '小福';
  const db = loadDB();
  if (db.saves[name]) {
    delete db.saves[name];
    saveDB(db);
    return true;
  }
  return false;
}
