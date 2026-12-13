export interface RoomSummary {
  rid: string;
  title: string;
  nickname: string;
  avatar: string;
  cover: string;
  hot: number | string;
  categoryName: string;
  cid2: number | string;
  isLive: boolean;
  labels?: string[];
}

export interface Category1 {
  cate1Id: number;
  cate1Name: string;
  shortName: string;
}

export interface Category2 {
  cate1Id: number;
  cate2Id: number;
  cate2Name: string;
  shortName: string;
  pic: string;
  icon: string;
  count: number;
}

export interface RoomDetail {
  rid: string;
  inputRid: string;
  title: string;
  nickname: string;
  avatar: string;
  cover: string;
  categoryName: string;
  hot: string;
  isLive: boolean;
  isLoop: boolean;
  notice: string;
  startTime: number;
}

export const DOUYU_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const DEFAULT_HEADERS = {
  'User-Agent': DOUYU_UA,
  Referer: 'https://www.douyu.com/',
};

export function normalizeAvatar(av: unknown): string {
  if (typeof av !== 'string' || !av.trim()) {
    return '';
  }
  const s = av.trim();
  if (s.startsWith('http://') || s.startsWith('https://')) {
    return s;
  }
  return `https://apic.douyucdn.cn/upload/${s.replace(/^\/+/, '')}_middle.jpg`;
}

function mapMixListRoom(item: Record<string, unknown>): RoomSummary {
  return {
    rid: String(item.rid ?? ''),
    title: String(item.rn ?? ''),
    nickname: String(item.nn ?? ''),
    avatar: normalizeAvatar(item.av),
    cover: String(item.rs16 ?? item.rs1 ?? ''),
    hot: typeof item.ol === 'number' ? item.ol : Number(item.ol ?? 0),
    categoryName: String(item.c2name_display ?? item.c2name ?? ''),
    cid2: Number(item.cid2_display ?? item.cid2 ?? 0),
    isLive: true,
    labels: Array.isArray(item.roomLabel)
      ? item.roomLabel.filter((l): l is string => typeof l === 'string')
      : [],
  };
}

async function fetchJson<T>(url: string, headers: Record<string, string> = DEFAULT_HEADERS): Promise<T> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
  if (!res.ok) {
    throw new Error(`Upstream HTTP ${res.status} for ${url}`);
  }
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Invalid JSON from ${url}`);
  }
}

export async function getHotRooms(page = 1): Promise<{ rooms: RoomSummary[]; pageCount: number }> {
  const safePage = Math.max(1, Math.floor(page));
  const json = await fetchJson<{
    code: number;
    data?: { rl?: Record<string, unknown>[]; pgcnt?: number };
  }>(`https://www.douyu.com/gapi/rkc/directory/mixList/0_0/${safePage}`);

  if (json.code !== 0 || !json.data) {
    throw new Error('Failed to fetch hot rooms');
  }
  const rl = Array.isArray(json.data.rl) ? json.data.rl : [];
  return {
    rooms: rl.map(mapMixListRoom),
    pageCount: Number(json.data.pgcnt ?? 1),
  };
}

let categoriesCache: {
  expiresAt: number;
  data: { cate1: Category1[]; cate2: Category2[] };
} | null = null;

export async function getCategories(): Promise<{ cate1: Category1[]; cate2: Category2[] }> {
  if (categoriesCache && categoriesCache.expiresAt > Date.now()) {
    return categoriesCache.data;
  }

  const json = await fetchJson<{
    code: number;
    data?: {
      cate1Info?: Array<Record<string, unknown>>;
      cate2Info?: Array<Record<string, unknown>>;
    };
  }>('https://m.douyu.com/api/cate/list', { 'User-Agent': DOUYU_UA });

  if (json.code !== 0 || !json.data) {
    throw new Error('Failed to fetch categories');
  }

  const cate1: Category1[] = (json.data.cate1Info ?? []).map((c) => ({
    cate1Id: Number(c.cate1Id ?? 0),
    cate1Name: String(c.cate1Name ?? ''),
    shortName: String(c.shortName ?? ''),
  }));

  const cate2: Category2[] = (json.data.cate2Info ?? [])
    .map((c) => ({
      cate1Id: Number(c.cate1Id ?? 0),
      cate2Id: Number(c.cate2Id ?? 0),
      cate2Name: String(c.cate2Name ?? ''),
      shortName: String(c.shortName ?? ''),
      pic: String(c.pic ?? ''),
      icon: String(c.icon ?? c.smallIcon ?? ''),
      count: Number(c.count ?? 0),
    }))
    .sort((a, b) => b.count - a.count);

  const data = { cate1, cate2 };
  categoriesCache = {
    data,
    expiresAt: Date.now() + 10 * 60 * 1000,
  };
  return data;
}

export async function getCategoryRooms(
  cid2: string,
  page = 1,
): Promise<{ rooms: RoomSummary[]; pageCount: number }> {
  const safeCid = cid2.replace(/[^\d]/g, '');
  if (!safeCid) {
    throw new Error('Invalid category id');
  }
  const safePage = Math.max(1, Math.floor(page));
  const json = await fetchJson<{
    code: number;
    data?: { rl?: Record<string, unknown>[]; pgcnt?: number };
  }>(`https://www.douyu.com/gapi/rkc/directory/mixList/2_${safeCid}/${safePage}`);

  if (json.code !== 0 || !json.data) {
    throw new Error('Failed to fetch category rooms');
  }
  const rl = Array.isArray(json.data.rl) ? json.data.rl : [];
  return {
    rooms: rl.map(mapMixListRoom),
    pageCount: Number(json.data.pgcnt ?? 1),
  };
}

