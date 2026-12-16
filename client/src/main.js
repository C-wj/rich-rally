import './style.css';
import {
  N_TILES, START_CASH, SALARY, RENT_RATES, LEVEL_NAMES,
  WORLDS, ZONES, BOARD_LAYOUT, CHARS, RELICS, CARDS_DB,
  ALL_CARD_IDS, STARTER_IDS, RARITY_COL, getRelic
} from '@shared/gameData.js';
import { sfx, toggleSound } from './audio.js';
import { api, createRoomSocket } from './api.js';
import { Scene3D } from './scene3d.js';

const $ = s => document.querySelector(s);
const fmt = n => Math.round(n).toLocaleString('en-US');
const rand = n => Math.floor(Math.random() * n);
const shuffle = arr => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const AUTO = new URLSearchParams(location.search).has('auto');

let UID = 1;
let worldIdx = 0;
let difficulty = 'casual';
let playerName = localStorage.getItem('rr_player_name') || '小福';
let backendOnline = false;
let S = null;
let GEN = 0;
let activeRoomSock = null;

$('#playerNameInput').value = playerName;

function makeCard(id, up = false) { return { uid: UID++, id, up }; }
function cardSpec(inst) {
  const b = CARDS_DB[inst.id];
  return { ...b, uid: inst.uid, up: inst.up, displayName: inst.up ? `${b.name}+` : b.name, cost: inst.up ? b.upCost : b.cost, desc: inst.up ? b.upDesc : b.desc };
}

// ---------- STATE HELPERS ----------
const cur = () => S.players[S.turn];
const alive = () => S.players.filter(p => !p.dead);
const hasRelic = (p, rid) => p.relics.includes(rid);
const buyPrice = (p, t) => Math.max(200, Math.round(t.price * (hasRelic(p, 'builder') ? 0.75 : 1) / 10) * 10 - (p.tempBuyDisc || 0));
const upCost = (p, t) => Math.round(t.price * 0.5 * (hasRelic(p, 'builder') ? 0.75 : 1) / 10) * 10;
const worth = p => p.cash - p.debt + S.tiles.filter(t => t.owner === p.id).reduce((s, t) => s + t.price + t.level * Math.round(t.price * 0.5), 0);
const inflation = () => 1 + Math.floor((S.round - 1) / 5) * 0.5;
function rentAt(t, lv, ownerObj) {
  const o = ownerObj || (t.owner >= 0 ? S.players[t.owner] : null);
  const mono = o && S.tiles.filter(x => x.type === 'p' && x.zone === t.zone).every(x => x.owner === o.id);
  let rMult = 1;
  if (o && hasRelic(o, 'rent_king')) rMult += 0.35;
  if (o && hasRelic(o, 'wallst') && o.debt > 0) rMult += 0.40;
  return Math.round(t.price * RENT_RATES[lv] * (mono ? 2 : 1) * rMult * inflation() / 10) * 10;
}
const rentOf = t => rentAt(t, t.level);
const nm = p => `<b style="color:${p.color}">${p.name}</b>`;
const wait = ms => { const g = GEN; return new Promise((res, rej) => setTimeout(() => g === GEN ? res() : rej('stale'), AUTO ? ms * 0.1 : ms)); };
const onErr = e => { if (e !== 'stale') { console.error(e); toast('出错：' + (e && e.message)); } };

// ---------- 3D SCENE INSTANCE ----------
const scene3d = new Scene3D($('#glWrap'), {
  getState: () => S,
  getRentOf: t => rentOf(t),
  isValidTarget: (kind, t) => validTarget(kind, t),
  onTileClick: i => onTileClick(i)
});

// ---------- DECK ENGINE ----------
function drawCards(p, count) {
  for (let k = 0; k < count; k++) {
    if (p.hand.length >= 5) break;
    if (!p.draw.length) {
      if (!p.discard.length) break;
      p.draw = shuffle(p.discard); p.discard = [];
    }
    p.hand.push(p.draw.pop());
  }
}
function discardCardFromHand(p, handIdx, fromEffect = false) {
  const [inst] = p.hand.splice(handIdx, 1);
  p.discard.push(inst);
  if (fromEffect && hasRelic(p, 'recycler')) {
    p.cash += 450;
    if (!p.recyclerEnergyUsed) { p.recyclerEnergyUsed = true; p.energy += 1; toast('♻️ 回收印钞机：弃牌得 ¥450 且 +1⚡！'); }
    else toast('♻️ 回收印钞机：弃牌得 ¥450！');
  }
  return inst;
}
function discardHand(p) { while (p.hand.length) p.discard.push(p.hand.pop()); }
function addCardToDeck(p, id) {
  const inst = makeCard(id, hasRelic(p, 'anvil'));
  p.deck.push(inst); p.discard.push(inst);
  return inst;
}
function removeCardInstance(p, uid) {
  const i = p.deck.findIndex(c => c.uid === uid);
  if (i < 0) return null;
  const [inst] = p.deck.splice(i, 1);
  p.draw = p.draw.filter(c => c.uid !== uid);
  p.hand = p.hand.filter(c => c.uid !== uid);
  p.discard = p.discard.filter(c => c.uid !== uid);
  return inst;
}

// ---------- UI HELPERS ----------
function toast(html) {
  const box = $('#toasts'), d = document.createElement('div');
  d.className = 'toast'; d.innerHTML = html;
  box.appendChild(d);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => d.classList.add('out'), 2100);
  setTimeout(() => d.remove(), 2400);
}
function floatText(tileIdx, text, kind = 'gain') {
  const layer = $('#fxLayer');
  if (!layer || !scene3d || !scene3d.inMatch) return;
  const pt = scene3d.projectTileToScreen(tileIdx, 1.75);
  const el = document.createElement('div');
  el.className = `fx-float ${kind}`;
  el.textContent = text;
  el.style.left = `${Math.round(pt.x)}px`;
  el.style.top = `${Math.round(pt.y)}px`;
  layer.appendChild(el);
  setTimeout(() => el.remove(), 1150);
}
function modal({ title, color, body, buttons }) {
  const g = GEN;
  return new Promise(res => {
    const m = $('#modal');
    m.innerHTML = `<div class="mhead" style="--mc:${color || '#23295c'};--mcl:${color || '#3b448c'}">${title}</div>
      <div class="mbody">${body}</div>
      <div class="mbtns">${buttons.map(b => `<button class="btn ${b.kind || ''}" data-v="${b.v}">${b.label}</button>`).join('')}</div>`;
    $('#mask').classList.add('show');
    m.querySelectorAll('[data-v]').forEach(el => el.onclick = () => {
      if (el.disabled || g !== GEN) return;
      $('#mask').classList.remove('show');
      res(el.dataset.v);
    });
  });
}
function showTip(text) { $('#tipText').textContent = text; $('#tip').classList.add('show'); }
function hideTip() { $('#tip').classList.remove('show'); }

