import './style.css';
import './hud.css';
import {
  N_TILES, START_CASH, SALARY, RENT_RATES, LEVEL_NAMES,
  WORLDS, ZONES, BOARD_LAYOUT, CHARS, RELICS, CARDS_DB,
  ALL_CARD_IDS, STARTER_IDS, RARITY_COL, getRelic, getHeroSpec,
  MARKET_EVENTS, getMarketEvent, zoneStats, repayCostOf
} from '@shared/gameData.js';
import { ROOM_STATUS, WS_CLIENT, WS_SERVER, QUICK_EMOTES } from '@shared/protocol.js';
import { sfx, toggleSound } from './audio.js';
import { api, createGameSocket, getToken, setToken } from './api.js';
import { Scene3D } from './scene3d.js';
import {
  renderCardArt, renderRelicArt, renderHandCardHTML,
  renderPickCardHTML, renderPickRelicHTML, bindCardTilt
} from './cardArt.js';
import {
  flyCardToBoard, flyCoinsToHUD, flashVignette, showTurnBanner
} from './vfx.js';

bindCardTilt(document);

let pendingDealAnim = false;
let lastBannerKey = '';
let pendingCardSourceRect = null;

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
let selectedHeroIdx = Math.max(0, Math.min(3, Number(localStorage.getItem('rr_hero_idx') || 0)));
let currentUser = null;
let playerName = localStorage.getItem('rr_player_name') || '小福';
let backendOnline = false;
let S = null;
let GEN = 0;

// Online PVP State
let onlineMode = false;
let onlineMySeat = 0;
let onlineRoom = null;
let onlinePublicRooms = [];
let onlineChatLines = [];
let onlineMeta = null;
let onlineWaitingPrompt = null;
let lobbyOpen = false;
let activePromptId = null;
let starterPromptShown = false;
let gameSocket = null;
let onlineEventChain = Promise.resolve();

const mySeatIdx = () => (onlineMode ? onlineMySeat : 0);

$('#playerNameDisplay').textContent = playerName;

function makeCard(id, up = false) { return { uid: UID++, id, up }; }
function cardSpec(inst) {
  const b = CARDS_DB[inst.id];
  return { ...b, uid: inst.uid, up: inst.up, displayName: inst.up ? `${b.name}+` : b.name, cost: inst.up ? b.upCost : b.cost, desc: inst.up ? b.upDesc : b.desc };
}

// ---------- STATE HELPERS ----------
const cur = () => S.players[S.turn];
const alive = () => S.players.filter(p => !p.dead);
const hasRelic = (p, rid) => p.relics.includes(rid);
function activeMarketEvent() {
  if (!S?.marketEvent) return null;
  if (S.marketEvent.name) return S.marketEvent; // already hydrated from online snapshot
  if (S.round > S.marketEvent.untilRound) return null;
  const base = getMarketEvent(S.marketEvent.id);
  return base ? { ...base, left: S.marketEvent.untilRound - S.round + 1 } : null;
}
function activeEventId() { return activeMarketEvent()?.id || null; }
const buyPrice = (p, t) => {
  let mult = hasRelic(p, 'builder') ? 0.75 : 1;
  if ((p.charIdx ?? p.id) === 1) mult *= 0.9; // 阿财: 地产大亨 -10%
  if (activeEventId() === 'build_boom') mult *= 0.75;
  return Math.max(200, Math.round(t.price * mult / 10) * 10 - (p.tempBuyDisc || 0));
};
const upCost = (p, t) => {
  let mult = hasRelic(p, 'builder') ? 0.75 : 1;
  if ((p.charIdx ?? p.id) === 1) mult *= 0.9; // 阿财: 地产大亨 -10%
  if (activeEventId() === 'build_boom') mult *= 0.75;
  return Math.round(t.price * 0.5 * mult / 10) * 10;
};
const worth = p => p.cash - p.debt + S.tiles.filter(t => t.owner === p.id).reduce((s, t) => s + t.price + t.level * Math.round(t.price * 0.5), 0);
const inflation = () => 1 + Math.floor((S.round - 1) / 5) * 0.5;
function rentAt(t, lv, ownerObj) {
  const o = ownerObj || (t.owner >= 0 ? S.players[t.owner] : null);
  const mono = o && zoneStats(S.tiles, t.zone, o.id).complete;
  let rMult = 1;
  if (o && hasRelic(o, 'rent_king')) rMult += 0.35;
  if (o && hasRelic(o, 'wallst') && o.debt > 0) rMult += 0.40;
  if (activeEventId() === 'rent_fever') rMult += 0.40;
  return Math.round(t.price * RENT_RATES[lv] * (mono ? 2 : 1) * rMult * inflation() / 10) * 10;
}
const rentOf = t => rentAt(t, t.level);

// Tactical landing preview (accounts for roadblocks along path & estimates exact outcome)
function describeLanding(p, steps) {
  let pos = p.pos;
  let hitBlock = false;
  let passStart = false;
  for (let s = 0; s < steps; s++) {
    pos = (pos + 1) % N_TILES;
    if (pos === 0) passStart = true;
    if (S.tiles[pos]?.block) {
      hitBlock = true;
      break;
    }
  }
  const t = S.tiles[pos];
  if (!t) return { idx: pos, name: '', tag: '', tone: 'neutral', passStart };
  if (hitBlock) return { idx: pos, name: t.name, tag: '🚧 路障拦停', tone: 'danger', passStart };
  if (t.type === 'p') {
    if (t.owner === -1) {
      const zs = zoneStats(S.tiles, t.zone, p.id);
      const cost = buyPrice(p, t);
      if (zs.owned + 1 === zs.total) return { idx: pos, name: t.name, tag: `👑 买即垄断 ¥${fmt(cost)}`, tone: 'great', passStart };
      return { idx: pos, name: t.name, tag: `🏡 空地 ¥${fmt(cost)}`, tone: 'good', passStart };
    }
    if (t.owner === p.id) {
      if (t.level < 3) return { idx: pos, name: t.name, tag: `⬆️ 升${LEVEL_NAMES[t.level + 1]} ¥${fmt(upCost(p, t))}`, tone: 'good', passStart };
      return { idx: pos, name: t.name, tag: '🏙️ 满级自地', tone: 'neutral', passStart };
    }
    let r = rentOf(t);
    if (hasRelic(p, 'aegis')) r = Math.round(r * 0.7);
    return { idx: pos, name: t.name, tag: `💸 敌地 -¥${fmt(r)}`, tone: 'danger', passStart };
  }
  const map = {
    start: ['🏁 领双薪', 'great'],
    park:  ['🎁 秘宝遗物', 'great'],
    forge: ['⚒️ 免费强化+', 'great'],
    shop:  ['🏪 构筑商店', 'good'],
    bank:  ['🏦 分红/清债', 'good'],
    chance:['❓ 随机事件', 'neutral'],
    tax:   ['💸 缴税格', 'warn'],
    jail:  ['🚔 监狱停1轮', 'danger']
  };
  const [tag, tone] = map[t.type] || [t.name, 'neutral'];
  return { idx: pos, name: t.name, tag, tone, passStart };
}

function celebrateMonopoly(p, tile) {
  if (!tile || tile.type !== 'p') return;
  const zs = zoneStats(S.tiles, tile.zone, p.id);
  if (!zs.complete) return;
  zs.tiles.forEach(zt => scene3d.burstConfetti(zt.i, 0xffd426, 14));
  scene3d.triggerReaction(p.id, 'happy', 1.6);
  if (p.id === mySeatIdx()) flashVignette('gain');
  floatText(tile.i, '👑 垄断 ×2!', 'gain');
  toast(`👑 ${nm(p)} 凑齐同色街区垄断！该街区过路费永久 <b>×2</b>！`);
}
const nm = p => `<b style="color:${p.color}">${p.name}</b>`;
const wait = ms => { const g = GEN; return new Promise((res, rej) => setTimeout(() => g === GEN ? res() : rej('stale'), AUTO ? ms * 0.1 : ms)); };
const onErr = e => { if (e !== 'stale') { console.error(e); toast('出错：' + (e && e.message)); } };

// ---------- 3D SCENE INSTANCE ----------
const scene3d = new Scene3D($('#glWrap'), {
  getState: () => S,
  getRentOf: t => rentOf(t),
  isValidTarget: (kind, t) => validTarget(kind, t),
  onTileClick: i => onTileClick(i),
  onTileInspect: i => showTileInspector(i),
  onTileHover: (i, cx, cy) => showTileHoverTip(i, cx, cy),
  onContextLost: () => toast('⚠️ 3D 画布已休眠，切回后自动恢复…'),
  onContextRestored: () => toast('✨ 3D 画面已自动恢复！')
});

