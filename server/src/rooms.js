// Server-Authoritative WebSocket Room & Multiplayer Match Manager (Rummikub-grade)
import {
  ROOM_STATUS,
  WS_CLIENT,
  WS_SERVER,
  QUICK_EMOTES,
  TURN_SECONDS,
  STARTER_PICK_SECONDS
} from '../../shared/protocol.js';
import {
  createMultiplayerGame,
  applyAction,
  autoStep,
  sanitizeGameForSeat
} from './gameEngine.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const AI_NAMES = ['阿尔法', '贝塔', '伽马', '德尔塔'];

function generateCode(existing) {
  for (let i = 0; i < 60; i++) {
    let code = '';
    for (let k = 0; k < 6; k++) code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    if (!existing.has(code)) return code;
  }
  return `RR${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

export function createRoomManager({ auth, store, aiDelayMs = 1050, offlineGraceMs = 8000, turnSeconds = TURN_SECONDS, starterPickSeconds = STARTER_PICK_SECONDS } = {}) {
  const rooms = new Map(); // code -> room
  const socketsByUser = new Map(); // userId -> Set<ws>
  const userActiveRoom = new Map(); // userId -> roomCode

  function send(ws, type, payload = {}) {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type, payload }));
    }
  }

  function sendToUser(userId, type, payload) {
    const set = socketsByUser.get(userId);
    if (!set) return;
    for (const ws of set) send(ws, type, payload);
  }

  function isUserOnline(userId) {
    const set = socketsByUser.get(userId);
    if (!set) return false;
    for (const ws of set) if (ws.readyState === 1) return true;
    return false;
  }

  function clearRoomTimers(room) {
    if (room.turnTimer) { clearTimeout(room.turnTimer); room.turnTimer = null; }
    if (room.aiTimer) { clearTimeout(room.aiTimer); room.aiTimer = null; }
    if (room.offlineTimer) { clearTimeout(room.offlineTimer); room.offlineTimer = null; }
  }

  function pickHeroIdx(room, requested) {
    const n = Number(requested);
    if (Number.isInteger(n) && n >= 0 && n <= 3) return n;
    const used = new Set((room?.seats || []).filter(Boolean).map(s => s.charIdx));
    for (let i = 0; i < 4; i++) {
      if (!used.has(i)) return i;
    }
    return 0;
  }

  function serializeRoom(room) {
    return {
      code: room.code,
      status: room.status,
      hostId: room.hostId,
      worldId: room.worldId,
      difficulty: room.difficulty,
      visibility: room.visibility,
      createdAt: room.createdAt,
      seats: room.seats.map((s, idx) => s ? {
        seat: idx,
        userId: s.userId,
        name: s.name,
        charIdx: Number.isInteger(s.charIdx) ? s.charIdx : idx % 4,
        ai: Boolean(s.ai),
        ready: Boolean(s.ready),
        online: s.ai ? true : isUserOnline(s.userId)
      } : null)
    };
  }

  function listPublicRooms() {
    return [...rooms.values()]
      .filter(r => r.visibility === 'public' && r.status === ROOM_STATUS.WAITING)
      .filter(r => r.seats.some(s => s === null))
      .map(serializeRoom);
  }

  function broadcastRoomState(room) {
    const payload = serializeRoom(room);
    for (const s of room.seats) {
      if (s && !s.ai && s.userId) sendToUser(s.userId, WS_SERVER.ROOM_STATE, payload);
    }
  }

  function broadcastToRoom(room, type, payload) {
    for (const s of room.seats) {
      if (s && !s.ai && s.userId) sendToUser(s.userId, type, payload);
    }
  }

  function buildMeta(room) {
    const game = room.game;
    const onlineBySeat = game
      ? game.players.map(p => (p.ai ? true : Boolean(p.userId && isUserOnline(p.userId))))
      : [];
    const autoPlayBySeat = game
      ? game.players.map((p, i) => (p.ai ? false : room.autoPlaySeats.has(i)))
      : [];
    return {
      roomCode: room.code,
      deadlineMs: room.deadlineMs || null,
      serverNow: Date.now(),
      onlineBySeat,
      autoPlayBySeat
    };
  }

  function broadcastGameSnapshot(room) {
    if (!room.game) return;
    const meta = buildMeta(room);
    for (let i = 0; i < room.game.players.length; i++) {
      const p = room.game.players[i];
      if (!p.ai && p.userId) {
        sendToUser(p.userId, WS_SERVER.GAME_SNAPSHOT, sanitizeGameForSeat(room.game, i, meta));
      }
    }
  }

  function handleGameFinished(room) {
    clearRoomTimers(room);
    room.status = ROOM_STATUS.FINISHED;
    room.deadlineMs = null;
    const game = room.game;
    if (game && game.ranking && store) {
      for (const entry of game.ranking) {
        if (!entry.ai && entry.userId) {
          try {
            store.recordUserMatch(entry.userId, {
              mode: 'pvp',
              roomCode: room.code,
              win: entry.win,
              rounds: game.round,
              netWorth: entry.worth,
              worldId: game.worldId,
              difficulty: game.difficulty,
              relics: entry.relics,
              deckSize: entry.deckSize,
              upgradedCount: entry.upgradedCount
            });
          } catch (err) {
            console.error('[rooms] recordUserMatch failed:', err.message);
          }
        }
      }
    }
    broadcastRoomState(room);
    broadcastGameSnapshot(room);
    broadcastToRoom(room, WS_SERVER.GAME_OVER, {
      roomCode: room.code,
      rounds: game?.round || 1,
      ranking: game?.ranking || []
    });
  }

  function scheduleNextStep(room) {
    clearRoomTimers(room);
    const game = room.game;
    if (!game || room.status !== ROOM_STATUS.PLAYING) return;
    if (game.over) {
      handleGameFinished(room);
      return;
    }

    // 1. Starter Relic Selection Phase
    if (game.phase === 'pick_starter') {
      room.deadlineMs = Date.now() + starterPickSeconds * 1000;
      room.turnTimer = setTimeout(() => {
        if (!room.game || room.game.phase !== 'pick_starter') return;
        const r = autoStep(room.game);
        if (r.ok && r.events.length) broadcastToRoom(room, WS_SERVER.GAME_EVENTS, { roomCode: room.code, events: r.events });
        broadcastGameSnapshot(room);
        scheduleNextStep(room);
      }, starterPickSeconds * 1000);
      return;
    }

    // Determine who owns the current step
    const activeSeat = (game.phase === 'prompt' && game.prompt) ? game.prompt.seat : game.turn;
    const activePlayer = game.players[activeSeat];
    if (!activePlayer) return;

    const isAI = activePlayer.ai || room.autoPlaySeats.has(activeSeat);
    const online = activePlayer.ai ? true : isUserOnline(activePlayer.userId);

    if (isAI) {
      room.deadlineMs = null;
      room.aiTimer = setTimeout(() => {
        if (!room.game || room.game.over) return;
        const r = autoStep(room.game);
        if (r.ok && r.events.length) broadcastToRoom(room, WS_SERVER.GAME_EVENTS, { roomCode: room.code, events: r.events });
        if (room.game.over) {
          handleGameFinished(room);
        } else {
          scheduleNextStep(room);
          broadcastGameSnapshot(room);
        }
      }, aiDelayMs);
      return;
    }

    // Human turn deadline timer
    room.deadlineMs = Date.now() + turnSeconds * 1000;
    room.turnTimer = setTimeout(() => {
      if (!room.game || room.game.over) return;
      broadcastToRoom(room, WS_SERVER.GAME_EVENTS, {
        roomCode: room.code,
        events: [{ type: 'toast', text: `⏱️ ${activePlayer.name} 操作超时，系统自动代打` }]
      });
      const r = autoStep(room.game);
      if (r.ok && r.events.length) broadcastToRoom(room, WS_SERVER.GAME_EVENTS, { roomCode: room.code, events: r.events });
      if (room.game.over) {
        handleGameFinished(room);
      } else {
        scheduleNextStep(room);
        broadcastGameSnapshot(room);
      }
    }, turnSeconds * 1000);

    // Offline grace auto-play if disconnected
    if (!online) {
      room.offlineTimer = setTimeout(() => {
        if (!room.game || room.game.over) return;
        if (isUserOnline(activePlayer.userId)) return;
        broadcastToRoom(room, WS_SERVER.GAME_EVENTS, {
          roomCode: room.code,
          events: [{ type: 'toast', text: `📡 ${activePlayer.name} 离线托管中…` }]
        });
        const r = autoStep(room.game);
        if (r.ok && r.events.length) broadcastToRoom(room, WS_SERVER.GAME_EVENTS, { roomCode: room.code, events: r.events });
        if (room.game.over) {
          handleGameFinished(room);
        } else {
          scheduleNextStep(room);
          broadcastGameSnapshot(room);
        }
      }, offlineGraceMs);
    }
  }

  function findSeatByUser(room, userId) {
    return room.seats.findIndex(s => s && !s.ai && s.userId === userId);
  }

  function leaveRoom(userId) {
    const code = userActiveRoom.get(userId);
    if (!code) return;
    userActiveRoom.delete(userId);
    const room = rooms.get(code);
    if (!room) return;

    const seatIdx = findSeatByUser(room, userId);
    if (seatIdx >= 0) {
      if (room.status === ROOM_STATUS.PLAYING && room.game) {
        // Convert seat to AI so the ongoing match can continue cleanly!
        room.seats[seatIdx].ai = true;
        room.seats[seatIdx].userId = null;
        if (room.game.players[seatIdx]) {
          room.game.players[seatIdx].ai = true;
          room.game.players[seatIdx].userId = null;
          room.game.players[seatIdx].name = `${room.game.players[seatIdx].name}(托管)`;
        }
        broadcastToRoom(room, WS_SERVER.GAME_EVENTS, {
          roomCode: room.code,
          events: [{ type: 'toast', text: `🤖 玩家退出房间，该座位已转为 AI 托管` }]
        });
      } else {
        room.seats[seatIdx] = null;
      }
    }

    const remainingHumans = room.seats.filter(s => s && !s.ai);
    if (remainingHumans.length === 0) {
      clearRoomTimers(room);
      rooms.delete(code);
      return;
    }
    if (room.hostId === userId) {
      room.hostId = remainingHumans[0].userId;
      remainingHumans[0].ready = true;
    }
    broadcastRoomState(room);
    if (room.status === ROOM_STATUS.PLAYING) {
      scheduleNextStep(room);
      broadcastGameSnapshot(room);
    }
  }

  function attachRoomSocket(wss) {
    wss.on('connection', async (ws, req) => {
      let token = null;
      try {
        const u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        token = u.searchParams.get('token');
      } catch {}

      const user = token && auth ? await auth.verifyToken(token) : null;
      if (!user || ws.readyState !== 1) {
        if (ws.readyState === 1) {
          send(ws, WS_SERVER.ERROR, { message: '身份验证失败，请刷新重连' });
          ws.close(4001, 'Unauthorized');
        }
        return;
      }

      const userId = user.id;
      if (!socketsByUser.has(userId)) socketsByUser.set(userId, new Set());
      socketsByUser.get(userId).add(ws);
      let lastEmoteTs = 0;

      // Welcome & auto-resume if user is already in a room!
      const activeCode = userActiveRoom.get(userId);
      const activeRoom = activeCode ? rooms.get(activeCode) : null;
      send(ws, WS_SERVER.WELCOME, {
        userId,
        nickname: user.nickname,
        rooms: listPublicRooms(),
        activeRoomCode: activeRoom ? activeRoom.code : null,
        serverNow: Date.now()
      });

      if (activeRoom) {
        broadcastRoomState(activeRoom);
        if (activeRoom.status === ROOM_STATUS.PLAYING && activeRoom.game) {
          const seatIdx = activeRoom.game.players.findIndex(p => !p.ai && p.userId === userId);
          if (seatIdx >= 0) {
            if (activeRoom.offlineTimer) {
              clearTimeout(activeRoom.offlineTimer);
              activeRoom.offlineTimer = null;
            }
            send(ws, WS_SERVER.GAME_SNAPSHOT, sanitizeGameForSeat(activeRoom.game, seatIdx, buildMeta(activeRoom)));
          }
        }
      }

      ws.on('message', raw => {
        let msg;
        try { msg = JSON.parse(String(raw)); } catch { return; }
        const type = msg.type;
        const payload = msg.payload || msg;

        if (type === WS_CLIENT.PING) {
          send(ws, WS_SERVER.PONG, { serverNow: Date.now(), clientTime: payload.clientTime || null });
          return;
        }

        if (type === WS_CLIENT.ROOM_LIST) {
          send(ws, WS_SERVER.ROOMS_LIST, { rooms: listPublicRooms() });
          return;
        }

        const freshUser = store ? (store.getUserById(userId) || user) : user;

        if (type === WS_CLIENT.ROOM_CREATE) {
          leaveRoom(userId);
          const code = generateCode(rooms);
          const room = {
            code,
            status: ROOM_STATUS.WAITING,
            hostId: userId,
            worldId: payload.worldId || 'sunset',
            difficulty: payload.difficulty || 'casual',
            visibility: payload.visibility === 'private' ? 'private' : 'public',
            createdAt: new Date().toISOString(),
            seats: [
              { userId, name: freshUser.nickname, charIdx: pickHeroIdx(null, payload.charIdx), ai: false, ready: true },
              null, null, null
            ],
            game: null,
            autoPlaySeats: new Set(),
            deadlineMs: null,
            turnTimer: null,
            aiTimer: null,
            offlineTimer: null
          };
          rooms.set(code, room);
          userActiveRoom.set(userId, code);
          broadcastRoomState(room);
          return;
        }

        if (type === WS_CLIENT.ROOM_JOIN) {
          const code = String(payload.code || '').toUpperCase().trim();
          const room = rooms.get(code);
          if (!room) return send(ws, WS_SERVER.ERROR, { message: `房间 ${code} 不存在` });

          // Already seated -> just resync!
          const existing = findSeatByUser(room, userId);
          if (existing >= 0) {
            userActiveRoom.set(userId, code);
            broadcastRoomState(room);
            if (room.status === ROOM_STATUS.PLAYING && room.game) {
              send(ws, WS_SERVER.GAME_SNAPSHOT, sanitizeGameForSeat(room.game, existing, buildMeta(room)));
            }
            return;
          }

          if (room.status !== ROOM_STATUS.WAITING) {
            return send(ws, WS_SERVER.ERROR, { message: '该房间对局已开始' });
          }
          const emptyIdx = room.seats.findIndex(s => s === null);
          if (emptyIdx < 0) return send(ws, WS_SERVER.ERROR, { message: '房间已满 (4/4)' });

          leaveRoom(userId);
          room.seats[emptyIdx] = { userId, name: freshUser.nickname, charIdx: pickHeroIdx(room, payload.charIdx), ai: false, ready: false };
          userActiveRoom.set(userId, code);
          broadcastRoomState(room);
          return;
        }

        if (type === WS_CLIENT.ROOM_LEAVE) {
          leaveRoom(userId);
          send(ws, WS_SERVER.ROOM_LEFT, { ok: true });
          return;
        }

        const code = userActiveRoom.get(userId);
        const room = code ? rooms.get(code) : null;
        if (!room) return send(ws, WS_SERVER.ERROR, { message: '你当前不在任何房间中' });

        if (type === WS_CLIENT.ROOM_READY && room.status === ROOM_STATUS.WAITING) {
          const idx = findSeatByUser(room, userId);
          if (idx >= 0) {
            room.seats[idx].ready = !room.seats[idx].ready;
            broadcastRoomState(room);
          }
          return;
        }

        if (type === WS_CLIENT.ROOM_CONFIG && room.hostId === userId && room.status === ROOM_STATUS.WAITING) {
          if (payload.worldId) room.worldId = payload.worldId;
          if (payload.difficulty) room.difficulty = payload.difficulty;
          if (payload.visibility === 'public' || payload.visibility === 'private') room.visibility = payload.visibility;
          broadcastRoomState(room);
          return;
        }

        if (type === WS_CLIENT.ROOM_ADD_AI && room.hostId === userId && room.status === ROOM_STATUS.WAITING) {
          const emptyIdx = room.seats.findIndex(s => s === null);
          if (emptyIdx < 0) return send(ws, WS_SERVER.ERROR, { message: '座位已满' });
          const usedNames = new Set(room.seats.filter(Boolean).map(s => s.name));
          const aiName = AI_NAMES.find(n => !usedNames.has(`🤖 ${n}`)) || `🤖 AI-${emptyIdx + 1}`;
          room.seats[emptyIdx] = { userId: null, name: aiName.startsWith('🤖') ? aiName : `🤖 ${aiName}`, charIdx: pickHeroIdx(room, null), ai: true, ready: true };
          broadcastRoomState(room);
          return;
        }

        if (type === WS_CLIENT.ROOM_REMOVE_AI && room.hostId === userId && room.status === ROOM_STATUS.WAITING) {
          const seatIdx = Number(payload.seat);
          if (Number.isInteger(seatIdx) && room.seats[seatIdx]?.ai) {
            room.seats[seatIdx] = null;
          } else {
            for (let i = room.seats.length - 1; i >= 0; i--) {
              if (room.seats[i]?.ai) { room.seats[i] = null; break; }
            }
          }
          broadcastRoomState(room);
          return;
        }

        if (type === WS_CLIENT.ROOM_KICK && room.hostId === userId && room.status === ROOM_STATUS.WAITING) {
          const seatIdx = Number(payload.seat);
          const target = room.seats[seatIdx];
          if (!target || target.userId === userId) return;
          room.seats[seatIdx] = null;
          if (!target.ai && target.userId) {
            userActiveRoom.delete(target.userId);
            sendToUser(target.userId, WS_SERVER.ROOM_KICKED, { code: room.code, message: '你已被房主移出房间' });
          }
          broadcastRoomState(room);
          return;
        }

        if (type === WS_CLIENT.ROOM_CHAT) {
          const text = String(payload.text || '').trim().slice(0, 120);
          if (!text) return;
          broadcastToRoom(room, WS_SERVER.ROOM_CHAT, {
            roomCode: room.code,
            from: freshUser.nickname,
            userId,
            text,
            ts: Date.now()
          });
          return;
        }

        if (type === WS_CLIENT.ROOM_EMOTE) {
          if (Date.now() - lastEmoteTs < 1000) return;
          const em = QUICK_EMOTES.find(e => e.id === payload.emoteId);
          if (!em) return;
          lastEmoteTs = Date.now();
          broadcastToRoom(room, WS_SERVER.ROOM_EMOTE, {
            roomCode: room.code,
            from: freshUser.nickname,
            userId,
            emote: em,
            ts: Date.now()
          });
          return;
        }

        if (type === WS_CLIENT.ROOM_START && room.hostId === userId && room.status === ROOM_STATUS.WAITING) {
          const seated = room.seats.filter(Boolean);
          const unready = seated.find(s => !s.ai && s.userId !== userId && !s.ready);
          if (unready) return send(ws, WS_SERVER.ERROR, { message: `${unready.name} 尚未准备` });

          // Ensure at least 2 players by adding 1 AI if solo host starts
          if (seated.length < 2) {
            const emptyIdx = room.seats.findIndex(s => s === null);
            if (emptyIdx >= 0) {
              room.seats[emptyIdx] = { userId: null, name: '🤖 阿尔法', charIdx: pickHeroIdx(room, null), ai: true, ready: true };
            }
          }
          // Compact seats so seat indices 0..N-1 match game.players indices cleanly
          const compacted = room.seats.filter(Boolean);
          while (compacted.length < 4) compacted.push(null);
          room.seats = compacted;

          room.status = ROOM_STATUS.PLAYING;
          room.autoPlaySeats = new Set();
          const { game, events } = createMultiplayerGame({
            seats: room.seats,
            worldId: room.worldId,
            difficulty: room.difficulty,
            quickMode: Boolean(payload.quickMode)
          });
          room.game = game;
          broadcastRoomState(room);
          scheduleNextStep(room);
          broadcastGameSnapshot(room);
          if (events.length) broadcastToRoom(room, WS_SERVER.GAME_EVENTS, { roomCode: room.code, events });
          return;
        }

        if (type === WS_CLIENT.ROOM_REMATCH && room.hostId === userId && room.status === ROOM_STATUS.FINISHED) {
          clearRoomTimers(room);
          room.status = ROOM_STATUS.WAITING;
          room.game = null;
          room.deadlineMs = null;
          room.autoPlaySeats = new Set();
          room.seats.forEach(s => {
            if (s && !s.ai) s.ready = s.userId === room.hostId;
          });
          broadcastRoomState(room);
          return;
        }

        if (type === WS_CLIENT.ROOM_AUTOPLAY && room.status === ROOM_STATUS.PLAYING && room.game) {
          const seatIdx = room.game.players.findIndex(p => !p.ai && p.userId === userId);
          if (seatIdx < 0) return;
          if (room.autoPlaySeats.has(seatIdx)) room.autoPlaySeats.delete(seatIdx);
          else room.autoPlaySeats.add(seatIdx);
          scheduleNextStep(room);
          broadcastGameSnapshot(room);
          return;
        }

        if (type === WS_CLIENT.GAME_ACTION && room.status === ROOM_STATUS.PLAYING && room.game) {
          const seatIdx = room.game.players.findIndex(p => !p.ai && p.userId === userId);
          if (seatIdx < 0) return send(ws, WS_SERVER.ERROR, { message: '你不是本局参战玩家' });
          // Manual action turns off auto-play for this seat
          room.autoPlaySeats.delete(seatIdx);
          const result = applyAction(room.game, seatIdx, payload, false);
          if (!result.ok) {
            return send(ws, WS_SERVER.ERROR, { message: result.error || '操作无效' });
          }
          if (result.events.length) {
            broadcastToRoom(room, WS_SERVER.GAME_EVENTS, { roomCode: room.code, events: result.events });
          }
          if (room.game.over) {
            handleGameFinished(room);
          } else {
            scheduleNextStep(room);
            broadcastGameSnapshot(room);
          }
        }
      });

      ws.on('close', () => {
        const set = socketsByUser.get(userId);
        if (set) {
          set.delete(ws);
          if (set.size === 0) socketsByUser.delete(userId);
        }
        const code = userActiveRoom.get(userId);
        const room = code ? rooms.get(code) : null;
        if (room) {
          broadcastRoomState(room);
          if (room.status === ROOM_STATUS.PLAYING) {
            scheduleNextStep(room);
            broadcastGameSnapshot(room);
          }
        }
      });
    });
  }

  function getLiveStats() {
    let playingRooms = 0;
    let waitingRooms = 0;
    let finishedRooms = 0;
    for (const r of rooms.values()) {
      if (r.status === ROOM_STATUS.PLAYING) playingRooms++;
      else if (r.status === ROOM_STATUS.WAITING) waitingRooms++;
      else finishedRooms++;
    }
    return {
      totalRooms: rooms.size,
      playingRooms,
      waitingRooms,
      finishedRooms,
      onlineUsers: socketsByUser.size
    };
  }

  function closeAll() {
    for (const room of rooms.values()) clearRoomTimers(room);
    rooms.clear();
  }

  return { attachRoomSocket, listPublicRooms, getLiveStats, closeAll };
}
