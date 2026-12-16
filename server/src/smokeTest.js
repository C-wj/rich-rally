import assert from 'node:assert/strict';
import WebSocket from 'ws';
process.env.DB_PATH = ':memory:';
import { createServerApp } from './index.js';
import { closeDB } from './store.js';

const { server } = createServerApp();
await new Promise(res => server.listen(0, res));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

try {
  // 1. Health & Meta (verify SQLite engine)
  const health = await (await fetch(`${base}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.db, 'sqlite');
  const meta = await (await fetch(`${base}/api/meta`)).json();
  assert.equal(meta.tileCount, 36);
  assert.equal(meta.relicCount, 14);

  // 2. Profile + Cloud Save + Load + Delete
  const pRes = await (await fetch(`${base}/api/profile/SmokeTester`)).json();
  assert.equal(pRes.profile.name, 'SmokeTester');

  const savePut = await (await fetch(`${base}/api/saves/SmokeTester`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ snapshot: { round: 7, worldId: 'sunset', difficulty: 'normal', players: [] } })
  })).json();
  assert.equal(savePut.ok, true);

  const saveGet = await (await fetch(`${base}/api/saves/SmokeTester`)).json();
  assert.equal(saveGet.round, 7);

  // 3. Record Match & Check Leaderboard
  const mRes = await (await fetch(`${base}/api/matches`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      playerName: 'SmokeTester',
      win: true,
      rounds: 28,
      netWorth: 42500,
      worldId: 'sunset',
      difficulty: 'normal',
      relics: ['double_sal', 'anvil'],
      deckSize: 12,
      upgradedCount: 4
    })
  })).json();
  assert.equal(mRes.profile.wins >= 1, true);

  const lb = await (await fetch(`${base}/api/leaderboard`)).json();
  assert.equal(lb.recentMatches.some(m => m.playerName === 'SmokeTester'), true);

  // Clean up test save
  await fetch(`${base}/api/saves/SmokeTester`, { method: 'DELETE' });

  // 4. WebSocket Room Create & Join
  const ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const waitMsg = (ws, type) => new Promise(res => {
    const fn = raw => {
      const data = JSON.parse(String(raw));
      if (data.type === type) { ws.off('message', fn); res(data); }
    };
    ws.on('message', fn);
  });
  await waitMsg(ws1, 'welcome');
  ws1.send(JSON.stringify({ type: 'create_room', name: 'HostA', worldId: 'neon', difficulty: 'master' }));
  const joined = await waitMsg(ws1, 'room_joined');
  assert.equal(joined.room.code.length, 6);

  const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await waitMsg(ws2, 'welcome');
  ws2.send(JSON.stringify({ type: 'join_room', code: joined.room.code, name: 'GuestB' }));
  const joined2 = await waitMsg(ws2, 'room_joined');
  assert.equal(joined2.room.members.length, 2);

  ws1.close();
  ws2.close();
  console.log('ALL SQLITE + REST + WEBSOCKET SMOKE TESTS PASSED!');
} finally {
  server.close();
  closeDB();
}
