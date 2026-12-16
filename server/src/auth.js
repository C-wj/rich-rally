import { createHmac, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';

const scryptAsync = promisify(scrypt);
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
const UPSTREAM_CACHE_TTL_MS = 20_000;

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

export function cleanNickname(raw, fallback = '小福') {
  const s = String(raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 16);
  return s || fallback;
}

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = (await scryptAsync(String(password), salt, 64)).toString('hex');
  return `${salt}:${key}`;
}

export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || password.length === 0 || password.length > 72) return false;
  if (!stored || !stored.includes(':')) return false;
  const [salt, expectedHex] = stored.split(':');
  const actual = await scryptAsync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function loadOrCreateSecret(dbPath) {
  if (process.env.TOKEN_SECRET && process.env.TOKEN_SECRET.trim().length >= 16) {
    return process.env.TOKEN_SECRET.trim();
  }
  if (!dbPath || dbPath === ':memory:') {
    return 'rich-rally-ephemeral-dev-secret-key';
  }
  const secretFile = path.join(path.dirname(dbPath), '.token_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const val = fs.readFileSync(secretFile, 'utf8').trim();
      if (val.length >= 16) return val;
    }
    fs.mkdirSync(path.dirname(secretFile), { recursive: true });
    const generated = randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return 'rich-rally-fallback-secret-key-2026';
  }
}