const CHAR_ICONS = ['🧢', '🎩', '🎀', '🐱'];
function renderHUD() {
  if (!S) return;
  const me = S.players[0];
  $('#roundHead').textContent = `第 ${S.round} 回合`;
  $('#inflHead').textContent = `租金 ×${inflation()}`;
  $('#scoreList').innerHTML = S.players.map(p => {
    const n = S.tiles.filter(t => t.owner === p.id).length;
    return `<div class="score-row ${p.id === S.turn && !S.over ? 'active' : ''} ${p.dead ? 'dead' : ''}">
      <span class="sr-dot" style="background:${p.color}">${CHAR_ICONS[p.id % 4]}</span>
      <span class="sr-name">${p.name}${p.human ? '(你)' : ''}${p.jail ? '🔒' : ''}${p.shields > 0 ? '🛡️' : ''}</span>
      <span class="sr-cash">${p.dead ? '破产' : fmt(p.cash)}</span>
      <span class="sr-prop">${n}地</span>
    </div>`;
  }).join('');

  $('#energyText').textContent = `${me.energy} / ${me.maxEnergy}`;
  $('#energyFill').style.width = `${Math.min(100, Math.round(me.energy / Math.max(1, me.maxEnergy) * 100))}%`;
  $('#pileText').textContent = `抽${me.draw.length} · 弃${me.discard.length}`;
  $('#shieldText').textContent = `🛡️ ${me.shields}层`;

  const cp = cur();
  $('#tcOrb').style.background = cp.color;
  $('#tcText').textContent = S.over ? '对局结束' : `${cp.name} · ${cp.human ? '你的回合' : 'AI思考中…'}`;

  const upCnt = me.deck.filter(c => c.up).length;
  $('#viewDeckBtn').textContent = `📚 牌库 (${me.deck.length}${upCnt ? `·${upCnt}+` : ''})`;

  $('#relicsRow').innerHTML = me.relics.map(rid => {
    const r = getRelic(rid);
    return `<span class="relic-chip clickable" data-rid="${rid}" title="${r.desc}">${r.ico} ${r.name}</span>`;
  }).join('') + (me.debt > 0 ? `<span class="debt-badge">💳 债¥${fmt(me.debt)}</span>` : '');

  const can = S.phase === 'human';
  $('#handDock').innerHTML = me.hand.map((inst, idx) => {
    const c = cardSpec(inst);
    const dis = !can || me.energy < c.cost;
    const typeCol = c.kind === 'move' ? '#2563eb' : (c.isAttack ? '#ef4444' : '#10b981');
    const typeLbl = c.kind === 'move' ? '移动' : (c.isAttack ? '破坏' : '策略');
    return `<button class="rcard ${c.up ? 'upgraded' : ''}" data-hidx="${idx}" style="--rb:${RARITY_COL[c.rarity]};--rt:${typeCol}" ${dis ? 'disabled' : ''}>
      <span class="rcard-cost">${c.cost}</span>
      <span class="rcard-type">${typeLbl}</span>
      <span class="rcard-ico">${c.ico}</span>
      <span class="rcard-name">${c.displayName}</span>
      <span class="rcard-desc">${c.desc}</span>
    </button>`;
  }).join('');

  const rb = $('#rollBtn');
  rb.disabled = !can;
  rb.classList.toggle('ready', can);
  scene3d.updateBeacons();
}

// ---------- BACKEND SYNC (Profile, Cloud Save, Leaderboard, WS Lobby) ----------
async function syncBackendProfile() {
  const dot = $('#serverDot');
  try {
    await api.health();
    backendOnline = true;
    dot.textContent = '● 在线服务';
    dot.className = 'server-dot online';
    const data = await api.getProfile(playerName);
    $('#profileStat').textContent = `🏆${data.profile.wins}胜 · 💎${data.profile.diamonds}`;
    const resumeBtn = $('#resumeSaveBtn');
    if (data.hasSave) {
      resumeBtn.style.display = '';
      resumeBtn.textContent = `📂 续玩 (第${data.saveMeta.round}轮)`;
    } else {
      resumeBtn.style.display = 'none';
    }
  } catch {
    backendOnline = false;
    dot.textContent = '● 单机离线';
    dot.className = 'server-dot offline';
    $('#resumeSaveBtn').style.display = 'none';
  }
}

async function saveToCloud() {
  if (!backendOnline) return toast('当前为离线模式，无法使用云存档');
  if (!S || S.over) return;
  try {
    const snapshot = {
      round: S.round,
      turn: S.turn,
      worldId: WORLDS[worldIdx].id,
      difficulty,
      tiles: S.tiles,
      players: S.players
    };
    const res = await api.saveCloud(playerName, snapshot);
    sfx.coin();
    toast(`💾 云存档已保存（第 ${res.round} 回合）`);
  } catch (e) {
    toast(`存档失败：${e.message}`);
  }
}

async function resumeFromCloud() {
  try {
    const slot = await api.loadCloud(playerName);
    const snap = slot.snapshot;
    const wi = WORLDS.findIndex(w => w.id === snap.worldId);
    if (wi >= 0) { worldIdx = wi; applyWorldUI(); }
    difficulty = snap.difficulty || 'casual';
    GEN++;
    scene3d.setInMatch(true);
    $('#titleScreen').classList.add('hidden');
    $('#hudShell').classList.add('visible');
    $('#viewDeckBtn').style.display = '';
    $('#saveCloudBtn').style.display = '';
    S = {
      round: snap.round,
      turn: snap.turn,
      phase: 'human',
      target: null,
      targetCardIdx: -1,
      over: false,
      hl: -1,
      tiles: snap.tiles,
      players: snap.players
    };
    UID = Math.max(UID, ...S.players[0].deck.map(c => c.uid + 1));
    scene3d.buildTiles();
    scene3d.buildPlayers();
    scene3d.syncPlayers();
    renderHUD();
    toast(`📂 已恢复云端存档（第 ${S.round} 回合）！`);
  } catch (e) {
    toast(`读档失败：${e.message}`);
  }
}

async function openLeaderboardModal() {
  if (!backendOnline) return toast('后端未连接，启动 npm run dev 后可查看全服排行榜');
  try {
    const data = await api.getLeaderboard(12);
    const rows = data.recentMatches.length
      ? data.recentMatches.map((m, i) => `
        <div class="rk">
          <span>#${i + 1} ${m.win ? '🏆' : '💥'} ${m.playerName} · ${m.rounds}轮</span>
          <span style="color:#ffd426">¥${fmt(m.netWorth)} (${m.deckSize}卡/${m.upgradedCount}+)</span>
        </div>`).join('')
      : `<div class="center muted" style="padding:18px 0">暂无对局记录，快打完一局冲榜吧！</div>`;
    await modal({
      title: '🏆 富豪排行榜（后端持久化战绩）',
      color: '#b45309',
      body: `<div style="max-height:300px;overflow-y:auto">${rows}</div>`,
      buttons: [{ label: '关闭', kind: 'primary', v: 'x' }]
    });
  } catch (e) {
    toast(`拉取榜单失败：${e.message}`);
  }
}

