// Authenticated REST API & Auto-Reconnecting Heartbeat WebSocket Client (Rummikub-grade)
import { WS_CLIENT, WS_SERVER } from '@shared/protocol.js';

// Shared SSO token key with Rummikub so both games stay automatically signed in under the same origin
const TOKEN_KEY = 'rummikub-auth-token';
const LEGACY_TOKEN_KEY = 'rr_auth_token';

export function getAppBase() {
  return location.pathname.startsWith('/rich-rally') ? '/rich-rally' : '';
}

export function getToken() {
  try {
    const unified = localStorage.getItem(TOKEN_KEY);
    if (unified) return unified;
    const legacy = localStorage.getItem(LEGACY_TOKEN_KEY);
    if (legacy) {
      localStorage.setItem(TOKEN_KEY, legacy);
      localStorage.removeItem(LEGACY_TOKEN_KEY);
      return legacy;
    }
    return '';
  } catch {
    return '';
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(LEGACY_TOKEN_KEY);
  } catch {}
}

async function request(path, opts = {}) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${getAppBase()}${path}`, { ...opts, headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    const e = new Error(err.error || `HTTP ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return res.json();
}

export const api = {
  health: () => request('/api/health'),
  authGuest: nickname => request('/api/auth/guest', { method: 'POST', body: JSON.stringify({ nickname }) }),
  authRegister: ({ nickname, email, password }) =>
    request('/api/auth/register', { method: 'POST', body: JSON.stringify({ nickname, email, password }) }),
  authLogin: ({ email, password }) =>
    request('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  authMe: () => request('/api/auth/me'),
  updateProfile: nickname => request('/api/auth/profile', { method: 'PATCH', body: JSON.stringify({ nickname }) }),
  myMatches: (limit = 20) => request(`/api/me/matches?limit=${limit}`),
  getLeaderboard: (limit = 15) => request(`/api/leaderboard?limit=${limit}`),
  submitMatch: payload => request('/api/matches', { method: 'POST', body: JSON.stringify(payload) }),
  saveCloud: snapshot => request('/api/saves', { method: 'PUT', body: JSON.stringify({ snapshot }) }),
  loadCloud: () => request('/api/saves'),
  deleteCloud: () => request('/api/saves', { method: 'DELETE' }),
  listRooms: () => request('/api/rooms')
};

export function createGameSocket({ onMessage, onStatus }) {
  let ws = null;
  let closed = false;
  let reconnectTimer = null;
  let pingTimer = null;
  let pongTimer = null;
  let attempt = 0;
  let clockOffsetMs = 0;

  function setStatus(st) {
    onStatus?.(st);
  }

  function clearPong() {
    clearTimeout(pongTimer);
    pongTimer = null;
  }

  function send(type, payload = {}) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify({ type, payload }));
    return true;
  }

  function sendPing() {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    send(WS_CLIENT.PING, { clientTime: Date.now() });
    clearPong();
    const target = ws;
    pongTimer = setTimeout(() => {
      if (ws === target && target.readyState === WebSocket.OPEN) target.close();
    }, 6000);
  }

  function connect() {
    const token = getToken();
    if (!token) return;
    closed = false;
    clearTimeout(reconnectTimer);
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;

    setStatus('connecting');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const sock = new WebSocket(`${proto}://${location.host}${getAppBase()}/ws?token=${encodeURIComponent(token)}`);
    ws = sock;

    sock.onopen = () => {
      if (ws !== sock) return;
      attempt = 0;
      setStatus('connected');
      clearInterval(pingTimer);
      pingTimer = setInterval(sendPing, 15_000);
      sendPing();
    };

    sock.onmessage = ev => {
      if (ws !== sock) return;
      clearPong();
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === WS_SERVER.PONG && msg.payload?.serverNow) {
        const now = Date.now();
        const rtt = msg.payload.clientTime ? Math.max(0, now - msg.payload.clientTime) : 0;
        clockOffsetMs = msg.payload.serverNow - (now - rtt / 2);
        return;
      }
      if (msg.payload?.serverNow) {
        clockOffsetMs = msg.payload.serverNow - Date.now();
      }
      onMessage?.(msg);
    };

    sock.onclose = ev => {
      if (ws !== sock) return;
      clearInterval(pingTimer);
      clearPong();
      ws = null;
      if (closed || ev.code === 4001) {
        setStatus('disconnected');
        return;
      }
      setStatus('reconnecting');
      const delay = Math.min(8000, 600 * (2 ** attempt++));
      reconnectTimer = setTimeout(connect, delay);
    };

    sock.onerror = () => {
      if (ws !== sock) return;
      sock.close();
    };
  }

  function disconnect() {
    closed = true;
    clearTimeout(reconnectTimer);
    clearInterval(pingTimer);
    clearPong();
    const old = ws;
    ws = null;
    if (old) {
      old.onopen = old.onmessage = old.onclose = old.onerror = null;
      try { old.close(); } catch {}
    }
    setStatus('disconnected');
  }

  function reconnectWithNewToken() {
    disconnect();
    connect();
  }

  return {
    connect,
    disconnect,
    reconnectWithNewToken,
    send,
    isConnected: () => Boolean(ws && ws.readyState === WebSocket.OPEN),
    serverNow: () => Date.now() + clockOffsetMs
  };
}
