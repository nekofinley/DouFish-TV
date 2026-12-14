import type {
  AuthStatus,
  Category1,
  Category2,
  FavoriteLiveRoom,
  PlayerSettings,
  QrCreateResponse,
  QrPollResponse,
  RoomDetail,
  RoomSummary,
  SavedRoom,
  StoreData,
  StreamInfo,
  SyncFollowsResponse,
} from '../types/douyu';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (HTTP ${res.status})`);
  }
  return data;
}

export function fetchHotRooms(page = 1) {
  return requestJson<{ rooms: RoomSummary[]; pageCount: number }>(
    `/api/rooms/hot?page=${page}`,
  );
}

export function fetchCategories() {
  return requestJson<{ cate1: Category1[]; cate2: Category2[] }>('/api/categories');
}

export function fetchCategoryRooms(cid2: string | number, page = 1) {
  return requestJson<{ rooms: RoomSummary[]; pageCount: number }>(
    `/api/categories/${encodeURIComponent(String(cid2))}/rooms?page=${page}`,
  );
}

export function searchRooms(kw: string, page = 1) {
  return requestJson<{ rooms: RoomSummary[] }>(
    `/api/search?kw=${encodeURIComponent(kw)}&page=${page}`,
  );
}

export function fetchRoomDetail(rid: string) {
  return requestJson<RoomDetail>(`/api/room/${encodeURIComponent(rid)}`);
}

export function fetchRoomStream(rid: string, opts?: { cdn?: string; rate?: number }) {
  const params = new URLSearchParams();
  if (opts?.cdn) params.set('cdn', opts.cdn);
  if (opts?.rate !== undefined) params.set('rate', String(opts.rate));
  const qs = params.toString();
  return requestJson<StreamInfo>(
    `/api/room/${encodeURIComponent(rid)}/stream${qs ? `?${qs}` : ''}`,
  );
}

export function fetchStore() {
  return requestJson<StoreData>('/api/store');
}

export function updateStoreSettings(settings: Partial<PlayerSettings>) {
  return requestJson<StoreData>('/api/store/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
}

export function addFavoriteRoom(room: Omit<SavedRoom, 'addedAt'>) {
  return requestJson<StoreData>('/api/store/favorites', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(room),
  });
}

export function removeFavoriteRoom(rid: string) {
  return requestJson<StoreData>(`/api/store/favorites/${encodeURIComponent(rid)}`, {
    method: 'DELETE',
  });
}

export function fetchFavoritesLiveStatus() {
  return requestJson<{ favorites: FavoriteLiveRoom[] }>('/api/favorites/live');
}

export function addHistoryRoom(room: Omit<SavedRoom, 'addedAt'>) {
  return requestJson<StoreData>('/api/store/history', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(room),
  });
}

export function clearHistoryRooms() {
  return requestJson<StoreData>('/api/store/history', {
    method: 'DELETE',
  });
}

export function updateBlockedKeywords(keywords: string[]) {
  return requestJson<StoreData>('/api/store/blocked-keywords', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keywords }),
  });
}

export function fetchAuthStatus() {
  return requestJson<AuthStatus>('/api/auth/status');
}

export function createAuthQr() {
  return requestJson<QrCreateResponse>('/api/auth/qr/create', {
    method: 'POST',
  });
}

export function pollAuthQr(code: string) {
  return requestJson<QrPollResponse>(`/api/auth/qr/poll?code=${encodeURIComponent(code)}`);
}

export function loginWithCookie(cookie: string) {
  return requestJson<AuthStatus>('/api/auth/cookie', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cookie }),
  });
}

export function logoutAuth() {
  return requestJson<AuthStatus>('/api/auth/logout', {
    method: 'POST',
  });
}

export function syncDouyuFollows() {
  return requestJson<SyncFollowsResponse>('/api/auth/sync-follows', {
    method: 'POST',
  });
}

export function formatHot(hot: number | string | undefined): string {
  if (hot === undefined || hot === null || hot === '') return '—';
  if (typeof hot === 'string') {
    if (hot.includes('万') || hot.includes('亿')) return hot;
    const num = Number(hot);
    if (!Number.isFinite(num)) return hot;
    return num >= 10000 ? `${(num / 10000).toFixed(1)}万` : String(num);
  }
  return hot >= 10000 ? `${(hot / 10000).toFixed(1)}万` : String(hot);
}

export function formatRelativeTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return '刚刚';
  if (mins < 60) return `${mins} 分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  return `${days} 天前`;
}