function openLobbyModal() {
  if (!backendOnline) return toast('后端未连接，请先启动后端服务');
  if (activeRoomSock) { activeRoomSock.close(); activeRoomSock = null; }

  let myClientId = null;
  let currentRoom = null;
  const chatLines = [];

  const renderLobby = () => {
    const m = $('#modal');
    const body = !currentRoom
      ? `<div class="muted center">通过 WebSocket 实时创建或加入好友联机房间</div>
         <div class="lobby-input-row">
           <input id="roomCodeInput" class="lobby-input" maxlength="6" placeholder="输入 6 位房间码" />
           <button class="btn cyan" id="joinRoomBtn" style="flex:none;padding:0 16px">加入房间</button>
         </div>
         <div class="mbtns" style="padding:8px 0 4px">
           <button class="btn primary" id="createRoomBtn">✨ 创建联机房间</button>
           <button class="btn" id="closeLobbyBtn">返回</button>
         </div>`
      : `<div class="center" style="font-size:16px;font-weight:900;color:#ffd426">房间码：${currentRoom.code}</div>
         <div class="muted center" style="margin:4px 0 8px">地图：${WORLDS.find(w => w.id === currentRoom.worldId)?.name || '落日海港'} · 人数 ${currentRoom.members.length}/4</div>
         ${currentRoom.members.map(mb => `<div class="rk"><span>${mb.id === currentRoom.hostId ? '👑 ' : '👤 '}${mb.name}</span><span style="color:${mb.ready ? '#4ade80' : '#94a3b8'}">${mb.ready ? '已准备' : '未准备'}</span></div>`).join('')}
         <div class="chat-box" id="lobbyChat">${chatLines.map(l => `<div>${l}</div>`).join('') || '<div class="muted">等待好友加入，发送消息实时同步…</div>'}</div>
         <div class="lobby-input-row">
           <input id="chatInput" class="lobby-input" style="text-transform:none" placeholder="发条房间消息…" />
           <button class="btn cyan" id="sendChatBtn" style="flex:none;padding:0 14px">发送</button>
         </div>
         <div class="mbtns" style="padding:6px 0 4px">
           ${currentRoom.hostId === myClientId
             ? `<button class="btn primary" id="startRoomBtn">🚀 同步开局</button>`
             : `<button class="btn green" id="readyRoomBtn">✓ 准备 / 取消</button>`}
           <button class="btn" id="leaveRoomBtn">离开房间</button>
         </div>`;

    m.innerHTML = `<div class="mhead" style="--mc:#1d4ed8;--mcl:#3b82f6">🌐 实时 WebSocket 联机大厅</div><div class="mbody">${body}</div>`;
    $('#mask').classList.add('show');

    if (!currentRoom) {
      $('#createRoomBtn').onclick = () => activeRoomSock.send({ type: 'create_room', name: playerName, worldId: WORLDS[worldIdx].id, difficulty });
      $('#joinRoomBtn').onclick = () => {
        const code = ($('#roomCodeInput').value || '').trim().toUpperCase();
        if (code) activeRoomSock.send({ type: 'join_room', code, name: playerName });
      };
      $('#closeLobbyBtn').onclick = () => { if (activeRoomSock) activeRoomSock.close(); $('#mask').classList.remove('show'); };
    } else {
      const sendChat = () => {
        const txt = ($('#chatInput').value || '').trim();
        if (txt) { activeRoomSock.send({ type: 'chat', text: txt }); $('#chatInput').value = ''; }
      };
      $('#sendChatBtn').onclick = sendChat;
      $('#chatInput').onkeydown = e => { if (e.key === 'Enter') sendChat(); };
      if ($('#startRoomBtn')) $('#startRoomBtn').onclick = () => activeRoomSock.send({ type: 'start_match' });
      if ($('#readyRoomBtn')) $('#readyRoomBtn').onclick = () => activeRoomSock.send({ type: 'toggle_ready' });
      $('#leaveRoomBtn').onclick = () => { activeRoomSock.send({ type: 'leave_room' }); currentRoom = null; renderLobby(); };
    }
  };

  activeRoomSock = createRoomSocket(ev => {
    if (ev.type === 'welcome') { myClientId = ev.clientId; renderLobby(); }
    else if (ev.type === 'room_joined' || ev.type === 'room_update') { currentRoom = ev.room; renderLobby(); }
    else if (ev.type === 'chat') { chatLines.push(`<b>${ev.from}</b>: ${ev.text}`); renderLobby(); }
    else if (ev.type === 'error') { toast(`⚠️ ${ev.message}`); }
    else if (ev.type === 'match_started') {
      const wi = WORLDS.findIndex(w => w.id === ev.worldId);
      if (wi >= 0) { worldIdx = wi; applyWorldUI(); }
      difficulty = ev.difficulty || 'casual';
      $('#mask').classList.remove('show');
      toast(`🌐 联机房间 ${ev.room.code} 同步开局！`);
      startGame(false).catch(onErr);
    }
  });
}

// ---------- MATCH SETUP & GAME LOOP ----------
function setupEmptyState() {
  S = {
    round: 1, turn: 0, phase: 'busy', target: null, targetCardIdx: -1, over: false, hl: -1,
    tiles: BOARD_LAYOUT.map((l, i) => l[0] === 'p'
      ? { i, type: 'p', zone: l[1], name: l[2], price: l[3], owner: -1, level: 0, block: false }
      : { i, type: l[0], name: l[1], block: false }),
    players: CHARS.map((c, i) => {
      const deck = STARTER_IDS.map(id => makeCard(id, false));
      const bonusAI = difficulty === 'master' ? 2000 : (difficulty === 'normal' ? 800 : 0);
      return {
        ...c, id: i, name: i === 0 ? playerName : c.name, human: i === 0,
        cash: START_CASH + (i === 0 ? 0 : bonusAI), debt: 0, pos: 0, jail: 0, dead: false,
        shields: 0, energy: 2, maxEnergy: 2, playedThisTurn: 0, recyclerEnergyUsed: false, tempBuyDisc: 0,
        relics: [], deck, draw: shuffle(deck), hand: [], discard: []
      };
    })
  };
  S.players.slice(1).forEach(ai => ai.relics.push(RELICS[rand(RELICS.length)].id));
  window.__S = S;
  scene3d.buildTiles();
  scene3d.buildPlayers();
  scene3d.syncPlayers();
  renderHUD();
}

async function startGame(quickMode = false) {
  GEN++;
  scene3d.setInMatch(true);
  $('#titleScreen').classList.add('hidden');
  $('#hudShell').classList.add('visible');
  $('#viewDeckBtn').style.display = '';
  $('#saveCloudBtn').style.display = '';
  $('#mask').classList.remove('show');
  hideTip();
  setupEmptyState();

  if (!AUTO && !quickMode) {
    await pickRelicModal(S.players[0], '🎁 选择本局初始遗物', '5 大肉鸽流派（弃牌/杠杆/收购/跑圈/反伤），塑造专属构筑！');
  } else {
    S.players[0].relics.push(RELICS[rand(RELICS.length)].id);
  }
  renderHUD();
  toast('开局！打出手牌连招，再掷骰子或用移动牌前进！');
  startTurn().catch(onErr);
}

// ---------- ROGUELIKE MODALS ----------
async function pickRelicModal(p, title, subtitle) {
  const avail = shuffle(RELICS.filter(r => !p.relics.includes(r.id))).slice(0, 3);
  if (!avail.length) { p.cash += 1500; toast('遗物已满，改领 ¥1,500！'); return; }
  const v = await modal({
    title, color: '#d97706',
    body: `<div class="muted center" style="margin-bottom:9px">${subtitle}</div>
      <div class="pick-grid">${avail.map(r => `
        <button class="pick-card" data-v="${r.id}" style="--pb:#ffd426;--pt:#ffd426">
          <span class="pick-ico">${r.ico}</span>
          <span class="pick-name">${r.name}</span>
          <span class="pick-tag">${r.style}</span>
          <span class="pick-desc">${r.desc}</span>
        </button>`).join('')}</div>`,
    buttons: []
  });
  if (v) { p.relics.push(v); sfx.coin(); const r = getRelic(v); toast(`获得遗物 ${r.ico} <b>${r.name}</b>！`); renderHUD(); }
}

async function draftCardModal(p, title, subtitle) {
  const picks = shuffle(ALL_CARD_IDS).slice(0, 3).map(id => CARDS_DB[id]);
  const autoUp = hasRelic(p, 'anvil');
  const v = await modal({
    title, color: '#6d28d9',
    body: `<div class="muted center" style="margin-bottom:9px">${subtitle}${autoUp ? '（⚒️大师铁砧：自动强化+！）' : ''}</div>
      <div class="pick-grid">${picks.map(c => `
        <button class="pick-card" data-v="${c.id}" style="--pb:${autoUp ? '#34d399' : RARITY_COL[c.rarity]};--pt:${RARITY_COL[c.rarity]}">
          <span class="pick-ico">${c.ico}</span>
          <span class="pick-name" style="${autoUp ? 'color:#6ee7b7' : ''}">${c.name}${autoUp ? '+' : ''}</span>
          <span class="pick-tag">⚡${autoUp ? c.upCost : c.cost}</span>
          <span class="pick-desc">${autoUp ? c.upDesc : c.desc}</span>
        </button>`).join('')}</div>`,
    buttons: [{ label: '跳过（改领 ¥600）', v: 'skip' }]
  });
  if (v === 'skip') { p.cash += 600; sfx.coin(); toast('跳过选牌，获得 ¥600'); }
  else if (CARDS_DB[v]) { const inst = addCardToDeck(p, v); sfx.coin(); toast(`入库 ${CARDS_DB[v].ico} <b>${inst.up ? CARDS_DB[v].name + '+' : CARDS_DB[v].name}</b>！`); }
  renderHUD();
}

