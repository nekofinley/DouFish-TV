package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

const defaultDouyuDID = "10000000000000000000000000001501"

type AuthUser struct {
	UID      string `json:"uid"`
	Nickname string `json:"nickname"`
	Avatar   string `json:"avatar"`
}

type StoredAuth struct {
	Cookie    string   `json:"cookie"`
	User      AuthUser `json:"user"`
	UpdatedAt int64    `json:"updatedAt"`
}

type AuthStatus struct {
	LoggedIn  bool      `json:"loggedIn"`
	User      *AuthUser `json:"user"`
	UpdatedAt int64     `json:"updatedAt,omitempty"`
}

type QrCreateResponse struct {
	Code   string `json:"code"`
	URL    string `json:"url"`
	Expire int    `json:"expire"`
}

type QrPollResponse struct {
	Status  string    `json:"status"`
	Message string    `json:"message,omitempty"`
	User    *AuthUser `json:"user,omitempty"`
}

type AuthStore struct {
	mu   sync.Mutex
	path string
}

func NewAuthStore() *AuthStore {
	baseDir, err := os.UserConfigDir()
	if err != nil || baseDir == "" {
		baseDir = "."
	}
	return &AuthStore{
		path: filepath.Join(baseDir, "DouFish", "auth.json"),
	}
}

func (s *AuthStore) readLocked() *StoredAuth {
	raw, err := os.ReadFile(s.path)
	if err != nil {
		return nil
	}
	var parsed StoredAuth
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil
	}
	if strings.TrimSpace(parsed.Cookie) == "" || strings.TrimSpace(parsed.User.UID) == "" {
		return nil
	}
	return &parsed
}

func (s *AuthStore) Get() *StoredAuth {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.readLocked()
}

func (s *AuthStore) GetCookie() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	stored := s.readLocked()
	if stored == nil {
		return ""
	}
	return stored.Cookie
}

func (s *AuthStore) GetStatus() AuthStatus {
	s.mu.Lock()
	defer s.mu.Unlock()
	stored := s.readLocked()
	if stored == nil {
		return AuthStatus{LoggedIn: false, User: nil}
	}
	user := stored.User
	return AuthStatus{
		LoggedIn:  true,
		User:      &user,
		UpdatedAt: stored.UpdatedAt,
	}
}

func (s *AuthStore) Save(auth StoredAuth) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(auth, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

func (s *AuthStore) Clear() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := os.Remove(s.path); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

func parseCookieString(raw string) map[string]string {
	cleaned := strings.TrimSpace(raw)
	if len(cleaned) >= 7 && strings.EqualFold(cleaned[:7], "cookie:") {
		cleaned = strings.TrimSpace(cleaned[7:])
	}
	cleaned = strings.ReplaceAll(cleaned, "\r", ";")
	cleaned = strings.ReplaceAll(cleaned, "\n", ";")

	jar := make(map[string]string)
	for _, seg := range strings.Split(cleaned, ";") {
		part := strings.TrimSpace(seg)
		if part == "" {
			continue
		}
		idx := strings.IndexByte(part, '=')
		if idx <= 0 {
			continue
		}
		key := strings.TrimSpace(part[:idx])
		val := strings.TrimSpace(part[idx+1:])
		if key != "" {
			jar[key] = val
		}
	}
	return jar
}

func serializeCookieMap(jar map[string]string) string {
	keys := make([]string, 0, len(jar))
	for k := range jar {
		if k != "" {
			keys = append(keys, k)
		}
	}
	sort.Strings(keys)
	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		parts = append(parts, k+"="+jar[k])
	}
	return strings.Join(parts, "; ")
}

func randomHex16() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func ensureCookieWithDid(rawCookie string) (string, string) {
	jar := parseCookieString(rawCookie)
	did := strings.TrimSpace(jar["dy_did"])
	if did == "" {
		did = strings.TrimSpace(jar["acf_did"])
	}
	if did == "" {
		did = defaultDouyuDID
	}
	if strings.TrimSpace(jar["dy_did"]) == "" {
		jar["dy_did"] = did
	}
	return serializeCookieMap(jar), did
}

func mergeHTTPCookies(jar map[string]string, cookies []*http.Cookie) {
	for _, c := range cookies {
		if c == nil || c.Name == "" {
			continue
		}
		if c.Value == "" || strings.EqualFold(c.Value, "deleted") || c.MaxAge < 0 {
			delete(jar, c.Name)
		} else {
			jar[c.Name] = c.Value
		}
	}
}