export function createAuth(store, tokenSecret, upstreamUrl = '') {
  const upstream = String(upstreamUrl || '').trim().replace(/\/$/, '');

  // ---------- UNIFIED UPSTREAM AUTH MODE (Delegates to Rummikub Auth Server) ----------
  if (upstream) {
    const tokenCache = new Map(); // token -> { userId, exp }

    async function callUpstream(method, apiPath, body, bearerToken = '') {
      const headers = { Accept: 'application/json' };
      if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetch(`${upstream}${apiPath}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
      });
      const data = await res.json().catch(() => ({}));
      const errMsg = data?.error?.message || data?.error || `认证服务异常 (${res.status})`;
      return { ok: res.ok, status: res.status, data, errMsg };
    }

    function invalidateToken(tok) {
      if (tok) tokenCache.delete(tok);
    }

    async function verifyToken(token) {
      if (!token || typeof token !== 'string') return null;
      const cached = tokenCache.get(token);
      if (cached && cached.exp > Date.now()) {
        const local = store.getUserById(cached.userId);
        if (local) return local;
      }
      try {
        const res = await callUpstream('GET', '/api/auth/me', undefined, token);
        if (!res.ok || !res.data?.user?.id) {
          tokenCache.delete(token);
          return null;
        }
        const synced = store.syncExternalUser(res.data.user);
        tokenCache.set(token, { userId: synced.id, exp: Date.now() + UPSTREAM_CACHE_TTL_MS });
        if (tokenCache.size > 2000) {
          const now = Date.now();
          for (const [k, v] of tokenCache.entries()) if (v.exp <= now) tokenCache.delete(k);
        }
        return synced;
      } catch {
        return null;
      }
    }

    async function createGuest(nickname) {
      const res = await callUpstream('POST', '/api/auth/guest', { nickname });
      if (!res.ok || !res.data?.user?.id || !res.data?.token) {
        throw new Error(res.errMsg);
      }
      const user = store.syncExternalUser(res.data.user);
      tokenCache.set(res.data.token, { userId: user.id, exp: Date.now() + UPSTREAM_CACHE_TTL_MS });
      return { user, token: res.data.token };
    }

    async function register({ currentToken, nickname, email, password }) {
      const res = await callUpstream('POST', '/api/auth/register', { nickname, email, password }, currentToken || '');
      if (!res.ok || !res.data?.user?.id || !res.data?.token) {
        return { ok: false, message: res.errMsg };
      }
      invalidateToken(currentToken);
      const user = store.syncExternalUser(res.data.user);
      tokenCache.set(res.data.token, { userId: user.id, exp: Date.now() + UPSTREAM_CACHE_TTL_MS });
      return { ok: true, user, token: res.data.token };
    }

    async function login({ email, password }) {
      const res = await callUpstream('POST', '/api/auth/login', { email, password });
      if (!res.ok || !res.data?.user?.id || !res.data?.token) {
        return { ok: false, message: res.errMsg };
      }
      const user = store.syncExternalUser(res.data.user);
      tokenCache.set(res.data.token, { userId: user.id, exp: Date.now() + UPSTREAM_CACHE_TTL_MS });
      return { ok: true, user, token: res.data.token };
    }

    async function updateNickname(userId, nickname, currentToken) {
      const res = await callUpstream('PATCH', '/api/auth/me', { nickname }, currentToken || '');
      if (!res.ok || !res.data?.user?.id) {
        return { ok: false, message: res.errMsg };
      }
      invalidateToken(currentToken);
      const user = store.syncExternalUser(res.data.user);
      return { ok: true, user };
    }

    return { mode: 'upstream', upstream, verifyToken, createGuest, register, login, updateNickname };
  }

  // ---------- LOCAL STANDALONE AUTH MODE ----------
  function signToken(userId) {
    const payload = b64url(JSON.stringify({ sub: userId, exp: Date.now() + TOKEN_TTL_MS }));
    const sig = createHmac('sha256', tokenSecret).update(payload).digest('base64url');
    return `${payload}.${sig}`;
  }

  async function verifyToken(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payload, sig] = parts;
    const expected = createHmac('sha256', tokenSecret).update(payload).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!data.sub || !data.exp || data.exp < Date.now()) return null;
      return store.getUserById(data.sub);
    } catch {
      return null;
    }
  }

  async function createGuest(nickname) {
    const id = `u_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const name = cleanNickname(nickname, `玩家${id.slice(-4)}`);
    const user = store.createUser({ id, nickname: name, authType: 'guest' });
    return { user, token: signToken(user.id) };
  }

  async function register({ currentUser, nickname, email, password }) {
    const normalizedEmail = String(email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return { ok: false, message: '请输入有效的邮箱地址' };
    }
    if (typeof password !== 'string' || password.length < 6 || password.length > 72) {
      return { ok: false, message: '密码长度需在 6–72 位之间' };
    }
    if (store.getUserAuthByEmail(normalizedEmail)) {
      return { ok: false, message: '该邮箱已被注册' };
    }
    const name = cleanNickname(nickname, currentUser?.nickname || normalizedEmail.split('@')[0]);
    const passwordHash = await hashPassword(password);
    if (store.getUserAuthByEmail(normalizedEmail)) {
      return { ok: false, message: '该邮箱已被注册' };
    }
    let user = null;
    if (currentUser && currentUser.authType === 'guest') {
      user = store.upgradeGuestToAccount({
        id: currentUser.id,
        nickname: name,
        email: normalizedEmail,
        passwordHash
      });
    }
    if (!user) {
      const id = `u_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
      user = store.createUser({
        id,
        nickname: name,
        authType: 'account',
        email: normalizedEmail,
        passwordHash
      });
    }
    return { ok: true, user, token: signToken(user.id) };
  }

  async function login({ email, password }) {
    const normalizedEmail = String(email ?? '').trim().toLowerCase();
    if (typeof password !== 'string' || password.length === 0 || password.length > 72) {
      return { ok: false, message: '邮箱或密码错误' };
    }
    const row = store.getUserAuthByEmail(normalizedEmail);
    if (!row || !(await verifyPassword(password, row.password_hash))) {
      return { ok: false, message: '邮箱或密码错误' };
    }
    const user = store.getUserById(row.id);
    return { ok: true, user, token: signToken(user.id) };
  }

  async function updateNickname(userId, nickname) {
    const name = cleanNickname(nickname, '');
    if (!name) return { ok: false, message: '昵称不能为空' };
    return { ok: true, user: store.updateUserNickname(userId, name) };
  }

  return { mode: 'local', signToken, verifyToken, createGuest, register, login, updateNickname };
}
