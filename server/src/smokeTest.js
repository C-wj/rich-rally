// Automated Full-Stack Test: Auth (Guest -> Account) + SQLite + Authoritative Multiplayer PVP + Reconnect
import assert from 'node:assert/strict';
import WebSocket from 'ws';

process.env.DB_PATH = ':memory:';

const { createServerApp } = await import('./index.js');
const { closeDB } = await import('./store.js');
const { WS_CLIENT, WS_SERVER } = await import('../../shared/protocol.js');

const { server, roomManager } = createServerApp({ aiDelayMs: 60, offlineGraceMs: 4000, turnSeconds: 30 });

await new Promise(res => server.listen(0, res));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

async function req(p, opts = {}, token = '') {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(`${base}${p}`, { ...opts, headers });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data };
}

function openWS(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
    const queue = [];
    const waiters = [];
    ws.on('message', raw => {
      const msg = JSON.parse(raw.toString());
      const idx = waiters.findIndex(w => w.pred(msg));
      if (idx >= 0) {
        const [w] = waiters.splice(idx, 1);
        clearTimeout(w.timer);
        w.resolve(msg);
      } else {
        queue.push(msg);
      }
    });
    ws.waitFor = (pred, ms = 4000) => {
      const idx = queue.findIndex(pred);
      if (idx >= 0) return Promise.resolve(queue.splice(idx, 1)[0]);
      return new Promise((res, rej) => {
        const timer = setTimeout(() => rej(new Error('WS wait timeout')), ms);
        waiters.push({ pred, resolve: res, timer });
      });
    };
    ws.sendMsg = (type, payload = {}) => ws.send(JSON.stringify({ type, payload }));
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

try {
  // 1. Health check (includes live room/match stats for safe deploys)
  const health = await req('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.data.db, 'sqlite');
  assert.equal(health.data.live.playingRooms, 0);

  // 2. Guest creation + seamless upgrade to formal account (preserves userId & match stats)
  const g1 = await req('/api/auth/guest', { method: 'POST', body: JSON.stringify({ nickname: '房主小福' }) });
  assert.equal(g1.status, 201);
  assert.equal(g1.data.user.authType, 'guest');
  const guestId = g1.data.user.id;
  let hostToken = g1.data.token;

  // Record a solo match + cloud save as guest
  const m1 = await req('/api/matches', {
    method: 'POST',
    body: JSON.stringify({ win: true, rounds: 9, netWorth: 19800, worldId: 'sunset', difficulty: 'normal', relics: ['gear'], deckSize: 11, upgradedCount: 3 })
  }, hostToken);
  assert.equal(m1.status, 201);
  assert.equal(m1.data.user.wins, 1);

  const sv = await req('/api/saves', { method: 'PUT', body: JSON.stringify({ snapshot: { round: 4, turn: 0, worldId: 'sakura', difficulty: 'casual', tiles: [], players: [] } }) }, hostToken);
  assert.equal(sv.status, 200);

  // Upgrade guest to formal email/password account -> same userId, wins & save preserved!
  const reg = await req('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: 'host@richrally.test', password: 'password123', nickname: '正式房主' })
  }, hostToken);
  assert.equal(reg.status, 201);
  assert.equal(reg.data.user.id, guestId);
  assert.equal(reg.data.user.authType, 'account');
  assert.equal(reg.data.user.wins, 1);
  hostToken = reg.data.token;

  // Login works with email + password
  const loginRes = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'host@richrally.test', password: 'password123' })
  });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.data.user.id, guestId);

  const meRes = await req('/api/auth/me', {}, hostToken);
  assert.equal(meRes.data.hasSave, true);

  // Create second player (guest)
  const g2 = await req('/api/auth/guest', { method: 'POST', body: JSON.stringify({ nickname: '好友阿财' }) });
  const p2Token = g2.data.token;

  // 3. Unauthorized WS is rejected with code 4001
  const badCloseCode = await new Promise(res => {
    const bad = new WebSocket(`ws://127.0.0.1:${port}/ws?token=invalid.token`);
    bad.on('close', code => res(code));
  });
  assert.equal(badCloseCode, 4001);

  // 4. Authoritative Multiplayer Room: Create, Public List, Join, Add AI, Ready, Chat, Emote, Start
  const ws1 = await openWS(hostToken);
  await ws1.waitFor(m => m.type === WS_SERVER.WELCOME);
  ws1.sendMsg(WS_CLIENT.ROOM_CREATE, { worldId: 'sunset', difficulty: 'casual', visibility: 'public' });
  const rCreated = await ws1.waitFor(m => m.type === WS_SERVER.ROOM_STATE);
  const code = rCreated.payload.code;
  assert.equal(code.length, 6);

  const pubRooms = await req('/api/rooms');
  assert.ok(pubRooms.data.rooms.some(r => r.code === code));

  const ws2 = await openWS(p2Token);
  await ws2.waitFor(m => m.type === WS_SERVER.WELCOME);
  ws2.sendMsg(WS_CLIENT.ROOM_JOIN, { code });
  await ws2.waitFor(m => m.type === WS_SERVER.ROOM_STATE && m.payload.seats.filter(Boolean).length === 2);

  ws1.sendMsg(WS_CLIENT.ROOM_ADD_AI);
  await ws1.waitFor(m => m.type === WS_SERVER.ROOM_STATE && m.payload.seats.filter(Boolean).length === 3);

  ws2.sendMsg(WS_CLIENT.ROOM_READY);
  await ws1.waitFor(m => m.type === WS_SERVER.ROOM_STATE && m.payload.seats[1]?.ready === true);

  ws2.sendMsg(WS_CLIENT.ROOM_EMOTE, { emoteId: 'nice' });
  const em = await ws1.waitFor(m => m.type === WS_SERVER.ROOM_EMOTE);
  assert.equal(em.payload.emote.id, 'nice');

  // Start match -> simultaneous starter relic selection + anti-cheat per-seat sanitization
  ws1.sendMsg(WS_CLIENT.ROOM_START, { quickMode: false });
  const snap1 = await ws1.waitFor(m => m.type === WS_SERVER.GAME_SNAPSHOT);
  const snap2 = await ws2.waitFor(m => m.type === WS_SERVER.GAME_SNAPSHOT);
  assert.equal(snap1.payload.phase, 'pick_starter');
  assert.equal(snap1.payload.mySeat, 0);
  assert.equal(snap2.payload.mySeat, 1);
  assert.equal(snap1.payload.starterChoices.length, 3);
  assert.equal(snap2.payload.starterChoices.length, 3);

  // Both pick starter relics -> enters Turn 0 action phase
  ws1.sendMsg(WS_CLIENT.GAME_ACTION, { kind: 'pick_starter', relicId: snap1.payload.starterChoices[0].id });
  ws2.sendMsg(WS_CLIENT.GAME_ACTION, { kind: 'pick_starter', relicId: snap2.payload.starterChoices[0].id });

  const act1 = await ws1.waitFor(m => m.type === WS_SERVER.GAME_SNAPSHOT && m.payload.phase === 'action');
  const act2 = await ws2.waitFor(m => m.type === WS_SERVER.GAME_SNAPSHOT && m.payload.phase === 'action');

  // Verify anti-cheat hand hiding!
  assert.ok(Array.isArray(act1.payload.players[0].hand) && act1.payload.players[0].hand.length >= 3);
  assert.equal(act1.payload.players[1].hand, undefined);
  assert.ok(Array.isArray(act2.payload.players[1].hand));
  assert.equal(act2.payload.players[0].hand, undefined);

  // Player 0 rolls dice -> both clients receive dice & move events
  ws1.sendMsg(WS_CLIENT.GAME_ACTION, { kind: 'roll' });
  const evs2 = await ws2.waitFor(m => m.type === WS_SERVER.GAME_EVENTS && m.payload.events.some(e => e.type === 'dice'));
  assert.ok(evs2.payload.events.some(e => e.type === 'move'));

  // 5. Mid-match Reconnect test: ws2 disconnects & reconnects -> immediately receives active snapshot!
  ws2.close();
  await new Promise(r => setTimeout(r, 120));
  const ws2Re = await openWS(p2Token);
  const welcomeRe = await ws2Re.waitFor(m => m.type === WS_SERVER.WELCOME);
  assert.equal(welcomeRe.payload.activeRoomCode, code);
  const snapRe = await ws2Re.waitFor(m => m.type === WS_SERVER.GAME_SNAPSHOT);
  assert.equal(snapRe.payload.mySeat, 1);

  ws1.close();
  ws2Re.close();
  console.log('1) LOCAL AUTH + SQLITE + AUTHORITATIVE PVP + RECONNECT PASSED!');
} finally {
  roomManager.closeAll();
  server.close();
  closeDB();
}