// ---------- DECK ENGINE ----------
function drawCards(p, count) {
  const maxHand = (p.charIdx ?? p.id) === 2 ? 6 : 5;
  for (let k = 0; k < count; k++) {
    if (p.hand.length >= maxHand) break;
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

function celebrateCashGain(tileIdx, playerIdx, coinCount = 6, big = false) {
  if (!scene3d || !scene3d.inMatch) return;
  scene3d.triggerReaction(playerIdx, 'happy', 1.25);
  if (playerIdx === mySeatIdx()) {
    const pt = scene3d.projectTileToScreen(tileIdx, 1.2);
    flyCoinsToHUD(pt, coinCount);
    if (big) flashVignette('gain');
  }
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

function layoutHand() {
  const dock = $('#handDock');
  const cards = dock.querySelectorAll('.rcard');
  const n = cards.length;
  if (!n) return;
  const w = cards[0].offsetWidth;
  const over = n > 1 ? Math.min(w * 0.62, Math.max(16, (n * w - dock.clientWidth) / (n - 1))) : 0;
  dock.style.setProperty('--hand-overlap', `${-Math.round(over)}px`);
  cards.forEach((el, i) => {
    const d = i - (n - 1) / 2;
    el.style.setProperty('--fr', `${(d * 3.2).toFixed(1)}deg`);
    el.style.setProperty('--fy', `${(d * d * 2.4).toFixed(1)}px`);
  });
}
// Tell the 3D camera which strips the HUD covers so the board is framed in the free area.
function syncViewInsets() {
  if (!scene3d) return;
  const vh = window.innerHeight;
  const mobile = window.innerWidth <= 720;
  const dock = document.querySelector('.bottom-dock').getBoundingClientRect();
  const topEl = mobile ? $('#relicsRow') : $('#turnCapsule');
  scene3d.setViewInsets(topEl.getBoundingClientRect().bottom, vh - dock.top);
}
window.addEventListener('resize', () => { layoutHand(); syncViewInsets(); });

const CHAR_ICONS = ['🧢', '🎩', '🎀', '🐱'];
function renderHUD() {
  if (!S) return;
  const seat = mySeatIdx();
  const me = S.players[seat] || S.players[0];
  $('#roundHead').textContent = `第 ${S.round} 回合`;
  $('#inflHead').textContent = `租金 ×${inflation()}`;
  $('#scoreList').innerHTML = S.players.map(p => {
    const n = S.tiles.filter(t => t.owner === p.id).length;
    const isMe = onlineMode ? p.id === seat : p.human;
    const onDot = onlineMode && !p.ai && onlineMeta?.onlineBySeat
      ? `<span class="online-dot ${onlineMeta.onlineBySeat[p.id] ? 'on' : 'off'}"></span>` : '';
    const autoTag = onlineMode && onlineMeta?.autoPlayBySeat?.[p.id] ? '🤖' : '';
    return `<div class="score-row sc ${isMe ? 'me' : ''} ${p.id === S.turn && !S.over ? 'active' : ''} ${p.dead ? 'dead' : ''}">
      <span class="sr-dot" style="background:${p.color}">${CHAR_ICONS[(p.charIdx ?? p.id) % 4]}</span>
      <span class="sr-name">${p.name}${isMe ? '<i class="sr-you">你</i>' : ''}${autoTag}${p.jail ? '🔒' : ''}${p.shields > 0 ? '🛡️' : ''}${onDot}</span>
      <span class="sr-cash sc-cash">${p.dead ? '破产' : `¥${fmt(p.cash)}`}</span>
      <span class="sr-prop" title="持有地产">${n}地</span>
    </div>`;
  }).join('');

  const orb = $('#energyOrb');
  $('#energyText').textContent = me.energy;
  $('#energyMax').textContent = `/${me.maxEnergy}`;
  orb.style.setProperty('--pct', Math.min(100, Math.round(me.energy / Math.max(1, me.maxEnergy) * 100)));
  orb.classList.toggle('empty', me.energy <= 0);
  const drawCnt = Array.isArray(me.draw) ? me.draw.length : (me.drawCount ?? 0);
  const discCnt = Array.isArray(me.discard) ? me.discard.length : (me.discardCount ?? 0);
  $('#drawCount').textContent = drawCnt;
  $('#drawPile').classList.toggle('empty', !drawCnt);
  $('#discCount').textContent = discCnt;
  $('#discPile').classList.toggle('empty', !discCnt);
  $('#shieldSeal').hidden = !(me.shields > 0);
  $('#shieldText').textContent = me.shields;

  const cp = cur() || me;
  $('#tcOrb').style.background = cp.color;
  if (S.over) {
    $('#tcText').textContent = '对局结束';
  } else if (onlineMode) {
    if (S.phase === 'pick_starter') {
      $('#tcText').textContent = '🎁 正在选择初始遗物…';
    } else if (onlineWaitingPrompt) {
      $('#tcText').textContent = `${onlineWaitingPrompt.name} · ${onlineWaitingPrompt.label}…`;
    } else {
      const isMyTurn = S.turn === seat;
      $('#tcText').textContent = `${cp.name} · ${isMyTurn ? '你的回合' : (cp.ai ? 'AI行动中…' : '对手思考中…')}`;
    }
  } else {
    $('#tcText').textContent = `${cp.name} · ${cp.human ? '你的回合' : 'AI思考中…'}`;
  }

  const deckArr = Array.isArray(me.deck) ? me.deck : [];
  const upCnt = deckArr.length ? deckArr.filter(c => c.up).length : (me.upgradedCount || 0);
  const deckLen = deckArr.length || me.deckCount || 0;
  $('#viewDeckBtn').textContent = `📚 牌库 (${deckLen}${upCnt ? `·${upCnt}+` : ''})`;

  const mEv = activeMarketEvent();
  const marketHtml = mEv
    ? `<span class="market-chip clickable" data-mev="1" style="--mc:${mEv.col || '#f59e0b'}" title="${mEv.desc}">${mEv.ico} ${mEv.name} · 剩${mEv.left}轮</span>`
    : '';
  const hero = getHeroSpec(me);
  const traitHtml = `<span class="trait-chip clickable" data-trait="1" title="${hero.traitDesc}">${hero.ico} ${hero.traitName}</span>`;
  $('#relicsRow').innerHTML = marketHtml + traitHtml + me.relics.map(rid => {
    const r = getRelic(rid);
    return `<span class="relic-chip clickable" data-rid="${rid}" title="${r.desc}">${renderRelicArt(rid, { className: 'relic-chip-svg' })}<span>${r.name}</span></span>`;
  }).join('') + (me.debt > 0 ? `<span class="debt-badge">💳 债¥${fmt(me.debt)}</span>` : '');

  const can = onlineMode
    ? (S.phase === 'human' && S.turn === seat && !S.over)
    : (S.phase === 'human');
  const handArr = Array.isArray(me.hand) ? me.hand : [];
  $('#handDock').innerHTML = handArr.map((inst, idx) => {
    const c = inst.displayName ? inst : cardSpec(inst);
    const dis = !can || me.energy < c.cost;
    return renderHandCardHTML(c, idx, { disabled: dis });
  }).join('');
  layoutHand();
  syncViewInsets();
  if (pendingDealAnim) {
    pendingDealAnim = false;
    $('#handDock').querySelectorAll('.rcard').forEach((el, i) => {
      el.style.setProperty('--deal-i', i);
      el.classList.add('deal-in');
    });
  }

  const rb = $('#rollBtn');
  rb.disabled = !can;
  rb.classList.toggle('ready', can);

  const autoBtn = $('#autoPlayBtn');
  if (autoBtn) {
    autoBtn.style.display = onlineMode ? '' : 'none';
    const isAuto = Boolean(onlineMeta?.autoPlayBySeat?.[seat]);
    autoBtn.classList.toggle('active-auto', isAuto);
    autoBtn.textContent = isAuto ? '🤖 取消托管' : '🤖 托管';
  }
  $('#emoteBtn').style.display = onlineMode ? '' : 'none';
  $('#turnTimer').style.display = (onlineMode && onlineMeta?.deadlineMs && !S.over) ? '' : 'none';

  scene3d.updateBeacons();
}

// Live turn countdown ticker for Online PVP
setInterval(() => {
  const el = $('#turnTimer');
  if (!el || !onlineMode || !onlineMeta?.deadlineMs || !S || S.over) return;
  const now = gameSocket ? gameSocket.serverNow() : Date.now();
  const left = Math.max(0, Math.ceil((onlineMeta.deadlineMs - now) / 1000));
  el.textContent = `⏱️ ${left}s`;
  el.classList.toggle('urgent', left <= 12);
}, 250);

// ---------- ACCOUNT & AUTHENTICATED BACKEND SYNC ----------
function applyUserUI(user, hasSave = false, saveMeta = null) {
  currentUser = user;
  if (user) {
    playerName = user.nickname;
    localStorage.setItem('rr_player_name', playerName);
    $('#playerNameDisplay').textContent = user.nickname;
    $('#profileStat').textContent = `🏆${user.wins}胜 · 💎${user.diamonds}`;
    const badge = $('#authBadge');
    badge.textContent = user.authType === 'account' ? '正式账号' : '访客';
    badge.className = `auth-badge ${user.authType === 'account' ? 'account' : 'guest'}`;
  }
  const resumeBtn = $('#resumeSaveBtn');
  if (hasSave && saveMeta) {
    resumeBtn.style.display = '';
    resumeBtn.textContent = `📂 续玩 (第${saveMeta.round}轮)`;
  } else {
    resumeBtn.style.display = 'none';
  }
}

function ensureSocketConnected() {
  if (!backendOnline || !getToken()) return;
  if (!gameSocket) {
    gameSocket = createGameSocket({
      onMessage: handleSocketMessage,
      onStatus: st => {
        const dot = $('#serverDot');
        if (!backendOnline) return;
        if (st === 'connected') { dot.textContent = '● 在线联机'; dot.className = 'server-dot online'; }
        else if (st === 'reconnecting') { dot.textContent = '● 重连中…'; dot.className = 'server-dot'; }
      }
    });
  }
  gameSocket.connect();
}

async function syncBackendProfile() {
  const dot = $('#serverDot');
  try {
    await api.health();
    backendOnline = true;
    dot.textContent = '● 在线服务';
    dot.className = 'server-dot online';

    let meData = null;
    if (getToken()) {
      try {
        meData = await api.authMe();
      } catch {
        setToken('');
      }
    }
    if (!meData) {
      const created = await api.authGuest(playerName);
      setToken(created.token);
      meData = { user: created.user, hasSave: false, saveMeta: null };
    }
    applyUserUI(meData.user, meData.hasSave, meData.saveMeta);
    ensureSocketConnected();
  } catch {
    backendOnline = false;
    dot.textContent = '● 单机离线';
    dot.className = 'server-dot offline';
    $('#resumeSaveBtn').style.display = 'none';
  }
}

async function saveToCloud() {
  if (onlineMode) return toast('联机对局由服务端实时托管，断线刷新可自动恢复！');
  if (!backendOnline) return toast('当前为离线模式，无法使用云存档');
  if (!S || S.over) return;
  if (S.phase !== 'human' || S.turn !== 0) {
    return toast('请等轮到你的自由操作阶段再保存云存档！');
  }
  try {
    const snapshot = {
      round: S.round,
      turn: S.turn,
      worldId: WORLDS[worldIdx].id,
      difficulty,
      marketEvent: S.marketEvent || null,
      tiles: S.tiles,
      players: S.players
    };
    const res = await api.saveCloud(snapshot);
    sfx.coin();
    toast(`💾 云存档已保存（第 ${res.round} 回合）`);
  } catch (e) {
    toast(`存档失败：${e.message}`);
  }
}

async function resumeFromCloud() {
  try {
    const slot = await api.loadCloud();
    const snap = slot.snapshot;
    const wi = WORLDS.findIndex(w => w.id === snap.worldId);
    if (wi >= 0) { worldIdx = wi; applyWorldUI(); }
    difficulty = snap.difficulty || 'casual';
    onlineMode = false;
    GEN++;
    scene3d.setInMatch(true);
    $('#titleScreen').classList.add('hidden');
    $('#hudShell').classList.add('visible');
    $('#viewDeckBtn').style.display = '';
    $('#saveCloudBtn').style.display = '';
    const restoredTurn = Number.isInteger(snap.turn) ? snap.turn : 0;
    const restoredPlayers = (snap.players || []).map((p, i) => ({
      charIdx: i % CHARS.length,
      moveBonusUsed: false,
      recyclerEnergyUsed: false,
      tempBuyDisc: 0,
      ...p
    }));
    const isMyTurn = restoredTurn === 0 && !restoredPlayers[0]?.dead;
    S = {
      round: snap.round,
      turn: restoredTurn,
      phase: isMyTurn ? 'human' : 'busy',
      target: null,
      targetCardIdx: -1,
      over: false,
      hl: -1,
      marketEvent: snap.marketEvent || null,
      tiles: snap.tiles,
      players: restoredPlayers
    };
    window.__S = S;
    UID = Math.max(UID, ...(S.players[0]?.deck || []).map(c => c.uid + 1));
    scene3d.buildTiles();
    scene3d.buildPlayers();
    scene3d.syncPlayers();
    renderHUD();
    toast(`📂 已恢复云端存档（第 ${S.round} 回合）！`);
    if (!isMyTurn) startTurn().catch(onErr);
  } catch (e) {
    toast(`读档失败：${e.message}`);
  }
}

// ---------- ACCOUNT MODAL (Profile / Register-Upgrade / Login / My Matches) ----------
async function openAccountModal(initialTab = 'profile') {
  if (!backendOnline) return toast('当前为离线模式，暂不可管理在线账号');
  let tab = initialTab;
  let matchesCache = null;

  const render = async () => {
    const m = $('#modal');
    const u = currentUser || { nickname: playerName, authType: 'guest', wins: 0, games: 0, diamonds: 120, bestWorth: 0 };
    const isGuest = u.authType !== 'account';
    let content = '';

    if (tab === 'profile') {
      const wr = u.games ? Math.round((u.wins / u.games) * 100) : 0;
      content = `
        <div class="rk"><span>身份状态</span><span style="color:${isGuest ? '#fde68a' : '#86efac'}">${isGuest ? '🟡 访客（建议绑定正式账号防丢数据）' : `🟢 正式账号 (${u.email})`}</span></div>
        <div class="rk"><span>生涯战绩</span><span style="color:#ffd426">${u.wins} 胜 / ${u.games} 局（胜率 ${wr}%）</span></div>
        <div class="rk"><span>最高资产 & 钻石</span><span style="color:#45e5ff">¥${fmt(u.bestWorth || 0)} · 💎${u.diamonds}</span></div>
        <div class="form-field" style="margin-top:10px">
          <label>修改游戏昵称</label>
          <div class="lobby-input-row" style="margin:0">
            <input id="acctNickInput" class="form-input" style="flex:1" maxlength="16" value="${u.nickname}" />
            <button class="btn cyan" id="saveNickBtn" style="flex:none;padding:0 14px">保存昵称</button>
          </div>
        </div>
        <div class="form-err" id="acctErr"></div>
        <div class="mbtns" style="padding:6px 0 4px">
          ${isGuest
            ? `<button class="btn primary" id="goBindBtn">🔐 升级为正式账号（保留战绩）</button>`
            : `<button class="btn" id="logoutBtn">退出登录（切回访客）</button>`}
          <button class="btn" id="closeAcctBtn">关闭</button>
        </div>`;
    } else if (tab === 'auth') {
      content = `
        <div class="muted center" style="margin-bottom:8px">${isGuest ? '绑定邮箱密码后，当前访客的胜场、钻石与云存档将完整保留！' : '登录其他已有账号或注册新账号'}</div>
        <div class="form-field"><label>邮箱</label><input id="authEmail" class="form-input" type="email" placeholder="example@qq.com" /></div>
        <div class="form-field"><label>密码（至少 6 位）</label><input id="authPass" class="form-input" type="password" placeholder="请输入密码" /></div>
        <div class="form-field"><label>昵称（注册时使用）</label><input id="authNick" class="form-input" maxlength="16" value="${u.nickname}" /></div>
        <div class="form-err" id="acctErr"></div>
        <div class="mbtns" style="padding:6px 0 4px">
          <button class="btn primary" id="doRegisterBtn">${isGuest ? '✨ 绑定注册' : '✨ 注册新号'}</button>
          <button class="btn green" id="doLoginBtn">🔑 直接登录</button>
          <button class="btn" id="closeAcctBtn">关闭</button>
        </div>`;
    } else {
      if (!matchesCache) {
        try { matchesCache = (await api.myMatches(15)).matches || []; } catch { matchesCache = []; }
      }
      const listHtml = matchesCache.length
        ? matchesCache.map(r => `<div class="rk">
            <span>${r.win ? '🏆' : '💥'} ${r.mode === 'pvp' ? '🌐联机' : '🎯单机'} · ${r.rounds}轮</span>
            <span style="color:#ffd426">¥${fmt(r.netWorth)} (${r.deckSize}卡/${r.upgradedCount}+)</span>
          </div>`).join('')
        : `<div class="center muted" style="padding:20px 0">还没有对局记录，快去打一局吧！</div>`;
      content = `<div style="max-height:260px;overflow-y:auto">${listHtml}</div>
        <div class="mbtns" style="padding:8px 0 4px"><button class="btn primary" id="closeAcctBtn">关闭</button></div>`;
    }

    m.innerHTML = `<div class="mhead" style="--mc:#1e3a8a;--mcl:#2563eb">👤 账号与战绩中心</div>
      <div class="mbody">
        <div class="auth-tabs">
          <button class="auth-tab ${tab === 'profile' ? 'active' : ''}" data-atab="profile">👤 资料</button>
          <button class="auth-tab ${tab === 'auth' ? 'active' : ''}" data-atab="auth">🔐 注册/登录</button>
          <button class="auth-tab ${tab === 'matches' ? 'active' : ''}" data-atab="matches">📜 我的战绩</button>
        </div>
        ${content}
      </div>`;
    $('#mask').classList.add('show');

    m.querySelectorAll('[data-atab]').forEach(b => b.onclick = () => { tab = b.dataset.atab; render(); });
    const closeBtn = $('#closeAcctBtn');
    if (closeBtn) closeBtn.onclick = () => $('#mask').classList.remove('show');
    const goBind = $('#goBindBtn');
    if (goBind) goBind.onclick = () => { tab = 'auth'; render(); };

    const saveNick = $('#saveNickBtn');
    if (saveNick) saveNick.onclick = async () => {
      try {
        const res = await api.updateProfile($('#acctNickInput').value);
        applyUserUI(res.user);
        toast(`✅ 昵称已更新为 ${res.user.nickname}`);
        render();
      } catch (e) { $('#acctErr').textContent = e.message; }
    };

    const doReg = $('#doRegisterBtn');
    if (doReg) doReg.onclick = async () => {
      try {
        const res = await api.authRegister({
          email: $('#authEmail').value,
          password: $('#authPass').value,
          nickname: $('#authNick').value
        });
        setToken(res.token);
        applyUserUI(res.user);
        if (gameSocket) gameSocket.reconnectWithNewToken();
        toast(`🎉 注册成功！欢迎 ${res.user.nickname}`);
        tab = 'profile';
        await syncBackendProfile();
        render();
      } catch (e) { $('#acctErr').textContent = e.message; }
    };

    const doLog = $('#doLoginBtn');
    if (doLog) doLog.onclick = async () => {
      try {
        const res = await api.authLogin({
          email: $('#authEmail').value,
          password: $('#authPass').value
        });
        setToken(res.token);
        applyUserUI(res.user);
        if (gameSocket) gameSocket.reconnectWithNewToken();
        toast(`🔑 登录成功！欢迎回来，${res.user.nickname}`);
        tab = 'profile';
        matchesCache = null;
        await syncBackendProfile();
        render();
      } catch (e) { $('#acctErr').textContent = e.message; }
    };

    const logoutBtn = $('#logoutBtn');
    if (logoutBtn) logoutBtn.onclick = async () => {
      setToken('');
      if (gameSocket) gameSocket.disconnect();
      await syncBackendProfile();
      toast('已切换回新访客身份');
      $('#mask').classList.remove('show');
    };
  };

  render();
}

async function openLeaderboardModal() {
  if (!backendOnline) return toast('后端未连接，暂不可查看全服排行榜');
  try {
    const data = await api.getLeaderboard(12);
    const playersHtml = data.topPlayers?.length
      ? data.topPlayers.map((p, i) => `
        <div class="rk">
          <span>#${i + 1} ${p.authType === 'account' ? '🟢' : '🟡'} ${p.name} · ${p.wins}胜/${p.games}局 (${p.winRate}%)</span>
          <span style="color:#ffd426">最高¥${fmt(p.bestWorth)}</span>
        </div>`).join('')
      : `<div class="center muted" style="padding:18px 0">暂无上榜玩家，打完一局即可冲榜！</div>`;
    await modal({
      title: '🏆 富豪排行榜（SQLite 全服持久化）',
      color: '#b45309',
      body: `<div style="max-height:300px;overflow-y:auto">${playersHtml}</div>`,
      buttons: [{ label: '关闭', kind: 'primary', v: 'x' }]
    });
  } catch (e) {
    toast(`拉取榜单失败：${e.message}`);
  }
}

// ---------- RUMMIKUB-STYLE MULTIPLAYER LOBBY & REAL-TIME PVP ----------
function openLobbyModal() {
  if (!backendOnline) return toast('后端未连接，无法进入联机大厅');
  ensureSocketConnected();
  lobbyOpen = true;
  if (gameSocket?.isConnected()) gameSocket.send(WS_CLIENT.ROOM_LIST);
  renderLobbyModal();
}

function renderLobbyModal() {
  if (!lobbyOpen) return;
  const m = $('#modal');
  const myId = currentUser?.id;

  let body = '';
  if (!onlineRoom) {
    const pubHtml = onlinePublicRooms.length
      ? onlinePublicRooms.map(r => {
          const filled = r.seats.filter(Boolean).length;
          const wName = WORLDS.find(w => w.id === r.worldId)?.name || '落日海港';
          return `<div class="room-item">
            <span>🏠 <b>${r.code}</b> · ${wName} · ${filled}/4人</span>
            <button class="mini-act-btn" data-join-code="${r.code}">加入</button>
          </div>`;
        }).join('')
      : `<div class="muted center" style="padding:10px 0">暂无公开房间，点下方创建一个邀请好友吧！</div>`;

    body = `<div class="muted center">2~4 人真人同盘实时联机（空位支持添加 AI 补位 · 断线重连）</div>
      <div class="lobby-input-row">
        <input id="roomCodeInput" class="lobby-input" maxlength="6" placeholder="输入 6 位房间码" />
        <button class="btn cyan" id="joinRoomBtn" style="flex:none;padding:0 16px">加入房间</button>
      </div>
      <div class="mbtns" style="padding:4px 0 6px">
        <button class="btn primary" id="createPubBtn">✨ 创建公开房</button>
        <button class="btn purple" id="createPrivBtn">🔒 创建私密房</button>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px">
        <span class="muted">🌐 公开房间列表</span>
        <button class="mini-act-btn" id="refreshRoomsBtn">刷新</button>
      </div>
      <div class="room-list-box">${pubHtml}</div>
      <div class="mbtns" style="padding:4px 0"><button class="btn" id="closeLobbyBtn">返回</button></div>`;
  } else {
    const isHost = onlineRoom.hostId === myId;
    const wObj = WORLDS.find(w => w.id === onlineRoom.worldId) || WORLDS[0];
    const diffLabel = { casual: '休闲', normal: '标准', master: '大师' }[onlineRoom.difficulty] || '休闲';

    const seatsHtml = onlineRoom.seats.map((s, idx) => {
      if (!s) {
        return `<div class="seat-card">
          <div class="seat-top"><span class="muted">座位 ${idx + 1} · 空</span></div>
          <div class="seat-sub"><span>等待好友加入</span>${isHost ? `<button class="mini-act-btn" data-add-ai="1">+ 添加AI</button>` : ''}</div>
        </div>`;
      }
      const isMe = !s.ai && s.userId === myId;
      const isSeatHost = !s.ai && s.userId === onlineRoom.hostId;
      const actBtn = isHost && !isSeatHost
        ? (s.ai
          ? `<button class="mini-act-btn danger" data-rm-ai="${idx}">移除</button>`
          : `<button class="mini-act-btn danger" data-kick="${idx}">踢出</button>`)
        : '';
      const heroIdx = Number.isInteger(s.charIdx) ? s.charIdx % 4 : idx % 4;
      const heroName = CHARS[heroIdx]?.name || '';
      return `<div class="seat-card filled ${isMe ? 'me' : ''}">
        <div class="seat-top">
          <span>${CHAR_ICONS[heroIdx]} ${isSeatHost ? '👑' : (s.ai ? '' : '👤')} ${s.name}${isMe ? '(你)' : ''}</span>
          ${actBtn}
        </div>
        <div class="seat-sub">
          <span style="color:${s.ready ? '#4ade80' : '#fbbf24'}">${s.ready ? '✓ 已准备' : '未准备'} · ${heroName}</span>
          <span>${s.ai ? 'AI 机器人' : (s.online ? '🟢 在线' : '⚪ 离线')}</span>
        </div>
      </div>`;
    }).join('');

    const cfgRow = isHost ? `<div class="cfg-row">
      <button class="mini-act-btn" id="cfgWorldBtn">地图: ${wObj.emoji}${wObj.name} ↻</button>
      <button class="mini-act-btn" id="cfgDiffBtn">难度: ${diffLabel} ↻</button>
      <button class="mini-act-btn" id="cfgVisBtn">${onlineRoom.visibility === 'public' ? '🌐 公开房' : '🔒 私密房'} ↻</button>
    </div>` : `<div class="muted center" style="margin-bottom:6px">${wObj.emoji}${wObj.name} · ${diffLabel} · ${onlineRoom.visibility === 'public' ? '公开房' : '私密房'}</div>`;

    body = `<div class="center" style="font-size:18px;font-weight:900;color:#ffd426;letter-spacing:2px">房间码：${onlineRoom.code}</div>
      ${cfgRow}
      <div class="seat-grid">${seatsHtml}</div>
      <div class="chat-box" id="lobbyChat">${onlineChatLines.map(l => `<div>${l}</div>`).join('') || '<div class="muted">把 6 位房间码发给好友即可同盘联机！</div>'}</div>
      <div class="lobby-input-row">
        <input id="chatInput" class="lobby-input" style="text-transform:none" placeholder="发条房间消息…" />
        <button class="btn cyan" id="sendChatBtn" style="flex:none;padding:0 14px">发送</button>
      </div>
      <div class="mbtns" style="padding:6px 0 4px">
        ${isHost
          ? `<button class="btn primary" id="startRoomBtn">🚀 开始联机对局</button>`
          : `<button class="btn green" id="readyRoomBtn">✓ 准备 / 取消</button>`}
        <button class="btn" id="leaveRoomBtn">离开房间</button>
      </div>`;
  }

  m.innerHTML = `<div class="mhead" style="--mc:#1d4ed8;--mcl:#3b82f6">🌐 实时联机对战大厅</div><div class="mbody">${body}</div>`;
  $('#mask').classList.add('show');

  if (!onlineRoom) {
    $('#createPubBtn').onclick = () => gameSocket.send(WS_CLIENT.ROOM_CREATE, { worldId: WORLDS[worldIdx].id, difficulty, visibility: 'public', charIdx: selectedHeroIdx });
    $('#createPrivBtn').onclick = () => gameSocket.send(WS_CLIENT.ROOM_CREATE, { worldId: WORLDS[worldIdx].id, difficulty, visibility: 'private', charIdx: selectedHeroIdx });
    $('#joinRoomBtn').onclick = () => {
      const code = ($('#roomCodeInput').value || '').trim().toUpperCase();
      if (code) gameSocket.send(WS_CLIENT.ROOM_JOIN, { code, charIdx: selectedHeroIdx });
    };
    $('#refreshRoomsBtn').onclick = () => gameSocket.send(WS_CLIENT.ROOM_LIST);
    m.querySelectorAll('[data-join-code]').forEach(b => b.onclick = () => gameSocket.send(WS_CLIENT.ROOM_JOIN, { code: b.dataset.joinCode, charIdx: selectedHeroIdx }));
    $('#closeLobbyBtn').onclick = () => { lobbyOpen = false; $('#mask').classList.remove('show'); };
  } else {
    m.querySelectorAll('[data-add-ai]').forEach(b => b.onclick = () => gameSocket.send(WS_CLIENT.ROOM_ADD_AI));
    m.querySelectorAll('[data-rm-ai]').forEach(b => b.onclick = () => gameSocket.send(WS_CLIENT.ROOM_REMOVE_AI, { seat: Number(b.dataset.rmAi) }));
    m.querySelectorAll('[data-kick]').forEach(b => b.onclick = () => gameSocket.send(WS_CLIENT.ROOM_KICK, { seat: Number(b.dataset.kick) }));
    if ($('#cfgWorldBtn')) $('#cfgWorldBtn').onclick = () => {
      const curI = WORLDS.findIndex(w => w.id === onlineRoom.worldId);
      const nextW = WORLDS[(curI + 1) % WORLDS.length];
      gameSocket.send(WS_CLIENT.ROOM_CONFIG, { worldId: nextW.id });
    };
    if ($('#cfgDiffBtn')) $('#cfgDiffBtn').onclick = () => {
      const order = ['casual', 'normal', 'master'];
      const nextD = order[(order.indexOf(onlineRoom.difficulty) + 1) % order.length];
      gameSocket.send(WS_CLIENT.ROOM_CONFIG, { difficulty: nextD });
    };
    if ($('#cfgVisBtn')) $('#cfgVisBtn').onclick = () => {
      gameSocket.send(WS_CLIENT.ROOM_CONFIG, { visibility: onlineRoom.visibility === 'public' ? 'private' : 'public' });
    };
    const sendChat = () => {
      const txt = ($('#chatInput').value || '').trim();
      if (txt) { gameSocket.send(WS_CLIENT.ROOM_CHAT, { text: txt }); $('#chatInput').value = ''; }
    };
    $('#sendChatBtn').onclick = sendChat;
    $('#chatInput').onkeydown = e => { if (e.key === 'Enter') sendChat(); };
    if ($('#startRoomBtn')) $('#startRoomBtn').onclick = () => gameSocket.send(WS_CLIENT.ROOM_START, { quickMode: false });
    if ($('#readyRoomBtn')) $('#readyRoomBtn').onclick = () => gameSocket.send(WS_CLIENT.ROOM_READY);
    $('#leaveRoomBtn').onclick = () => {
      gameSocket.send(WS_CLIENT.ROOM_LEAVE);
      onlineRoom = null;
      onlineChatLines = [];
      renderLobbyModal();
    };
    const box = $('#lobbyChat');
    if (box) box.scrollTop = box.scrollHeight;
  }
}

function handleSocketMessage(msg) {
  const { type, payload } = msg;
  if (type === WS_SERVER.WELCOME) {
    onlinePublicRooms = payload.rooms || [];
    if (lobbyOpen && !onlineRoom) renderLobbyModal();
  } else if (type === WS_SERVER.ROOMS_LIST) {
    onlinePublicRooms = payload.rooms || [];
    if (lobbyOpen && !onlineRoom) renderLobbyModal();
  } else if (type === WS_SERVER.ROOM_STATE) {
    onlineRoom = payload;
    if (payload.status === ROOM_STATUS.WAITING) {
      if (onlineMode) {
        // Returned to waiting room via Rematch
        onlineMode = false;
        activePromptId = null;
        starterPromptShown = false;
        hideDiceOverlay(0);
        $('#hudShell').classList.remove('visible');
        $('#titleScreen').classList.remove('hidden');
        $('#viewDeckBtn').style.display = 'none';
        $('#saveCloudBtn').style.display = 'none';
        $('#autoPlayBtn').style.display = 'none';
        $('#emoteBtn').style.display = 'none';
        scene3d.setInMatch(false);
        lobbyOpen = true;
      }
      if (lobbyOpen) renderLobbyModal();
    }
  } else if (type === WS_SERVER.ROOM_LEFT) {
    onlineRoom = null;
    onlineChatLines = [];
    if (lobbyOpen) renderLobbyModal();
  } else if (type === WS_SERVER.ROOM_KICKED) {
    onlineRoom = null;
    onlineChatLines = [];
    toast(`⚠️ ${payload.message || '你已离开房间'}`);
    if (lobbyOpen) renderLobbyModal();
  } else if (type === WS_SERVER.ROOM_CHAT) {
    onlineChatLines.push(`<b>${payload.from}</b>: ${payload.text}`);
    if (onlineChatLines.length > 40) onlineChatLines.shift();
    if (lobbyOpen && onlineRoom) renderLobbyModal();
    else if (onlineMode) toast(`💬 <b>${payload.from}</b>: ${payload.text}`);
  } else if (type === WS_SERVER.ROOM_EMOTE) {
    const em = payload.emote;
    sfx.coin();
    toast(`${em.emoji} <b>${payload.from}</b>: ${em.text}`);
    if (onlineMode && S) {
      const senderP = S.players.find(p => p.userId === payload.userId);
      if (senderP) floatText(senderP.pos, `${em.emoji} ${em.text}`, 'info');
    }
  } else if (type === WS_SERVER.ERROR) {
    toast(`⚠️ ${payload.message || '操作失败'}`);
  } else if (type === WS_SERVER.GAME_EVENTS) {
    const evs = payload.events || [];
    onlineEventChain = onlineEventChain.then(() => playOnlineEvents(evs)).catch(() => {});
  } else if (type === WS_SERVER.GAME_SNAPSHOT) {
    onlineEventChain = onlineEventChain.then(() => applyOnlineSnapshot(payload)).catch(() => {});
  } else if (type === WS_SERVER.GAME_OVER) {
    onlineEventChain = onlineEventChain.then(() => showOnlineGameOver(payload)).catch(() => {});
  }
}

async function playOnlineEvents(events) {
  for (const ev of events) {
    if (!onlineMode) return;
    if (ev.type === 'dice') {
      sfx.dice();
      const faces = ev.faces || [ev.baseRoll || 1];
      scene3d.setDiceSpin(true, faces[0]);
      const tick = setInterval(() => {
        showDiceOverlay(faces.map(() => 1 + rand(6)), `<b style="color:${ev.playerColor || '#ffd426'}">${ev.playerName}</b> 掷骰中…`, 'rolling');
      }, 85);
      showDiceOverlay(faces.map(() => 1 + rand(6)), `<b style="color:${ev.playerColor || '#ffd426'}">${ev.playerName}</b> 掷骰中…`, 'rolling');
      await new Promise(r => setTimeout(r, 560));
      clearInterval(tick);
      scene3d.setDiceSpin(false, faces[0]);
      const lbl = ev.gearBonus
        ? `<b style="color:${ev.playerColor || '#ffd426'}">${ev.playerName}</b> 掷出 <b>${ev.baseRoll}</b> + 1⚙️ = <b>${ev.total}</b> 步`
        : (faces.length > 1
          ? `<b style="color:${ev.playerColor || '#ffd426'}">${ev.playerName}</b> 双骰 <b>${faces[0]}+${faces[1]} = ${ev.total}</b> 步`
          : `<b style="color:${ev.playerColor || '#ffd426'}">${ev.playerName}</b> 掷出 <b>${ev.total}</b> 点`);
      showDiceOverlay(faces, lbl, 'landed');
      await new Promise(r => setTimeout(r, 280));
      hideDiceOverlay(680);
    } else if (ev.type === 'move' && S && S.players[ev.seat]) {
      for (const tileIdx of (ev.path || [])) {
        if (!onlineMode) return;
        S.players[ev.seat].pos = tileIdx;
        sfx.hop();
        scene3d.syncPlayers(ev.seat);
        await new Promise(r => setTimeout(r, 145));
      }
    } else if (ev.type === 'vfx') {
      if (ev.kind === 'coins') {
        sfx.coin(); scene3d.burstCoins(ev.tileIdx, 14);
        if (S && ev.seat !== undefined) celebrateCashGain(ev.tileIdx, ev.seat, 7);
      }
      else if (ev.kind === 'confetti') {
        sfx.build(); scene3d.burstConfetti(ev.tileIdx, ev.color ? parseInt(String(ev.color).replace('#', ''), 16) : 0xffd426, 18);
        if (S && ev.seat !== undefined) scene3d.triggerReaction(ev.seat, 'happy', 1.3);
      }
      else if (ev.kind === 'explosion') {
        sfx.pay(); scene3d.burstExplosion(ev.tileIdx); scene3d.punchFov(1.8); flashVignette('hit');
        if (S && ev.seat !== undefined) scene3d.triggerReaction(ev.seat, 'shock', 1.4);
      }
      else if (ev.kind === 'portal') { sfx.coin(); scene3d.burstPortal(ev.tileIdx); scene3d.punchFov(-1.6); flashVignette('epic'); }
      else if (ev.kind === 'shield') { sfx.coin(); scene3d.burstShield(ev.tileIdx); }
      else if (ev.kind === 'pay') {
        sfx.pay(); if (ev.shake) { scene3d.shake(ev.shake); flashVignette('hit'); }
        if (S && ev.seat !== undefined) scene3d.triggerReaction(ev.seat, 'shock', 1.2);
      }
      if (ev.text) floatText(ev.tileIdx, ev.text, ev.textKind || 'info');
    } else if (ev.type === 'toast') {
      toast(ev.text);
    }
  }
}

function applyOnlineSnapshot(snap) {
  const enteringMatch = !onlineMode;
  onlineMode = true;
  onlineMySeat = snap.mySeat >= 0 ? snap.mySeat : 0;
  onlineMeta = snap.meta || null;
  onlineWaitingPrompt = snap.waitingPrompt || null;

  if (enteringMatch) {
    GEN++;
    lobbyOpen = false;
    activePromptId = null;
    starterPromptShown = false;
    const wi = WORLDS.findIndex(w => w.id === snap.worldId);
    if (wi >= 0) { worldIdx = wi; applyWorldUI(); }
    difficulty = snap.difficulty || 'casual';
    scene3d.setInMatch(true);
    $('#titleScreen').classList.add('hidden');
    $('#hudShell').classList.add('visible');
    $('#viewDeckBtn').style.display = '';
    $('#saveCloudBtn').style.display = 'none';
    $('#mask').classList.remove('show');
    hideTip();
  }

  const prevTiles = S?.tiles || null;
  const prevCount = S?.players?.length || 0;
  const preserveTarget = S && S.phase === 'target' && snap.phase === 'action' && snap.turn === onlineMySeat;

  S = {
    round: snap.round,
    turn: snap.turn,
    phase: preserveTarget ? 'target' : (snap.phase === 'action' && snap.turn === onlineMySeat ? 'human' : snap.phase),
    target: preserveTarget ? S.target : null,
    targetCardIdx: preserveTarget ? S.targetCardIdx : -1,
    over: snap.over,
    hl: snap.hl,
    marketEvent: snap.marketEvent || null,
    tiles: snap.tiles,
    players: snap.players.map(p => ({ ...p, human: p.id === onlineMySeat }))
  };
  window.__S = S;

  if (enteringMatch || !prevTiles || prevCount !== S.players.length) {
    scene3d.buildTiles();
    scene3d.buildPlayers();
  } else {
    S.tiles.forEach((t, i) => {
      const pt = prevTiles[i];
      if (!pt || pt.owner !== t.owner || pt.level !== t.level || pt.block !== t.block) {
        scene3d.updateTile(i, pt.owner !== t.owner || pt.level !== t.level);
      }
    });
  }
  scene3d.syncPlayers();
  renderHUD();

  // Starter relic selection modal
  if (snap.phase === 'pick_starter' && snap.starterChoices && !starterPromptShown) {
    starterPromptShown = true;
    showOnlineStarterModal(snap.starterChoices);
    return;
  }
  if (snap.phase !== 'pick_starter') starterPromptShown = false;

  // Interactive prompt modal for active seat
  if (snap.phase === 'prompt' && snap.prompt && snap.prompt.id !== activePromptId) {
    activePromptId = snap.prompt.id;
    showOnlinePromptModal(snap.prompt);
  } else if (!snap.prompt && activePromptId) {
    activePromptId = null;
    if (!lobbyOpen && !snap.over) $('#mask').classList.remove('show');
  }
}

async function showOnlineStarterModal(choices) {
  const v = await modal({
    title: '🎁 联机开局 · 选择初始遗物',
    color: '#0369a1',
    body: `<div class="muted center" style="margin-bottom:9px">所有玩家同时挑选 1 件遗物，选完立刻开始第 1 回合！</div>
      <div class="pick-grid">${choices.map(r => renderPickRelicHTML(r, { dataV: r.id })).join('')}</div>`,
    buttons: [{ label: '随机选一个', v: choices[0].id }]
  });
  if (onlineMode) gameSocket.send(WS_CLIENT.GAME_ACTION, { kind: 'pick_starter', relicId: v });
}

async function showOnlinePromptModal(pr) {
  let v = 'skip';
  if (pr.kind === 'buy') {
    const owned = pr.zoneOwned ?? 0;
    const total = pr.zoneTotal ?? 2;
    const willMono = owned + 1 === total;
    v = await modal({
      title: `🏡 购买【${pr.tileName}】`, color: '#1e3a8a',
      body: `<div class="deed" style="--zd:${ZONES[pr.zone]}"><div class="deed-top">${pr.tileName}</div><div class="deed-price">¥${fmt(pr.cost)}</div>
        <div class="deed-mono ${willMono ? 'hot' : ''}">${willMono ? `👑 买下即完成同色垄断 (${total}/${total})，整街租金翻倍 ×2！` : `同色街区进度：已占 ${owned}/${total}（集齐租金 ×2）`}</div>
        <table class="rent">${[0, 1, 2, 3].map(l => `<tr><td>${LEVEL_NAMES[l]}</td><td>过路费 ¥${fmt(pr.rents[l])}</td></tr>`).join('')}</table></div>`,
      buttons: [{ label: '暂不购买', v: 'n' }, { label: `买下 (¥${fmt(pr.cost)})`, kind: 'primary', v: 'y' }]
    });
  } else if (pr.kind === 'upgrade') {
    v = await modal({
      title: `🏗️ 升级【${pr.tileName}】`, color: '#065f46',
      body: `<div class="center"><div style="font-size:17px;font-weight:900">${LEVEL_NAMES[pr.level]} → <span style="color:#ffd426">${LEVEL_NAMES[pr.level + 1]}</span></div>
        <div class="muted" style="margin-top:6px">过路费 ¥${fmt(pr.curRent)} → ¥${fmt(pr.nextRent)}</div>
        <div class="muted" style="margin-top:6px">升级费用 <b style="color:#ffd426">¥${fmt(pr.cost)}</b></div></div>`,
      buttons: [{ label: '下次', v: 'n' }, { label: `升级 ¥${fmt(pr.cost)}`, kind: 'green', v: 'y' }]
    });
  } else if (pr.kind === 'rent') {
    v = await modal({
      title: '💸 支付过路费', color: '#991b1b',
      body: `<div class="center"><div class="muted">这里是 <b>${pr.ownerName}</b> 的 <b>${pr.tileName}</b>（${LEVEL_NAMES[pr.level]}）</div><div class="big">-¥${fmt(pr.rent)}</div></div>`,
      buttons: pr.shields > 0
        ? [{ label: `🛡️ 耗免租盾 (剩${pr.shields})`, kind: 'green', v: 'free' }, { label: '支付', kind: 'primary', v: 'pay' }]
        : [{ label: '支付', kind: 'primary', v: 'pay' }]
    });
  } else if (pr.kind === 'bank') {
    const btns = [{ label: '领分红 +¥900', kind: 'green', v: 'div' }, { label: '💳 贷款 +¥3,000', kind: 'primary', v: 'loan' }];
    if (pr.canRepay && pr.debt > 0) {
      btns.push({ label: `✅ 9折清债 (-¥${fmt(pr.repayCost)})`, kind: 'cyan', v: 'repay' });
    }
    v = await modal({
      title: '🏦 信贷银行', color: '#b45309',
      body: `<div class="center muted">稳健领分红、杠杆贷款 ¥3,000，或享 9 折信用优惠提前清债！<br/>当前贷款：<b>¥${fmt(pr.debt)}</b>${pr.debt > 0 ? `（9折清偿仅需 ¥${fmt(pr.repayCost)}）` : ''}</div>`,
      buttons: btns
    });
  } else if (pr.kind === 'draft') {
    v = await modal({
      title: pr.title, color: '#0369a1',
      body: `<div class="muted center" style="margin-bottom:9px">${pr.subtitle}${pr.autoUp ? '（⚒️大师铁砧：自动强化为+！）' : ''}</div>
        <div class="pick-grid">${pr.choices.map(c => renderPickCardHTML(c, { dataV: c.id, autoUp: pr.autoUp })).join('')}</div>`,
      buttons: [{ label: '跳过', v: 'skip' }]
    });
  } else if (pr.kind === 'relic') {
    v = await modal({
      title: pr.title, color: '#b45309',
      body: `<div class="muted center" style="margin-bottom:9px">${pr.subtitle}</div>
        <div class="pick-grid">${pr.choices.map(r => renderPickRelicHTML(r, { dataV: r.id })).join('')}</div>`,
      buttons: [{ label: '跳过', v: 'skip' }]
    });
  } else if (pr.kind === 'shop') {
    v = await modal({
      title: '🏪 肉鸽构筑商店', color: '#0f766e',
      body: `<div class="muted center" style="margin-bottom:9px">现金 <b style="color:#ffd426">¥${fmt(pr.cash)}</b></div>
        <div class="pick-grid">
          ${pr.cards.map(c => renderPickCardHTML(c, { dataV: `c:${c.id}`, disabled: pr.cash < c.price, autoUp: pr.autoUp, price: c.price, fmt })).join('')}
          ${pr.relic ? renderPickRelicHTML(pr.relic, { dataV: `r:${pr.relic.id}`, disabled: pr.cash < pr.relic.price, price: pr.relic.price, fmt }) : ''}
        </div>`,
      buttons: [
        ...(pr.canReroll ? [{ label: '🔄 刷新 ¥300', kind: 'cyan', v: 'reroll' }] : []),
        ...(pr.canForge ? [{ label: '⚒️ 锻造 ¥700', kind: 'green', v: 'forge' }] : []),
        ...(pr.canBurn ? [{ label: '🔥 删牌 ¥600', kind: 'purple', v: 'burn' }] : []),
        { label: '离开', v: 'skip' }
      ]
    });
  } else if (pr.kind === 'forge') {
    v = await modal({
      title: pr.cost ? `⚒️ 锻造升级卡牌（¥${fmt(pr.cost)}）` : '⚒️ 锻造炉 · 免费强化 1 张牌！',
      color: '#ea580c',
      body: `<div class="deck-list">${pr.candidates.map(c => `<div class="deck-mini clickable forgeable" data-v="${c.uid}">
        <div class="deck-mini-art">${renderCardArt(c)}</div><b>${c.name} → <span style="color:#059669">${c.name}+</span></b>
        <small>⚡${c.cost}→⚡${c.upCost} · ${c.upDesc}</small></div>`).join('')}</div>`,
      buttons: [{ label: '取消', v: 'skip' }]
    });
  } else if (pr.kind === 'burn') {
    v = await modal({
      title: `🔥 焚毁精简卡组（¥${fmt(pr.cost)}）`, color: '#be123c',
      body: `<div class="deck-list">${pr.candidates.map(c => `<div class="deck-mini clickable burnable" data-v="${c.uid}">
        <div class="deck-mini-art">${renderCardArt(c)}</div><b>${c.displayName} (⚡${c.cost})</b><small>${c.desc}</small></div>`).join('')}</div>`,
      buttons: [{ label: '取消', v: 'skip' }]
    });
  }
  if (onlineMode && activePromptId === pr.id) {
    gameSocket.send(WS_CLIENT.GAME_ACTION, { kind: 'respond', promptId: pr.id, choice: v });
  }
}

async function showOnlineGameOver(payload) {
  const rk = payload.ranking || [];
  const meRow = rk.find(r => r.id === onlineMySeat);
  const win = Boolean(meRow?.win);
  if (win) sfx.win();
  syncBackendProfile();

  const isHost = onlineRoom && onlineRoom.hostId === currentUser?.id;
  const v = await modal({
    title: win ? '🏆 联机夺冠 · 你赢啦！' : '💥 联机对局结束',
    color: win ? '#d97706' : '#1e3a8a',
    body: `<div class="muted center" style="margin-bottom:10px">共 ${payload.rounds} 回合 · 战绩与钻石奖励已自动写入 SQLite！</div>
      ${rk.map(r => `<div class="rk">
        <span>#${r.rank} ${CHAR_ICONS[r.id % 4]} ${r.name}${r.id === onlineMySeat ? '(你)' : ''}</span>
        <span style="color:#ffd426">${r.dead ? '破产' : '¥' + fmt(r.worth)}</span>
      </div>`).join('')}`,
    buttons: [
      ...(isHost ? [{ label: '🔄 返回房间再来一局', kind: 'primary', v: 'rematch' }] : []),
      { label: '离开房间返回标题', v: 'leave' }
    ]
  });
  if (v === 'rematch' && isHost) {
    gameSocket.send(WS_CLIENT.ROOM_REMATCH);
  } else {
    if (gameSocket?.isConnected()) gameSocket.send(WS_CLIENT.ROOM_LEAVE);
    onlineRoom = null;
    backToTitle();
  }
}

// ---------- MATCH SETUP & GAME LOOP ----------
function setupEmptyState() {
  const heroOrder = [selectedHeroIdx, ...[0, 1, 2, 3].filter(i => i !== selectedHeroIdx)];
  S = {
    round: 1, turn: 0, phase: 'busy', target: null, targetCardIdx: -1, over: false, hl: -1, marketEvent: null,
    tiles: BOARD_LAYOUT.map((l, i) => l[0] === 'p'
      ? { i, type: 'p', zone: l[1], name: l[2], price: l[3], owner: -1, level: 0, block: false }
      : { i, type: l[0], name: l[1], block: false }),
    players: heroOrder.map((charIdx, i) => {
      const c = CHARS[charIdx];
      const deck = STARTER_IDS.map(id => makeCard(id, charIdx === 0 && id === 'step_2'));
      const bonusAI = difficulty === 'master' ? 2000 : (difficulty === 'normal' ? 800 : 0);
      const traitCash = charIdx === 1 ? 1000 : 0;
      return {
        ...c, id: i, charIdx, name: i === 0 ? playerName : c.name, human: i === 0,
        cash: START_CASH + (i === 0 ? 0 : bonusAI) + traitCash, debt: 0, pos: 0, jail: 0, dead: false,
        shields: charIdx === 3 ? 2 : 0, energy: 2, maxEnergy: 2, playedThisTurn: 0, moveBonusUsed: false, recyclerEnergyUsed: false, tempBuyDisc: 0,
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
      <div class="pick-grid">${avail.map(r => renderPickRelicHTML(r, { dataV: r.id })).join('')}</div>`,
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
      <div class="pick-grid">${picks.map(c => renderPickCardHTML(c, { dataV: c.id, autoUp })).join('')}</div>`,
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
    body: `<div class="muted center" style="margin-bottom:8px">点击任意卡牌永久强化为镭射「+」版本：</div>
      <div class="deck-list">${cands.map(inst => {
        const b = CARDS_DB[inst.id];
        return `<div class="deck-mini clickable forgeable" data-v="${inst.uid}">
          <div class="deck-mini-art">${renderCardArt(b)}</div>
          <b>${b.name} → <span style="color:#059669">${b.name}+</span></b>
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
  const me = S.players[mySeatIdx()] || S.players[0];
  const deckArr = Array.isArray(me.deck) ? me.deck : [];
  const drawCnt = Array.isArray(me.draw) ? me.draw.length : (me.drawCount ?? 0);
  const handCnt = Array.isArray(me.hand) ? me.hand.length : (me.handCount ?? 0);
  const discCnt = Array.isArray(me.discard) ? me.discard.length : (me.discardCount ?? 0);
  const v = await modal({
    title: burnMode ? '🔥 焚毁精简卡组（¥600）' : `📚 我的肉鸽牌库（${deckArr.length}张）`,
    color: burnMode ? '#be123c' : '#3730a3',
    body: `<div class="muted center" style="margin-bottom:8px">${burnMode ? '点击永久移除 1 张弱牌，提高核心连招概率' : `抽牌堆 ${drawCnt} · 手牌 ${handCnt} · 弃牌堆 ${discCnt}`}</div>
      <div class="deck-list">${deckArr.map(inst => {
        const c = inst.displayName ? inst : cardSpec(inst);
        return `<div class="deck-mini ${c.up ? 'is-up' : ''} ${burnMode ? 'clickable burnable' : ''}" ${burnMode ? `data-v="${inst.uid}"` : ''}>
          <div class="deck-mini-art">${renderCardArt(c)}</div>
          <b>${c.displayName} (⚡${c.cost})</b>
          <small>${c.desc}</small>
        </div>`;
      }).join('')}</div>`,
    buttons: [{ label: '关闭', v: 'x' }]
  });
  if (!onlineMode && burnMode && v !== 'x' && me.cash >= 600 && me.deck.length > 4) {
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
  p.playedThisTurn = 0; p.moveBonusUsed = false; p.recyclerEnergyUsed = false; p.tempBuyDisc = 0;
  p.maxEnergy = 2 + (hasRelic(p, 'gambler') ? 1 : 0) + (hasRelic(p, 'wallst') && p.debt > 0 ? 1 : 0) + (activeEventId() === 'energy_surge' ? 1 : 0);
  p.energy = p.maxEnergy;
  const turnKey = `${S.round}:${S.turn}`;
  if (turnKey !== lastBannerKey) {
    lastBannerKey = turnKey;
    showTurnBanner(p.name, p.color, Boolean(p.human));
  }
  renderHUD();

  if (p.jail > 0) {
    p.jail--; toast(`${nm(p)} 在监狱休整，跳过本回合`);
    await wait(750); return endTurn();
  }
  if (p.human && !AUTO) {
    const drawN = 3 + (hasRelic(p, 'gambler') ? 1 : 0) + ((p.charIdx ?? p.id) === 2 ? 1 : 0);
    drawCards(p, drawN);
    pendingDealAnim = true;
    S.phase = 'human'; renderHUD(); return;
  }
  await wait(440);
  await aiPlayCards(p);
  await rollAndMove(p);
}

// Personality-driven AI card tactics (阿财: Tycoon, 多多: Disruptor, 金宝: Tactician)
async function aiPlayCards(p) {
  const aggro = difficulty === 'master' ? 0.58 : (difficulty === 'normal' ? 0.44 : 0.32);
  if (Math.random() > aggro) return;
  const foes = alive().filter(o => o !== p).sort((a, b) => worth(b) - worth(a));
  const leader = foes[0];

  const chId = p.charIdx ?? p.id;
  // 金宝 (charIdx 3): defensive shield tactician if facing pricey enemy tiles within 6 steps
  if (chId === 3 && p.shields < 2) {
    let dangerAhead = false;
    for (let d = 1; d <= 6; d++) {
      const nt = S.tiles[(p.pos + d) % N_TILES];
      if (nt?.type === 'p' && nt.owner >= 0 && nt.owner !== p.id && rentOf(nt) >= 1000) { dangerAhead = true; break; }
    }
    if (dangerAhead && Math.random() < 0.6) {
      p.shields++;
      scene3d.burstShield(p.pos);
      floatText(p.pos, '🛡️ +1盾', 'info');
      toast(`🛡️ ${nm(p)} 察觉前方高租区，提前开启免租护盾！`);
      renderHUD(); await wait(440); return;
    }
  }

  // 阿财 (charIdx 1): tycoon upgrades his own property when rich or during build_boom
  if (chId === 1 && (p.cash >= 3600 || activeEventId() === 'build_boom')) {
    const myProp = S.tiles.filter(t => t.type === 'p' && t.owner === p.id && t.level < 3).sort((a, b) => b.price - a.price)[0];
    if (myProp && Math.random() < 0.45) {
      myProp.level++; scene3d.updateTile(myProp.i); sfx.build();
      scene3d.burstConfetti(myProp.i, 0xffd426, 18);
      floatText(myProp.i, `🏗️ 极速升${LEVEL_NAMES[myProp.level]}!`, 'gain');
      toast(`🏗️ ${nm(p)} 发动极速施工，将 ${myProp.name} 升为${LEVEL_NAMES[myProp.level]}！`);
      renderHUD(); await wait(480); return;
    }
  }

  // 多多 (charIdx 2) & general AI: target highest-level rival landmark or block the richest leader!
  const tg = S.tiles.filter(t => t.type === 'p' && t.owner >= 0 && t.owner !== p.id && t.level > 0)
    .sort((a, b) => (b.owner === leader?.id ? 2 : 0) + b.level - ((a.owner === leader?.id ? 2 : 0) + a.level))[0];
  if (tg && Math.random() < (chId === 2 ? 0.62 : 0.42)) {
    tg.level--; scene3d.updateTile(tg.i); sfx.pay();
    scene3d.launchArc(p.pos, tg.i, 0xff4d6d);
    scene3d.burstExplosion(tg.i);
    floatText(tg.i, '💣 拆毁!', 'loss');
    toast(`${nm(p)} 拆毁了 ${tg.name} 一层建筑！`);
    triggerBomberRelic(p); triggerSharkRelic(p);
    renderHUD(); await wait(500);
  } else if (leader && Math.random() < (chId === 2 ? 0.65 : 0.38)) {
    const t = S.tiles[(leader.pos + 1 + rand(4)) % N_TILES];
    if (validTarget('block', t)) {
      t.block = true; scene3d.updateTile(t.i);
      scene3d.launchArc(p.pos, t.i, 0xff9f43);
      floatText(t.i, '🚧 路障!', 'info');
      toast(`${nm(p)} 瞄准领先者，在 ${t.name} 放了路障！`);
      triggerBomberRelic(p); renderHUD(); await wait(460);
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
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${isRed ? '#f43f5e' : '#4a2e22'}"/><circle cx="${x - r * 0.28}" cy="${y - r * 0.28}" r="${r * 0.28}" fill="rgba(255,255,255,0.48)"/>`
  ).join('');
  return `<svg class="die-svg" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
    <rect x="4" y="4" width="92" height="92" rx="24" fill="#fffaf0" stroke="#5c3a2c" stroke-width="6"/>
    <rect x="12" y="11" width="76" height="22" rx="11" fill="rgba(255,255,255,0.72)"/>
    <rect x="11" y="11" width="78" height="78" rx="18" fill="none" stroke="#f1dfc7" stroke-width="2.5"/>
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
      const sal = SALARY * (hasRelic(p, 'double_sal') ? 2 : 1) * (activeEventId() === 'payday_fest' ? 2 : 1);
      p.cash += sal; sfx.coin();
      if ((p.charIdx ?? p.id) === 3 && p.shields < 3) {
        p.shields += 1;
        toast(`🐱 ${nm(p)} 护盾招财猫：过起点补 1 层免租盾！`);
      }
      scene3d.burstCoins(0, 16);
      celebrateCashGain(0, p.id, 8, true);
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
      scene3d.triggerReaction(p.id, 'shock', 1.35);
      if (p.id === mySeatIdx()) flashVignette('hit');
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
    const bonus = 1000 * (hasRelic(p, 'double_sal') ? 2 : 1) * (activeEventId() === 'payday_fest' ? 2 : 1);
    p.cash += bonus; sfx.coin(); celebrateCashGain(0, p.id, 7, true); toast(`${nm(p)} 停在起点，额外奖 ¥${fmt(bonus)}`);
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
      const rc = repayCostOf(p.debt);
      const btns = [{ label: '领分红 +¥900', kind: 'green', v: 'div' }, { label: '💳 贷款 +¥3,000', kind: 'primary', v: 'loan' }];
      if (p.debt > 0 && p.cash >= rc) {
        btns.push({ label: `✅ 9折清债 (-¥${fmt(rc)})`, kind: 'cyan', v: 'repay' });
      }
      const v = await modal({
        title: '🏦 信贷银行', color: '#b45309',
        body: `<div class="center muted">稳健领分红、杠杆贷款 ¥3,000，或享 9 折信用优惠提前清债！<br/>当前贷款：<b>¥${fmt(p.debt)}</b>${p.debt > 0 ? `（9折清偿仅需 ¥${fmt(rc)}）` : ''}</div>`,
        buttons: btns
      });
      if (v === 'repay' && p.debt > 0 && p.cash >= rc) {
        const saved = p.debt - rc;
        p.cash -= rc; p.debt = 0; sfx.build();
        scene3d.burstConfetti(p.pos, 0x10b981, 16);
        floatText(p.pos, '✅ 清债!', 'gain');
        toast(`✅ 提前还清贷款！实付 ¥${fmt(rc)}，信用减免 ¥${fmt(saved)}！`);
      } else if (v === 'loan') {
        p.cash += 3000; p.debt += 2400; sfx.coin(); celebrateCashGain(p.pos, p.id, 7);
        toast('💳 贷款 ¥3,000 到账！过圈自动还 ¥600');
      } else {
        p.cash += 900; sfx.coin(); celebrateCashGain(p.pos, p.id, 5);
        toast('🏦 领取分红 ¥900');
      }
    } else if (p.debt > 0 && !hasRelic(p, 'wallst') && p.cash >= repayCostOf(p.debt) + 2400) {
      const rc = repayCostOf(p.debt);
      p.cash -= rc; p.debt = 0;
      toast(`✅ ${nm(p)} 在银行提前还清了全部贷款！`);
    } else { p.cash += 900; toast(`${nm(p)} 领银行分红 ¥900`); }
  }
  renderHUD();
}

async function landProp(p, t) {
  const human = p.human && !AUTO;
  if (t.owner === -1) {
    const cost = buyPrice(p, t);
    if (p.cash < cost) return;
    const zs = zoneStats(S.tiles, t.zone, p.id);
    const willMono = zs.owned + 1 === zs.total;
    const aiReserve = willMono ? 400 : ((p.charIdx ?? p.id) === 1 ? 1000 : 1500);
    const yes = human
      ? await modal({
          title: `🏡 购买【${t.name}】`, color: '#1e3a8a',
          body: `<div class="deed" style="--zd:${ZONES[t.zone]}"><div class="deed-top">${t.name}</div><div class="deed-price">¥${fmt(cost)}</div>
            <div class="deed-mono ${willMono ? 'hot' : ''}">${willMono ? `👑 买下即完成同色垄断 (${zs.total}/${zs.total})，整街租金翻倍 ×2！` : `同色街区进度：已占 ${zs.owned}/${zs.total}（集齐租金 ×2）`}</div>
            <table class="rent">${[0,1,2,3].map(l => `<tr><td>${LEVEL_NAMES[l]}</td><td>过路费 ¥${fmt(rentAt(t, l, p))}</td></tr>`).join('')}</table></div>`,
          buttons: [{ label: '暂不购买', v: 'n' }, { label: `买下 (¥${fmt(cost)})`, kind: 'primary', v: 'y' }]
        }) === 'y'
      : p.cash - cost >= aiReserve;
    if (yes) {
      p.cash -= cost; t.owner = p.id;
      t.level = hasRelic(p, 'land_god') ? 1 : 0;
      sfx.build(); scene3d.updateTile(t.i);
      scene3d.burstConfetti(t.i, parseInt(p.color.slice(1), 16), 18);
      scene3d.triggerReaction(p.id, 'happy', 1.3);
      floatText(t.i, `🏡 购入!`, 'info');
      toast(`${nm(p)} 买下 ${t.name}${t.level ? '（🌟直接升小屋！）' : ''}`);
      celebrateMonopoly(p, t);
    }
  } else if (t.owner === p.id) {
    if (t.level >= 3) return;
    const c = upCost(p, t);
    if (p.cash < c) return;
    const aiUpReserve = activeEventId() === 'build_boom' ? 1200 : ((p.charIdx ?? p.id) === 1 ? 1600 : 2200);
    const yes = human
      ? await modal({
          title: `🏗️ 升级【${t.name}】`, color: '#065f46',
          body: `<div class="center"><div style="font-size:17px;font-weight:900">${LEVEL_NAMES[t.level]} → <span style="color:#ffd426">${LEVEL_NAMES[t.level + 1]}</span></div>
            <div class="muted" style="margin-top:6px">过路费 ¥${fmt(rentOf(t))} → ¥${fmt(rentAt(t, t.level + 1))}</div>
            <div class="muted" style="margin-top:6px">升级费用 <b style="color:#ffd426">¥${fmt(c)}</b></div></div>`,
          buttons: [{ label: '下次', v: 'n' }, { label: `升级 ¥${fmt(c)}`, kind: 'green', v: 'y' }]
        }) === 'y'
      : p.cash - c >= aiUpReserve;
    if (yes) {
      p.cash -= c; t.level++; sfx.build(); scene3d.updateTile(t.i);
      scene3d.burstConfetti(t.i, 0xffd426, 22);
      scene3d.triggerReaction(p.id, 'happy', 1.4);
      if (p.id === mySeatIdx()) flashVignette('gain');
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

async function rogueShop(p, rerolled = false) {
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

  const shopBtns = [
    ...(!rerolled && p.cash >= 300 ? [{ label: '🔄 刷新货架 ¥300', kind: 'cyan', v: 'reroll' }] : []),
    { label: '⚒️ 锻造升级 ¥700', kind: 'green', v: 'forge' },
    { label: '🔥 删牌 ¥600', kind: 'purple', v: 'burn' },
    { label: '离开', v: 'x' }
  ];
  const v = await modal({
    title: '🏪 肉鸽构筑商店', color: '#0f766e',
    body: `<div class="muted center" style="margin-bottom:9px">现金 <b style="color:#ffd426">¥${fmt(p.cash)}</b> · 买牌 / 买遗物 / 刷新 / 锻造 / 删牌</div>
      <div class="pick-grid">
        ${cards.map(c => renderPickCardHTML(c, { dataV: `c:${c.id}`, disabled: p.cash < c.price, autoUp, price: c.price, fmt })).join('')}
        ${relic ? renderPickRelicHTML(relic, { dataV: `r:${relic.id}`, disabled: p.cash < relic.price, price: relic.price, fmt }) : ''}
      </div>`,
    buttons: shopBtns
  });
  if (v === 'reroll' && !rerolled && p.cash >= 300) {
    p.cash -= 300; sfx.click(); toast('🔄 已刷新商店货架！'); renderHUD();
    return rogueShop(p, true);
  } else if (v.startsWith('c:')) {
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
  scene3d.triggerReaction(p.id, 'shock', 1.25);
  if (p.id === mySeatIdx() && amt >= 800) flashVignette('hit');
  if (amt >= 1500) { scene3d.shake(0.24); scene3d.punchFov(1.5); }
  if (to) {
    to.cash += amt;
    scene3d.launchArc(p.pos, to.pos, 0xffd426);
    scene3d.burstCoins(to.pos, 10);
    celebrateCashGain(to.pos, to.id, 6);
    floatText(to.pos, `+¥${fmt(amt)}`, 'gain');
  }
  if (activeEventId() === 'bailout' && amt >= 400) {
    const sub = Math.round(amt * 0.2 / 10) * 10;
    p.cash += sub;
    floatText(p.pos, `补贴+¥${fmt(sub)}`, 'info');
  }
  sfx.pay(); renderHUD(); return true;
}

function endTurn() {
  S.hl = -1;
  scene3d.setPreviewTile(-1);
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
  if (S.round !== r0) {
    if (S.marketEvent && S.round > S.marketEvent.untilRound) S.marketEvent = null;
    if (S.round >= 3 && S.round % 3 === 0) {
      const ev = MARKET_EVENTS[rand(MARKET_EVENTS.length)];
      S.marketEvent = { id: ev.id, untilRound: S.round + 1 };
      flashVignette('epic');
      toast(`📢 全球局势开启：${ev.ico} <b>${ev.name}</b>（${ev.desc}，持续 2 回合）！`);
    }
    if ((S.round - 1) % 5 === 0) toast(`📈 物价上涨！全图过路费变为 ×${inflation()}`);
  }
  S.turn = n;
  startTurn().catch(onErr);
}

async function finish() {
  S.over = true; S.phase = 'over'; renderHUD();
  const me = S.players[0];
  const rk = [...S.players].sort((a, b) => (a.dead - b.dead) || (a.dead ? b.outAt - a.outAt : worth(b) - worth(a)));
  const win = !me.dead;
  if (win) sfx.win();

  // Submit match result to backend leaderboard (authenticated user)
  if (backendOnline) {
    api.submitMatch({
      mode: 'solo',
      win,
      rounds: S.round,
      netWorth: worth(me),
      worldId: WORLDS[worldIdx].id,
      difficulty,
      relics: me.relics,
      deckSize: me.deck.length,
      upgradedCount: me.deck.filter(c => c.up).length
    }).then(() => syncBackendProfile()).catch(() => {});
    api.deleteCloud().catch(() => {});
  }

  const v = await modal({
    title: win ? '🏆 肉鸽通关 · 你赢啦！' : '💥 你破产了',
    color: win ? '#d97706' : '#1e3a8a',
    body: `<div class="muted center" style="margin-bottom:10px">${win ? `其余对手全部破产 · 共 ${S.round} 回合` : `第 ${S.round} 回合出局`}${backendOnline ? ' · 战绩已自动上传富豪榜！' : ''}</div>
      ${rk.map((p, i) => `<div class="rk"><span>#${i + 1} ${CHAR_ICONS[(p.charIdx ?? p.id) % 4]} ${p.name}${p.human ? '(你)' : ''}</span><span style="color:#ffd426">${p.dead ? '破产' : '¥' + fmt(worth(p))}</span></div>`).join('')}`,
    buttons: [{ label: '再来一局', kind: 'primary', v: 'r' }, { label: '返回标题', v: 'home' }]
  });
  if (v === 'r') startGame(false).catch(onErr);
  else backToTitle();
}

// ---------- HUMAN CARD PLAY (SOLO + ONLINE PVP) ----------
function validTarget(kind, t) {
  const seat = mySeatIdx();
  const me = S.players[seat];
  if (!me || !t) return false;
  if (kind === 'block') return t.i !== 0 && !t.block && (onlineMode || !S.players.some(p => !p.dead && p.pos === t.i));
  if (kind === 'demolish') return t.type === 'p' && t.owner >= 0 && t.owner !== seat && t.level > 0;
  if (kind === 'free_up') return t.type === 'p' && t.owner === seat && t.level < 3;
  if (kind === 'takeover') {
    const inst = me.hand?.[S.targetCardIdx];
    return t.type === 'p' && t.owner >= 0 && t.owner !== seat && t.level <= (inst && inst.up ? 2 : 1) && me.cash >= Math.round(t.price * (inst && inst.up ? 1 : 1.2));
  }
  return false;
}

function consumeHandCard(p, handIdx) {
  const [inst] = p.hand.splice(handIdx, 1);
  const c = cardSpec(inst);
  p.energy -= c.cost; p.discard.push(inst); p.playedThisTurn++;
  if (p.playedThisTurn >= 2) {
    floatText(p.pos, `🔥 ${p.playedThisTurn}连击!`, 'gain');
  }
  if (p.playedThisTurn >= 2 && hasRelic(p, 'combo')) { p.cash += 550; celebrateCashGain(p.pos, p.id, 5); toast('⚡ 连击充能器：连招奖 ¥550！'); }
  if (c.kind === 'move' && (p.charIdx ?? p.id) === 0 && !p.moveBonusUsed) {
    p.moveBonusUsed = true; p.cash += 350; celebrateCashGain(p.pos, p.id, 4);
    toast('🧢 元气冲刺：首张移动牌返现 ¥350！');
  }
  if (c.isAttack && (p.charIdx ?? p.id) === 2) {
    p.cash += 400; celebrateCashGain(p.pos, p.id, 4);
    toast('🎀 战术奇才：破坏牌额外奖 ¥400！');
  }
  if (c.isAttack) triggerBomberRelic(p);
  return c;
}

async function playHandCard(handIdx) {
  const seat = mySeatIdx();
  const p = S.players[seat];
  if (!p || S.phase !== 'human' || (onlineMode && S.turn !== seat)) return;
  const inst = p.hand?.[handIdx];
  if (!inst) return;
  const c = inst.displayName ? inst : cardSpec(inst);
  if (p.energy < c.cost) return;
  const srcBtn = document.querySelector(`#handDock [data-hidx="${handIdx}"]`);
  const srcRect = srcBtn ? srcBtn.getBoundingClientRect() : null;

  if (c.id === 'block' || c.id === 'demolish' || c.id === 'free_up' || c.id === 'takeover') {
    S.targetCardIdx = handIdx;
    pendingCardSourceRect = srcRect;
    if (!S.tiles.some(t => validTarget(c.id, t))) { S.targetCardIdx = -1; pendingCardSourceRect = null; return toast('场上暂无符合条件的目标格'); }
    S.phase = 'target'; S.target = c.id;
    showTip(c.id === 'block' ? '点击 3D 棋盘格放置路障' : c.id === 'demolish' ? '点击闪烁敌方地产拆楼' : c.id === 'free_up' ? '点击你的地产免费升级' : '点击敌方地产强行收购！');
    renderHUD(); return;
  }

  if (c.id === 'remote') {
    const maxN = c.up ? 8 : 6;
    const opts = Array.from({ length: maxN }, (_, k) => {
      const n = k + 1;
      const d = describeLanding(p, n);
      return `<button class="remote-opt tone-${d.tone}" data-v="${n}">
        <span class="ro-step">+${n}</span>
        <span class="ro-tile">${d.name}${d.passStart ? ' 🏁' : ''}</span>
        <span class="ro-tag">${d.tag}</span>
      </button>`;
    }).join('');
    const v = await modal({
      title: `🎯 ${c.displayName} · 战术落点预演`, color: '#1d4ed8',
      body: `<div class="muted center" style="margin-bottom:9px">实时推演 1~${maxN} 步精确落点（已计入路障拦停与过起点）：</div><div class="remote-grid">${opts}</div>`,
      buttons: [{ label: '取消', v: 'x' }]
    });
    scene3d.setPreviewTile(-1);
    if (v === 'x' || S.phase !== 'human') return;
    flyCardToBoard(srcRect, c, scene3d.projectTileToScreen(p.pos, 1.3));
    if (onlineMode) {
      gameSocket.send(WS_CLIENT.GAME_ACTION, { kind: 'play_card', handIdx, steps: +v });
      return;
    }
    consumeHandCard(p, handIdx);
    return rollAndMove(p, +v, true).catch(onErr);
  }

  flyCardToBoard(srcRect, c, scene3d.projectTileToScreen(p.pos, 1.3));
  if (onlineMode) {
    sfx.coin();
    gameSocket.send(WS_CLIENT.GAME_ACTION, { kind: 'play_card', handIdx });
    return;
  }

  consumeHandCard(p, handIdx);
  sfx.coin();

  if (c.id === 'step_2' || c.id === 'step_4') return rollAndMove(p, c.id === 'step_2' ? 2 : 4, false).catch(onErr);
  if (c.id === 'sprint') { if (c.up) { p.cash += 400; celebrateCashGain(p.pos, p.id, 4); } return rollAndMove(p, c.up ? 7 + rand(6) : 5 + rand(6), true).catch(onErr); }
  if (c.id === 'stay') { if (c.up) { p.cash += 400; celebrateCashGain(p.pos, p.id, 4); } return rollAndMove(p, 0, false).catch(onErr); }
  if (c.id === 'teleport') {
    const empties = S.tiles.filter(t => t.type === 'p' && t.owner === -1);
    const dest = empties.length ? empties[rand(empties.length)].i : 0;
    if (c.up) p.tempBuyDisc = 500;
    scene3d.launchArc(p.pos, dest, 0x56cfe1);
    scene3d.burstPortal(p.pos);
    p.pos = dest; scene3d.syncPlayers(p.id);
    scene3d.burstPortal(dest);
    scene3d.punchFov(-1.8);
    flashVignette('epic');
    floatText(dest, '🌀 瞬移!', 'info');
    toast(`🌀 瞬移至【${S.tiles[dest].name}】！`);
    return rollAndMove(p, 0, false).catch(onErr);
  }

  if (c.id === 'cash_in') { const g = c.up ? 1500 : 850; p.cash += g; scene3d.burstCoins(p.pos, 12); celebrateCashGain(p.pos, p.id, 7, true); floatText(p.pos, `+¥${fmt(g)}`, 'gain'); toast(`💵 获得 ¥${fmt(g)}！`); }
  else if (c.id === 'shield') { const g = c.up ? 2 : 1; p.shields += g; scene3d.burstShield(p.pos); scene3d.triggerReaction(p.id, 'happy', 1.1); floatText(p.pos, `🛡️ +${g}盾`, 'info'); toast(`🛡️ 获得 ${g} 层免租护盾！`); }
  else if (c.id === 'dividend') { const n = S.tiles.filter(t => t.owner === p.id).length; const g = Math.max(400, n * (c.up ? 650 : 400)); p.cash += g; scene3d.burstCoins(p.pos, 14); celebrateCashGain(p.pos, p.id, 8, true); floatText(p.pos, `+¥${fmt(g)}`, 'gain'); toast(`📈 地产分红 ¥${fmt(g)}！`); }
  else if (c.id === 'draw2') { p.energy += c.up ? 2 : 1; drawCards(p, c.up ? 3 : 2); pendingDealAnim = true; scene3d.triggerReaction(p.id, 'happy', 1.1); toast(`✨ 抽 ${c.up ? 3 : 2} 牌且 +${c.up ? 2 : 1}⚡！`); }
  else if (c.id === 'salvage') {
    if (p.hand.length) { discardCardFromHand(p, rand(p.hand.length), true); p.cash += c.up ? 1450 : 900; drawCards(p, 1); celebrateCashGain(p.pos, p.id, 6); toast(`♻️ 弃牌变现 ¥${c.up ? 1450 : 900} 并抽 1 牌！`); }
    else { p.cash += 500; drawCards(p, 1); celebrateCashGain(p.pos, p.id, 4); toast('♻️ 获保底 ¥500 并抽 1 牌'); }
  } else if (c.id === 'overhaul') {
    const cnt = p.hand.length; while (p.hand.length) discardCardFromHand(p, 0, true);
    p.cash += cnt * (c.up ? 700 : 450); drawCards(p, c.up ? 3 : 2); pendingDealAnim = true;
    celebrateCashGain(p.pos, p.id, 7);
    toast(`🌪️ 弃 ${cnt} 牌得 ¥${fmt(cnt * (c.up ? 700 : 450))}，补抽新牌！`);
  } else if (c.id === 'loan_card') { p.cash += c.up ? 3600 : 2500; p.debt += 1500; celebrateCashGain(p.pos, p.id, 8); toast(`💳 获融资 ¥${c.up ? 3600 : 2500}！`); }
  else if (c.id === 'dump_debt') {
    const richest = alive().filter(o => o !== p).sort((a, b) => worth(b) - worth(a))[0];
    if (richest) {
      scene3d.launchArc(p.pos, richest.pos, 0xff4d6d);
      scene3d.triggerReaction(richest.id, 'shock', 1.3);
      if (p.debt > 0) { const s = Math.min(c.up ? 2500 : 1500, p.debt); p.debt -= s; richest.debt += s; toast(`📉 甩给 ${nm(richest)} ¥${fmt(s)} 贷款！`); }
      else { const s = Math.min(c.up ? 1400 : 900, richest.cash); richest.cash -= s; p.cash += s; celebrateCashGain(richest.pos, p.id, 6); toast(`📉 向 ${nm(richest)} 征收 ¥${fmt(s)}！`); }
    }
  } else if (c.id === 'quake_tax') {
    let tot = 0;
    scene3d.shake(0.3);
    alive().filter(o => o !== p).forEach(o => {
      const lvs = S.tiles.filter(x => x.owner === o.id).reduce((s, x) => s + x.level, 0);
      const a = Math.min(o.cash, Math.max(200, lvs * (c.up ? 420 : 250)));
      o.cash -= a; p.cash += a; tot += a;
      scene3d.launchArc(o.pos, p.pos, 0xff922b);
      scene3d.triggerReaction(o.id, 'shock', 1.2);
    });
    celebrateCashGain(p.pos, p.id, 8, true);
    toast(`🌋 地产震荡：共收取 ¥${fmt(tot)}！`);
  } else if (c.id === 'siphon') {
    let tot = 0;
    alive().forEach(o => {
      if (o !== p) {
        const a = Math.min(c.up ? 850 : 550, o.cash);
        o.cash -= a; p.cash += a; tot += a;
        scene3d.launchArc(o.pos, p.pos, 0xec4899);
        scene3d.triggerReaction(o.id, 'shock', 1.2);
      }
    });
    celebrateCashGain(p.pos, p.id, 8, true);
    toast(`🧲 资本收割 ¥${fmt(tot)}！`);
  }
  renderHUD();
}

function onTileClick(i) {
  if (S.phase !== 'target') return;
  const t = S.tiles[i];
  if (!validTarget(S.target, t)) return toast('不能选这个格子');
  const seat = mySeatIdx();
  const me = S.players[seat] || S.players[0];
  const cardInst = me?.hand?.[S.targetCardIdx];
  const cardObj = cardInst ? (cardInst.displayName ? cardInst : cardSpec(cardInst)) : null;
  if (cardObj) {
    flyCardToBoard(pendingCardSourceRect, cardObj, scene3d.projectTileToScreen(i, 1.0));
    const arcColor = S.target === 'free_up' ? 0x34d399 : (S.target === 'takeover' ? 0xc084fc : 0xff4d6d);
    scene3d.launchArc(me.pos, i, arcColor);
  }
  pendingCardSourceRect = null;

  if (onlineMode) {
    const idx = S.targetCardIdx;
    cancelTarget();
    gameSocket.send(WS_CLIENT.GAME_ACTION, { kind: 'play_card', handIdx: idx, targetIdx: i });
    return;
  }
  const p = S.players[0];
  const kind = S.target, c = consumeHandCard(p, S.targetCardIdx);
  if (kind === 'block') { t.block = true; if (c.up) { p.cash += 350; celebrateCashGain(i, p.id, 4); } scene3d.updateTile(i); floatText(i, '🚧 路障!', 'info'); toast(`🚧 在 ${t.name} 放了路障`); }
  else if (kind === 'demolish') { t.level = Math.max(0, t.level - (c.up ? 2 : 1)); scene3d.updateTile(i); scene3d.burstExplosion(i); scene3d.punchFov(1.8); flashVignette('hit'); floatText(i, '💣 拆毁!', 'loss'); triggerSharkRelic(p); sfx.pay(); toast(`💣 拆毁 ${t.name} 建筑！`); }
  else if (kind === 'free_up') { t.level++; scene3d.updateTile(i); scene3d.burstConfetti(i, 0x4ade80, 20); scene3d.triggerReaction(p.id, 'happy', 1.3); flashVignette('gain'); floatText(i, `🏗️ ${LEVEL_NAMES[t.level]}!`, 'gain'); sfx.build(); toast(`🏗️ ${t.name} 免费升为${LEVEL_NAMES[t.level]}！`); }
  else if (kind === 'takeover') {
    const old = S.players[t.owner], cost = Math.round(t.price * (c.up ? 1 : 1.2));
    p.cash -= cost; old.cash += cost; t.owner = p.id; scene3d.updateTile(i); scene3d.burstConfetti(i, 0xc084fc, 22); scene3d.triggerReaction(p.id, 'happy', 1.3); scene3d.triggerReaction(old.id, 'shock', 1.3); flashVignette('epic'); floatText(i, '🤝 收购!', 'info'); triggerSharkRelic(p); sfx.build();
    toast(`🤝 强行收购 ${t.name}！`);
    celebrateMonopoly(p, t);
  }
  cancelTarget();
}
function cancelTarget() { S.phase = 'human'; S.target = null; S.targetCardIdx = -1; hideTip(); renderHUD(); }

let inspectorTimer = null;
const SPECIAL_TIPS = {
  start: '经过领薪 ¥1,800（停在起点额外奖 ¥1,000），过圈 3 选 1 扩充卡组！',
  chance: '触发随机机会/命运事件（彩票、神秘卡包、免费铁匠、顺风车等）。',
  tax: '按名下持有地产数量缴税（奢侈税为双倍）。',
  shop: '肉鸽构筑商店：购买卡牌/遗物、¥700 锻造强化(+)、¥600 焚毁精简卡组。',
  forge: '免费挑选牌库中任意 1 张卡牌永久强化为绿色「+」版本！',
  jail: '进入监狱休整 1 回合（跳过下次行动）。',
  park: '开启秘宝箱！从 3 件流派遗物中任选 1 件。',
  bank: '稳健领取 ¥900 分红，或高杠杆贷款 +¥3,000（记 ¥2,400 债）。'
};
let lastHoverIdx = -1;
function showTileHoverTip(idx, clientX, clientY) {
  const el = $('#tileHoverTip');
  if (!el) return;
  if (idx === null || idx === undefined || !S || !scene3d.inMatch || $('#mask').classList.contains('show')) {
    el.classList.remove('show');
    lastHoverIdx = -1;
    return;
  }
  const t = S.tiles[idx];
  if (!t) { el.classList.remove('show'); lastHoverIdx = -1; return; }
  if (idx !== lastHoverIdx) {
    lastHoverIdx = idx;
    if (t.type === 'p') {
      const owner = t.owner >= 0 ? S.players[t.owner] : null;
      const isMine = Boolean(owner && owner.human);
      const zs = zoneStats(S.tiles, t.zone, owner ? owner.id : mySeatIdx());
      const stars = owner && t.level > 0 ? ` ${'★'.repeat(t.level)}` : '';
      const monoTxt = owner && zs.complete ? ' · 👑垄断×2' : ` · 街区${zs.owned}/${zs.total}`;
      const badge = owner
        ? `<span class="tht-badge" style="background:${owner.color}">${isMine ? '我的' : owner.name}${stars}</span>`
        : `<span class="tht-badge empty">空地</span>`;
      const meta = owner
        ? `租金 <b>¥${fmt(rentOf(t))}</b> · ${LEVEL_NAMES[t.level]}${monoTxt}`
        : `购价 <b>¥${fmt(buyPrice(S.players[mySeatIdx()] || S.players[0], t))}</b>${monoTxt}`;
      el.innerHTML = `<div class="tht-top"><span class="tht-dot" style="background:${ZONES[t.zone]}"></span><strong>${t.name}</strong>${badge}</div><div class="tht-sub">${meta}${t.block ? ' · 🚧路障' : ''}</div>`;
    } else {
      el.innerHTML = `<div class="tht-top"><span class="tht-dot" style="background:${SPECIAL_COLORS[t.type]}"></span><strong>${t.name}</strong><span class="tht-badge empty">功能格</span></div><div class="tht-sub">${SPECIAL_TIPS[t.type] || ''}</div>`;
    }
  }
  const pad = 14;
  const maxW = 248;
  const x = Math.min(window.innerWidth - maxW - pad, Math.max(pad, clientX + 16));
  const y = Math.min(window.innerHeight - 96, Math.max(pad + 50, clientY - 58));
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.classList.add('show');
}

function hideTileInspector() {
  const el = $('#tileInspector');
  if (el) el.classList.remove('show');
  if (inspectorTimer) { clearTimeout(inspectorTimer); inspectorTimer = null; }
}
function showTileInspector(idx) {
  if (!S || $('#mask').classList.contains('show')) return;
  const t = S.tiles[idx];
  const el = $('#tileInspector');
  if (!t || !el) return;
  if (inspectorTimer) { clearTimeout(inspectorTimer); inspectorTimer = null; }

  if (t.type === 'p') {
    const owner = t.owner >= 0 ? S.players[t.owner] : null;
    const isMine = Boolean(owner && owner.human);
    const mono = owner && S.tiles.filter(x => x.type === 'p' && x.zone === t.zone).every(x => x.owner === owner.id);
    const ownerTag = owner
      ? `<span class="ti-owner" style="background:${owner.color}">${CHAR_ICONS[owner.id % 4]} ${isMine ? '你的地产' : owner.name}</span>`
      : `<span class="ti-owner empty">无主空地</span>`;
    el.innerHTML = `
      <div class="ti-head" style="border-left:5px solid ${ZONES[t.zone]}">
        <strong>${t.name}</strong>
        ${ownerTag}
        <button class="ti-close" id="tiCloseBtn">✕</button>
      </div>
      <div class="ti-body">
        ${owner
          ? `<span>等级：<b>${LEVEL_NAMES[t.level]}</b>${'★'.repeat(t.level)}</span>
             <span>过路费：<b class="ti-money">¥${fmt(rentOf(t))}</b>${mono ? ' (同色×2)' : ''}</span>
             ${t.level < 3 ? `<span>升级费：¥${fmt(Math.round(t.price * 0.5))}</span>` : '<span>已满级摩天大楼</span>'}`
          : `<span>购买价：<b class="ti-money">¥${fmt(t.price)}</b></span>
             <span>空地租金：¥${fmt(rentAt(t, 0, S.players[mySeatIdx()]))}</span>
             <span>大楼租金：¥${fmt(rentAt(t, 3, S.players[mySeatIdx()]))}</span>`}
        ${t.block ? '<span style="color:#fb7185">🚧 格上有路障</span>' : ''}
      </div>`;
  } else {
    el.innerHTML = `
      <div class="ti-head" style="border-left:5px solid #ffd426">
        <strong>${t.name}</strong>
        <span class="ti-owner empty">功能格</span>
        <button class="ti-close" id="tiCloseBtn">✕</button>
      </div>
      <div class="ti-body"><span>${SPECIAL_TIPS[t.type] || '特殊事件格'}</span></div>`;
  }
  el.classList.add('show');
  const cb = $('#tiCloseBtn');
  if (cb) cb.onclick = hideTileInspector;
  inspectorTimer = setTimeout(hideTileInspector, 4500);
}

function applyWorldUI() {
  const w = WORLDS[worldIdx];
  document.documentElement.dataset.world = w.id;
  $('#mapEmoji').textContent = w.emoji;
  $('#mapName').textContent = w.name;
  $('#mapTag').textContent = w.tag;
  if ($('#worldBtn')) $('#worldBtn').textContent = w.emoji;
  scene3d.setWorld(worldIdx);
}

function backToTitle() {
  if (onlineMode && gameSocket?.isConnected()) {
    gameSocket.send(WS_CLIENT.ROOM_LEAVE);
  }
  hideTileInspector();
  showTileHoverTip(null);
  onlineMode = false;
  onlineRoom = null;
  onlineMeta = null;
  onlineWaitingPrompt = null;
  activePromptId = null;
  starterPromptShown = false;
  lobbyOpen = false;
  GEN++;
  hideDiceOverlay(0);
  scene3d.setDiceSpin(false, 1);
  scene3d.setInMatch(false);
  $('#mask').classList.remove('show');
  $('#emotePopover').classList.remove('show');
  $('#hudShell').classList.remove('visible');
  $('#titleScreen').classList.remove('hidden');
  $('#viewDeckBtn').style.display = 'none';
  $('#saveCloudBtn').style.display = 'none';
  $('#autoPlayBtn').style.display = 'none';
  $('#emoteBtn').style.display = 'none';
  $('#turnTimer').style.display = 'none';
  setupEmptyState();
  syncBackendProfile();
}

// ---------- GLOBAL BINDINGS ----------
$('#accountBtn').onclick = () => { sfx.click(); openAccountModal('profile'); };
$('#prevMapBtn').onclick = () => { sfx.click(); worldIdx = (worldIdx + WORLDS.length - 1) % WORLDS.length; applyWorldUI(); };
$('#nextMapBtn').onclick = () => { sfx.click(); worldIdx = (worldIdx + 1) % WORLDS.length; applyWorldUI(); };
function syncHeroPickerUI() {
  const ch = CHARS[selectedHeroIdx] || CHARS[0];
  document.querySelectorAll('#heroPicker [data-hero]').forEach(b => b.classList.toggle('active', Number(b.dataset.hero) === selectedHeroIdx));
  const tl = $('#heroTraitLine');
  if (tl) tl.textContent = `✨ ${ch.traitName}：${ch.traitDesc}`;
}
syncHeroPickerUI();

document.querySelectorAll('#heroPicker [data-hero]').forEach(b => b.onclick = () => {
  sfx.click();
  selectedHeroIdx = Number(b.dataset.hero);
  try { localStorage.setItem('rr_hero_idx', String(selectedHeroIdx)); } catch {}
  syncHeroPickerUI();
  // Zero-allocation instant hero spotlight swap on title screen (avoids rebuilding 36 tile textures!)
  if (!scene3d.inMatch) scene3d.arrangeTitleHeroes(selectedHeroIdx);
});
document.querySelectorAll('[data-diff]').forEach(b => b.onclick = () => {
  sfx.click();
  difficulty = b.dataset.diff;
  document.querySelectorAll('[data-diff]').forEach(x => x.classList.toggle('active', x === b));
});

$('#startRogueBtn').onclick = () => { sfx.click(); onlineMode = false; startGame(false).catch(onErr); };
$('#startQuickBtn').onclick = () => { sfx.click(); onlineMode = false; startGame(true).catch(onErr); };
$('#resumeSaveBtn').onclick = () => { sfx.click(); resumeFromCloud(); };
$('#leaderboardBtn').onclick = () => { sfx.click(); openLeaderboardModal(); };
$('#lobbyBtn').onclick = () => { sfx.click(); openLobbyModal(); };
$('#saveCloudBtn').onclick = () => { sfx.click(); saveToCloud(); };
$('#autoPlayBtn').onclick = () => {
  if (onlineMode && gameSocket?.isConnected()) gameSocket.send(WS_CLIENT.ROOM_AUTOPLAY);
};

// Quick Emote Popover
$('#emotePopover').innerHTML = QUICK_EMOTES.map(e =>
  `<button class="emote-item" data-eid="${e.id}">${e.emoji} ${e.text}</button>`
).join('');
$('#emoteBtn').onclick = () => $('#emotePopover').classList.toggle('show');
$('#emotePopover').onclick = e => {
  const btn = e.target.closest('[data-eid]');
  if (!btn) return;
  $('#emotePopover').classList.remove('show');
  if (onlineMode && gameSocket?.isConnected()) {
    gameSocket.send(WS_CLIENT.ROOM_EMOTE, { emoteId: btn.dataset.eid });
  }
};

function triggerRoll() {
  if (!S || S.phase !== 'human') return;
  if (onlineMode) {
    if (S.turn === onlineMySeat && gameSocket?.isConnected()) {
      gameSocket.send(WS_CLIENT.GAME_ACTION, { kind: 'roll' });
    }
    return;
  }
  rollAndMove(S.players[0], null, true).catch(onErr);
}

$('#rollBtn').onclick = triggerRoll;
$('#handDock').onclick = e => {
  const b = e.target.closest('[data-hidx]');
  if (b && !b.disabled) { scene3d.setPreviewTile(-1); sfx.card(); playHandCard(+b.dataset.hidx).catch(onErr); }
};
// Live 3D landing preview when hovering fixed-step cards in hand!
$('#handDock').addEventListener('pointerover', e => {
  const b = e.target.closest?.('[data-hidx]');
  if (!b || b.disabled || !S || S.phase !== 'human') { scene3d.setPreviewTile(-1); return; }
  const me = S.players[mySeatIdx()] || S.players[0];
  const inst = me?.hand?.[+b.dataset.hidx];
  if (!inst) return;
  const id = inst.id;
  if (id === 'step_2' || id === 'step_4' || id === 'stay') {
    const steps = id === 'step_2' ? 2 : (id === 'step_4' ? 4 : 0);
    const d = describeLanding(me, steps);
    scene3d.setPreviewTile(d.idx);
  } else {
    scene3d.setPreviewTile(-1);
  }
});
$('#handDock').addEventListener('pointerleave', () => scene3d.setPreviewTile(-1));
$('#tipCancel').onclick = () => { sfx.click(); cancelTarget(); };
$('#viewDeckBtn').onclick = () => { if (S && (S.phase === 'human' || onlineMode)) { sfx.click(); showDeckModal(false); } };
$('#relicsRow').onclick = e => {
  const mev = e.target.closest('[data-mev]');
  if (mev) {
    sfx.click();
    const ev = activeMarketEvent();
    if (ev) toast(`📢 <b>${ev.ico} ${ev.name}</b>：${ev.desc}（剩余 ${ev.left} 回合）`);
    return;
  }
  const tr = e.target.closest('[data-trait]');
  if (tr) {
    sfx.click();
    const me = S?.players?.[mySeatIdx()] || S?.players?.[0];
    const hero = getHeroSpec(me);
    toast(`${hero.ico} <b>专属天赋 · ${hero.traitName}</b>：${hero.traitDesc}`);
    return;
  }
  const c = e.target.closest('[data-rid]');
  if (c) { sfx.click(); const r = getRelic(c.dataset.rid); if (r) toast(`${r.ico} <b>${r.name}</b>：${r.desc}`); }
};
const powerBtn = $('#powerBtn');
function syncPowerBtn() {
  if (!powerBtn) return;
  powerBtn.textContent = scene3d.powerSave ? '🔋' : '✨';
  powerBtn.title = scene3d.powerSave ? '当前：省电降温模式（点击切高画质）' : '当前：高画质模式（点击切省电）';
}
syncPowerBtn();
if (powerBtn) {
  powerBtn.onclick = () => {
    sfx.click();
    const on = scene3d.togglePowerSave();
    syncPowerBtn();
    toast(on ? '🔋 已开启省电降温模式（30fps / 低功耗渲染）' : '✨ 已切换高画质模式（60fps / 柔光阴影）');
  };
}
$('#worldBtn').onclick = () => {
  sfx.click();
  worldIdx = (worldIdx + 1) % WORLDS.length;
  applyWorldUI();
  toast(`${WORLDS[worldIdx].emoji} 切换世界：<b>${WORLDS[worldIdx].name}</b>`);
};
$('#camBtn').onclick = () => { sfx.click(); toast(`📷 切换视角：${scene3d.cycleCamera()}`); };
$('#soundBtn').onclick = e => { e.target.textContent = toggleSound() ? '🔊' : '🔇'; };
$('#restartBtn').onclick = () => { sfx.click(); backToTitle(); };

document.addEventListener('keydown', e => {
  if (e.code === 'Space' && scene3d.inMatch && S.phase === 'human' && !$('#mask').classList.contains('show')) {
    e.preventDefault();
    triggerRoll();
  }
  if (e.code === 'Escape' && S && S.phase === 'target') cancelTarget();
});

// Boot!
if (location.pathname.startsWith('/rich-rally') && $('#hubBackLink')) {
  $('#hubBackLink').style.display = 'inline-flex';
}
setupEmptyState();
applyWorldUI();
syncBackendProfile();
if (AUTO) startGame(true).catch(onErr);
