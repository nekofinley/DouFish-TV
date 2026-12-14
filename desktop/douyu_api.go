package main

import (
	"crypto/tls"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const douyuUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

func douyuTLSConfig() *tls.Config {
	var suites []uint16
	for _, cs := range tls.CipherSuites() {
		suites = append(suites, cs.ID)
	}
	suites = append(suites,
		tls.TLS_RSA_WITH_AES_256_GCM_SHA384,
		tls.TLS_RSA_WITH_AES_128_GCM_SHA256,
		tls.TLS_RSA_WITH_AES_128_CBC_SHA256,
		tls.TLS_RSA_WITH_AES_128_CBC_SHA,
		tls.TLS_RSA_WITH_AES_256_CBC_SHA,
	)
	return &tls.Config{
		CipherSuites: suites,
	}
}

var douyuTransport = &http.Transport{
	TLSClientConfig: douyuTLSConfig(),
}

var apiClient = &http.Client{
	Timeout:   12 * time.Second,
	Transport: douyuTransport,
}

var (
	roomIDPattern = regexp.MustCompile(`^[a-zA-Z0-9_-]+$`)
	mobileRidRe1  = regexp.MustCompile(`"rid":(\d+)`)
	mobileRidRe2  = regexp.MustCompile(`rid=(\d+)`)
)

type RoomSummary struct {
	RID          string   `json:"rid"`
	Title        string   `json:"title"`
	Nickname     string   `json:"nickname"`
	Avatar       string   `json:"avatar"`
	Cover        string   `json:"cover"`
	Hot          any      `json:"hot"`
	CategoryName string   `json:"categoryName"`
	CID2         any      `json:"cid2"`
	IsLive       bool     `json:"isLive"`
	Labels       []string `json:"labels,omitempty"`
}

type Category1 struct {
	Cate1ID   int    `json:"cate1Id"`
	Cate1Name string `json:"cate1Name"`
	ShortName string `json:"shortName"`
}

type Category2 struct {
	Cate1ID   int    `json:"cate1Id"`
	Cate2ID   int    `json:"cate2Id"`
	Cate2Name string `json:"cate2Name"`
	ShortName string `json:"shortName"`
	Pic       string `json:"pic"`
	Icon      string `json:"icon"`
	Count     int    `json:"count"`
}

type CategoriesResponse struct {
	Cate1 []Category1 `json:"cate1"`
	Cate2 []Category2 `json:"cate2"`
}

type RoomDetail struct {
	RID          string `json:"rid"`
	InputRID     string `json:"inputRid"`
	Title        string `json:"title"`
	Nickname     string `json:"nickname"`
	Avatar       string `json:"avatar"`
	Cover        string `json:"cover"`
	CategoryName string `json:"categoryName"`
	Hot          string `json:"hot"`
	IsLive       bool   `json:"isLive"`
	IsLoop       bool   `json:"isLoop"`
	Notice       string `json:"notice"`
	StartTime    int64  `json:"startTime"`
}

type RoomsListResponse struct {
	Rooms     []RoomSummary `json:"rooms"`
	PageCount int           `json:"pageCount"`
}

func normalizeAvatar(av string) string {
	s := strings.TrimSpace(av)
	if s == "" {
		return ""
	}
	if strings.HasPrefix(s, "http://") || strings.HasPrefix(s, "https://") {
		return s
	}
	return "https://apic.douyucdn.cn/upload/" + strings.TrimLeft(s, "/") + "_middle.jpg"
}

func httpGetBytes(targetURL string, referer string) ([]byte, int, error) {
	req, err := http.NewRequest(http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("User-Agent", douyuUA)
	if referer != "" {
		req.Header.Set("Referer", referer)
	}
	resp, err := apiClient.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, resp.StatusCode, err
	}
	return body, resp.StatusCode, nil
}

type mixListRaw struct {
	Code int `json:"code"`
	Data struct {
		Pgcnt int `json:"pgcnt"`
		RL    []struct {
			RID           json.RawMessage `json:"rid"`
			RN            string          `json:"rn"`
			NN            string          `json:"nn"`
			AV            string          `json:"av"`
			RS16          string          `json:"rs16"`
			RS1           string          `json:"rs1"`
			OL            int64           `json:"ol"`
			C2Name        string          `json:"c2name"`
			C2NameDisplay string          `json:"c2name_display"`
			CID2          int             `json:"cid2"`
			CID2Display   int             `json:"cid2_display"`
			RoomLabel     []string        `json:"roomLabel"`
		} `json:"rl"`
	} `json:"data"`
}

func rawToString(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		return s
	}
	return strings.Trim(string(raw), `"`)
}

