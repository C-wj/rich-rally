// Server-Authoritative Multiplayer Roguelike Monopoly Engine
import {
  N_TILES, START_CASH, SALARY, RENT_RATES, LEVEL_NAMES,
  BOARD_LAYOUT, CHARS, RELICS, CARDS_DB, ALL_CARD_IDS, STARTER_IDS,
  getRelic, MARKET_EVENTS, getMarketEvent, zoneStats, repayCostOf
} from '../../shared/gameData.js';

const fmt = n => Math.round(n).toLocaleString('en-US');

function randInt(n, rng = Math.random) {
  return Math.floor(rng() * n);
}

function shuffle(arr, rng = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(i + 1, rng);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function cardSpec(inst) {
  const b = CARDS_DB[inst.id];
  return {
    ...b,
    uid: inst.uid,
    up: Boolean(inst.up),
    displayName: inst.up ? `${b.name}+` : b.name,
    cost: inst.up ? b.upCost : b.cost,
    desc: inst.up ? b.upDesc : b.desc
  };
}

export function hasRelic(p, rid) {
  return p.relics.includes(rid);
}

export function inflationOf(game) {
  return 1 + Math.floor((game.round - 1) / 5) * 0.5;
}

export function activeEventId(game) {
  if (!game?.marketEvent) return null;
  return game.round <= game.marketEvent.untilRound ? game.marketEvent.id : null;
}

export function buyPriceOf(p, t, game = null) {
  let mult = hasRelic(p, 'builder') ? 0.75 : 1;
  if ((p.charIdx ?? p.id) === 1) mult *= 0.9; // 阿财: 地产大亨 -10%
  if (activeEventId(game) === 'build_boom') mult *= 0.75;
  return Math.max(200, Math.round(t.price * mult / 10) * 10 - (p.tempBuyDisc || 0));
}

export function upCostOf(p, t, game = null) {
  let mult = hasRelic(p, 'builder') ? 0.75 : 1;
  if ((p.charIdx ?? p.id) === 1) mult *= 0.9; // 阿财: 地产大亨 -10%
  if (activeEventId(game) === 'build_boom') mult *= 0.75;
  return Math.round(t.price * 0.5 * mult / 10) * 10;
}

export function worthOf(game, p) {
  return p.cash - p.debt + game.tiles
    .filter(t => t.owner === p.id)
    .reduce((s, t) => s + t.price + t.level * Math.round(t.price * 0.5), 0);
}

export function rentAt(game, t, lv, ownerObj = null) {
  const o = ownerObj || (t.owner >= 0 ? game.players[t.owner] : null);
  const mono = o && zoneStats(game.tiles, t.zone, o.id).complete;
  let rMult = 1;
  if (o && hasRelic(o, 'rent_king')) rMult += 0.35;
  if (o && hasRelic(o, 'wallst') && o.debt > 0) rMult += 0.40;
  if (activeEventId(game) === 'rent_fever') rMult += 0.40;
  return Math.round(t.price * RENT_RATES[lv] * (mono ? 2 : 1) * rMult * inflationOf(game) / 10) * 10;
}

export function isValidTarget(kind, t, actorId, upgraded = false) {
  if (!t) return false;
  if (kind === 'block') return !t.block && t.type !== 'start';
  if (kind === 'demolish') return t.type === 'p' && t.owner >= 0 && t.owner !== actorId && t.level > 0;
  if (kind === 'free_up') return t.type === 'p' && t.owner === actorId && t.level < 3;
  if (kind === 'takeover') return t.type === 'p' && t.owner >= 0 && t.owner !== actorId && t.level <= (upgraded ? 2 : 1);
  return false;
}

function makeCard(game, id, up = false) {
  return { uid: ++game.uidSeq, id, up };
}

function drawCards(game, p, count) {
  const maxHand = (p.charIdx ?? p.id) === 2 ? 6 : 5;
  for (let k = 0; k < count; k++) {
    if (p.hand.length >= maxHand) break;
    if (!p.draw.length) {
      if (!p.discard.length) break;
      p.draw = shuffle(p.discard, game.rng);
      p.discard = [];
    }
    p.hand.push(p.draw.pop());
  }
}

function discardCardFromHand(game, p, handIdx, fromEffect, events) {
  const [inst] = p.hand.splice(handIdx, 1);
  if (!inst) return null;
  p.discard.push(inst);
  if (fromEffect && hasRelic(p, 'recycler')) {
    p.cash += 450;
    if (!p.recyclerEnergyUsed) {
      p.recyclerEnergyUsed = true;
      p.energy += 1;
      events.push({ type: 'toast', text: `♻️ ${p.name} 回收印钞机：弃牌得 ¥450 且 +1⚡！` });
    } else {
      events.push({ type: 'toast', text: `♻️ ${p.name} 回收印钞机：弃牌得 ¥450！` });
    }
    events.push({ type: 'vfx', kind: 'coins', tileIdx: p.pos, text: '+¥450', textKind: 'gain' });
  }
  return inst;
}

function discardHand(p) {
  while (p.hand.length) p.discard.push(p.hand.pop());
}

function addCardToDeck(game, p, id) {
  const inst = makeCard(game, id, hasRelic(p, 'anvil'));
  p.deck.push(inst);
  p.discard.push(inst);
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

export function alivePlayers(game) {
  return game.players.filter(p => !p.dead);
}

export function createMultiplayerGame({ seats, worldId = 'sunset', difficulty = 'casual', quickMode = false, maxRounds = 0, rng = Math.random }) {
  const game = {
    uidSeq: 0,
    promptSeq: 0,
    round: 1,
    maxRounds: Number(maxRounds) || 0,
    turn: 0,
    phase: quickMode ? 'action' : 'pick_starter',
    over: false,
    hl: -1,
    marketEvent: null,
    worldId,
    difficulty,
    rng,
    prompt: null,
    pendingQueue: [],
    starterChoices: [],
    ranking: null,
    tiles: BOARD_LAYOUT.map((l, i) => l[0] === 'p'
      ? { i, type: 'p', zone: l[1], name: l[2], price: l[3], owner: -1, level: 0, block: false }
      : { i, type: l[0], name: l[1], block: false }),
    players: []
  };

  const activeSeats = seats.filter(Boolean);
  game.players = activeSeats.map((s, idx) => {
    const charIdx = Number.isInteger(s.charIdx) ? s.charIdx % CHARS.length : idx % CHARS.length;
    const ch = CHARS[charIdx];
    const deck = STARTER_IDS.map(id => makeCard(game, id, charIdx === 0 && id === 'step_2'));
    const bonusAI = s.ai ? (difficulty === 'master' ? 2000 : (difficulty === 'normal' ? 800 : 0)) : 0;
    const traitCash = charIdx === 1 ? 1000 : 0;
    return {
      id: idx,
      charIdx,
      userId: s.ai ? null : s.userId,
      name: s.name || ch.name,
      ai: Boolean(s.ai),
      color: ch.color,
      accent: ch.accent,
      hair: ch.hair,
      cash: START_CASH + bonusAI + traitCash,
      debt: 0,
      pos: 0,
      jail: 0,
      dead: false,
      outAt: null,
      shields: charIdx === 3 ? 2 : 0,
      energy: 2,
      maxEnergy: 2,
      playedThisTurn: 0,
      moveBonusUsed: false,
      recyclerEnergyUsed: false,
      tempBuyDisc: 0,
      relics: [],
      deck,
      draw: shuffle(deck, rng),
      hand: [],
      discard: []
    };
  });

  if (quickMode) {
    game.players.forEach(p => {
      p.relics.push(RELICS[randInt(RELICS.length, rng)].id);
    });
    game.starterChoices = game.players.map(() => null);
    const ev = [];
    beginTurn(game, ev);
    return { game, events: ev };
  }

  // Simultaneous starter relic selection for human players; AI picks right away
  let anyHuman = false;
  game.starterChoices = game.players.map(p => {
    const picks = shuffle(RELICS, rng).slice(0, 3);
    if (p.ai) {
      p.relics.push(picks[0].id);
      return null;
    }
    anyHuman = true;
    return picks;
  });

  const events = [{ type: 'toast', text: '🎁 请选择开局初始遗物，选完立即开始第 1 回合！' }];
  if (!anyHuman) {
    game.phase = 'action';
    beginTurn(game, events);
  }
  return { game, events };
}

function makePrompt(game, seat, kind, data, waitLabel) {
  game.phase = 'prompt';
  game.prompt = {
    id: `pr_${++game.promptSeq}`,
    seat,
    kind,
    waitLabel,
    ...data
  };
}

function checkGameOver(game, events) {
  if (game.over) return true;
  const alive = alivePlayers(game);
  const reachedLimit = game.maxRounds > 0 && game.round > game.maxRounds;
  if (alive.length <= 1 || reachedLimit) {
    game.over = true;
    game.phase = 'over';
    game.prompt = null;
    game.pendingQueue = [];
    game.ranking = [...game.players].sort((a, b) => {
      if (a.dead !== b.dead) return a.dead ? 1 : -1;
      if (a.dead && b.dead) return (b.outAt || 0) - (a.outAt || 0);
      return worthOf(game, b) - worthOf(game, a);
    }).map((p, rankIdx) => ({
      rank: rankIdx + 1,
      id: p.id,
      userId: p.userId,
      name: p.name,
      ai: p.ai,
      color: p.color,
      dead: p.dead,
      worth: worthOf(game, p),
      win: rankIdx === 0 && !p.dead,
      deckSize: p.deck.length,
      upgradedCount: p.deck.filter(c => c.up).length,
      relics: [...p.relics]
    }));
    const champ = game.ranking[0];
    events.push({ type: 'toast', text: `🏆 对局结束！${champ.name} 成为最终大富豪！` });
    return true;
  }
  return false;
}

function payMoney(game, p, amt, to, events) {
  if (p.cash < amt) {
    const own = game.tiles.filter(t => t.owner === p.id).sort((a, b) => b.price - a.price);
    for (const t of own) {
      if (p.cash >= amt) break;
      const v = Math.round((t.price + t.level * Math.round(t.price * 0.5)) / 2);
      p.cash += v;
      t.owner = -1;
      t.level = 0;
      events.push({ type: 'toast', text: `${p.name} 变卖 ${t.name} 得 ¥${fmt(v)}` });
    }
  }
  if (p.cash < amt) {
    if (to) to.cash += p.cash;
    p.cash = 0;
    p.dead = true;
    p.outAt = game.round * 10 + p.id;
    game.tiles.forEach(t => { if (t.owner === p.id) { t.owner = -1; t.level = 0; } });
    events.push({ type: 'vfx', kind: 'explosion', tileIdx: p.pos, text: '💥 破产!', textKind: 'loss' });
    events.push({ type: 'toast', text: `💥 ${p.name} 破产出局！` });
    checkGameOver(game, events);
    return false;
  }
  p.cash -= amt;
  events.push({ type: 'vfx', kind: 'pay', seat: p.id, tileIdx: p.pos, text: `-¥${fmt(amt)}`, textKind: 'loss', shake: amt >= 1500 ? 0.24 : 0 });
  if (to) {
    to.cash += amt;
    events.push({ type: 'vfx', kind: 'coins', seat: to.id, tileIdx: to.pos, text: `+¥${fmt(amt)}`, textKind: 'gain' });
  }
  if (activeEventId(game) === 'bailout' && amt >= 400) {
    const sub = Math.round(amt * 0.2 / 10) * 10;
    p.cash += sub;
    events.push({ type: 'vfx', kind: 'coins', seat: p.id, tileIdx: p.pos, text: `补贴+¥${fmt(sub)}`, textKind: 'info' });
  }
  return true;
}

function announceMonopolyIfCompleted(game, p, tile, events) {
  if (!tile || tile.type !== 'p') return;
  const zs = zoneStats(game.tiles, tile.zone, p.id);
  if (zs.complete) {
    zs.tiles.forEach(zt => {
      events.push({ type: 'vfx', kind: 'confetti', seat: p.id, tileIdx: zt.i, color: '#ffd426' });
    });
    events.push({ type: 'toast', text: `👑 ${p.name} 垄断同色街区！该街区过路费永久翻倍 ×2！` });
  }
}

function triggerBomberRelic(game, p, events) {
  if (!hasRelic(p, 'bomber')) return;
  const foes = alivePlayers(game).filter(o => o !== p);
  if (!foes.length) return;
  const victim = foes[randInt(foes.length, game.rng)];
  const dmg = Math.min(700, victim.cash);
  victim.cash -= dmg;
  events.push({ type: 'vfx', kind: 'explosion', tileIdx: victim.pos, text: `-¥${fmt(dmg)}`, textKind: 'loss' });
  events.push({ type: 'toast', text: `💣 爆破专家证：${victim.name} 额外失 ¥${fmt(dmg)}！` });
}

function triggerSharkRelic(game, p, events) {
  if (!hasRelic(p, 'shark')) return;
  p.cash += 900;
  events.push({ type: 'vfx', kind: 'coins', tileIdx: p.pos, text: '+¥900', textKind: 'gain' });
  events.push({ type: 'toast', text: `🦈 资本巨鳄牙：${p.name} 获赏金 ¥900！` });
}

function beginTurn(game, events) {
  if (checkGameOver(game, events)) return;
  const p = game.players[game.turn];
  if (!p || p.dead) {
    endTurn(game, events);
    return;
  }
  game.hl = -1;
  game.prompt = null;
  game.pendingQueue = [];
  p.playedThisTurn = 0;
  p.moveBonusUsed = false;
  p.recyclerEnergyUsed = false;
  p.tempBuyDisc = 0;
  p.maxEnergy = 2 + (hasRelic(p, 'gambler') ? 1 : 0) + (hasRelic(p, 'wallst') && p.debt > 0 ? 1 : 0) + (activeEventId(game) === 'energy_surge' ? 1 : 0);
  p.energy = p.maxEnergy;

  if (p.jail > 0) {
    p.jail--;
    events.push({ type: 'toast', text: `🔒 ${p.name} 在监狱休整，跳过本回合` });
    endTurn(game, events);
    return;
  }

  const drawN = 3 + (hasRelic(p, 'gambler') ? 1 : 0) + ((p.charIdx ?? p.id) === 2 ? 1 : 0);
  drawCards(game, p, drawN);
  game.phase = 'action';
}

function endTurn(game, events) {
  if (checkGameOver(game, events)) return;
  const p = game.players[game.turn];
  if (p && !p.dead) {
    if (hasRelic(p, 'piggy')) {
      const gain = Math.min(1000, Math.round(p.cash * 0.06));
      if (gain > 0) {
        p.cash += gain;
        events.push({ type: 'vfx', kind: 'coins', tileIdx: p.pos, text: `+¥${fmt(gain)}`, textKind: 'gain' });
        events.push({ type: 'toast', text: `💰 ${p.name} 复利存钱罐获利息 ¥${fmt(gain)}` });
      }
    }
    discardHand(p);
  }
  if (checkGameOver(game, events)) return;

  let next = game.turn;
  const prevRound = game.round;
  const count = game.players.length;
  for (let step = 0; step < count; step++) {
    next = (next + 1) % count;
    if (next === 0) game.round++;
    if (!game.players[next].dead) break;
  }
  if (game.round !== prevRound) {
    if (game.marketEvent && game.round > game.marketEvent.untilRound) {
      game.marketEvent = null;
    }
    if (game.round >= 3 && game.round % 3 === 0) {
      const ev = MARKET_EVENTS[randInt(MARKET_EVENTS.length, game.rng)];
      game.marketEvent = { id: ev.id, untilRound: game.round + 1 };
      events.push({ type: 'toast', text: `📢 全球局势开启：${ev.ico} ${ev.name}（${ev.desc}，持续 2 回合）！` });
    }
    if ((game.round - 1) % 5 === 0) {
      events.push({ type: 'toast', text: `📈 物价上涨！全图过路费变为 ×${inflationOf(game)}` });
    }
  }
  game.turn = next;
  beginTurn(game, events);
}

function executeMove(game, p, steps, events, isAuto) {
  const path = [];
  let passedStart = false;
  let hitBlock = false;
  for (let s = 0; s < steps; s++) {
    p.pos = (p.pos + 1) % N_TILES;
    path.push(p.pos);
    if (p.pos === 0) {
      passedStart = true;
      const sal = SALARY * (hasRelic(p, 'double_sal') ? 2 : 1) * (activeEventId(game) === 'payday_fest' ? 2 : 1);
      p.cash += sal;
      if ((p.charIdx ?? p.id) === 3 && p.shields < 3) {
        p.shields += 1;
        events.push({ type: 'toast', text: `🐱 ${p.name} 护盾招财猫：过起点补 1 层免租盾！` });
      }
      events.push({ type: 'vfx', kind: 'coins', seat: p.id, tileIdx: 0, text: `+¥${fmt(sal)}`, textKind: 'gain' });
      events.push({ type: 'toast', text: `${p.name} 经过起点，领薪 ¥${fmt(sal)}` });
      if (p.debt > 0) {
        const rep = Math.min(600, p.debt);
        p.debt -= rep;
        events.push({ type: 'toast', text: `💳 ${p.name} 偿还贷款 ¥${fmt(rep)}` });
        payMoney(game, p, rep, null, events);
        if (p.dead || game.over) break;
      }
    }
    const t = game.tiles[p.pos];
    if (t.block) {
      t.block = false;
      hitBlock = true;
      events.push({ type: 'vfx', kind: 'explosion', tileIdx: t.i, text: '🚧 拦停!', textKind: 'loss' });
      if (s < steps - 1) {
        events.push({ type: 'toast', text: `${p.name} 被路障拦下了！` });
        break;
      }
    }
  }
  if (path.length) {
    events.push({ type: 'move', seat: p.id, path, passedStart, hitBlock });
  }
  if (p.dead || game.over) {
    if (!game.over) endTurn(game, events);
    return;
  }
  if (passedStart) {
    game.pendingQueue.push({ kind: 'draft_lap', seat: p.id });
  }
  resolveLanding(game, p, events, isAuto);
}

function resolveLanding(game, p, events, isAuto) {
  if (p.dead || game.over) {
    if (!game.over) endTurn(game, events);
    return;
  }
  const t = game.tiles[p.pos];
  game.hl = p.pos;
  const aiLike = p.ai || isAuto;

  if (t.type === 'p') {
    if (t.owner === -1) {
      const cost = buyPriceOf(p, t, game);
      if (p.cash >= cost) {
        const zs = zoneStats(game.tiles, t.zone, p.id);
        if (!aiLike) {
          makePrompt(game, p.id, 'buy', {
            tileIdx: t.i,
            tileName: t.name,
            zone: t.zone,
            zoneOwned: zs.owned,
            zoneTotal: zs.total,
            cost,
            rents: [0, 1, 2, 3].map(lv => rentAt(game, t, lv, p))
          }, `决定是否购买【${t.name}】`);
          return;
        }
        const reserve = zs.owned + 1 === zs.total ? 400 : 1500;
        if (p.cash - cost >= reserve) {
          p.cash -= cost;
          t.owner = p.id;
          t.level = hasRelic(p, 'land_god') ? 1 : 0;
          events.push({ type: 'vfx', kind: 'confetti', seat: p.id, tileIdx: t.i, color: p.color, text: '🏡 购入!', textKind: 'info' });
          events.push({ type: 'toast', text: `${p.name} 买下 ${t.name}${t.level ? '（🌟直接升小屋！）' : ''}` });
          announceMonopolyIfCompleted(game, p, t, events);
        }
      }
    } else if (t.owner === p.id) {
      if (t.level < 3) {
        const cost = upCostOf(p, t, game);
        if (p.cash >= cost) {
          if (!aiLike) {
            makePrompt(game, p.id, 'upgrade', {
              tileIdx: t.i,
              tileName: t.name,
              level: t.level,
              cost,
              curRent: rentAt(game, t, t.level),
              nextRent: rentAt(game, t, t.level + 1)
            }, `决定是否升级【${t.name}】`);
            return;
          }
          if (p.cash - cost >= 2000) {
            p.cash -= cost;
            t.level++;
            events.push({ type: 'vfx', kind: 'confetti', seat: p.id, tileIdx: t.i, color: '#ffd426', text: `🏗️ ${LEVEL_NAMES[t.level]}!`, textKind: 'gain' });
            events.push({ type: 'toast', text: `${p.name} 把 ${t.name} 升为${LEVEL_NAMES[t.level]}！` });
          }
        }
      }
    } else {
      const o = game.players[t.owner];
      let r = rentAt(game, t, t.level);
      if (hasRelic(p, 'aegis')) r = Math.round(r * 0.7);
      if (!aiLike && p.shields > 0) {
        makePrompt(game, p.id, 'rent', {
          tileIdx: t.i,
          tileName: t.name,
          level: t.level,
          ownerId: o.id,
          ownerName: o.name,
          rent: r,
          shields: p.shields
        }, `应对【${t.name}】过路费`);
        return;
      }
      if (aiLike && p.shields > 0 && r >= 700) {
        applyShieldRent(game, p, o, t, r, events);
      } else if (payMoney(game, p, r, o, events)) {
        events.push({ type: 'toast', text: `${p.name} 向 ${o.name} 付租金 ¥${fmt(r)}` });
      }
    }
  } else if (t.type === 'start') {
    const bonus = 1000 * (hasRelic(p, 'double_sal') ? 2 : 1) * (activeEventId(game) === 'payday_fest' ? 2 : 1);
    p.cash += bonus;
    events.push({ type: 'vfx', kind: 'coins', seat: p.id, tileIdx: 0, text: `+¥${fmt(bonus)}`, textKind: 'gain' });
    events.push({ type: 'toast', text: `${p.name} 停在起点，额外奖 ¥${fmt(bonus)}` });
  } else if (t.type === 'tax') {
    const n = game.tiles.filter(x => x.owner === p.id).length;
    let amt = Math.max(500, n * 300) * (t.name === '奢侈税' ? 2 : 1);
    if (hasRelic(p, 'aegis')) amt = Math.round(amt * 0.7);
    events.push({ type: 'toast', text: `💸 ${p.name} 在${t.name}缴税 ¥${fmt(amt)}` });
    payMoney(game, p, amt, null, events);
  } else if (t.type === 'jail') {
    p.jail = 1;
    events.push({ type: 'toast', text: `🚔 ${p.name} 进了监狱，暂停一回合` });
  } else if (t.type === 'bank') {
    if (!aiLike) {
      const repayCost = repayCostOf(p.debt);
      makePrompt(game, p.id, 'bank', { debt: p.debt, cash: p.cash, repayCost, canRepay: p.debt > 0 && p.cash >= repayCost }, '在信贷银行办理业务');
      return;
    }
    p.cash += 900;
    events.push({ type: 'vfx', kind: 'coins', seat: p.id, tileIdx: t.i, text: '+¥900', textKind: 'gain' });
    events.push({ type: 'toast', text: `${p.name} 领银行分红 ¥900` });
  } else if (t.type === 'park') {
    const avail = RELICS.filter(r => !p.relics.includes(r.id));
    if (avail.length) {
      const picks = shuffle(avail, game.rng).slice(0, 3);
      if (!aiLike) {
        makePrompt(game, p.id, 'relic', {
          title: '🎁 遗物亭秘宝！',
          subtitle: '开启秘宝箱！任选 1 件遗物：',
          choices: picks
        }, '挑选秘宝遗物');
        return;
      }
      if (p.relics.length < 4) {
        p.relics.push(picks[0].id);
        events.push({ type: 'toast', text: `🎁 ${p.name} 获得遗物 ${picks[0].ico}${picks[0].name}` });
      }
    }
  } else if (t.type === 'forge') {
    const cands = p.deck.filter(c => !c.up);
    if (cands.length) {
      if (!aiLike) {
        makePrompt(game, p.id, 'forge', {
          cost: 0,
          candidates: cands.map(cardSpec)
        }, '在锻造炉强化卡牌');
        return;
      }
      cands[0].up = true;
      events.push({ type: 'toast', text: `⚒️ ${p.name} 在锻造炉强化了 ${CARDS_DB[cands[0].id].name}+` });
    }
  } else if (t.type === 'shop') {
    if (!aiLike) {
      const cards = shuffle(ALL_CARD_IDS, game.rng).slice(0, 2).map(id => CARDS_DB[id]);
      const availR = RELICS.filter(r => !p.relics.includes(r.id));
      const relic = availR.length ? availR[randInt(availR.length, game.rng)] : null;
      makePrompt(game, p.id, 'shop', {
        cash: p.cash,
        autoUp: hasRelic(p, 'anvil'),
        cards,
        relic,
        rerolled: false,
        canReroll: p.cash >= 300,
        canForge: p.cash >= 700 && p.deck.some(c => !c.up),
        canBurn: p.cash >= 600 && p.deck.length > 4
      }, '逛构筑商店');
      return;
    }
    if (p.cash > 4500) {
      const avail = RELICS.filter(r => !p.relics.includes(r.id));
      if (avail.length && p.relics.length < 4) {
        const r = avail[randInt(avail.length, game.rng)];
        p.cash -= r.price;
        p.relics.push(r.id);
        events.push({ type: 'toast', text: `🏪 ${p.name} 购入遗物 ${r.ico}${r.name}` });
      }
    }
  } else if (t.type === 'chance') {
    const roll = randInt(7, game.rng);
    if (roll === 0) {
      p.cash += 1600;
      events.push({ type: 'vfx', kind: 'coins', tileIdx: t.i, text: '+¥1,600', textKind: 'gain' });
      events.push({ type: 'toast', text: `❓ ${p.name} 中了彩票，获 ¥1,600！` });
    } else if (roll === 1) {
      if (!aiLike) {
        const picks = shuffle(ALL_CARD_IDS, game.rng).slice(0, 3).map(id => CARDS_DB[id]);
        makePrompt(game, p.id, 'draft', {
          title: '🎴 神秘卡包',
          subtitle: '免费挑选 1 张牌加入牌库：',
          autoUp: hasRelic(p, 'anvil'),
          choices: picks
        }, '开启神秘卡包');
        return;
      }
      p.cash += 650;
      events.push({ type: 'toast', text: `❓ ${p.name} 抽到神秘卡包，折现 ¥650` });
    } else if (roll === 2) {
      const cands = p.deck.filter(c => !c.up);
      if (!aiLike && cands.length) {
        makePrompt(game, p.id, 'forge', { cost: 0, candidates: cands.map(cardSpec) }, '移动铁匠免费锻造');
        return;
      }
      p.cash += 500;
      events.push({ type: 'toast', text: `❓ ${p.name} 遇见移动铁匠，获 ¥500` });
    } else if (roll === 3) {
      const fine = hasRelic(p, 'aegis') ? 595 : 850;
      events.push({ type: 'toast', text: `❓ ${p.name} 收到超速罚单 -¥${fine}` });
      payMoney(game, p, fine, null, events);
    } else if (roll === 4) {
      events.push({ type: 'toast', text: `❓ ${p.name} 搭上顺风车，再前进 4 格！` });
      executeMove(game, p, 4, events, isAuto);
      return;
    } else if (roll === 5) {
      p.shields += 1;
      events.push({ type: 'vfx', kind: 'shield', tileIdx: t.i, text: '🛡️ +1盾', textKind: 'info' });
      events.push({ type: 'toast', text: `❓ ${p.name} 获得护盾补给 +1 层` });
    } else {
      alivePlayers(game).forEach(o => {
        if (o !== p) {
          const a = Math.min(400, o.cash);
          o.cash -= a;
          p.cash += a;
        }
      });
      events.push({ type: 'vfx', kind: 'coins', tileIdx: t.i, text: '🧧 红包!', textKind: 'gain' });
      events.push({ type: 'toast', text: `❓ ${p.name} 抽到派对红包，每人送 ¥400！` });
    }
  }

  drainQueueOrEndTurn(game, events, isAuto);
}

function applyShieldRent(game, p, o, t, r, events) {
  p.shields = Math.max(0, p.shields - 1);
  events.push({ type: 'vfx', kind: 'shield', tileIdx: t.i, text: '🛡️ 免租!', textKind: 'info' });
  events.push({ type: 'toast', text: `${p.name} 消耗免租盾，免付 ¥${fmt(r)}！` });
  if (hasRelic(p, 'aegis') && o && !o.dead) {
    const refl = Math.min(1000, o.cash);
    o.cash -= refl;
    p.cash += refl;
    events.push({ type: 'vfx', kind: 'explosion', tileIdx: o.pos, text: `-¥${fmt(refl)}`, textKind: 'loss' });
    events.push({ type: 'toast', text: `🛡️ 反甲金钟罩：倒扣 ${o.name} ¥${fmt(refl)}！` });
  }
}

function drainQueueOrEndTurn(game, events, isAuto = false) {
  if (checkGameOver(game, events)) return;
  while (game.pendingQueue.length) {
    const item = game.pendingQueue.shift();
    const p = game.players[item.seat];
    if (!p || p.dead) continue;
    const aiLike = p.ai || isAuto;
    if (item.kind === 'draft_lap') {
      if (!aiLike) {
        const picks = shuffle(ALL_CARD_IDS, game.rng).slice(0, 3).map(id => CARDS_DB[id]);
        makePrompt(game, p.id, 'draft', {
          title: '🎉 绕圈奖励 · 扩充肉鸽卡组',
          subtitle: '绕完 36 格海港大圈！挑 1 张卡牌入库：',
          autoUp: hasRelic(p, 'anvil'),
          choices: picks
        }, '挑选绕圈卡牌奖励');
        return;
      }
      if (p.relics.length < 3 && game.rng() < 0.45) {
        const avail = RELICS.filter(r => !p.relics.includes(r.id));
        if (avail.length) p.relics.push(avail[randInt(avail.length, game.rng)].id);
      }
    }
  }
  endTurn(game, events);
}

export function applyAction(game, seat, action, isAuto = false) {
  const events = [];
  if (!action || typeof action !== 'object') return { ok: false, error: '无效操作' };
  if (game.over) return { ok: false, error: '对局已结束' };

  // 1. Starter Relic Pick Phase (simultaneous for all humans)
  if (game.phase === 'pick_starter') {
    if (action.kind !== 'pick_starter') return { ok: false, error: '请先选择初始遗物' };
    const choices = game.starterChoices[seat];
    if (!choices) return { ok: false, error: '你已完成初始遗物选择' };
    const picked = choices.find(r => r.id === action.relicId) || choices[0];
    const p = game.players[seat];
    p.relics.push(picked.id);
    game.starterChoices[seat] = null;
    events.push({ type: 'toast', text: `🎁 ${p.name} 选择了初始遗物 ${picked.ico}${picked.name}` });

    if (game.starterChoices.every(c => c === null)) {
      game.phase = 'action';
      beginTurn(game, events);
    }
    return { ok: true, events };
  }

  // 2. Prompt Response Phase
  if (game.phase === 'prompt') {
    if (!game.prompt || game.prompt.seat !== seat) return { ok: false, error: '当前不是你的决策回合' };
    if (action.kind !== 'respond' || (action.promptId && action.promptId !== game.prompt.id)) {
      return { ok: false, error: '决策已过期' };
    }
    const pr = game.prompt;
    const p = game.players[seat];
    const choice = String(action.choice ?? 'skip');
    game.prompt = null;

    if (pr.kind === 'buy') {
      const t = game.tiles[pr.tileIdx];
      if (choice === 'y' && t.owner === -1 && p.cash >= pr.cost) {
        p.cash -= pr.cost;
        t.owner = p.id;
        t.level = hasRelic(p, 'land_god') ? 1 : 0;
        events.push({ type: 'vfx', kind: 'confetti', seat: p.id, tileIdx: t.i, color: p.color, text: '🏡 购入!', textKind: 'info' });
        events.push({ type: 'toast', text: `${p.name} 买下 ${t.name}${t.level ? '（🌟直接升小屋！）' : ''}` });
        announceMonopolyIfCompleted(game, p, t, events);
      }
    } else if (pr.kind === 'upgrade') {
      const t = game.tiles[pr.tileIdx];
      if (choice === 'y' && t.owner === p.id && t.level < 3 && p.cash >= pr.cost) {
        p.cash -= pr.cost;
        t.level++;
        events.push({ type: 'vfx', kind: 'confetti', seat: p.id, tileIdx: t.i, color: '#ffd426', text: `🏗️ ${LEVEL_NAMES[t.level]}!`, textKind: 'gain' });
        events.push({ type: 'toast', text: `${p.name} 把 ${t.name} 升为${LEVEL_NAMES[t.level]}！` });
      }
    } else if (pr.kind === 'rent') {
      const t = game.tiles[pr.tileIdx];
      const o = game.players[pr.ownerId];
      if (choice === 'free' && p.shields > 0) {
        applyShieldRent(game, p, o, t, pr.rent, events);
      } else if (payMoney(game, p, pr.rent, o, events)) {
        events.push({ type: 'toast', text: `${p.name} 向 ${o.name} 付租金 ¥${fmt(pr.rent)}` });
      }
    } else if (pr.kind === 'bank') {
      if (choice === 'repay' && p.debt > 0) {
        const rc = repayCostOf(p.debt);
        if (p.cash >= rc) {
          const saved = p.debt - rc;
          p.cash -= rc;
          p.debt = 0;
          events.push({ type: 'vfx', kind: 'confetti', seat: p.id, tileIdx: p.pos, color: '#10b981', text: '✅ 清债!', textKind: 'gain' });
          events.push({ type: 'toast', text: `✅ ${p.name} 提前清偿全部贷款（实付 ¥${fmt(rc)}，信用减免 ¥${fmt(saved)}）！` });
        }
      } else if (choice === 'loan') {
        p.cash += 3000;
        p.debt += 2400;
        events.push({ type: 'vfx', kind: 'coins', seat: p.id, tileIdx: p.pos, text: '+¥3,000', textKind: 'gain' });
        events.push({ type: 'toast', text: `💳 ${p.name} 贷款 ¥3,000 到账！` });
      } else {
        p.cash += 900;
        events.push({ type: 'vfx', kind: 'coins', seat: p.id, tileIdx: p.pos, text: '+¥900', textKind: 'gain' });
        events.push({ type: 'toast', text: `🏦 ${p.name} 领取分红 ¥900` });
      }
    } else if (pr.kind === 'draft') {
      if (choice !== 'skip' && CARDS_DB[choice]) {
        const inst = addCardToDeck(game, p, choice);
        events.push({ type: 'toast', text: `🎴 ${p.name} 将 ${CARDS_DB[choice].ico}${CARDS_DB[choice].name}${inst.up ? '+' : ''} 加入牌库！` });
      }
    } else if (pr.kind === 'relic') {
      if (choice !== 'skip' && getRelic(choice) && !p.relics.includes(choice)) {
        const r = getRelic(choice);
        p.relics.push(r.id);
        events.push({ type: 'toast', text: `🎁 ${p.name} 获得遗物 ${r.ico}${r.name}！` });
      }
    } else if (pr.kind === 'shop') {
      if (choice === 'reroll' && !pr.rerolled && p.cash >= 300) {
        p.cash -= 300;
        const cards = shuffle(ALL_CARD_IDS, game.rng).slice(0, 2).map(id => CARDS_DB[id]);
        const availR = RELICS.filter(r => !p.relics.includes(r.id));
        const relic = availR.length ? availR[randInt(availR.length, game.rng)] : null;
        events.push({ type: 'toast', text: `🔄 ${p.name} 刷新了商店货架！` });
        makePrompt(game, p.id, 'shop', {
          cash: p.cash,
          autoUp: hasRelic(p, 'anvil'),
          cards,
          relic,
          rerolled: true,
          canReroll: false,
          canForge: p.cash >= 700 && p.deck.some(c => !c.up),
          canBurn: p.cash >= 600 && p.deck.length > 4
        }, '逛构筑商店');
        return { ok: true, events };
      } else if (choice.startsWith('c:')) {
        const c = CARDS_DB[choice.slice(2)];
        if (c && p.cash >= c.price) {
          p.cash -= c.price;
          addCardToDeck(game, p, c.id);
          events.push({ type: 'toast', text: `🏪 ${p.name} 购入 ${c.ico}${c.name}！` });
        }
      } else if (choice.startsWith('r:')) {
        const r = getRelic(choice.slice(2));
        if (r && p.cash >= r.price && !p.relics.includes(r.id)) {
          p.cash -= r.price;
          p.relics.push(r.id);
          events.push({ type: 'toast', text: `🏪 ${p.name} 购入遗物 ${r.ico}${r.name}！` });
        }
      } else if (choice === 'forge' && p.cash >= 700) {
        const cands = p.deck.filter(c => !c.up);
        if (cands.length) {
          makePrompt(game, p.id, 'forge', { cost: 700, candidates: cands.map(cardSpec) }, '商店锻造卡牌');
          return { ok: true, events };
        }
      } else if (choice === 'burn' && p.cash >= 600 && p.deck.length > 4) {
        makePrompt(game, p.id, 'burn', { cost: 600, candidates: p.deck.map(cardSpec) }, '商店焚毁弱牌');
        return { ok: true, events };
      }
    } else if (pr.kind === 'forge') {
      const uid = Number(choice);
      const inst = p.deck.find(c => c.uid === uid && !c.up);
      if (inst && p.cash >= (pr.cost || 0)) {
        if (pr.cost > 0) p.cash -= pr.cost;
        inst.up = true;
        events.push({ type: 'toast', text: `⚒️ ${p.name} 锻造成功：${CARDS_DB[inst.id].name}+！` });
      }
    } else if (pr.kind === 'burn') {
      const uid = Number(choice);
      if (p.cash >= (pr.cost || 0) && p.deck.length > 4) {
        const rm = removeCardInstance(p, uid);
        if (rm) {
          if (pr.cost > 0) p.cash -= pr.cost;
          events.push({ type: 'toast', text: `🔥 ${p.name} 焚毁精简了 ${CARDS_DB[rm.id].name}！` });
        }
      }
    }

    drainQueueOrEndTurn(game, events, isAuto);
    return { ok: true, events };
  }

  // 3. Action Phase (Active Turn: Play Cards or Roll Dice)
  if (game.phase !== 'action' || game.turn !== seat) {
    return { ok: false, error: '当前不是你的回合' };
  }
  const p = game.players[seat];

  if (action.kind === 'roll') {
    const baseRoll = 1 + randInt(6, game.rng);
    const gearBonus = hasRelic(p, 'gear') ? 1 : 0;
    const total = baseRoll + gearBonus;
    events.push({
      type: 'dice',
      seat: p.id,
      playerName: p.name,
      playerColor: p.color,
      baseRoll,
      gearBonus,
      total,
      faces: [baseRoll]
    });
    if (gearBonus) events.push({ type: 'toast', text: `⚙️ ${p.name} 幸运齿轮：步数 +1 → ${total} 格！` });
    events.push({ type: 'toast', text: `🎲 ${p.name} 掷出 ${total} 点` });
    executeMove(game, p, total, events, isAuto);
    return { ok: true, events };
  }

  if (action.kind === 'play_card') {
    const handIdx = Number(action.handIdx);
    if (!Number.isInteger(handIdx) || handIdx < 0 || handIdx >= p.hand.length) {
      return { ok: false, error: '手牌不存在' };
    }
    const inst = p.hand[handIdx];
    const c = cardSpec(inst);
    if (p.energy < c.cost) return { ok: false, error: '能量不足' };

    // Validate targeted cards before consuming
    if (['block', 'demolish', 'free_up', 'takeover'].includes(c.id)) {
      const ti = Number(action.targetIdx);
      const t = game.tiles[ti];
      if (!isValidTarget(c.id, t, p.id, c.up)) return { ok: false, error: '目标地块无效' };
      if (c.id === 'takeover') {
        const cost = Math.round(t.price * (c.up ? 1 : 1.2));
        if (p.cash < cost) return { ok: false, error: `收购需 ¥${fmt(cost)}，现金不足` };
      }
    }

    let remoteSteps = null;
    if (c.id === 'remote') {
      const maxN = c.up ? 8 : 6;
      const st = Number(action.steps);
      if (!Number.isInteger(st) || st < 1 || st > maxN) return { ok: false, error: `遥控步数需在 1~${maxN}` };
      remoteSteps = st;
    }

    // Consume card + energy + combo/bomber relics
    p.energy -= c.cost;
    discardCardFromHand(game, p, handIdx, false, events);
    p.playedThisTurn++;
    if (hasRelic(p, 'combo') && p.playedThisTurn >= 2) {
      p.cash += 550;
      events.push({ type: 'vfx', kind: 'coins', tileIdx: p.pos, text: '+¥550', textKind: 'gain' });
      events.push({ type: 'toast', text: `⚡ ${p.name} 连击充能：奖 ¥550！` });
    }
    if (c.kind === 'move' && (p.charIdx ?? p.id) === 0 && !p.moveBonusUsed) {
      p.moveBonusUsed = true;
      p.cash += 350;
      events.push({ type: 'vfx', kind: 'coins', seat: p.id, tileIdx: p.pos, text: '冲刺+¥350', textKind: 'gain' });
    }
    if (c.isAttack && (p.charIdx ?? p.id) === 2) {
      p.cash += 400;
      events.push({ type: 'vfx', kind: 'coins', seat: p.id, tileIdx: p.pos, text: '战术+¥400', textKind: 'gain' });
    }
    if (c.isAttack) triggerBomberRelic(game, p, events);

    // Execute targeted cards
    if (c.id === 'block') {
      const t = game.tiles[Number(action.targetIdx)];
      t.block = true;
      if (c.up) p.cash += 350;
      events.push({ type: 'vfx', kind: 'info', tileIdx: t.i, text: '🚧 路障!', textKind: 'info' });
      events.push({ type: 'toast', text: `🚧 ${p.name} 在 ${t.name} 放了路障` });
      return { ok: true, events };
    }
    if (c.id === 'demolish') {
      const t = game.tiles[Number(action.targetIdx)];
      t.level = Math.max(0, t.level - (c.up ? 2 : 1));
      events.push({ type: 'vfx', kind: 'explosion', tileIdx: t.i, text: '💣 拆毁!', textKind: 'loss' });
      events.push({ type: 'toast', text: `💣 ${p.name} 拆毁了 ${t.name} 建筑！` });
      triggerSharkRelic(game, p, events);
      return { ok: true, events };
    }
    if (c.id === 'free_up') {
      const t = game.tiles[Number(action.targetIdx)];
      t.level++;
      events.push({ type: 'vfx', kind: 'confetti', tileIdx: t.i, color: '#4ade80', text: `🏗️ ${LEVEL_NAMES[t.level]}!`, textKind: 'gain' });
      events.push({ type: 'toast', text: `🏗️ ${p.name} 将 ${t.name} 免费升为${LEVEL_NAMES[t.level]}！` });
      return { ok: true, events };
    }
    if (c.id === 'takeover') {
      const t = game.tiles[Number(action.targetIdx)];
      const old = game.players[t.owner];
      const cost = Math.round(t.price * (c.up ? 1 : 1.2));
      p.cash -= cost;
      old.cash += cost;
      t.owner = p.id;
      events.push({ type: 'vfx', kind: 'confetti', seat: p.id, tileIdx: t.i, color: '#c084fc', text: '🤝 收购!', textKind: 'info' });
      events.push({ type: 'toast', text: `🤝 ${p.name} 强行收购了 ${t.name}！` });
      announceMonopolyIfCompleted(game, p, t, events);
      triggerSharkRelic(game, p, events);
      return { ok: true, events };
    }

    // Movement cards (consume turn's movement phase)
    if (c.id === 'step_2' || c.id === 'step_4') {
      const st = c.id === 'step_2' ? 2 : 4;
      events.push({ type: 'toast', text: `${c.ico} ${p.name} 使用${c.displayName}，前进 ${st} 格` });
      executeMove(game, p, st, events, isAuto);
      return { ok: true, events };
    }
    if (c.id === 'remote') {
      const faces = remoteSteps > 6 ? [Math.min(6, Math.ceil(remoteSteps / 2)), remoteSteps - Math.min(6, Math.ceil(remoteSteps / 2))] : [remoteSteps];
      events.push({ type: 'dice', seat: p.id, playerName: p.name, playerColor: p.color, baseRoll: remoteSteps, gearBonus: 0, total: remoteSteps, faces });
      events.push({ type: 'toast', text: `🎯 ${p.name} 遥控骰子前进 ${remoteSteps} 格！` });
      executeMove(game, p, remoteSteps, events, isAuto);
      return { ok: true, events };
    }
    if (c.id === 'sprint') {
      if (c.up) p.cash += 400;
      const total = c.up ? 7 + randInt(6, game.rng) : 5 + randInt(6, game.rng);
      const d1 = Math.min(6, Math.ceil(total / 2));
      const d2 = Math.max(1, total - d1);
      events.push({ type: 'dice', seat: p.id, playerName: p.name, playerColor: p.color, baseRoll: total, gearBonus: 0, total, faces: [d1, d2] });
      events.push({ type: 'toast', text: `🚀 ${p.name} 双骰暴走前进 ${total} 格！` });
      executeMove(game, p, total, events, isAuto);
      return { ok: true, events };
    }
    if (c.id === 'stay') {
      if (c.up) p.cash += 400;
      events.push({ type: 'toast', text: `✋ ${p.name} 原地停留，再次触发当前格！` });
      resolveLanding(game, p, events, isAuto);
      return { ok: true, events };
    }
    if (c.id === 'teleport') {
      const empties = game.tiles.filter(t => t.type === 'p' && t.owner === -1);
      const dest = empties.length ? empties[randInt(empties.length, game.rng)].i : 0;
      if (c.up) p.tempBuyDisc = 500;
      events.push({ type: 'vfx', kind: 'portal', tileIdx: p.pos });
      p.pos = dest;
      events.push({ type: 'vfx', kind: 'portal', tileIdx: dest, text: '🌀 瞬移!', textKind: 'info' });
      events.push({ type: 'toast', text: `🌀 ${p.name} 瞬移至【${game.tiles[dest].name}】！` });
      resolveLanding(game, p, events, isAuto);
      return { ok: true, events };
    }

    // Instant skill cards (remain in action phase)
    if (c.id === 'cash_in') {
      const g = c.up ? 1500 : 850;
      p.cash += g;
      events.push({ type: 'vfx', kind: 'coins', tileIdx: p.pos, text: `+¥${fmt(g)}`, textKind: 'gain' });
      events.push({ type: 'toast', text: `💵 ${p.name} 招财进宝获得 ¥${fmt(g)}！` });
    } else if (c.id === 'shield') {
      const g = c.up ? 2 : 1;
      p.shields += g;
      events.push({ type: 'vfx', kind: 'shield', tileIdx: p.pos, text: `🛡️ +${g}盾`, textKind: 'info' });
      events.push({ type: 'toast', text: `🛡️ ${p.name} 获得 ${g} 层免租护盾！` });
    } else if (c.id === 'dividend') {
      const n = game.tiles.filter(t => t.owner === p.id).length;
      const g = Math.max(400, n * (c.up ? 650 : 400));
      p.cash += g;
      events.push({ type: 'vfx', kind: 'coins', tileIdx: p.pos, text: `+¥${fmt(g)}`, textKind: 'gain' });
      events.push({ type: 'toast', text: `📈 ${p.name} 领取地产分红 ¥${fmt(g)}！` });
    } else if (c.id === 'draw2') {
      p.energy += c.up ? 2 : 1;
      drawCards(game, p, c.up ? 3 : 2);
      events.push({ type: 'toast', text: `✨ ${p.name} 灵感爆发：抽 ${c.up ? 3 : 2} 牌且 +${c.up ? 2 : 1}⚡！` });
    } else if (c.id === 'salvage') {
      if (p.hand.length) {
        discardCardFromHand(game, p, randInt(p.hand.length, game.rng), true, events);
        const g = c.up ? 1450 : 900;
        p.cash += g;
        drawCards(game, p, 1);
        events.push({ type: 'vfx', kind: 'coins', tileIdx: p.pos, text: `+¥${fmt(g)}`, textKind: 'gain' });
        events.push({ type: 'toast', text: `♻️ ${p.name} 弃牌变现 ¥${fmt(g)} 并抽 1 牌！` });
      } else {
        p.cash += 500;
        drawCards(game, p, 1);
        events.push({ type: 'toast', text: `♻️ ${p.name} 获保底 ¥500 并抽 1 牌` });
      }
    } else if (c.id === 'overhaul') {
      const cnt = p.hand.length;
      while (p.hand.length) discardCardFromHand(game, p, 0, true, events);
      const g = cnt * (c.up ? 700 : 450);
      p.cash += g;
      drawCards(game, p, c.up ? 3 : 2);
      events.push({ type: 'toast', text: `🌪️ ${p.name} 弃 ${cnt} 牌得 ¥${fmt(g)}，补抽新牌！` });
    } else if (c.id === 'loan_card') {
      const g = c.up ? 3600 : 2500;
      p.cash += g;
      p.debt += 1500;
      events.push({ type: 'vfx', kind: 'coins', tileIdx: p.pos, text: `+¥${fmt(g)}`, textKind: 'gain' });
      events.push({ type: 'toast', text: `💳 ${p.name} 获融资 ¥${fmt(g)}！` });
    } else if (c.id === 'dump_debt') {
      const richest = alivePlayers(game).filter(o => o !== p).sort((a, b) => worthOf(game, b) - worthOf(game, a))[0];
      if (richest) {
        if (p.debt > 0) {
          const s = Math.min(c.up ? 2500 : 1500, p.debt);
          p.debt -= s;
          richest.debt += s;
          events.push({ type: 'toast', text: `📉 ${p.name} 甩给 ${richest.name} ¥${fmt(s)} 贷款！` });
        } else {
          const s = Math.min(c.up ? 1400 : 900, richest.cash);
          richest.cash -= s;
          p.cash += s;
          events.push({ type: 'toast', text: `📉 ${p.name} 向 ${richest.name} 征收 ¥${fmt(s)}！` });
        }
      }
    } else if (c.id === 'quake_tax') {
      let tot = 0;
      alivePlayers(game).filter(o => o !== p).forEach(o => {
        const lvs = game.tiles.filter(x => x.owner === o.id).reduce((s, x) => s + x.level, 0);
        const a = Math.min(o.cash, Math.max(200, lvs * (c.up ? 420 : 250)));
        o.cash -= a;
        p.cash += a;
        tot += a;
      });
      events.push({ type: 'vfx', kind: 'explosion', tileIdx: p.pos, text: `+¥${fmt(tot)}`, textKind: 'gain' });
      events.push({ type: 'toast', text: `🌋 ${p.name} 地产震荡：共收取 ¥${fmt(tot)}！` });
    } else if (c.id === 'siphon') {
      let tot = 0;
      alivePlayers(game).forEach(o => {
        if (o !== p) {
          const a = Math.min(c.up ? 850 : 550, o.cash);
          o.cash -= a;
          p.cash += a;
          tot += a;
        }
      });
      events.push({ type: 'vfx', kind: 'coins', tileIdx: p.pos, text: `+¥${fmt(tot)}`, textKind: 'gain' });
      events.push({ type: 'toast', text: `🧲 ${p.name} 资本收割 ¥${fmt(tot)}！` });
    }

    return { ok: true, events };
  }

  return { ok: false, error: '未知操作' };
}

export function autoStep(game) {
  if (game.over) return { ok: false, events: [] };

  // Auto-resolve all remaining starter picks
  if (game.phase === 'pick_starter') {
    const allEv = [];
    for (let s = 0; s < game.starterChoices.length; s++) {
      if (game.starterChoices[s]) {
        const r = applyAction(game, s, { kind: 'pick_starter', relicId: game.starterChoices[s][0].id }, true);
        if (r.ok) allEv.push(...r.events);
      }
    }
    return { ok: true, events: allEv };
  }

  // Auto-resolve current prompt
  if (game.phase === 'prompt' && game.prompt) {
    const pr = game.prompt;
    const p = game.players[pr.seat];
    let choice = 'skip';
    if (pr.kind === 'buy') choice = (p.cash - pr.cost >= 1500) ? 'y' : 'n';
    else if (pr.kind === 'upgrade') choice = (p.cash - pr.cost >= 2200) ? 'y' : 'n';
    else if (pr.kind === 'rent') choice = (p.shields > 0 && pr.rent >= 700) ? 'free' : 'pay';
    else if (pr.kind === 'bank') choice = 'div';
    else if (pr.kind === 'draft' && pr.choices?.length) choice = pr.choices[0].id;
    else if (pr.kind === 'relic' && pr.choices?.length) choice = pr.choices[0].id;
    else if (pr.kind === 'forge' && pr.candidates?.length) choice = String(pr.candidates[0].uid);
    else if (pr.kind === 'shop') choice = (pr.relic && p.cash - pr.relic.price >= 2400) ? `r:${pr.relic.id}` : 'skip';
    return applyAction(game, pr.seat, { kind: 'respond', promptId: pr.id, choice }, true);
  }

  // AI/Autoplay action turn: optionally play 1 useful card, then roll
  if (game.phase === 'action') {
    const seat = game.turn;
    const p = game.players[seat];
    const allEv = [];

    // Try playing a helpful non-movement card if affordable
    if (game.rng() < 0.55) {
      for (let i = 0; i < p.hand.length; i++) {
        const c = cardSpec(p.hand[i]);
        if (p.energy < c.cost) continue;
        if (['cash_in', 'shield', 'dividend', 'draw2', 'quake_tax', 'siphon'].includes(c.id)) {
          const r = applyAction(game, seat, { kind: 'play_card', handIdx: i }, true);
          if (r.ok) { allEv.push(...r.events); break; }
        } else if (c.id === 'demolish') {
          const tg = game.tiles.filter(t => isValidTarget('demolish', t, seat, c.up)).sort((a, b) => b.level - a.level)[0];
          if (tg) {
            const r = applyAction(game, seat, { kind: 'play_card', handIdx: i, targetIdx: tg.i }, true);
            if (r.ok) { allEv.push(...r.events); break; }
          }
        } else if (c.id === 'block') {
          const foes = alivePlayers(game).filter(o => o !== p);
          if (foes.length) {
            const t = game.tiles[(foes[randInt(foes.length, game.rng)].pos + 2 + randInt(4, game.rng)) % N_TILES];
            if (isValidTarget('block', t, seat, c.up)) {
              const r = applyAction(game, seat, { kind: 'play_card', handIdx: i, targetIdx: t.i }, true);
              if (r.ok) { allEv.push(...r.events); break; }
            }
          }
        }
      }
    }

    const rRoll = applyAction(game, seat, { kind: 'roll' }, true);
    if (rRoll.ok) allEv.push(...rRoll.events);
    return { ok: true, events: allEv };
  }

  return { ok: false, events: [] };
}

export function sanitizeGameForSeat(game, seat, meta = {}) {
  return {
    round: game.round,
    maxRounds: game.maxRounds || 0,
    turn: game.turn,
    phase: game.phase,
    over: game.over,
    hl: game.hl,
    inflation: inflationOf(game),
    marketEvent: game.marketEvent && game.round <= game.marketEvent.untilRound
      ? { ...getMarketEvent(game.marketEvent.id), left: game.marketEvent.untilRound - game.round + 1 }
      : null,
    worldId: game.worldId,
    difficulty: game.difficulty,
    mySeat: seat,
    tiles: game.tiles.map(t => ({ ...t })),
    players: game.players.map((p, i) => {
      const base = {
        id: p.id,
        charIdx: p.charIdx ?? i,
        userId: p.userId,
        name: p.name,
        ai: p.ai,
        color: p.color,
        accent: p.accent,
        hair: p.hair,
        cash: p.cash,
        debt: p.debt,
        pos: p.pos,
        jail: p.jail,
        dead: p.dead,
        shields: p.shields,
        energy: p.energy,
        maxEnergy: p.maxEnergy,
        relics: [...p.relics],
        worth: worthOf(game, p),
        propCount: game.tiles.filter(t => t.owner === p.id).length,
        handCount: p.hand.length,
        deckCount: p.deck.length,
        upgradedCount: p.deck.filter(c => c.up).length,
        drawCount: p.draw.length,
        discardCount: p.discard.length
      };
      if (i === seat) {
        base.hand = p.hand.map(cardSpec);
        base.deck = p.deck.map(cardSpec);
      }
      return base;
    }),
    starterChoices: (game.phase === 'pick_starter' && seat >= 0) ? (game.starterChoices[seat] || null) : null,
    starterPendingCount: game.phase === 'pick_starter' ? game.starterChoices.filter(Boolean).length : 0,
    prompt: (game.phase === 'prompt' && game.prompt && game.prompt.seat === seat) ? game.prompt : null,
    waitingPrompt: (game.phase === 'prompt' && game.prompt && game.prompt.seat !== seat)
      ? { seat: game.prompt.seat, name: game.players[game.prompt.seat]?.name || '玩家', label: game.prompt.waitLabel }
      : null,
    ranking: game.over ? game.ranking : null,
    meta
  };
}