export async function searchRooms(
  kw: string,
  page = 1,
  pageSize = 24,
): Promise<{ rooms: RoomSummary[] }> {
  const trimmed = kw.trim();
  if (!trimmed) {
    return { rooms: [] };
  }
  const safePage = Math.max(1, Math.floor(page));
  const url = `https://www.douyu.com/japi/search/api/searchShow?kw=${encodeURIComponent(
    trimmed,
  )}&page=${safePage}&pageSize=${pageSize}`;

  const json = await fetchJson<{
    error: number;
    data?: { relateShow?: Array<Record<string, unknown>> };
  }>(url, {
    'User-Agent': DOUYU_UA,
    Referer: 'https://www.douyu.com/search/',
  });

  if (json.error !== 0 || !json.data) {
    throw new Error('Search request failed');
  }

  const list = Array.isArray(json.data.relateShow) ? json.data.relateShow : [];
  const rooms: RoomSummary[] = list.map((item) => ({
    rid: String(item.rid ?? ''),
    title: String(item.roomName ?? ''),
    nickname: String(item.nickName ?? ''),
    avatar: normalizeAvatar(item.avatar),
    cover: String(item.roomSrc ?? ''),
    hot: String(item.hot ?? ''),
    categoryName: String(item.cateName ?? ''),
    cid2: Number(item.cid ?? 0),
    isLive: Number(item.isLive ?? 0) === 1,
    labels: Array.isArray(item.desList)
      ? item.desList.filter((d): d is string => typeof d === 'string').slice(0, 2)
      : [],
  }));

  return { rooms };
}

interface BetardPayload {
  room?: {
    room_id?: number | string;
    room_name?: string;
    nickname?: string;
    avatar?: { big?: string; middle?: string; small?: string };
    room_pic?: string;
    show_status?: number;
    videoLoop?: number;
    show_details?: string;
    show_time?: number;
    room_biz_all?: { hot?: string };
  };
  game?: {
    tag_name?: string;
  };
}

async function tryFetchBetard(rid: string): Promise<BetardPayload | null> {
  const res = await fetch(`https://www.douyu.com/betard/${encodeURIComponent(rid)}`, {
    headers: {
      'User-Agent': DOUYU_UA,
      Referer: `https://www.douyu.com/${encodeURIComponent(rid)}`,
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return null;
  const text = await res.text();
  if (!text.trim().startsWith('{')) return null;
  try {
    const parsed = JSON.parse(text) as BetardPayload;
    return parsed.room?.room_id ? parsed : null;
  } catch {
    return null;
  }
}

export async function resolveRoomId(inputRid: string): Promise<string> {
  const cleaned = inputRid.trim();
  if (!/^[a-zA-Z0-9_-]+$/.test(cleaned)) {
    throw new Error('Invalid room id');
  }

  const direct = await tryFetchBetard(cleaned);
  if (direct?.room?.room_id) {
    return String(direct.room.room_id);
  }

  // Vanity/short room ID (e.g. 6657 -> 6979222): resolve via mobile page
  const res = await fetch(`https://m.douyu.com/${encodeURIComponent(cleaned)}`, {
    headers: { 'User-Agent': DOUYU_UA },
    signal: AbortSignal.timeout(10000),
  });
  if (res.ok) {
    const html = await res.text();
    const match = html.match(/"rid":(\d+)/) || html.match(/rid=(\d+)/);
    if (match?.[1]) {
      return match[1];
    }
  }

  throw new Error(`Room not found: ${cleaned}`);
}

export async function getRoomDetail(inputRid: string): Promise<RoomDetail> {
  const cleaned = inputRid.trim();
  if (!/^[a-zA-Z0-9_-]+$/.test(cleaned)) {
    throw new Error('Invalid room id');
  }

  let betard = await tryFetchBetard(cleaned);
  let realRid = cleaned;

  if (!betard) {
    realRid = await resolveRoomId(cleaned);
    betard = await tryFetchBetard(realRid);
  } else if (betard.room?.room_id) {
    realRid = String(betard.room.room_id);
  }

  if (!betard?.room) {
    throw new Error(`Unable to load room details for ${cleaned}`);
  }

  const r = betard.room;
  return {
    rid: String(r.room_id ?? realRid),
    inputRid: cleaned,
    title: String(r.room_name ?? ''),
    nickname: String(r.nickname ?? ''),
    avatar: String(r.avatar?.middle || r.avatar?.big || r.avatar?.small || ''),
    cover: String(r.room_pic ?? ''),
    categoryName: String(betard.game?.tag_name ?? ''),
    hot: String(r.room_biz_all?.hot ?? ''),
    isLive: Number(r.show_status) === 1,
    isLoop: Number(r.videoLoop) === 1,
    notice: String(r.show_details ?? ''),
    startTime: Number(r.show_time ?? 0),
  };
}

export async function batchCheckLiveStatus(
  rids: string[],
  concurrency = 6,
): Promise<Map<string, RoomDetail>> {
  const results = new Map<string, RoomDetail>();
  const queue = [...new Set(rids.map((r) => r.trim()).filter(Boolean))];

  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length > 0) {
      const rid = queue.shift();
      if (!rid) break;
      try {
        const detail = await getRoomDetail(rid);
        results.set(rid, detail);
      } catch {
        // Ignore single-room lookup failures so other favorites still resolve
      }
    }
  });

  await Promise.all(workers);
  return results;
}