func safeCookieUnescape(val string) string {
	if val == "" {
		return ""
	}
	decoded, err := url.PathUnescape(val)
	if err != nil {
		return val
	}
	return decoded
}

type qrSessionEntry struct {
	did       string
	expiresAt time.Time
}

var (
	qrSessionMu  sync.Mutex
	qrSessionDid = make(map[string]qrSessionEntry)
)

func saveQrSessionDid(code string, did string) {
	now := time.Now()
	qrSessionMu.Lock()
	defer qrSessionMu.Unlock()
	for k, v := range qrSessionDid {
		if !now.Before(v.expiresAt) {
			delete(qrSessionDid, k)
		}
	}
	qrSessionDid[code] = qrSessionEntry{
		did:       did,
		expiresAt: now.Add(10 * time.Minute),
	}
}

func getQrSessionDid(code string) string {
	now := time.Now()
	qrSessionMu.Lock()
	defer qrSessionMu.Unlock()
	entry, ok := qrSessionDid[code]
	if !ok {
		return ""
	}
	if !now.Before(entry.expiresAt) {
		delete(qrSessionDid, code)
		return ""
	}
	return entry.did
}

func deleteQrSessionDid(code string) {
	qrSessionMu.Lock()
	defer qrSessionMu.Unlock()
	delete(qrSessionDid, code)
}

func normalizeCallbackURL(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if strings.HasPrefix(trimmed, "//") {
		return "https:" + trimmed
	}
	if strings.HasPrefix(trimmed, "http://") {
		return "https://" + strings.TrimPrefix(trimmed, "http://")
	}
	if strings.HasPrefix(trimmed, "/") {
		return "https://passport.douyu.com" + trimmed
	}
	return trimmed
}

func isAllowedDouyuURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") {
		return false
	}
	host := strings.ToLower(u.Hostname())
	return host == "douyu.com" ||
		strings.HasSuffix(host, ".douyu.com") ||
		host == "douyu.tv" ||
		strings.HasSuffix(host, ".douyu.tv")
}

func ensureJsonpCallbackParam(rawURL string) string {
	u, err := url.Parse(rawURL)
	if err != nil {
		return rawURL
	}
	q := u.Query()
	if !q.Has("callback") {
		q.Set("callback", "appClient_json_callback")
		u.RawQuery = q.Encode()
	}
	return u.String()
}

