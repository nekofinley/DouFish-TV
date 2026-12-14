import fs from 'node:fs/promises';
import path from 'node:path';

export interface SavedRoom {
  rid: string;
  title: string;
  nickname: string;
  avatar: string;
  cover: string;
  categoryName: string;
  addedAt: number;
}

export interface HistoryEntry extends SavedRoom {
  watchedAt: number;
}

export interface PlayerSettings {
  volume: number;
  muted: boolean;
  preferredRate: number;
  danmuEnabled: boolean;
  danmuOpacity: number;
  danmuFontSize: number;
  danmuSpeed: 'slow' | 'normal' | 'fast';
  danmuArea: number;
  showEnterMessages: boolean;
}

export interface StoreData {
  favorites: SavedRoom[];
  history: HistoryEntry[];
  blockedKeywords: string[];
  settings: PlayerSettings;
}

const DEFAULT_STORE: StoreData = {
  favorites: [],
  history: [],
  blockedKeywords: [],
  settings: {
    volume: 0.85,
    muted: false,
    preferredRate: 0,
    danmuEnabled: true,
    danmuOpacity: 0.9,
    danmuFontSize: 22,
    danmuSpeed: 'normal',
    danmuArea: 0.75,
    showEnterMessages: false,
  },
};

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

let writeQueue = Promise.resolve();

async function ensureStore(): Promise<StoreData> {
  try {
    const raw = await fs.readFile(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    return {
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      blockedKeywords: Array.isArray(parsed.blockedKeywords) ? parsed.blockedKeywords : [],
      settings: {
        ...DEFAULT_STORE.settings,
        ...(parsed.settings ?? {}),
      },
    };
  } catch {
    return structuredClone(DEFAULT_STORE);
  }
}

async function saveStore(data: StoreData): Promise<StoreData> {
  writeQueue = writeQueue.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${STORE_PATH}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
    await fs.rename(tmp, STORE_PATH);
  });
  await writeQueue;
  return data;
}

export async function getStore(): Promise<StoreData> {
  return ensureStore();
}

export async function updateSettings(partial: Partial<PlayerSettings>): Promise<StoreData> {
  const store = await ensureStore();
  store.settings = { ...store.settings, ...partial };
  return saveStore(store);
}

export async function addFavorite(room: Omit<SavedRoom, 'addedAt'>): Promise<StoreData> {
  const store = await ensureStore();
  const existingIdx = store.favorites.findIndex((f) => f.rid === room.rid);
  const entry: SavedRoom = {
    ...room,
    addedAt: existingIdx >= 0 ? store.favorites[existingIdx].addedAt : Date.now(),
  };
  if (existingIdx >= 0) {
    store.favorites[existingIdx] = entry;
  } else {
    store.favorites.unshift(entry);
  }
  return saveStore(store);
}

export async function removeFavorite(rid: string): Promise<StoreData> {
  const store = await ensureStore();
  store.favorites = store.favorites.filter((f) => f.rid !== rid);
  return saveStore(store);
}

export async function addHistory(room: Omit<SavedRoom, 'addedAt'>): Promise<StoreData> {
  const store = await ensureStore();
  const now = Date.now();
  store.history = store.history.filter((h) => h.rid !== room.rid);
  store.history.unshift({
    ...room,
    addedAt: now,
    watchedAt: now,
  });
  store.history = store.history.slice(0, 60);
  return saveStore(store);
}

export async function clearHistory(): Promise<StoreData> {
  const store = await ensureStore();
  store.history = [];
  return saveStore(store);
}

export async function setBlockedKeywords(keywords: string[]): Promise<StoreData> {
  const store = await ensureStore();
  const clean = [...new Set(keywords.map((k) => k.trim()).filter(Boolean))].slice(0, 100);
  store.blockedKeywords = clean;
  return saveStore(store);
}

export async function mergeFavorites(
  rooms: Array<Omit<SavedRoom, 'addedAt'>>,
): Promise<{ store: StoreData; added: number }> {
  const store = await ensureStore();
  const existing = new Set(store.favorites.map((f) => f.rid));
  const now = Date.now();
  let added = 0;

  for (const room of rooms) {
    if (!room.rid || existing.has(room.rid)) continue;
    existing.add(room.rid);
    store.favorites.push({
      ...room,
      addedAt: now,
    });
    added += 1;
  }

  if (added > 0) {
    await saveStore(store);
  }
  return { store, added };
}
