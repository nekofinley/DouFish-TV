package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type SavedRoom struct {
	RID          string `json:"rid"`
	Title        string `json:"title"`
	Nickname     string `json:"nickname"`
	Avatar       string `json:"avatar"`
	Cover        string `json:"cover"`
	CategoryName string `json:"categoryName"`
	AddedAt      int64  `json:"addedAt"`
}

type HistoryEntry struct {
	RID          string `json:"rid"`
	Title        string `json:"title"`
	Nickname     string `json:"nickname"`
	Avatar       string `json:"avatar"`
	Cover        string `json:"cover"`
	CategoryName string `json:"categoryName"`
	AddedAt      int64  `json:"addedAt"`
	WatchedAt    int64  `json:"watchedAt"`
}

type PlayerSettings struct {
	Volume            float64 `json:"volume"`
	Muted             bool    `json:"muted"`
	PreferredRate     int     `json:"preferredRate"`
	DanmuEnabled      bool    `json:"danmuEnabled"`
	DanmuOpacity      float64 `json:"danmuOpacity"`
	DanmuFontSize     int     `json:"danmuFontSize"`
	DanmuSpeed        string  `json:"danmuSpeed"`
	DanmuArea         float64 `json:"danmuArea"`
	ShowEnterMessages bool    `json:"showEnterMessages"`
}

type StoreData struct {
	Favorites       []SavedRoom    `json:"favorites"`
	History         []HistoryEntry `json:"history"`
	BlockedKeywords []string       `json:"blockedKeywords"`
	Settings        PlayerSettings `json:"settings"`
}

type LocalStore struct {
	mu   sync.Mutex
	path string
}

func defaultSettings() PlayerSettings {
	return PlayerSettings{
		Volume:            0.85,
		Muted:             false,
		PreferredRate:     0,
		DanmuEnabled:      true,
		DanmuOpacity:      0.9,
		DanmuFontSize:     22,
		DanmuSpeed:        "normal",
		DanmuArea:         0.75,
		ShowEnterMessages: false,
	}
}

func defaultStore() StoreData {
	return StoreData{
		Favorites:       []SavedRoom{},
		History:         []HistoryEntry{},
		BlockedKeywords: []string{},
		Settings:        defaultSettings(),
	}
}

func NewLocalStore() *LocalStore {
	baseDir, err := os.UserConfigDir()
	if err != nil || baseDir == "" {
		baseDir = "."
	}
	storePath := filepath.Join(baseDir, "DouFish", "store.json")
	return &LocalStore{path: storePath}
}

func (s *LocalStore) readLocked() StoreData {
	data, err := os.ReadFile(s.path)
	if err != nil {
		return defaultStore()
	}
	out := defaultStore()
	if err := json.Unmarshal(data, &out); err != nil {
		return defaultStore()
	}
	if out.Favorites == nil {
		out.Favorites = []SavedRoom{}
	}
	if out.History == nil {
		out.History = []HistoryEntry{}
	}
	if out.BlockedKeywords == nil {
		out.BlockedKeywords = []string{}
	}
	if out.Settings.DanmuSpeed == "" {
		out.Settings.DanmuSpeed = "normal"
	}
	if out.Settings.DanmuFontSize == 0 {
		out.Settings.DanmuFontSize = 22
	}
	if out.Settings.DanmuArea == 0 {
		out.Settings.DanmuArea = 0.75
	}
	if out.Settings.DanmuOpacity == 0 {
		out.Settings.DanmuOpacity = 0.9
	}
	return out
}

func (s *LocalStore) writeLocked(data StoreData) error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(data, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

func (s *LocalStore) Get() StoreData {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.readLocked()
}

func (s *LocalStore) UpdateSettings(patch map[string]any) (StoreData, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	store := s.readLocked()

	curBytes, _ := json.Marshal(store.Settings)
	var curMap map[string]any
	_ = json.Unmarshal(curBytes, &curMap)
	for k, v := range patch {
		curMap[k] = v
	}
	mergedBytes, _ := json.Marshal(curMap)
	_ = json.Unmarshal(mergedBytes, &store.Settings)

	err := s.writeLocked(store)
	return store, err
}

func (s *LocalStore) AddFavorite(room SavedRoom) (StoreData, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	store := s.readLocked()
	now := time.Now().UnixMilli()

	foundIdx := -1
	for i, f := range store.Favorites {
		if f.RID == room.RID {
			foundIdx = i
			break
		}
	}
	if foundIdx >= 0 {
		room.AddedAt = store.Favorites[foundIdx].AddedAt
		store.Favorites[foundIdx] = room
	} else {
		room.AddedAt = now
		store.Favorites = append([]SavedRoom{room}, store.Favorites...)
	}
	err := s.writeLocked(store)
	return store, err
}

func (s *LocalStore) RemoveFavorite(rid string) (StoreData, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	store := s.readLocked()
	filtered := make([]SavedRoom, 0, len(store.Favorites))
	for _, f := range store.Favorites {
		if f.RID != rid {
			filtered = append(filtered, f)
		}
	}
	store.Favorites = filtered
	err := s.writeLocked(store)
	return store, err
}

func (s *LocalStore) AddHistory(room SavedRoom) (StoreData, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	store := s.readLocked()
	now := time.Now().UnixMilli()

	filtered := make([]HistoryEntry, 0, len(store.History)+1)
	filtered = append(filtered, HistoryEntry{
		RID:          room.RID,
		Title:        room.Title,
		Nickname:     room.Nickname,
		Avatar:       room.Avatar,
		Cover:        room.Cover,
		CategoryName: room.CategoryName,
		AddedAt:      now,
		WatchedAt:    now,
	})
	for _, h := range store.History {
		if h.RID != room.RID {
			filtered = append(filtered, h)
		}
		if len(filtered) >= 60 {
			break
		}
	}
	store.History = filtered
	err := s.writeLocked(store)
	return store, err
}

func (s *LocalStore) ClearHistory() (StoreData, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	store := s.readLocked()
	store.History = []HistoryEntry{}
	err := s.writeLocked(store)
	return store, err
}

func (s *LocalStore) SetBlockedKeywords(keywords []string) (StoreData, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	store := s.readLocked()
	seen := make(map[string]struct{}, len(keywords))
	clean := make([]string, 0, len(keywords))
	for _, kw := range keywords {
		t := strings.TrimSpace(kw)
		if t == "" {
			continue
		}
		if _, ok := seen[t]; ok {
			continue
		}
		seen[t] = struct{}{}
		clean = append(clean, t)
		if len(clean) >= 100 {
			break
		}
	}
	store.BlockedKeywords = clean
	err := s.writeLocked(store)
	return store, err
}

func (s *LocalStore) MergeFavorites(rooms []SavedRoom) (StoreData, int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	store := s.readLocked()

	existing := make(map[string]struct{}, len(store.Favorites))
	for _, f := range store.Favorites {
		existing[f.RID] = struct{}{}
	}

	now := time.Now().UnixMilli()
	added := 0
	for _, room := range rooms {
		if room.RID == "" {
			continue
		}
		if _, ok := existing[room.RID]; ok {
			continue
		}
		existing[room.RID] = struct{}{}
		room.AddedAt = now
		store.Favorites = append(store.Favorites, room)
		added++
	}

	if added == 0 {
		return store, 0, nil
	}
	err := s.writeLocked(store)
	return store, added, err
}