var noRedirectClient = &http.Client{
	Timeout:   10 * time.Second,
	Transport: douyuTransport,
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

func fetchWithCookieJar(startURL string, jar map[string]string, referer string) string {
	currentURL := normalizeCallbackURL(startURL)
	var lastBody string

	for hop := 0; hop < 6; hop++ {
		if !isAllowedDouyuURL(currentURL) {
			break
		}
		req, err := http.NewRequest(http.MethodGet, currentURL, nil)
		if err != nil {
			break
		}
		req.Header.Set("User-Agent", douyuUA)
		if referer != "" {
			req.Header.Set("Referer", referer)
		}
		if cookieHeader := serializeCookieMap(jar); cookieHeader != "" {
			req.Header.Set("Cookie", cookieHeader)
		}

		resp, err := noRedirectClient.Do(req)
		if err != nil {
			break
		}
		mergeHTTPCookies(jar, resp.Cookies())
		bodyBytes, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		lastBody = string(bodyBytes)

		if resp.StatusCode >= 300 && resp.StatusCode < 400 {
			loc := resp.Header.Get("Location")
			if loc == "" {
				break
			}
			base, err := url.Parse(currentURL)
			if err != nil {
				break
			}
			next, err := base.Parse(loc)
			if err != nil {
				break
			}
			currentURL = normalizeCallbackURL(next.String())
			continue
		}
		break
	}
	return lastBody
}

var jsonpPattern = regexp.MustCompile(`^[a-zA-Z0-9_]+\(([\s\S]*)\)\s*;?$`)

func extractFollowupURLs(body string, currentURL string) []string {
	trimmed := strings.TrimSpace(body)
	if trimmed == "" {
		return nil
	}
	jsonText := trimmed
	if m := jsonpPattern.FindStringSubmatch(trimmed); len(m) > 1 {
		jsonText = m[1]
	}
	var parsed struct {
		SubSiteURLs []string `json:"subSiteUrls"`
		Data        struct {
			SubSiteURLs []string `json:"subSiteUrls"`
			URL         string   `json:"url"`
		} `json:"data"`
	}
	if err := json.Unmarshal([]byte(jsonText), &parsed); err != nil {
		return nil
	}
	combined := append([]string{}, parsed.SubSiteURLs...)
	combined = append(combined, parsed.Data.SubSiteURLs...)
	if strings.TrimSpace(parsed.Data.URL) != "" {
		combined = append(combined, parsed.Data.URL)
	}

	seen := map[string]struct{}{currentURL: {}}
	var urls []string
	for _, raw := range combined {
		norm := normalizeCallbackURL(raw)
		if norm == "" {
			continue
		}
		if _, dup := seen[norm]; dup {
			continue
		}
		if isAllowedDouyuURL(norm) {
			seen[norm] = struct{}{}
			urls = append(urls, norm)
			if len(urls) >= 6 {
				break
			}
		}
	}
	return urls
}

func stringFromMap(m map[string]any, keys ...string) string {
	for _, k := range keys {
		if v, ok := m[k]; ok && v != nil {
			s := strings.TrimSpace(fmt.Sprint(v))
			if s != "" && s != "<nil>" {
				return s
			}
		}
	}
	return ""
}

func VerifyCookieAndGetUser(rawCookie string) (string, AuthUser, error) {
	jar := parseCookieString(rawCookie)
	if len(jar) == 0 {
		return "", AuthUser{}, fmt.Errorf("Cookie 不能为空")
	}
	if strings.TrimSpace(jar["dy_did"]) == "" {
		did := strings.TrimSpace(jar["acf_did"])
		if did == "" {
			did = randomHex16()
		}
		jar["dy_did"] = did
	}
	cookieHeader := serializeCookieMap(jar)

	// Primary user info check
	req, err := http.NewRequest(http.MethodGet, "https://www.douyu.com/member/cp/getUserInfo", nil)
	if err == nil {
		req.Header.Set("User-Agent", douyuUA)
		req.Header.Set("Accept", "application/json, text/javascript, */*; q=0.01")
		req.Header.Set("Referer", "https://www.douyu.com/")
		req.Header.Set("X-Requested-With", "XMLHttpRequest")
		req.Header.Set("Cookie", cookieHeader)
		if resp, err := apiClient.Do(req); err == nil {
			body, _ := io.ReadAll(resp.Body)
			resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				var parsed map[string]any
				if json.Unmarshal(body, &parsed) == nil {
					errNum, hasErr := parsed["error"].(float64)
					codeNum, hasCode := parsed["code"].(float64)
					if (hasErr && errNum == 0) || (hasCode && codeNum == 0) {
						dataObj := parsed
						if inner, ok := parsed["data"].(map[string]any); ok {
							dataObj = inner
						}
						uid := stringFromMap(dataObj, "uid", "id")
						if uid == "" {
							uid = strings.TrimSpace(jar["acf_uid"])
						}
						nick := stringFromMap(dataObj, "nickname", "username")
						if nick == "" {
							nick = strings.TrimSpace(safeCookieUnescape(jar["acf_nickname"]))
						}
						if nick == "" {
							nick = strings.TrimSpace(safeCookieUnescape(jar["acf_username"]))
						}
						av := stringFromMap(dataObj, "avatar")
						if av == "" {
							av = safeCookieUnescape(jar["acf_avatar"])
						}
						if uid != "" || nick != "" {
							if uid == "" {
								uid = "unknown"
							}
							if nick == "" {
								nick = "斗鱼用户_" + uid
							}
							return cookieHeader, AuthUser{
								UID:      uid,
								Nickname: nick,
								Avatar:   normalizeAvatar(av),
							}, nil
						}
					}
				}
			}
		}
	}

	// Fallback verification via follow list API
	fReq, err := http.NewRequest(http.MethodGet, "https://www.douyu.com/wgapi/livenc/liveweb/follow/list?sort=0&cid1=0", nil)
	if err == nil {
		fReq.Header.Set("User-Agent", douyuUA)
		fReq.Header.Set("Referer", "https://www.douyu.com/")
		fReq.Header.Set("X-Requested-With", "XMLHttpRequest")
		fReq.Header.Set("Cookie", cookieHeader)
		if resp, err := apiClient.Do(fReq); err == nil {
			body, _ := io.ReadAll(resp.Body)
			resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				var parsed map[string]any
				if json.Unmarshal(body, &parsed) == nil {
					errNum, hasErr := parsed["error"].(float64)
					codeNum, hasCode := parsed["code"].(float64)
					if (hasErr && errNum == 0) || (hasCode && codeNum == 0) {
						uid := strings.TrimSpace(jar["acf_uid"])
						nick := strings.TrimSpace(safeCookieUnescape(jar["acf_nickname"]))
						if nick == "" {
							nick = strings.TrimSpace(safeCookieUnescape(jar["acf_username"]))
						}
						if uid == "" {
							uid = "unknown"
						}
						if nick == "" {
							if uid != "unknown" {
								nick = "斗鱼用户_" + uid
							} else {
								nick = "斗鱼用户"
							}
						}
						av := normalizeAvatar(safeCookieUnescape(jar["acf_avatar"]))
						return cookieHeader, AuthUser{
							UID:      uid,
							Nickname: nick,
							Avatar:   av,
						}, nil
					}
				}
			}
		}
	}

	return "", AuthUser{}, fmt.Errorf("Cookie 无效或已过期，请重新扫码或重新获取")
}

