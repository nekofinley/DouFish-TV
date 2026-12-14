import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { SavedRoom } from '../store.js';
import { DOUYU_UA, normalizeAvatar } from './api.js';

export interface AuthUser {
  uid: string;
  nickname: string;
  avatar: string;
}

export interface StoredAuth {
  cookie: string;
  user: AuthUser;
  updatedAt: number;
}

export interface AuthStatus {
  loggedIn: boolean;
  user: AuthUser | null;
  updatedAt?: number;
}

export interface QrCreateResponse {
  code: string;
  url: string;
  expire: number;
}

export interface QrPollResponse {
  status: 'waiting' | 'scanned' | 'confirmed' | 'expired' | 'error';
  message?: string;
  user?: AuthUser | null;
}

export const DEFAULT_DOUYU_DID = '10000000000000000000000000001501';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const AUTH_PATH = path.join(DATA_DIR, 'auth.json');

let authWriteQueue = Promise.resolve();

const qrSessionDid = new Map<string, { did: string; expiresAt: number }>();

function saveQrSessionDid(code: string, did: string): void {
  const now = Date.now();
  for (const [k, v] of qrSessionDid.entries()) {
    if (v.expiresAt <= now) {
      qrSessionDid.delete(k);
    }
  }
  qrSessionDid.set(code, { did, expiresAt: now + 10 * 60 * 1000 });
}

function getQrSessionDid(code: string): string {
  const entry = qrSessionDid.get(code);
  if (!entry) return '';
  if (entry.expiresAt <= Date.now()) {
    qrSessionDid.delete(code);
    return '';
  }
  return entry.did;
}

export function parseCookieString(raw: string): Map<string, string> {
  const cleaned = raw.replace(/^cookie:\s*/i, '').replace(/[\r\n]+/g, ';').trim();
  const map = new Map<string, string>();
  if (!cleaned) return map;

  for (const segment of cleaned.split(';')) {
    const part = segment.trim();
    if (!part) continue;
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    map.set(key, val);
  }
  return map;
}

export function serializeCookieMap(map: Map<string, string>): string {
  const parts: string[] = [];
  for (const [k, v] of map.entries()) {
    if (k && v !== undefined) {
      parts.push(`${k}=${v}`);
    }
  }
  return parts.join('; ');
}

export function extractDouyuDid(cookie: string): string {
  const map = parseCookieString(cookie);
  const dyDid = map.get('dy_did')?.trim();
  if (dyDid) return dyDid;
  const acfDid = map.get('acf_did')?.trim();
  if (acfDid) return acfDid;
  return DEFAULT_DOUYU_DID;
}

export function ensureCookieWithDid(cookie: string): { cookieHeader: string; did: string } {
  const map = parseCookieString(cookie);
  const did = map.get('dy_did')?.trim() || map.get('acf_did')?.trim() || DEFAULT_DOUYU_DID;
  if (!map.get('dy_did')) {
    map.set('dy_did', did);
  }
  return {
    cookieHeader: serializeCookieMap(map),
    did,
  };
}

function mergeSetCookies(jar: Map<string, string>, setCookies: string[]): void {
  for (const header of setCookies) {
    const segments = header.split(';');
    const first = segments[0]?.trim();
    if (!first) continue;
    const eqIdx = first.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = first.slice(0, eqIdx).trim();
    const val = first.slice(eqIdx + 1).trim();
    if (!key) continue;

    const isDeleted =
      !val ||
      val.toLowerCase() === 'deleted' ||
      segments.some((attr) => /^max-age\s*=\s*0$/i.test(attr.trim()));
    if (isDeleted) {
      jar.delete(key);
    } else {
      jar.set(key, val);
    }
  }
}

function safeDecode(val: string | undefined): string {
  if (!val) return '';
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
}