async function forgeUpgradeModal(p, cost = 0) {
  const cands = p.deck.filter(c => !c.up);
  if (!cands.length) { p.cash += 800; toast('⚒️ 牌库已全强化！改领 ¥800'); return; }
  const v = await modal({
    title: cost ? `⚒️ 锻造升级卡牌（¥${fmt(cost)}）` : '⚒️ 锻造炉 · 免费强化 1 张牌！',
    color: '#ea580c',
    body: `<div class="muted center" style="margin-bottom:8px">点击任意卡牌永久强化为绿色「+」版本：</div>
      <div class="deck-list">${cands.map(inst => {
        const b = CARDS_DB[inst.id];
        return `<div class="deck-mini clickable forgeable" data-v="${inst.uid}">
          <span style="font-size:18px">${b.ico}</span>
          <b>${b.name} → <span style="color:#6ee7b7">${b.name}+</span></b>
          <small>⚡${b.cost}→⚡${b.upCost} · ${b.upDesc}</small>
        </div>`;
      }).join('')}</div>`,
    buttons: [{ label: '取消', v: 'x' }]
  });
  if (v !== 'x') {
    const inst = p.deck.find(c => c.uid === +v);
    if (inst && p.cash >= cost) {
      if (cost > 0) p.cash -= cost;
      inst.up = true; sfx.build();
      toast(`⚒️ 锻造成功！<b>${CARDS_DB[inst.id].name}+</b> 已强化！`);
      renderHUD();
    }
  }
}

async function showDeckModal(burnMode = false) {
  const me = S.players[0];
  const v = await modal({
    title: burnMode ? '🔥 焚毁精简卡组（¥600）' : `📚 我的肉鸽牌库（${me.deck.length}张）`,
    color: burnMode ? '#be123c' : '#3730a3',
    body: `<div class="muted center" style="margin-bottom:8px">${burnMode ? '点击永久移除 1 张弱牌，提高核心连招概率' : `抽牌堆 ${me.draw.length} · 手牌 ${me.hand.length} · 弃牌堆 ${me.discard.length}`}</div>
      <div class="deck-list">${me.deck.map(inst => {
        const c = cardSpec(inst);
        return `<div class="deck-mini ${c.up ? 'is-up' : ''} ${burnMode ? 'clickable burnable' : ''}" ${burnMode ? `data-v="${inst.uid}"` : ''}>
          <span style="font-size:18px">${c.ico}</span>
          <b>${c.displayName} (⚡${c.cost})</b>
          <small>${c.desc}</small>
        </div>`;
      }).join('')}</div>`,
    buttons: [{ label: '关闭', v: 'x' }]
  });
  if (burnMode && v !== 'x' && me.cash >= 600 && me.deck.length > 4) {
    me.cash -= 600;
    const rm = removeCardInstance(me, +v);
    if (rm) toast(`🔥 已移除 ${CARDS_DB[rm.id].name}！`);
    renderHUD();
  }
}

// ---------- TURN ENGINE ----------
async function startTurn() {
  if (S.over) return;
  const p = cur();
  S.phase = 'busy';
  p.playedThisTurn = 0; p.recyclerEnergyUsed = false; p.tempBuyDisc = 0;
  p.maxEnergy = 2 + (hasRelic(p, 'gambler') ? 1 : 0) + (hasRelic(p, 'wallst') && p.debt > 0 ? 1 : 0);
  p.energy = p.maxEnergy;
  renderHUD();

  if (p.jail > 0) {
    p.jail--; toast(`${nm(p)} 在监狱休整，跳过本回合`);
    await wait(750); return endTurn();
  }
  if (p.human && !AUTO) {
    drawCards(p, hasRelic(p, 'gambler') ? 4 : 3);
    S.phase = 'human'; renderHUD(); return;
  }
  await wait(440);
  await aiPlayCards(p);
  await rollAndMove(p);
}

async function aiPlayCards(p) {
  if (Math.random() < 0.35) {
    const tg = S.tiles.filter(t => t.type === 'p' && t.owner >= 0 && t.owner !== p.id && t.level > 0).sort((a, b) => b.level - a.level)[0];
    if (tg && Math.random() < 0.42) {
      tg.level--; scene3d.updateTile(tg.i); sfx.pay();
      scene3d.burstExplosion(tg.i);
      floatText(tg.i, '💣 拆毁!', 'loss');
      toast(`${nm(p)} 拆毁了 ${tg.name} 一层建筑！`);
      triggerBomberRelic(p); triggerSharkRelic(p);
      renderHUD(); await wait(500);
    } else if (Math.random() < 0.36) {
      const foes = alive().filter(o => o !== p);
      if (foes.length) {
        const t = S.tiles[(foes[rand(foes.length)].pos + 2 + rand(4)) % N_TILES];
        if (validTarget('block', t)) {
          t.block = true; scene3d.updateTile(t.i);
          floatText(t.i, '🚧 路障!', 'info');
          toast(`${nm(p)} 在 ${t.name} 放了路障！`);
          triggerBomberRelic(p); renderHUD(); await wait(460);
        }
      }
    }
  }
}

function triggerBomberRelic(p) {
  if (!hasRelic(p, 'bomber')) return;
  const foes = alive().filter(o => o !== p);
  if (!foes.length) return;
  const victim = foes[rand(foes.length)];
  const dmg = Math.min(700, victim.cash);
  victim.cash -= dmg;
  toast(`💣 爆破专家证：${nm(victim)} 额外失 ¥${fmt(dmg)}！`);
}
function triggerSharkRelic(p) {
  if (!hasRelic(p, 'shark')) return;
  p.cash += 900; toast(`🦈 资本巨鳄牙：${nm(p)} 获赏金 ¥900！`);
}

let diceOverlayTimer = null;
const DIE_PIPS_SVG = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[26, 26], [50, 50], [74, 74]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]],
  6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]]
};
function renderDieSvg(val) {
  const n = Math.max(1, Math.min(6, Math.round(val)));
  const isRed = n === 1 || n === 4;
  const r = n === 1 ? 12.5 : 8.8;
  const pips = DIE_PIPS_SVG[n].map(([x, y]) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${isRed ? '#ef233c' : '#141736'}"/><circle cx="${x - r * 0.28}" cy="${y - r * 0.28}" r="${r * 0.26}" fill="rgba(255,255,255,0.4)"/>`
  ).join('');
  return `<svg class="die-svg" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
    <rect x="4" y="4" width="92" height="92" rx="20" fill="#fffdf8" stroke="#141736" stroke-width="7"/>
    <rect x="11" y="11" width="78" height="78" rx="14" fill="none" stroke="#e2e8f0" stroke-width="2.5"/>
    ${pips}
  </svg>`;
}
function showDiceOverlay(faces, labelHtml, state = 'landed') {
  const el = $('#diceOverlay');
  if (!el) return;
  if (diceOverlayTimer) { clearTimeout(diceOverlayTimer); diceOverlayTimer = null; }
  el.innerHTML = `<div class="dice-row">${faces.map(renderDieSvg).join('')}</div>${labelHtml ? `<div class="dice-badge">${labelHtml}</div>` : ''}`;
  el.className = `dice-overlay show ${state}`;
}
function hideDiceOverlay(delay = 0) {
  const el = $('#diceOverlay');
  if (!el) return;
  if (diceOverlayTimer) { clearTimeout(diceOverlayTimer); diceOverlayTimer = null; }
  if (delay <= 0) { el.className = 'dice-overlay'; return; }
  diceOverlayTimer = setTimeout(() => { el.className = 'dice-overlay'; diceOverlayTimer = null; }, delay);
}