func LoginWithCookie(rawCookie string, authStore *AuthStore) (AuthStatus, error) {
	cookieHeader, user, err := VerifyCookieAndGetUser(rawCookie)
	if err != nil {
		return AuthStatus{}, err
	}
	now := time.Now().UnixMilli()
	if err := authStore.Save(StoredAuth{
		Cookie:    cookieHeader,
		User:      user,
		UpdatedAt: now,
	}); err != nil {
		return AuthStatus{}, err
	}
	return AuthStatus{
		LoggedIn:  true,
		User:      &user,
		UpdatedAt: now,
	}, nil
}

func CreateLoginQR() (QrCreateResponse, error) {
	did := randomHex16()
	req, err := http.NewRequest(
		http.MethodPost,
		"https://passport.douyu.com/scan/generateCode",
		strings.NewReader("client_id=1"),
	)
	if err != nil {
		return QrCreateResponse{}, err
	}
	req.Header.Set("User-Agent", douyuUA)
	req.Header.Set("Referer", "https://passport.douyu.com/member/login")
	req.Header.Set("Origin", "https://passport.douyu.com")
	req.Header.Set("Cookie", "dy_did="+did)
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := apiClient.Do(req)
	if err != nil {
		return QrCreateResponse{}, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return QrCreateResponse{}, err
	}
	if resp.StatusCode != http.StatusOK {
		return QrCreateResponse{}, fmt.Errorf("生成二维码失败 (HTTP %d)", resp.StatusCode)
	}

	var parsed struct {
		Error int    `json:"error"`
		Msg   string `json:"msg"`
		Data  struct {
			Code   string `json:"code"`
			URL    string `json:"url"`
			Expire int    `json:"expire"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return QrCreateResponse{}, err
	}
	if parsed.Error != 0 || parsed.Data.Code == "" || parsed.Data.URL == "" {
		msg := parsed.Msg
		if msg == "" {
			msg = "生成登录二维码失败"
		}
		return QrCreateResponse{}, fmt.Errorf("%s", msg)
	}
	saveQrSessionDid(parsed.Data.Code, did)
	expire := parsed.Data.Expire
	if expire <= 0 {
		expire = 300
	}
	return QrCreateResponse{
		Code:   parsed.Data.Code,
		URL:    parsed.Data.URL,
		Expire: expire,
	}, nil
}

func PollLoginQR(code string, authStore *AuthStore) QrPollResponse {
	trimmed := strings.TrimSpace(code)
	if trimmed == "" {
		return QrPollResponse{Status: "error", Message: "缺少扫码凭据 code"}
	}

	sessionDid := getQrSessionDid(trimmed)
	checkURL := fmt.Sprintf(
		"https://passport.douyu.com/japi/scan/auth?time=%d&code=%s",
		time.Now().UnixMilli(),
		url.QueryEscape(trimmed),
	)
	req, err := http.NewRequest(http.MethodGet, checkURL, nil)
	if err != nil {
		return QrPollResponse{Status: "error", Message: err.Error()}
	}
	req.Header.Set("User-Agent", douyuUA)
	req.Header.Set("Referer", "https://passport.douyu.com/member/login")
	if sessionDid != "" {
		req.Header.Set("Cookie", "dy_did="+sessionDid)
	}

	resp, err := apiClient.Do(req)
	if err != nil {
		return QrPollResponse{Status: "error", Message: err.Error()}
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return QrPollResponse{Status: "error", Message: err.Error()}
	}
	if resp.StatusCode != http.StatusOK {
		return QrPollResponse{Status: "error", Message: fmt.Sprintf("扫码状态查询失败 (HTTP %d)", resp.StatusCode)}
	}

	var parsed struct {
		Error int             `json:"error"`
		Msg   string          `json:"msg"`
		Data  json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return QrPollResponse{Status: "error", Message: err.Error()}
	}

	switch parsed.Error {
	case -2:
		return QrPollResponse{Status: "waiting"}
	case 1:
		return QrPollResponse{Status: "scanned"}
	case -1:
		return QrPollResponse{Status: "expired", Message: "二维码已过期，请刷新重试"}
	case 0:
		var rawCallbackURL string
		var dataStr string
		if json.Unmarshal(parsed.Data, &dataStr) == nil && strings.TrimSpace(dataStr) != "" {
			rawCallbackURL = dataStr
		} else {
			var dataObj struct {
				URL string `json:"url"`
			}
			_ = json.Unmarshal(parsed.Data, &dataObj)
			rawCallbackURL = dataObj.URL
		}
		if strings.TrimSpace(rawCallbackURL) == "" {
			return QrPollResponse{Status: "error", Message: "未获取到登录回调地址"}
		}

		callbackURL := ensureJsonpCallbackParam(normalizeCallbackURL(rawCallbackURL))
		jar := make(map[string]string)
		if sessionDid != "" {
			jar["dy_did"] = sessionDid
		}
		mergeHTTPCookies(jar, resp.Cookies())
		callbackBody := fetchWithCookieJar(callbackURL, jar, "https://passport.douyu.com/member/login")
		for _, subURL := range extractFollowupURLs(callbackBody, callbackURL) {
			fetchWithCookieJar(subURL, jar, "https://passport.douyu.com/member/login")
		}
		if strings.TrimSpace(jar["dy_did"]) == "" {
			did := strings.TrimSpace(jar["acf_did"])
			if did == "" {
				did = randomHex16()
			}
			jar["dy_did"] = did
		}

		cookieHeader, user, err := VerifyCookieAndGetUser(serializeCookieMap(jar))
		if err != nil {
			return QrPollResponse{
				Status:  "error",
				Message: fmt.Sprintf("扫码已确认但未获取到有效登录态（收到 %d 个 Cookie 字段），请重试或改用 Cookie 导入", len(jar)),
			}
		}
		deleteQrSessionDid(trimmed)
		if err := authStore.Save(StoredAuth{
			Cookie:    cookieHeader,
			User:      user,
			UpdatedAt: time.Now().UnixMilli(),
		}); err != nil {
			return QrPollResponse{Status: "error", Message: err.Error()}
		}
		return QrPollResponse{Status: "confirmed", User: &user}
	default:
		msg := parsed.Msg
		if msg == "" {
			msg = fmt.Sprintf("扫码异常 (code %d)", parsed.Error)
		}
		return QrPollResponse{Status: "error", Message: msg}
	}
}

func FetchDouyuFollows(cookie string) ([]SavedRoom, error) {
	req, err := http.NewRequest(
		http.MethodGet,
		"https://www.douyu.com/wgapi/livenc/liveweb/follow/list?sort=0&cid1=0",
		nil,
	)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", douyuUA)
	req.Header.Set("Referer", "https://www.douyu.com/directory/myFollow")
	req.Header.Set("Cookie", cookie)

	resp, err := apiClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("拉取斗鱼关注失败 (HTTP %d)", resp.StatusCode)
	}

	var raw struct {
		Code  *int   `json:"code"`
		Error *int   `json:"error"`
		Msg   string `json:"msg"`
		Data  struct {
			List []map[string]any `json:"list"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &raw); err != nil {
		return nil, err
	}
	if (raw.Error != nil && *raw.Error != 0) || (raw.Code != nil && *raw.Code != 0) {
		msg := raw.Msg
		if msg == "" {
			msg = "登录状态已失效，请重新登录"
		}
		return nil, fmt.Errorf("%s", msg)
	}

	rooms := make([]SavedRoom, 0, len(raw.Data.List))
	for _, item := range raw.Data.List {
		rid := stringFromMap(item, "room_id", "rid")
		if rid == "" {
			continue
		}
		rooms = append(rooms, SavedRoom{
			RID:          rid,
			Title:        stringFromMap(item, "room_name", "rn"),
			Nickname:     stringFromMap(item, "nickname", "nn"),
			Avatar:       normalizeAvatar(stringFromMap(item, "avatar_small", "avatar_mid", "avatar")),
			Cover:        stringFromMap(item, "room_src", "rs16"),
			CategoryName: stringFromMap(item, "game_name", "c2name"),
		})
	}
	return rooms, nil
}