// 6. Test Unified Upstream Auth SSO Mode (Rich Rally delegating auth to Rummikub-compatible upstream)
{
  const { createServerApp: createUpstreamMock } = await import('./index.js');
  const upstream = createUpstreamMock({ tokenSecret: 'shared-sso-secret-key-2026' });
  await new Promise(res => upstream.server.listen(0, res));
  const upPort = upstream.server.address().port;

  // Add Rummikub's PATCH /api/auth/me alias on the mock upstream so nickname sync is tested identically
  upstream.app.patch('/api/auth/me', (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'unauthorized' });
    res.json({ user: { ...req.user, nickname: req.body?.nickname || req.user.nickname } });
  });

  // Boot a second Rich Rally server pointed at upstream auth
  const downstream = createServerApp({ authUpstreamUrl: `http://127.0.0.1:${upPort}` });
  await new Promise(res => downstream.server.listen(0, res));
  const downPort = downstream.server.address().port;

  try {
    const h = await fetch(`http://127.0.0.1:${downPort}/api/health`).then(r => r.json());
    assert.equal(h.authMode, 'upstream');

    // Create guest directly on Rummikub upstream, then use that EXACT token on Rich Rally!
    const upGuest = await fetch(`http://127.0.0.1:${upPort}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: '拉密老玩家' })
    }).then(r => r.json());
    assert.ok(upGuest.token);

    // Rich Rally immediately recognizes the Rummikub token & auto-syncs user into its local DB!
    const downMe = await fetch(`http://127.0.0.1:${downPort}/api/auth/me`, {
      headers: { Authorization: `Bearer ${upGuest.token}` }
    }).then(r => r.json());
    assert.equal(downMe.user.id, upGuest.user.id);
    assert.equal(downMe.user.nickname, '拉密老玩家');

    // Authenticated WS on Rich Rally accepts the Rummikub token directly!
    const ssoWs = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${downPort}/ws?token=${encodeURIComponent(upGuest.token)}`);
      ws.on('message', raw => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === WS_SERVER.WELCOME) {
          assert.equal(msg.payload.userId, upGuest.user.id);
          ws.close();
          resolve(true);
        }
      });
      ws.on('error', reject);
    });
    assert.equal(ssoWs, true);
    console.log('2) UNIFIED UPSTREAM SSO AUTH + WS VERIFICATION PASSED!');
  } finally {
    downstream.roomManager.closeAll();
    downstream.server.close();
    upstream.roomManager.closeAll();
    upstream.server.close();
    closeDB();
  }
}