func mapMixList(raw mixListRaw) RoomsListResponse {
	rooms := make([]RoomSummary, 0, len(raw.Data.RL))
	for _, item := range raw.Data.RL {
		cover := item.RS16
		if cover == "" {
			cover = item.RS1
		}
		catName := item.C2NameDisplay
		if catName == "" {
			catName = item.C2Name
		}
		cid2 := item.CID2Display
		if cid2 == 0 {
			cid2 = item.CID2
		}
		rooms = append(rooms, RoomSummary{
			RID:          rawToString(item.RID),
			Title:        item.RN,
			Nickname:     item.NN,
			Avatar:       normalizeAvatar(item.AV),
			Cover:        cover,
			Hot:          item.OL,
			CategoryName: catName,
			CID2:         cid2,
			IsLive:       true,
			Labels:       item.RoomLabel,
		})
	}
	pgcnt := raw.Data.Pgcnt
	if pgcnt < 1 {
		pgcnt = 1
	}
	return RoomsListResponse{
		Rooms:     rooms,
		PageCount: pgcnt,
	}
}

func GetHotRooms(page int) (RoomsListResponse, error) {
	if page < 1 {
		page = 1
	}
	u := fmt.Sprintf("https://www.douyu.com/gapi/rkc/directory/mixList/0_0/%d", page)
	body, status, err := httpGetBytes(u, "https://www.douyu.com/")
	if err != nil {
		return RoomsListResponse{}, err
	}
	if status != http.StatusOK {
		return RoomsListResponse{}, fmt.Errorf("upstream HTTP %d", status)
	}
	var parsed mixListRaw
	if err := json.Unmarshal(body, &parsed); err != nil {
		return RoomsListResponse{}, err
	}
	if parsed.Code != 0 {
		return RoomsListResponse{}, fmt.Errorf("failed to fetch hot rooms (code %d)", parsed.Code)
	}
	return mapMixList(parsed), nil
}

var (
	cateMu        sync.Mutex
	cateCache     *CategoriesResponse
	cateExpiresAt time.Time
)