async function rollAndMove(p, forcedSteps = null, showDice = true) {
  S.phase = 'busy'; renderHUD();
  const baseRoll = forcedSteps !== null ? forcedSteps : (1 + rand(6));
  const gearBonus = (forcedSteps === null && hasRelic(p, 'gear')) ? 1 : 0;
  const v = baseRoll + gearBonus;
  const faces = baseRoll > 6
    ? [Math.min(6, Math.ceil(baseRoll / 2)), Math.max(1, Math.min(6, baseRoll - Math.min(6, Math.ceil(baseRoll / 2))))]
    : [Math.max(1, Math.min(6, baseRoll))];

  if (showDice && v > 0) {
    sfx.dice();
    scene3d.setDiceSpin(true, faces[0]);
    const g = GEN;
    const spinTick = setInterval(() => {
      if (g !== GEN) { clearInterval(spinTick); hideDiceOverlay(); return; }
      const randFaces = faces.map(() => 1 + rand(6));
      showDiceOverlay(randFaces, `${nm(p)} 掷骰中…`, 'rolling');
    }, 85);
    showDiceOverlay(faces.map(() => 1 + rand(6)), `${nm(p)} 掷骰中…`, 'rolling');
    try {
      await wait(620);
    } finally {
      clearInterval(spinTick);
    }
    scene3d.setDiceSpin(false, faces[0]);
    const badgeText = gearBonus
      ? `${nm(p)} 掷出 <b>${baseRoll}</b> + 1⚙️ = <b>${v}</b> 步`
      : (faces.length > 1 ? `${nm(p)} 双骰 <b>${faces[0]}+${faces[1]} = ${v}</b> 步` : `${nm(p)} 掷出 <b>${v}</b> 点`);
    showDiceOverlay(faces, badgeText, 'landed');
    await wait(340);
    hideDiceOverlay(680);
  }
  if (gearBonus) toast(`⚙️ 幸运齿轮：步数 +1 → <b>${v}</b> 格！`);
  if (forcedSteps === null) toast(`${nm(p)} 掷出 <b>${v}</b> 点`);
  if (v > 0) await move(p, v);
  await land(p);
  await wait(300);
  endTurn();
}

async function move(p, steps) {
  let passedStart = false;
  for (let s = 0; s < steps; s++) {
    p.pos = (p.pos + 1) % N_TILES;
    sfx.hop();
    scene3d.syncPlayers(p.id);
    if (p.pos === 0) {
      passedStart = true;
      const sal = SALARY * (hasRelic(p, 'double_sal') ? 2 : 1);
      p.cash += sal; sfx.coin();
      scene3d.burstCoins(0, 16);
      floatText(0, `+¥${fmt(sal)}`, 'gain');
      toast(`${nm(p)} 经过起点，领薪 ¥${fmt(sal)}`);
      if (p.debt > 0) {
        const rep = Math.min(600, p.debt);
        p.debt -= rep;
        toast(`💳 ${nm(p)} 偿还贷款 ¥${fmt(rep)}`);
        await pay(p, rep, null);
      }
    }
    renderHUD();
    await wait(190);
    const t = S.tiles[p.pos];
    if (t.block) {
      t.block = false; scene3d.updateTile(t.i); sfx.pay();
      scene3d.burstExplosion(t.i);
      floatText(t.i, '🚧 拦停!', 'loss');
      if (s < steps - 1) { toast(`${nm(p)} 被路障拦下了！`); break; }
    }
  }
  if (passedStart && !p.dead && p.human && !AUTO) {
    await draftCardModal(p, '🎉 绕圈奖励 · 扩充肉鸽卡组', '绕完 36 格海港大圈！挑 1 张卡牌入库：');
  } else if (passedStart && !p.human && !p.dead && p.relics.length < 3 && Math.random() < 0.45) {
    const avail = RELICS.filter(r => !p.relics.includes(r.id));
    if (avail.length) p.relics.push(avail[rand(avail.length)].id);
  }
}

async function land(p) {
  if (p.dead) return;
  const t = S.tiles[p.pos];
  S.hl = p.pos; renderHUD();
  await wait(200);
  if (t.type === 'p') await landProp(p, t);
  else if (t.type === 'start') {
    const bonus = 1000 * (hasRelic(p, 'double_sal') ? 2 : 1);
    p.cash += bonus; sfx.coin(); toast(`${nm(p)} 停在起点，额外奖 ¥${fmt(bonus)}`);
  } else if (t.type === 'chance') await chance(p);
  else if (t.type === 'tax') {
    const n = S.tiles.filter(x => x.owner === p.id).length;
    let amt = Math.max(500, n * 300) * (t.name === '奢侈税' ? 2 : 1);
    if (hasRelic(p, 'aegis')) amt = Math.round(amt * 0.7);
    if (p.human && !AUTO) await modal({ title: `💸 ${t.name}`, color: '#6d28d9', body: `<div class="center"><div class="muted">按持有地产缴税（${n} 块）</div><div class="big">-¥${fmt(amt)}</div></div>`, buttons: [{ label: '缴税', kind: 'primary', v: 'ok' }] });
    await pay(p, amt, null);
  } else if (t.type === 'shop') await rogueShop(p);
  else if (t.type === 'forge') {
    if (p.human && !AUTO) await forgeUpgradeModal(p, 0);
    else toast(`${nm(p)} 在锻造炉强化了卡组`);
  } else if (t.type === 'jail') {
    p.jail = 1; sfx.pay(); toast(`${nm(p)} 进了监狱，暂停一回合`);
  } else if (t.type === 'park') {
    if (p.human && !AUTO) await pickRelicModal(p, '🎁 遗物亭秘宝！', '开启秘宝箱！任选 1 件遗物：');
    else {
      const avail = RELICS.filter(r => !p.relics.includes(r.id));
      if (avail.length && p.relics.length < 4) p.relics.push(avail[rand(avail.length)].id);
    }
  } else if (t.type === 'bank') {
    if (p.human && !AUTO) {
      const v = await modal({
        title: '🏦 信贷银行', color: '#b45309',
        body: `<div class="center muted">稳健领分红，或加杠杆贷款 ¥3,000 疯狂抢地！<br/>当前贷款：¥${fmt(p.debt)}</div>`,
        buttons: [{ label: '领分红 +¥900', kind: 'green', v: 'div' }, { label: '💳 贷款 +¥3,000', kind: 'primary', v: 'loan' }]
      });
      if (v === 'loan') { p.cash += 3000; p.debt += 2400; sfx.coin(); toast('💳 贷款 ¥3,000 到账！过圈自动还 ¥600'); }
      else { p.cash += 900; sfx.coin(); toast('🏦 领取分红 ¥900'); }
    } else { p.cash += 900; toast(`${nm(p)} 领银行分红 ¥900`); }
  }
  renderHUD();
}

