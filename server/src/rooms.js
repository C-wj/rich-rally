// Real-time WebSocket Multiplayer Lobby & Room Sync Manager

const rooms = new Map(); // code -> { code, hostId, worldId, difficulty, started, createdAt, members: Map<clientId, { id, name, ready, ws }> }

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(code) ? makeCode() : code;
}

function serializeRoom(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    worldId: room.worldId,
    difficulty: room.difficulty,
    started: room.started,
    createdAt: room.createdAt,
    members: [...room.members.values()].map(m => ({ id: m.id, name: m.name, ready: m.ready }))
  };
}

function broadcast(room, payload) {
  const msg = JSON.stringify(payload);
  for (const m of room.members.values()) {
    if (m.ws && m.ws.readyState === 1) m.ws.send(msg);
  }
}

export function listPublicRooms() {
  return [...rooms.values()]
    .filter(r => !r.started && r.members.size < 4)
    .map(serializeRoom);
}

export function attachRoomSocket(wss) {
  let seq = 1;

  wss.on('connection', ws => {
    const clientId = `c_${Date.now().toString(36)}_${seq++}`;
    let currentRoom = null;

    const send = obj => {
      if (ws.readyState === 1) ws.send(JSON.stringify(obj));
    };

    send({ type: 'welcome', clientId, rooms: listPublicRooms() });

    function leaveCurrent() {
      if (!currentRoom) return;
      const room = currentRoom;
      currentRoom = null;
      room.members.delete(clientId);
      if (room.members.size === 0) {
        rooms.delete(room.code);
      } else {
        if (room.hostId === clientId) {
          room.hostId = room.members.keys().next().value;
        }
        broadcast(room, { type: 'room_update', room: serializeRoom(room) });
      }
    }

    ws.on('message', raw => {
      let msg;
      try { msg = JSON.parse(String(raw)); } catch { return; }

      if (msg.type === 'list_rooms') {
        send({ type: 'rooms_list', rooms: listPublicRooms() });
        return;
      }

      if (msg.type === 'create_room') {
        leaveCurrent();
        const code = makeCode();
        const room = {
          code,
          hostId: clientId,
          worldId: msg.worldId || 'sunset',
          difficulty: msg.difficulty || 'casual',
          started: false,
          createdAt: new Date().toISOString(),
          members: new Map()
        };
        room.members.set(clientId, {
          id: clientId,
          name: String(msg.name || '房主').slice(0, 20),
          ready: true,
          ws
        });
        rooms.set(code, room);
        currentRoom = room;
        send({ type: 'room_joined', room: serializeRoom(room), clientId });
        return;
      }

      if (msg.type === 'join_room') {
        const code = String(msg.code || '').toUpperCase().trim();
        const room = rooms.get(code);
        if (!room) return send({ type: 'error', message: `房间 ${code} 不存在` });
        if (room.members.size >= 4) return send({ type: 'error', message: '房间已满 (4/4)' });
        leaveCurrent();
        room.members.set(clientId, {
          id: clientId,
          name: String(msg.name || '玩家').slice(0, 20),
          ready: false,
          ws
        });
        currentRoom = room;
        send({ type: 'room_joined', room: serializeRoom(room), clientId });
        broadcast(room, { type: 'room_update', room: serializeRoom(room) });
        return;
      }

      if (msg.type === 'leave_room') {
        leaveCurrent();
        send({ type: 'room_left' });
        return;
      }

      if (!currentRoom) return;

      if (msg.type === 'toggle_ready') {
        const m = currentRoom.members.get(clientId);
        if (m) m.ready = !m.ready;
        broadcast(currentRoom, { type: 'room_update', room: serializeRoom(currentRoom) });
      } else if (msg.type === 'update_config' && currentRoom.hostId === clientId) {
        if (msg.worldId) currentRoom.worldId = msg.worldId;
        if (msg.difficulty) currentRoom.difficulty = msg.difficulty;
        broadcast(currentRoom, { type: 'room_update', room: serializeRoom(currentRoom) });
      } else if (msg.type === 'chat') {
        const m = currentRoom.members.get(clientId);
        const text = String(msg.text || '').trim().slice(0, 120);
        if (m && text) {
          broadcast(currentRoom, { type: 'chat', from: m.name, text, ts: Date.now() });
        }
      } else if (msg.type === 'start_match' && currentRoom.hostId === clientId) {
        currentRoom.started = true;
        broadcast(currentRoom, {
          type: 'match_started',
          seed: Date.now(),
          worldId: currentRoom.worldId,
          difficulty: currentRoom.difficulty,
          room: serializeRoom(currentRoom)
        });
      }
    });

    ws.on('close', leaveCurrent);
  });
}