export async function getStoredAuth(): Promise<StoredAuth | null> {
  try {
    const raw = await fs.readFile(AUTH_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAuth>;
    if (!parsed.cookie || !parsed.user?.uid) {
      return null;
    }
    return {
      cookie: parsed.cookie,
      user: {
        uid: String(parsed.user.uid),
        nickname: String(parsed.user.nickname || ''),
        avatar: String(parsed.user.avatar || ''),
      },
      updatedAt: Number(parsed.updatedAt || Date.now()),
    };
  } catch {
    return null;
  }
}

export async function getAuthCookie(): Promise<string> {
  const stored = await getStoredAuth();
  return stored?.cookie ?? '';
}

export async function getPublicAuthStatus(): Promise<AuthStatus> {
  const stored = await getStoredAuth();
  if (!stored) {
    return { loggedIn: false, user: null };
  }
  return {
    loggedIn: true,
    user: stored.user,
    updatedAt: stored.updatedAt,
  };
}

export async function saveStoredAuth(auth: StoredAuth): Promise<StoredAuth> {
  authWriteQueue = authWriteQueue.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${AUTH_PATH}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(auth, null, 2), { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tmp, AUTH_PATH);
  });
  await authWriteQueue;
  return auth;
}

export async function clearStoredAuth(): Promise<void> {
  authWriteQueue = authWriteQueue.then(async () => {
    try {
      await fs.unlink(AUTH_PATH);
    } catch {
      // ignore if missing
    }
  });
  await authWriteQueue;
}

function normalizeCallbackUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (trimmed.startsWith('http://')) return `https://${trimmed.slice('http://'.length)}`;
  if (trimmed.startsWith('/')) return `https://passport.douyu.com${trimmed}`;
  return trimmed;
}

function isAllowedDouyuUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'douyu.com' ||
      host.endsWith('.douyu.com') ||
      host === 'douyu.tv' ||
      host.endsWith('.douyu.tv')
    );
  } catch {
    return false;
  }
}

function ensureJsonpCallbackParam(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    if (!u.searchParams.has('callback')) {
      u.searchParams.set('callback', 'appClient_json_callback');
    }
    return u.toString();
  } catch {
    return urlStr;
  }
}

async function fetchWithCookieJar(
  startUrl: string,
  jar: Map<string, string>,
  referer = 'https://passport.douyu.com/member/login',
): Promise<string> {
  let currentUrl = normalizeCallbackUrl(startUrl);
  let lastBody = '';

  for (let hop = 0; hop < 6; hop++) {
    if (!isAllowedDouyuUrl(currentUrl)) break;
    const headers: Record<string, string> = {
      'User-Agent': DOUYU_UA,
      Referer: referer,
    };
    const cookieHeader = serializeCookieMap(jar);
    if (cookieHeader) {
      headers.Cookie = cookieHeader;
    }

    const res = await fetch(currentUrl, {
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });

    const setCookies =
      typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    mergeSetCookies(jar, setCookies);

    lastBody = await res.text().catch(() => '');

    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      currentUrl = normalizeCallbackUrl(new URL(location, currentUrl).toString());
      continue;
    }
    break;
  }

  return lastBody;
}

function extractFollowupUrls(body: string, currentUrl: string): string[] {
  const urls: string[] = [];
  const trimmed = body.trim();
  if (!trimmed) return urls;

  let jsonText = trimmed;
  const jsonpMatch = trimmed.match(/^[a-zA-Z0-9_]+\(([\s\S]*)\)\s*;?$/);
  if (jsonpMatch?.[1]) {
    jsonText = jsonpMatch[1];
  }

  try {
    const parsed = JSON.parse(jsonText) as {
      data?: { subSiteUrls?: unknown; url?: unknown };
      subSiteUrls?: unknown;
    };
    const candidates: unknown[] = [
      ...(Array.isArray(parsed.subSiteUrls) ? parsed.subSiteUrls : []),
      ...(Array.isArray(parsed.data?.subSiteUrls) ? parsed.data.subSiteUrls : []),
    ];
    if (typeof parsed.data?.url === 'string') {
      candidates.push(parsed.data.url);
    }
    const seen = new Set<string>([currentUrl]);
    for (const item of candidates) {
      if (typeof item === 'string' && item.trim()) {
        const normalized = normalizeCallbackUrl(item);
        if (!seen.has(normalized) && isAllowedDouyuUrl(normalized)) {
          seen.add(normalized);
          urls.push(normalized);
        }
      }
    }
  } catch {
    // ignore non-JSON body
  }

  return urls.slice(0, 6);
}