async function landProp(p, t) {
  const human = p.human && !AUTO;
  if (t.owner === -1) {
    const cost = buyPrice(p, t);
    if (p.cash < cost) return;
    const yes = human
      ? await modal({
          title: `🏡 购买【${t.name}】`, color: '#1e3a8a',
          body: `<div class="deed" style="--zd:${ZONES[t.zone]}"><div class="deed-top">${t.name}</div><div class="deed-price">¥${fmt(cost)}</div>
            <table class="rent">${[0,1,2,3].map(l => `<tr><td>${LEVEL_NAMES[l]}</td><td>过路费 ¥${fmt(rentAt(t, l, p))}</td></tr>`).join('')}</table></div>`,
          buttons: [{ label: '暂不购买', v: 'n' }, { label: `买下 (¥${fmt(cost)})`, kind: 'primary', v: 'y' }]
        }) === 'y'
      : p.cash - cost >= 1500;
    if (yes) {
      p.cash -= cost; t.owner = p.id;
      t.level = hasRelic(p, 'land_god') ? 1 : 0;
      sfx.build(); scene3d.updateTile(t.i);
      scene3d.burstConfetti(t.i, parseInt(p.color.slice(1), 16), 18);
      floatText(t.i, `🏡 购入!`, 'info');
      toast(`${nm(p)} 买下 ${t.name}${t.level ? '（🌟直接升小屋！）' : ''}`);
    }
  } else if (t.owner === p.id) {
    if (t.level >= 3) return;
    const c = upCost(p, t);
    if (p.cash < c) return;
    const yes = human
      ? await modal({
          title: `🏗️ 升级【${t.name}】`, color: '#065f46',
          body: `<div class="center"><div style="font-size:17px;font-weight:900">${LEVEL_NAMES[t.level]} → <span style="color:#ffd426">${LEVEL_NAMES[t.level + 1]}</span></div>
            <div class="muted" style="margin-top:6px">过路费 ¥${fmt(rentOf(t))} → ¥${fmt(rentAt(t, t.level + 1))}</div>
            <div class="muted" style="margin-top:6px">升级费用 <b style="color:#ffd426">¥${fmt(c)}</b></div></div>`,
          buttons: [{ label: '下次', v: 'n' }, { label: `升级 ¥${fmt(c)}`, kind: 'green', v: 'y' }]
        }) === 'y'
      : p.cash - c >= 2200;
    if (yes) {
      p.cash -= c; t.level++; sfx.build(); scene3d.updateTile(t.i);
      scene3d.burstConfetti(t.i, 0xffd426, 22);
      floatText(t.i, `🏗️ ${LEVEL_NAMES[t.level]}!`, 'gain');
      toast(`${nm(p)} 把 ${t.name} 升为${LEVEL_NAMES[t.level]}！`);
    }
  } else {
    const o = S.players[t.owner];
    let r = rentOf(t);
    if (hasRelic(p, 'aegis')) r = Math.round(r * 0.7);
    let free = false;
    if (human) {
      const v = await modal({
        title: '💸 支付过路费', color: '#991b1b',
        body: `<div class="center"><div class="muted">这里是 ${nm(o)} 的 <b>${t.name}</b>（${LEVEL_NAMES[t.level]}）</div><div class="big">-¥${fmt(r)}</div></div>`,
        buttons: p.shields > 0
          ? [{ label: `🛡️ 耗免租盾 (剩${p.shields})`, kind: 'green', v: 'free' }, { label: '支付', kind: 'primary', v: 'pay' }]
          : [{ label: '支付', kind: 'primary', v: 'pay' }]
      });
      free = v === 'free';
    } else free = p.shields > 0 && r >= 700;

    if (free) {
      p.shields--; sfx.coin();
      scene3d.burstShield(t.i);
      floatText(t.i, '🛡️ 免租!', 'info');
      toast(`${nm(p)} 消耗免租盾，免付 ¥${fmt(r)}！`);
      if (hasRelic(p, 'aegis')) {
        const refl = Math.min(1000, o.cash);
        o.cash -= refl; p.cash += refl;
        floatText(o.pos, `-¥${fmt(refl)}`, 'loss');
        toast(`🛡️ 反甲金钟罩：倒扣 ${nm(o)} ¥${fmt(refl)}！`);
      }
    } else if (await pay(p, r, o)) {
      toast(`${nm(p)} 向 ${nm(o)} 付租金 ¥${fmt(r)}`);
    }
  }
  renderHUD();
}

const CHANCES = [
  { t: '中了彩票', d: '获得奖金 ¥1,600', f: async p => { p.cash += 1600; sfx.coin(); } },
  { t: '神秘卡包', d: '从 3 张卡牌中免费挑 1 张入库', f: async p => { if (p.human && !AUTO) await draftCardModal(p, '🎴 神秘卡包', '免费挑选 1 张牌加入牌库：'); else p.cash += 650; } },
  { t: '移动铁匠', d: '免费锻造升级 1 张牌为「+」版', f: async p => { if (p.human && !AUTO) await forgeUpgradeModal(p, 0); else p.cash += 500; } },
  { t: '超速罚单', d: '缴纳罚款 ¥850', f: async p => { await pay(p, hasRelic(p, 'aegis') ? 595 : 850, null); } },
  { t: '顺风车',   d: '再前进 4 格', f: async p => { await move(p, 4); await land(p); } },
  { t: '护盾补给', d: '立刻获得 1 层免租护盾', f: async p => { p.shields++; sfx.coin(); } },
  { t: '派对红包', d: '每位对手送你 ¥400', f: async p => { alive().forEach(o => { if (o !== p) { const a = Math.min(400, o.cash); o.cash -= a; p.cash += a; } }); sfx.coin(); } }
];

async function chance(p) {
  const c = CHANCES[rand(CHANCES.length)];
  if (p.human && !AUTO) await modal({ title: `❓ ${c.t}`, color: '#0369a1', body: `<div class="center muted" style="font-size:14px;padding:12px 0">${c.d}</div>`, buttons: [{ label: '确定', kind: 'primary', v: 'ok' }] });
  else toast(`${nm(p)} 抽到「${c.t}」：${c.d}`);
  await c.f(p);
  renderHUD();
}

async function rogueShop(p) {
  if (!p.human || AUTO) {
    if (p.cash > 4500) {
      const avail = RELICS.filter(r => !p.relics.includes(r.id));
      if (avail.length && p.relics.length < 4) { const r = avail[rand(avail.length)]; p.cash -= r.price; p.relics.push(r.id); }
    }
    return;
  }
  const cards = shuffle(ALL_CARD_IDS).slice(0, 2).map(id => CARDS_DB[id]);
  const availRelics = RELICS.filter(r => !p.relics.includes(r.id));
  const relic = availRelics.length ? availRelics[rand(availRelics.length)] : null;
  const autoUp = hasRelic(p, 'anvil');

  const v = await modal({
    title: '🏪 肉鸽构筑商店', color: '#0f766e',
    body: `<div class="muted center" style="margin-bottom:9px">现金 <b style="color:#ffd426">¥${fmt(p.cash)}</b> · 买牌 / 买遗物 / 锻造升级 / 删牌</div>
      <div class="pick-grid">
        ${cards.map(c => `<button class="pick-card" data-v="c:${c.id}" ${p.cash < c.price ? 'disabled' : ''} style="--pb:${RARITY_COL[c.rarity]};--pt:${RARITY_COL[c.rarity]}">
          <span class="pick-ico">${c.ico}</span><span class="pick-name">${c.name}${autoUp ? '+' : ''}</span>
          <span class="pick-tag">⚡${autoUp ? c.upCost : c.cost}</span><span class="pick-desc">${autoUp ? c.upDesc : c.desc}</span>
          <span class="pick-price">¥${fmt(c.price)}</span></button>`).join('')}
        ${relic ? `<button class="pick-card" data-v="r:${relic.id}" ${p.cash < relic.price ? 'disabled' : ''} style="--pb:#ffd426;--pt:#ffd426">
          <span class="pick-ico">${relic.ico}</span><span class="pick-name">${relic.name}</span>
          <span class="pick-tag">${relic.style}</span><span class="pick-desc">${relic.desc}</span>
          <span class="pick-price">¥${fmt(relic.price)}</span></button>` : ''}
      </div>`,
    buttons: [
      { label: '⚒️ 锻造升级 ¥700', kind: 'green', v: 'forge' },
      { label: '🔥 删牌 ¥600', kind: 'purple', v: 'burn' },
      { label: '离开', v: 'x' }
    ]
  });
  if (v.startsWith('c:')) {
    const c = CARDS_DB[v.slice(2)];
    if (c && p.cash >= c.price) { p.cash -= c.price; addCardToDeck(p, c.id); sfx.coin(); toast(`购入 ${c.ico}${c.name}！`); }
  } else if (v.startsWith('r:')) {
    const r = getRelic(v.slice(2));
    if (r && p.cash >= r.price) { p.cash -= r.price; p.relics.push(r.id); sfx.coin(); toast(`购入遗物 ${r.ico}${r.name}！`); }
  } else if (v === 'forge') {
    if (p.cash < 700) toast('现金不足 ¥700'); else await forgeUpgradeModal(p, 700);
  } else if (v === 'burn') {
    if (p.cash < 600) toast('现金不足 ¥600'); else if (p.deck.length <= 4) toast('至少保留 4 张牌'); else await showDeckModal(true);
  }
  renderHUD();
}

