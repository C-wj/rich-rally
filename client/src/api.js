// REST API & WebSocket Multiplayer Client (Gracefully handles offline mode)

async function request(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export const api = {
  health: () => request('/api/health'),
  getProfile: name => request(`/api/profile/${encodeURIComponent(name)}`),
  getLeaderboard: (limit = 15) => request(`/api/leaderboard?limit=${limit}`),
  submitMatch: payload => request('/api/matches', { method: 'POST', body: JSON.stringify(payload) }),
  saveCloud: (name, snapshot) => request(`/api/saves/${encodeURIComponent(name)}`, { method: 'PUT', body: JSON.stringify({ snapshot }) }),
  loadCloud: name => request(`/api/saves/${encodeURIComponent(name)}`),
  deleteCloud: name => request(`/api/saves/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  listRooms: () => request('/api/rooms')
};

export function createRoomSocket(onEvent) {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.addEventListener('message', ev => {
    try { onEvent(JSON.parse(ev.data)); } catch { /* ignore */ }
  });
  ws.addEventListener('error', () => onEvent({ type: 'error', message: '联机连接失败，请确认后端服务已启动' }));
  ws.addEventListener('close', () => onEvent({ type: 'closed' }));
  return {
    send(obj) {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
    },
    close() {
      ws.close();
    }
  };
}