export async function verifyCookieAndGetUser(
  rawCookie: string,
): Promise<{ cookie: string; user: AuthUser }> {
  const jar = parseCookieString(rawCookie);
  if (jar.size === 0) {
    throw new Error('Cookie 不能为空');
  }
  if (!jar.get('dy_did')) {
    jar.set('dy_did', jar.get('acf_did')?.trim() || crypto.randomBytes(16).toString('hex'));
  }

  const cookieHeader = serializeCookieMap(jar);
  const headers = {
    'User-Agent': DOUYU_UA,
    Accept: 'application/json, text/javascript, */*; q=0.01',
    Referer: 'https://www.douyu.com/',
    'X-Requested-With': 'XMLHttpRequest',
    Cookie: cookieHeader,
  };

  // Primary user info check
  try {
    const res = await fetch('https://www.douyu.com/member/cp/getUserInfo', {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) {
      const json = (await res.json().catch(() => null)) as {
        error?: number;
        code?: number;
        data?: Record<string, unknown>;
        uid?: unknown;
        nickname?: unknown;
        username?: unknown;
        avatar?: unknown;
      } | null;

      if (json && (json.error === 0 || json.code === 0)) {
        const d = (json.data ?? json) as Record<string, unknown>;
        const uid = String(d.uid ?? d.id ?? jar.get('acf_uid') ?? '').trim();
        const nickname = String(
          d.nickname ?? d.username ?? safeDecode(jar.get('acf_nickname') || jar.get('acf_username')),
        ).trim();
        const avatarRaw =
          typeof d.avatar === 'string'
            ? d.avatar
            : safeDecode(jar.get('acf_avatar'));
        if (uid || nickname) {
          return {
            cookie: cookieHeader,
            user: {
              uid: uid || 'unknown',
              nickname: nickname || `斗鱼用户_${uid}`,
              avatar: normalizeAvatar(avatarRaw),
            },
          };
        }
      }
    }
  } catch {
    // Fallback to follow list check below
  }

  // Fallback check via authenticated follow list API
  const followRes = await fetch(
    'https://www.douyu.com/wgapi/livenc/liveweb/follow/list?sort=0&cid1=0',
    {
      headers,
      signal: AbortSignal.timeout(10000),
    },
  );
  if (followRes.ok) {
    const followJson = (await followRes.json().catch(() => null)) as {
      error?: number;
      code?: number;
    } | null;
    if (followJson && (followJson.error === 0 || followJson.code === 0)) {
      const uid = String(jar.get('acf_uid') ?? '').trim();
      const nick = safeDecode(jar.get('acf_nickname') || jar.get('acf_username')).trim();
      const avatar = normalizeAvatar(safeDecode(jar.get('acf_avatar')));
      return {
        cookie: cookieHeader,
        user: {
          uid: uid || 'unknown',
          nickname: nick || (uid ? `斗鱼用户_${uid}` : '斗鱼用户'),
          avatar,
        },
      };
    }
  }

  throw new Error('Cookie 无效或已过期，请重新扫码或重新获取');
}

export async function loginWithCookie(rawCookie: string): Promise<AuthStatus> {
  const verified = await verifyCookieAndGetUser(rawCookie);
  const stored = await saveStoredAuth({
    cookie: verified.cookie,
    user: verified.user,
    updatedAt: Date.now(),
  });
  return {
    loggedIn: true,
    user: stored.user,
    updatedAt: stored.updatedAt,
  };
}

export async function createLoginQr(): Promise<QrCreateResponse> {
  const did = crypto.randomBytes(16).toString('hex');
  const res = await fetch('https://passport.douyu.com/scan/generateCode', {
    method: 'POST',
    headers: {
      'User-Agent': DOUYU_UA,
      Referer: 'https://passport.douyu.com/member/login',
      Origin: 'https://passport.douyu.com',
      Cookie: `dy_did=${did}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'client_id=1',
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    throw new Error(`生成二维码失败 (HTTP ${res.status})`);
  }

  const json = (await res.json()) as {
    error: number;
    msg?: string;
    data?: { code?: string; url?: string; expire?: number };
  };

  if (json.error !== 0 || !json.data?.code || !json.data?.url) {
    throw new Error(json.msg || '生成登录二维码失败');
  }

  saveQrSessionDid(json.data.code, did);

  return {
    code: json.data.code,
    url: json.data.url,
    expire: Number(json.data.expire ?? 300),
  };
}

export async function pollLoginQr(code: string): Promise<QrPollResponse> {
  const trimmed = code.trim();
  if (!trimmed) {
    return { status: 'error', message: '缺少扫码凭据 code' };
  }

  const sessionDid = getQrSessionDid(trimmed);
  const checkUrl = `https://passport.douyu.com/japi/scan/auth?time=${Date.now()}&code=${encodeURIComponent(
    trimmed,
  )}`;
  const checkHeaders: Record<string, string> = {
    'User-Agent': DOUYU_UA,
    Referer: 'https://passport.douyu.com/member/login',
  };
  if (sessionDid) {
    checkHeaders.Cookie = `dy_did=${sessionDid}`;
  }

  const res = await fetch(checkUrl, {
    headers: checkHeaders,
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    return { status: 'error', message: `扫码状态查询失败 (HTTP ${res.status})` };
  }

  const json = (await res.json()) as {
    error: number;
    msg?: string;
    data?: { url?: string; logoutUrls?: string[] } | string;
  };

  if (json.error === -2) {
    return { status: 'waiting' };
  }
  if (json.error === 1) {
    return { status: 'scanned' };
  }
  if (json.error === -1) {
    return { status: 'expired', message: '二维码已过期，请刷新重试' };
  }
  if (json.error !== 0) {
    return { status: 'error', message: json.msg || `扫码异常 (code ${json.error})` };
  }

  const rawCallbackUrl =
    typeof json.data === 'string'
      ? json.data
      : typeof json.data === 'object' && json.data !== null
        ? String(json.data.url ?? '')
        : '';
  if (!rawCallbackUrl.trim()) {
    return { status: 'error', message: '未获取到登录回调地址' };
  }

  const callbackUrl = ensureJsonpCallbackParam(normalizeCallbackUrl(rawCallbackUrl));
  const jar = new Map<string, string>();
  if (sessionDid) {
    jar.set('dy_did', sessionDid);
  }
  mergeSetCookies(
    jar,
    typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [],
  );

  const callbackBody = await fetchWithCookieJar(callbackUrl, jar);
  for (const subUrl of extractFollowupUrls(callbackBody, callbackUrl)) {
    await fetchWithCookieJar(subUrl, jar);
  }

  if (!jar.get('dy_did')) {
    jar.set('dy_did', jar.get('acf_did')?.trim() || crypto.randomBytes(16).toString('hex'));
  }

  try {
    const verified = await verifyCookieAndGetUser(serializeCookieMap(jar));
    qrSessionDid.delete(trimmed);
    await saveStoredAuth({
      cookie: verified.cookie,
      user: verified.user,
      updatedAt: Date.now(),
    });
    return { status: 'confirmed', user: verified.user };
  } catch {
    return {
      status: 'error',
      message: `扫码已确认但未获取到有效登录态（收到 ${jar.size} 个 Cookie 字段），请重试或改用 Cookie 导入`,
    };
  }
}

export async function fetchDouyuFollows(cookie: string): Promise<Array<Omit<SavedRoom, 'addedAt'>>> {
  const res = await fetch('https://www.douyu.com/wgapi/livenc/liveweb/follow/list?sort=0&cid1=0', {
    headers: {
      'User-Agent': DOUYU_UA,
      Referer: 'https://www.douyu.com/directory/myFollow',
      Cookie: cookie,
    },
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    throw new Error(`拉取斗鱼关注失败 (HTTP ${res.status})`);
  }

  const json = (await res.json()) as {
    code?: number;
    error?: number;
    msg?: string;
    data?: { list?: Array<Record<string, unknown>> };
  };

  if ((json.error !== undefined && json.error !== 0) || (json.code !== undefined && json.code !== 0)) {
    throw new Error(json.msg || '登录状态已失效，请重新登录');
  }

  const list = Array.isArray(json.data?.list) ? json.data.list : [];
  return list
    .map((item) => ({
      rid: String(item.room_id ?? item.rid ?? '').trim(),
      title: String(item.room_name ?? item.rn ?? '').trim(),
      nickname: String(item.nickname ?? item.nn ?? '').trim(),
      avatar: normalizeAvatar(item.avatar_small ?? item.avatar_mid ?? item.avatar),
      cover: String(item.room_src ?? item.rs16 ?? '').trim(),
      categoryName: String(item.game_name ?? item.c2name ?? '').trim(),
    }))
    .filter((item) => item.rid !== '');
}
