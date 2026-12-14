import { useCallback, useEffect, useState } from 'react';
import {
  addFavoriteRoom,
  addHistoryRoom,
  clearHistoryRooms,
  fetchStore,
  removeFavoriteRoom,
  updateBlockedKeywords,
  updateStoreSettings,
} from '../api/client';
import type { PlayerSettings, SavedRoom, StoreData } from '../types/douyu';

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

export function useStore() {
  const [store, setStore] = useState<StoreData>(DEFAULT_STORE);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    fetchStore()
      .then((data) => {
        if (active) {
          setStore(data);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const isFavorite = useCallback(
    (rid: string) => store.favorites.some((f) => f.rid === rid),
    [store.favorites],
  );

  const toggleFavorite = useCallback(
    async (room: Omit<SavedRoom, 'addedAt'>) => {
      const exists = store.favorites.some((f) => f.rid === room.rid);
      setStore((prev) => ({
        ...prev,
        favorites: exists
          ? prev.favorites.filter((f) => f.rid !== room.rid)
          : [{ ...room, addedAt: Date.now() }, ...prev.favorites],
      }));

      try {
        const next = exists ? await removeFavoriteRoom(room.rid) : await addFavoriteRoom(room);
        setStore(next);
      } catch {
        // Keep optimistic state on transient error
      }
    },
    [store.favorites],
  );

  const recordHistory = useCallback(async (room: Omit<SavedRoom, 'addedAt'>) => {
    try {
      const next = await addHistoryRoom(room);
      setStore(next);
    } catch {
      // ignore
    }
  }, []);

  const clearHistory = useCallback(async () => {
    setStore((prev) => ({ ...prev, history: [] }));
    try {
      const next = await clearHistoryRooms();
      setStore(next);
    } catch {
      // ignore
    }
  }, []);

  const patchSettings = useCallback(async (partial: Partial<PlayerSettings>) => {
    setStore((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...partial },
    }));
    try {
      const next = await updateStoreSettings(partial);
      setStore(next);
    } catch {
      // ignore
    }
  }, []);

  const saveBlockedKeywords = useCallback(async (keywords: string[]) => {
    setStore((prev) => ({ ...prev, blockedKeywords: keywords }));
    try {
      const next = await updateBlockedKeywords(keywords);
      setStore(next);
    } catch {
      // ignore
    }
  }, []);

  const replaceStore = useCallback((next: StoreData) => {
    setStore(next);
  }, []);

  return {
    store,
    loaded,
    isFavorite,
    toggleFavorite,
    recordHistory,
    clearHistory,
    patchSettings,
    saveBlockedKeywords,
    replaceStore,
  };
}