async function pay(p, amt, to) {
  if (p.cash < amt) {
    const own = S.tiles.filter(t => t.owner === p.id).sort((a, b) => b.price - a.price);
    for (const t of own) {
      if (p.cash >= amt) break;
      const v = Math.round((t.price + t.level * Math.round(t.price * 0.5)) / 2);
      p.cash += v; t.owner = -1; t.level = 0; scene3d.updateTile(t.i);
      toast(`${nm(p)} 变卖 ${t.name} 得 ¥${fmt(v)}`);
    }
  }
  if (p.cash < amt) {
    if (to) to.cash += p.cash;
    p.cash = 0; p.dead = true; p.outAt = S.round * 10 + p.id;
    S.tiles.forEach(t => { if (t.owner === p.id) { t.owner = -1; t.level = 0; scene3d.updateTile(t.i); } });
    sfx.pay(); scene3d.burstExplosion(p.pos);
    floatText(p.pos, '💥 破产!', 'loss');
    toast(`💥 ${nm(p)} 破产出局！`);
    renderHUD(); return false;
  }
  p.cash -= amt;
  floatText(p.pos, `-¥${fmt(amt)}`, 'loss');
  if (amt >= 1500) scene3d.shake(0.24);
  if (to) { to.cash += amt; scene3d.burstCoins(to.pos, 10); floatText(to.pos, `+¥${fmt(amt)}`, 'gain'); }
  sfx.pay(); renderHUD(); return true;
}

function endTurn() {
  S.hl = -1;
  const p = cur();
  if (!p.dead) {
    if (hasRelic(p, 'piggy')) {
      const gain = Math.min(1000, Math.round(p.cash * 0.06));
      if (gain > 0) { p.cash += gain; if (p.human) toast(`💰 复利存钱罐：获利息 ¥${fmt(gain)}`); }
    }
    if (p.human) discardHand(p);
  }
  if (alive().length <= 1 || (S.players[0].dead && !AUTO)) return finish();
  let n = S.turn, r0 = S.round;
  do { n = (n + 1) % 4; if (n === 0) S.round++; } while (S.players[n].dead);
  if (S.round !== r0 && (S.round - 1) % 5 === 0) toast(`📈 物价上涨！全图过路费变为 ×${inflation()}`);
  S.turn = n;
  startTurn().catch(onErr);
}

async function finish() {
  S.over = true; S.phase = 'over'; renderHUD();
  const me = S.players[0];
  const win = !me.dead;
  if (win) sfx.win();

  // Submit match result to backend leaderboard
  if (backendOnline) {
    api.submitMatch({
      playerName,
      win,
      rounds: S.round,
      netWorth: worth(me),
      worldId: WORLDS[worldIdx].id,
      difficulty,
      relics: me.relics,
      deckSize: me.deck.length,
      upgradedCount: me.deck.filter(c => c.up).length
    }).then(() => syncBackendProfile()).catch(() => {});
    api.deleteCloud(playerName).catch(() => {});
  }

  const rk = [...S.players].sort((a, b) => (a.dead - b.dead) || (a.dead ? b.outAt - a.outAt : worth(b) - worth(a)));
  const v = await modal({
    title: win ? '🏆 肉鸽通关 · 你赢啦！' : '💥 你破产了',
    color: win ? '#d97706' : '#1e3a8a',
    body: `<div class="muted center" style="margin-bottom:10px">${win ? `其余对手全部破产 · 共 ${S.round} 回合` : `第 ${S.round} 回合出局`}${backendOnline ? ' · 战绩已自动上传富豪榜！' : ''}</div>
      ${rk.map((p, i) => `<div class="rk"><span>#${i + 1} ${p.name}${p.human ? '(你)' : ''}</span><span style="color:#ffd426">${p.dead ? '破产' : '¥' + fmt(worth(p))}</span></div>`).join('')}`,
    buttons: [{ label: '再来一局', kind: 'primary', v: 'r' }, { label: '返回标题', v: 'home' }]
  });
  if (v === 'r') startGame(false).catch(onErr);
  else backToTitle();
}

// ---------- HUMAN CARD PLAY ----------
function validTarget(kind, t) {
  if (kind === 'block') return t.i !== 0 && !t.block && !S.players.some(p => !p.dead && p.pos === t.i);
  if (kind === 'demolish') return t.type === 'p' && t.owner > 0 && t.level > 0;
  if (kind === 'free_up') return t.type === 'p' && t.owner === 0 && t.level < 3;
  if (kind === 'takeover') {
    const inst = S.players[0].hand[S.targetCardIdx];
    return t.type === 'p' && t.owner > 0 && t.level <= (inst && inst.up ? 2 : 1) && S.players[0].cash >= Math.round(t.price * (inst && inst.up ? 1 : 1.2));
  }
  return false;
}

function consumeHandCard(p, handIdx) {
  const [inst] = p.hand.splice(handIdx, 1);
  const c = cardSpec(inst);
  p.energy -= c.cost; p.discard.push(inst); p.playedThisTurn++;
  if (p.playedThisTurn >= 2 && hasRelic(p, 'combo')) { p.cash += 550; toast('⚡ 连击充能器：连招奖 ¥550！'); }
  if (c.isAttack) triggerBomberRelic(p);
  return c;
}

async function playHandCard(handIdx) {
  const p = S.players[0];
  if (S.phase !== 'human') return;
  const inst = p.hand[handIdx];
  if (!inst) return;
  const c = cardSpec(inst);
  if (p.energy < c.cost) return;

  if (c.id === 'block' || c.id === 'demolish' || c.id === 'free_up' || c.id === 'takeover') {
    S.targetCardIdx = handIdx;
    if (!S.tiles.some(t => validTarget(c.id, t))) { S.targetCardIdx = -1; return toast('场上暂无符合条件的目标格'); }
    S.phase = 'target'; S.target = c.id;
    showTip(c.id === 'block' ? '点击 3D 棋盘格放置路障' : c.id === 'demolish' ? '点击闪烁敌方地产拆楼' : c.id === 'free_up' ? '点击你的地产免费升级' : '点击敌方地产强行收购！');
    renderHUD(); return;
  }

  if (c.id === 'remote') {
    const maxN = c.up ? 8 : 6;
    const v = await modal({
      title: `🎯 ${c.displayName}`, color: '#1d4ed8',
      body: `<div class="muted center" style="margin-bottom:9px">选择精确前进步数（1~${maxN}）</div><div class="nums">${Array.from({ length: maxN }, (_, k) => k + 1).map(n => `<button class="btn num cyan" data-v="${n}">${n}</button>`).join('')}</div>`,
      buttons: [{ label: '取消', v: 'x' }]
    });
    if (v === 'x' || S.phase !== 'human') return;
    consumeHandCard(p, handIdx);
    return rollAndMove(p, +v, true).catch(onErr);
  }

  consumeHandCard(p, handIdx);
  sfx.coin();

  if (c.id === 'step_2' || c.id === 'step_4') return rollAndMove(p, c.id === 'step_2' ? 2 : 4, false).catch(onErr);
  if (c.id === 'sprint') { if (c.up) p.cash += 400; return rollAndMove(p, c.up ? 7 + rand(6) : 5 + rand(6), true).catch(onErr); }
  if (c.id === 'stay') { if (c.up) p.cash += 400; return rollAndMove(p, 0, false).catch(onErr); }
  if (c.id === 'teleport') {
    const empties = S.tiles.filter(t => t.type === 'p' && t.owner === -1);
    const dest = empties.length ? empties[rand(empties.length)].i : 0;
    if (c.up) p.tempBuyDisc = 500;
    scene3d.burstPortal(p.pos);
    p.pos = dest; scene3d.syncPlayers(p.id);
    scene3d.burstPortal(dest);
    floatText(dest, '🌀 瞬移!', 'info');
    toast(`🌀 瞬移至【${S.tiles[dest].name}】！`);
    return rollAndMove(p, 0, false).catch(onErr);
  }

  if (c.id === 'cash_in') { const g = c.up ? 1500 : 850; p.cash += g; scene3d.burstCoins(p.pos, 12); floatText(p.pos, `+¥${fmt(g)}`, 'gain'); toast(`💵 获得 ¥${fmt(g)}！`); }
  else if (c.id === 'shield') { const g = c.up ? 2 : 1; p.shields += g; scene3d.burstShield(p.pos); floatText(p.pos, `🛡️ +${g}盾`, 'info'); toast(`🛡️ 获得 ${g} 层免租护盾！`); }
  else if (c.id === 'dividend') { const n = S.tiles.filter(t => t.owner === p.id).length; const g = Math.max(400, n * (c.up ? 650 : 400)); p.cash += g; scene3d.burstCoins(p.pos, 14); floatText(p.pos, `+¥${fmt(g)}`, 'gain'); toast(`📈 地产分红 ¥${fmt(g)}！`); }
  else if (c.id === 'draw2') { p.energy += c.up ? 2 : 1; drawCards(p, c.up ? 3 : 2); toast(`✨ 抽 ${c.up ? 3 : 2} 牌且 +${c.up ? 2 : 1}⚡！`); }
  else if (c.id === 'salvage') {
    if (p.hand.length) { discardCardFromHand(p, rand(p.hand.length), true); p.cash += c.up ? 1450 : 900; drawCards(p, 1); toast(`♻️ 弃牌变现 ¥${c.up ? 1450 : 900} 并抽 1 牌！`); }
    else { p.cash += 500; drawCards(p, 1); toast('♻️ 获保底 ¥500 并抽 1 牌'); }
  } else if (c.id === 'overhaul') {
    const cnt = p.hand.length; while (p.hand.length) discardCardFromHand(p, 0, true);
    p.cash += cnt * (c.up ? 700 : 450); drawCards(p, c.up ? 3 : 2);
    toast(`🌪️ 弃 ${cnt} 牌得 ¥${fmt(cnt * (c.up ? 700 : 450))}，补抽新牌！`);
  } else if (c.id === 'loan_card') { p.cash += c.up ? 3600 : 2500; p.debt += 1500; toast(`💳 获融资 ¥${c.up ? 3600 : 2500}！`); }
  else if (c.id === 'dump_debt') {
    const richest = alive().filter(o => o !== p).sort((a, b) => worth(b) - worth(a))[0];
    if (richest) {
      if (p.debt > 0) { const s = Math.min(c.up ? 2500 : 1500, p.debt); p.debt -= s; richest.debt += s; toast(`📉 甩给 ${nm(richest)} ¥${fmt(s)} 贷款！`); }
      else { const s = Math.min(c.up ? 1400 : 900, richest.cash); richest.cash -= s; p.cash += s; toast(`📉 向 ${nm(richest)} 征收 ¥${fmt(s)}！`); }
    }
  } else if (c.id === 'quake_tax') {
    let tot = 0;
    alive().filter(o => o !== p).forEach(o => {
      const lvs = S.tiles.filter(x => x.owner === o.id).reduce((s, x) => s + x.level, 0);
      const a = Math.min(o.cash, Math.max(200, lvs * (c.up ? 420 : 250)));
      o.cash -= a; p.cash += a; tot += a;
    });
    toast(`🌋 地产震荡：共收取 ¥${fmt(tot)}！`);
  } else if (c.id === 'siphon') {
    let tot = 0;
    alive().forEach(o => { if (o !== p) { const a = Math.min(c.up ? 850 : 550, o.cash); o.cash -= a; p.cash += a; tot += a; } });
    toast(`🧲 资本收割 ¥${fmt(tot)}！`);
  }
  renderHUD();
}