func GetCategories() (CategoriesResponse, error) {
	cateMu.Lock()
	if cateCache != nil && time.Now().Before(cateExpiresAt) {
		res := *cateCache
		cateMu.Unlock()
		return res, nil
	}
	cateMu.Unlock()

	body, status, err := httpGetBytes("https://m.douyu.com/api/cate/list", "")
	if err != nil {
		return CategoriesResponse{}, err
	}
	if status != http.StatusOK {
		return CategoriesResponse{}, fmt.Errorf("upstream HTTP %d", status)
	}

	var raw struct {
		Code int `json:"code"`
		Data struct {
			Cate1Info []struct {
				Cate1ID   int    `json:"cate1Id"`
				Cate1Name string `json:"cate1Name"`
				ShortName string `json:"shortName"`
			} `json:"cate1Info"`
			Cate2Info []struct {
				Cate1ID   int    `json:"cate1Id"`
				Cate2ID   int    `json:"cate2Id"`
				Cate2Name string `json:"cate2Name"`
				ShortName string `json:"shortName"`
				Pic       string `json:"pic"`
				Icon      string `json:"icon"`
				SmallIcon string `json:"smallIcon"`
				Count     int    `json:"count"`
			} `json:"cate2Info"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &raw); err != nil {
		return CategoriesResponse{}, err
	}
	if raw.Code != 0 {
		return CategoriesResponse{}, fmt.Errorf("failed to fetch categories (code %d)", raw.Code)
	}

	c1 := make([]Category1, 0, len(raw.Data.Cate1Info))
	for _, item := range raw.Data.Cate1Info {
		c1 = append(c1, Category1{
			Cate1ID:   item.Cate1ID,
			Cate1Name: item.Cate1Name,
			ShortName: item.ShortName,
		})
	}

	c2 := make([]Category2, 0, len(raw.Data.Cate2Info))
	for _, item := range raw.Data.Cate2Info {
		icon := item.Icon
		if icon == "" {
			icon = item.SmallIcon
		}
		c2 = append(c2, Category2{
			Cate1ID:   item.Cate1ID,
			Cate2ID:   item.Cate2ID,
			Cate2Name: item.Cate2Name,
			ShortName: item.ShortName,
			Pic:       item.Pic,
			Icon:      icon,
			Count:     item.Count,
		})
	}
	sort.SliceStable(c2, func(i, j int) bool {
		return c2[i].Count > c2[j].Count
	})

	result := CategoriesResponse{Cate1: c1, Cate2: c2}
	cateMu.Lock()
	cateCache = &result
	cateExpiresAt = time.Now().Add(10 * time.Minute)
	cateMu.Unlock()

	return result, nil
}

func GetCategoryRooms(cid2 string, page int) (RoomsListResponse, error) {
	digits := strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, cid2)
	if digits == "" {
		return RoomsListResponse{}, fmt.Errorf("invalid category id")
	}
	if page < 1 {
		page = 1
	}
	u := fmt.Sprintf("https://www.douyu.com/gapi/rkc/directory/mixList/2_%s/%d", digits, page)
	body, status, err := httpGetBytes(u, "https://www.douyu.com/")
	if err != nil {
		return RoomsListResponse{}, err
	}
	if status != http.StatusOK {
		return RoomsListResponse{}, fmt.Errorf("upstream HTTP %d", status)
	}
	var parsed mixListRaw
	if err := json.Unmarshal(body, &parsed); err != nil {
		return RoomsListResponse{}, err
	}
	if parsed.Code != 0 {
		return RoomsListResponse{}, fmt.Errorf("failed to fetch category rooms")
	}
	return mapMixList(parsed), nil
}

func SearchRooms(kw string, page int, pageSize int) ([]RoomSummary, error) {
	trimmed := strings.TrimSpace(kw)
	if trimmed == "" {
		return []RoomSummary{}, nil
	}
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = 24
	}
	u := fmt.Sprintf(
		"https://www.douyu.com/japi/search/api/searchShow?kw=%s&page=%d&pageSize=%d",
		url.QueryEscape(trimmed),
		page,
		pageSize,
	)
	body, status, err := httpGetBytes(u, "https://www.douyu.com/search/")
	if err != nil {
		return nil, err
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("upstream HTTP %d", status)
	}

	var raw struct {
		Error int `json:"error"`
		Data  struct {
			RelateShow []struct {
				RID      json.RawMessage `json:"rid"`
				RoomName string          `json:"roomName"`
				NickName string          `json:"nickName"`
				Avatar   string          `json:"avatar"`
				RoomSrc  string          `json:"roomSrc"`
				Hot      string          `json:"hot"`
				CateName string          `json:"cateName"`
				CID      int             `json:"cid"`
				IsLive   int             `json:"isLive"`
				DesList  []string        `json:"desList"`
			} `json:"relateShow"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &raw); err != nil {
		return nil, err
	}
	if raw.Error != 0 {
		return nil, fmt.Errorf("search failed (error %d)", raw.Error)
	}

	rooms := make([]RoomSummary, 0, len(raw.Data.RelateShow))
	for _, item := range raw.Data.RelateShow {
		labels := item.DesList
		if len(labels) > 2 {
			labels = labels[:2]
		}
		rooms = append(rooms, RoomSummary{
			RID:          rawToString(item.RID),
			Title:        item.RoomName,
			Nickname:     item.NickName,
			Avatar:       normalizeAvatar(item.Avatar),
			Cover:        item.RoomSrc,
			Hot:          item.Hot,
			CategoryName: item.CateName,
			CID2:         item.CID,
			IsLive:       item.IsLive == 1,
			Labels:       labels,
		})
	}
	return rooms, nil
}

type betardPayload struct {
	Room *struct {
		RoomID   json.RawMessage `json:"room_id"`
		RoomName string          `json:"room_name"`
		Nickname string          `json:"nickname"`
		Avatar   struct {
			Big    string `json:"big"`
			Middle string `json:"middle"`
			Small  string `json:"small"`
		} `json:"avatar"`
		RoomPic     string `json:"room_pic"`
		ShowStatus  int    `json:"show_status"`
		VideoLoop   int    `json:"videoLoop"`
		ShowDetails string `json:"show_details"`
		ShowTime    int64  `json:"show_time"`
		RoomBizAll  struct {
			Hot string `json:"hot"`
		} `json:"room_biz_all"`
	} `json:"room"`
	Game *struct {
		TagName string `json:"tag_name"`
	} `json:"game"`
}

func tryFetchBetard(rid string) (*betardPayload, string) {
	u := "https://www.douyu.com/betard/" + url.PathEscape(rid)
	ref := "https://www.douyu.com/" + url.PathEscape(rid)
	body, status, err := httpGetBytes(u, ref)
	if err != nil || status != http.StatusOK {
		return nil, ""
	}
	trimmed := strings.TrimSpace(string(body))
	if !strings.HasPrefix(trimmed, "{") {
		return nil, ""
	}
	var payload betardPayload
	if err := json.Unmarshal(body, &payload); err != nil || payload.Room == nil {
		return nil, ""
	}
	realID := rawToString(payload.Room.RoomID)
	if realID == "" {
		return nil, ""
	}
	return &payload, realID
}

func ResolveRoomID(inputRid string) (string, error) {
	cleaned := strings.TrimSpace(inputRid)
	if !roomIDPattern.MatchString(cleaned) {
		return "", fmt.Errorf("invalid room id")
	}
	if _, realID := tryFetchBetard(cleaned); realID != "" {
		return realID, nil
	}

	u := "https://m.douyu.com/" + url.PathEscape(cleaned)
	body, status, err := httpGetBytes(u, "")
	if err == nil && status == http.StatusOK {
		html := string(body)
		if m := mobileRidRe1.FindStringSubmatch(html); len(m) > 1 {
			return m[1], nil
		}
		if m := mobileRidRe2.FindStringSubmatch(html); len(m) > 1 {
			return m[1], nil
		}
	}
	return "", fmt.Errorf("room not found: %s", cleaned)
}

func GetRoomDetail(inputRid string) (RoomDetail, error) {
	cleaned := strings.TrimSpace(inputRid)
	if !roomIDPattern.MatchString(cleaned) {
		return RoomDetail{}, fmt.Errorf("invalid room id")
	}

	betard, realID := tryFetchBetard(cleaned)
	if betard == nil {
		resolved, err := ResolveRoomID(cleaned)
		if err != nil {
			return RoomDetail{}, err
		}
		realID = resolved
		betard, _ = tryFetchBetard(realID)
	}
	if betard == nil || betard.Room == nil {
		return RoomDetail{}, fmt.Errorf("unable to load room details for %s", cleaned)
	}

	r := betard.Room
	avatar := r.Avatar.Middle
	if avatar == "" {
		avatar = r.Avatar.Big
	}
	if avatar == "" {
		avatar = r.Avatar.Small
	}
	catName := ""
	if betard.Game != nil {
		catName = betard.Game.TagName
	}
	ridStr := rawToString(r.RoomID)
	if ridStr == "" {
		ridStr = realID
	}
	if _, err := strconv.Atoi(ridStr); err != nil && realID != "" {
		ridStr = realID
	}

	return RoomDetail{
		RID:          ridStr,
		InputRID:     cleaned,
		Title:        r.RoomName,
		Nickname:     r.Nickname,
		Avatar:       avatar,
		Cover:        r.RoomPic,
		CategoryName: catName,
		Hot:          r.RoomBizAll.Hot,
		IsLive:       r.ShowStatus == 1,
		IsLoop:       r.VideoLoop == 1,
		Notice:       r.ShowDetails,
		StartTime:    r.ShowTime,
	}, nil
}

func BatchCheckLiveStatus(rids []string, concurrency int) map[string]RoomDetail {
	if concurrency < 1 {
		concurrency = 6
	}
	seen := make(map[string]struct{}, len(rids))
	jobs := make(chan string, len(rids))
	for _, r := range rids {
		trimmed := strings.TrimSpace(r)
		if trimmed == "" {
			continue
		}
		if _, ok := seen[trimmed]; ok {
			continue
		}
		seen[trimmed] = struct{}{}
		jobs <- trimmed
	}
	close(jobs)

	results := make(map[string]RoomDetail, len(seen))
	var mu sync.Mutex
	var wg sync.WaitGroup

	workerCount := concurrency
	if len(seen) < workerCount {
		workerCount = len(seen)
	}
	for i := 0; i < workerCount; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for rid := range jobs {
				detail, err := GetRoomDetail(rid)
				if err != nil {
					continue
				}
				mu.Lock()
				results[rid] = detail
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	return results
}
