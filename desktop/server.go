package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"

	"github.com/gorilla/websocket"
)

type FavoriteLiveRoom struct {
	RID          string `json:"rid"`
	Title        string `json:"title"`
	Nickname     string `json:"nickname"`
	Avatar       string `json:"avatar"`
	Cover        string `json:"cover"`
	CategoryName string `json:"categoryName"`
	AddedAt      int64  `json:"addedAt"`
	Hot          string `json:"hot"`
	IsLive       bool   `json:"isLive"`
	IsLoop       bool   `json:"isLoop"`
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, err error) {
	writeJSON(w, status, map[string]string{"error": err.Error()})
}

var wsUpgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool { return true },
}

func NewServerHandler(store *LocalStore, authStore *AuthStore) http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /api/rooms/hot", func(w http.ResponseWriter, r *http.Request) {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		if page < 1 {
			page = 1
		}
		data, err := GetHotRooms(page)
		if err != nil {
			writeError(w, http.StatusBadGateway, err)
			return
		}
		writeJSON(w, http.StatusOK, data)
	})

	mux.HandleFunc("GET /api/categories", func(w http.ResponseWriter, r *http.Request) {
		data, err := GetCategories()
		if err != nil {
			writeError(w, http.StatusBadGateway, err)
			return
		}
		writeJSON(w, http.StatusOK, data)
	})

	mux.HandleFunc("GET /api/categories/{cid2}/rooms", func(w http.ResponseWriter, r *http.Request) {
		cid2 := r.PathValue("cid2")
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		if page < 1 {
			page = 1
		}
		data, err := GetCategoryRooms(cid2, page)
		if err != nil {
			writeError(w, http.StatusBadGateway, err)
			return
		}
		writeJSON(w, http.StatusOK, data)
	})

	mux.HandleFunc("GET /api/search", func(w http.ResponseWriter, r *http.Request) {
		kw := r.URL.Query().Get("kw")
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		if page < 1 {
			page = 1
		}
		rooms, err := SearchRooms(kw, page, 24)
		if err != nil {
			writeError(w, http.StatusBadGateway, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"rooms": rooms})
	})

	mux.HandleFunc("GET /api/room/{rid}", func(w http.ResponseWriter, r *http.Request) {
		detail, err := GetRoomDetail(r.PathValue("rid"))
		if err != nil {
			writeError(w, http.StatusNotFound, err)
			return
		}
		writeJSON(w, http.StatusOK, detail)
	})

	mux.HandleFunc("GET /api/room/{rid}/stream", func(w http.ResponseWriter, r *http.Request) {
		realRid, err := ResolveRoomID(r.PathValue("rid"))
		if err != nil {
			writeError(w, http.StatusBadGateway, err)
			return
		}
		cdn := r.URL.Query().Get("cdn")
		rate, _ := strconv.Atoi(r.URL.Query().Get("rate"))
		info, err := GetStreamInfo(realRid, cdn, rate, authStore.GetCookie())
		if err != nil {
			writeError(w, http.StatusBadGateway, err)
			return
		}
		writeJSON(w, http.StatusOK, info)
	})

	mux.HandleFunc("GET /api/stream/{file}", func(w http.ResponseWriter, r *http.Request) {
		file := r.PathValue("file")
		if !strings.HasSuffix(file, ".flv") {
			http.NotFound(w, r)
			return
		}
		token := strings.TrimSuffix(file, ".flv")
		entry, ok := GetStreamTargetByToken(token)
		if !ok {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "Stream token expired or invalid"})
			return
		}

		upReq, err := http.NewRequestWithContext(r.Context(), http.MethodGet, entry.URL, nil)
		if err != nil {
			writeError(w, http.StatusBadGateway, err)
			return
		}
		upReq.Header.Set("User-Agent", douyuUA)
		upReq.Header.Set("Referer", "https://www.douyu.com/")

		streamClient := &http.Client{
			Timeout:   0,
			Transport: douyuTransport,
		}
		upResp, err := streamClient.Do(upReq)
		if err != nil {
			if r.Context().Err() == nil {
				writeError(w, http.StatusBadGateway, err)
			}
			return
		}
		defer upResp.Body.Close()

		if upResp.StatusCode != http.StatusOK {
			writeJSON(w, http.StatusBadGateway, map[string]string{"error": "Upstream stream error"})
			return
		}

		ct := upResp.Header.Get("Content-Type")
		if ct == "" {
			ct = "video/x-flv"
		}
		w.Header().Set("Content-Type", ct)
		w.Header().Set("Cache-Control", "no-cache, no-store")
		w.Header().Set("X-Accel-Buffering", "no")
		w.WriteHeader(http.StatusOK)

		flusher, _ := w.(http.Flusher)
		buf := make([]byte, 32*1024)
		for {
			n, readErr := upResp.Body.Read(buf)
			if n > 0 {
				if _, writeErr := w.Write(buf[:n]); writeErr != nil {
					return
				}
				if flusher != nil {
					flusher.Flush()
				}
			}
			if readErr != nil {
				if readErr == io.EOF {
					return
				}
				return
			}
		}
	})

	// Store routes
	mux.HandleFunc("GET /api/store", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, store.Get())
	})

	mux.HandleFunc("PUT /api/store/settings", func(w http.ResponseWriter, r *http.Request) {
		var patch map[string]any
		_ = json.NewDecoder(r.Body).Decode(&patch)
		if patch == nil {
			patch = map[string]any{}
		}
		next, err := store.UpdateSettings(patch)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		writeJSON(w, http.StatusOK, next)
	})

	mux.HandleFunc("POST /api/store/favorites", func(w http.ResponseWriter, r *http.Request) {
		var room SavedRoom
		if err := json.NewDecoder(r.Body).Decode(&room); err != nil || room.RID == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Missing rid"})
			return
		}
		next, err := store.AddFavorite(room)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		writeJSON(w, http.StatusOK, next)
	})

	mux.HandleFunc("DELETE /api/store/favorites/{rid}", func(w http.ResponseWriter, r *http.Request) {
		next, err := store.RemoveFavorite(r.PathValue("rid"))
		if err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		writeJSON(w, http.StatusOK, next)
	})

	mux.HandleFunc("POST /api/store/history", func(w http.ResponseWriter, r *http.Request) {
		var room SavedRoom
		if err := json.NewDecoder(r.Body).Decode(&room); err != nil || room.RID == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Missing rid"})
			return
		}
		next, err := store.AddHistory(room)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		writeJSON(w, http.StatusOK, next)
	})

	mux.HandleFunc("DELETE /api/store/history", func(w http.ResponseWriter, r *http.Request) {
		next, err := store.ClearHistory()
		if err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		writeJSON(w, http.StatusOK, next)
	})

	mux.HandleFunc("PUT /api/store/blocked-keywords", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Keywords []string `json:"keywords"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		next, err := store.SetBlockedKeywords(body.Keywords)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		writeJSON(w, http.StatusOK, next)
	})

	// Auth routes
	mux.HandleFunc("GET /api/auth/status", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, authStore.GetStatus())
	})

	mux.HandleFunc("POST /api/auth/qr/create", func(w http.ResponseWriter, r *http.Request) {
		qr, err := CreateLoginQR()
		if err != nil {
			writeError(w, http.StatusBadGateway, err)
			return
		}
		writeJSON(w, http.StatusOK, qr)
	})

	mux.HandleFunc("GET /api/auth/qr/poll", func(w http.ResponseWriter, r *http.Request) {
		code := r.URL.Query().Get("code")
		writeJSON(w, http.StatusOK, PollLoginQR(code, authStore))
	})

	mux.HandleFunc("POST /api/auth/cookie", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Cookie string `json:"cookie"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		if strings.TrimSpace(body.Cookie) == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "请输入 Douyu Cookie"})
			return
		}
		status, err := LoginWithCookie(body.Cookie, authStore)
		if err != nil {
			writeError(w, http.StatusUnauthorized, err)
			return
		}
		writeJSON(w, http.StatusOK, status)
	})

	mux.HandleFunc("POST /api/auth/logout", func(w http.ResponseWriter, r *http.Request) {
		_ = authStore.Clear()
		writeJSON(w, http.StatusOK, AuthStatus{LoggedIn: false, User: nil})
	})

	mux.HandleFunc("POST /api/auth/sync-follows", func(w http.ResponseWriter, r *http.Request) {
		cookie := authStore.GetCookie()
		if strings.TrimSpace(cookie) == "" {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "请先登录斗鱼账号"})
			return
		}
		follows, err := FetchDouyuFollows(cookie)
		if err != nil {
			writeError(w, http.StatusBadGateway, err)
			return
		}
		nextStore, added, err := store.MergeFavorites(follows)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"synced": len(follows),
			"added":  added,
			"store":  nextStore,
		})
	})

	mux.HandleFunc("GET /api/favorites/live", func(w http.ResponseWriter, r *http.Request) {
		cur := store.Get()
		rids := make([]string, 0, len(cur.Favorites))
		for _, fav := range cur.Favorites {
			rids = append(rids, fav.RID)
		}
		liveMap := BatchCheckLiveStatus(rids, 6)

		enriched := make([]FavoriteLiveRoom, 0, len(cur.Favorites))
		for _, fav := range cur.Favorites {
			item := FavoriteLiveRoom{
				RID:          fav.RID,
				Title:        fav.Title,
				Nickname:     fav.Nickname,
				Avatar:       fav.Avatar,
				Cover:        fav.Cover,
				CategoryName: fav.CategoryName,
				AddedAt:      fav.AddedAt,
			}
			if detail, ok := liveMap[fav.RID]; ok {
				if detail.Title != "" {
					item.Title = detail.Title
				}
				if detail.Nickname != "" {
					item.Nickname = detail.Nickname
				}
				if detail.Avatar != "" {
					item.Avatar = detail.Avatar
				}
				if detail.Cover != "" {
					item.Cover = detail.Cover
				}
				if detail.CategoryName != "" {
					item.CategoryName = detail.CategoryName
				}
				item.Hot = detail.Hot
				item.IsLive = detail.IsLive
				item.IsLoop = detail.IsLoop
			}
			enriched = append(enriched, item)
		}

		sort.SliceStable(enriched, func(i, j int) bool {
			return enriched[i].IsLive && !enriched[j].IsLive
		})

		writeJSON(w, http.StatusOK, map[string]any{"favorites": enriched})
	})

	// Danmu WebSocket Bridge
	mux.HandleFunc("GET /ws/danmu/{rid}", func(w http.ResponseWriter, r *http.Request) {
		conn, err := wsUpgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()

		ctx, cancel := context.WithCancel(r.Context())
		defer cancel()

		var writeMu sync.Mutex
		sendJSON := func(payload any) error {
			writeMu.Lock()
			defer writeMu.Unlock()
			return conn.WriteJSON(payload)
		}

		// Detect browser disconnect
		go func() {
			defer cancel()
			for {
				if _, _, err := conn.ReadMessage(); err != nil {
					return
				}
			}
		}()

		realRid, err := ResolveRoomID(r.PathValue("rid"))
		if err != nil {
			_ = sendJSON(DanmuStatusEvent{
				Kind:    "status",
				Status:  "error",
				Message: err.Error(),
			})
			return
		}

		RunDanmuBridge(ctx, realRid, sendJSON)
	})

	mux.Handle("/", ServeSPA())
	return mux
}