function onTileClick(i) {
  if (S.phase !== 'target') return;
  const t = S.tiles[i], p = S.players[0];
  if (!validTarget(S.target, t)) return toast('不能选这个格子');
  const kind = S.target, c = consumeHandCard(p, S.targetCardIdx);
  if (kind === 'block') { t.block = true; if (c.up) p.cash += 350; scene3d.updateTile(i); floatText(i, '🚧 路障!', 'info'); toast(`🚧 在 ${t.name} 放了路障`); }
  else if (kind === 'demolish') { t.level = Math.max(0, t.level - (c.up ? 2 : 1)); scene3d.updateTile(i); scene3d.burstExplosion(i); floatText(i, '💣 拆毁!', 'loss'); triggerSharkRelic(p); sfx.pay(); toast(`💣 拆毁 ${t.name} 建筑！`); }
  else if (kind === 'free_up') { t.level++; scene3d.updateTile(i); scene3d.burstConfetti(i, 0x4ade80, 20); floatText(i, `🏗️ ${LEVEL_NAMES[t.level]}!`, 'gain'); sfx.build(); toast(`🏗️ ${t.name} 免费升为${LEVEL_NAMES[t.level]}！`); }
  else if (kind === 'takeover') {
    const old = S.players[t.owner], cost = Math.round(t.price * (c.up ? 1 : 1.2));
    p.cash -= cost; old.cash += cost; t.owner = p.id; scene3d.updateTile(i); scene3d.burstConfetti(i, 0xc084fc, 22); floatText(i, '🤝 收购!', 'info'); triggerSharkRelic(p); sfx.build();
    toast(`🤝 强行收购 ${t.name}！`);
  }
  cancelTarget();
}
function cancelTarget() { S.phase = 'human'; S.target = null; S.targetCardIdx = -1; hideTip(); renderHUD(); }

function applyWorldUI() {
  const w = WORLDS[worldIdx];
  $('#mapEmoji').textContent = w.emoji;
  $('#mapName').textContent = w.name;
  $('#mapTag').textContent = w.tag;
  scene3d.setWorld(worldIdx);
}

function backToTitle() {
  GEN++;
  hideDiceOverlay(0);
  scene3d.setDiceSpin(false, 1);
  scene3d.setInMatch(false);
  $('#mask').classList.remove('show');
  $('#hudShell').classList.remove('visible');
  $('#titleScreen').classList.remove('hidden');
  $('#viewDeckBtn').style.display = 'none';
  $('#saveCloudBtn').style.display = 'none';
  setupEmptyState();
  syncBackendProfile();
}

// ---------- GLOBAL BINDINGS ----------
$('#playerNameInput').addEventListener('change', e => {
  playerName = (e.target.value || '小福').trim().slice(0, 16) || '小福';
  e.target.value = playerName;
  localStorage.setItem('rr_player_name', playerName);
  syncBackendProfile();
});
$('#prevMapBtn').onclick = () => { worldIdx = (worldIdx + WORLDS.length - 1) % WORLDS.length; applyWorldUI(); };
$('#nextMapBtn').onclick = () => { worldIdx = (worldIdx + 1) % WORLDS.length; applyWorldUI(); };
document.querySelectorAll('[data-diff]').forEach(b => b.onclick = () => {
  difficulty = b.dataset.diff;
  document.querySelectorAll('[data-diff]').forEach(x => x.classList.toggle('active', x === b));
});

$('#startRogueBtn').onclick = () => startGame(false).catch(onErr);
$('#startQuickBtn').onclick = () => startGame(true).catch(onErr);
$('#resumeSaveBtn').onclick = () => resumeFromCloud();
$('#leaderboardBtn').onclick = () => openLeaderboardModal();
$('#lobbyBtn').onclick = () => openLobbyModal();
$('#saveCloudBtn').onclick = () => saveToCloud();

$('#rollBtn').onclick = () => { if (S.phase === 'human') rollAndMove(S.players[0], null, true).catch(onErr); };
$('#handDock').onclick = e => { const b = e.target.closest('[data-hidx]'); if (b && !b.disabled) playHandCard(+b.dataset.hidx).catch(onErr); };
$('#tipCancel').onclick = cancelTarget;
$('#viewDeckBtn').onclick = () => { if (S && S.phase === 'human') showDeckModal(false); };
$('#relicsRow').onclick = e => { const c = e.target.closest('[data-rid]'); if (c) { const r = getRelic(c.dataset.rid); if (r) toast(`${r.ico} <b>${r.name}</b>：${r.desc}`); } };
$('#camBtn').onclick = () => toast(`📷 切换视角：${scene3d.cycleCamera()}`);
$('#soundBtn').onclick = e => { e.target.textContent = toggleSound() ? '🔊' : '🔇'; };
$('#restartBtn').onclick = backToTitle;

document.addEventListener('keydown', e => {
  if (e.code === 'Space' && scene3d.inMatch && S.phase === 'human' && !$('#mask').classList.contains('show')) {
    e.preventDefault();
    rollAndMove(S.players[0], null, true).catch(onErr);
  }
  if (e.code === 'Escape' && S && S.phase === 'target') cancelTarget();
});

// Boot!
setupEmptyState();
applyWorldUI();
syncBackendProfile();
if (AUTO) startGame(true).catch(onErr);
