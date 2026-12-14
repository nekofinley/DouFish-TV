package main

import (
	"crypto/md5"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/dop251/goja"
)

const (
	streamTTL   = 2 * time.Hour
	signTimeout = 2 * time.Second
)

type CdnOption struct {
	Name   string `json:"name"`
	CDN    string `json:"cdn"`
	IsH265 bool   `json:"isH265,omitempty"`
}

type RateOption struct {
	Name       string `json:"name"`
	Rate       int    `json:"rate"`
	HighBit    int    `json:"highBit,omitempty"`
	Bit        int    `json:"bit,omitempty"`
	DiamondFan int    `json:"diamondFan,omitempty"`
}

type StreamInfo struct {
	RID           string       `json:"rid"`
	ProxyURL      string       `json:"proxyUrl"`
	CDN           string       `json:"cdn"`
	Rate          int          `json:"rate"`
	RequestedRate int          `json:"requestedRate"`
	Authenticated bool         `json:"authenticated"`
	CDNs          []CdnOption  `json:"cdns"`
	Rates         []RateOption `json:"rates"`
	P2P           int          `json:"p2p"`
}

type streamTokenEntry struct {
	URL       string
	RID       string
	ExpiresAt time.Time
}

var (
	streamMu     sync.Mutex
	streamTokens = make(map[string]streamTokenEntry)
)

func init() {
	go func() {
		ticker := time.NewTicker(5 * time.Minute)
		defer ticker.Stop()
		for range ticker.C {
			now := time.Now()
			streamMu.Lock()
			for tok, entry := range streamTokens {
				if !now.Before(entry.ExpiresAt) {
					delete(streamTokens, tok)
				}
			}
			streamMu.Unlock()
		}
	}()
}

func GetStreamTargetByToken(token string) (streamTokenEntry, bool) {
	streamMu.Lock()
	defer streamMu.Unlock()
	entry, ok := streamTokens[token]
	if !ok {
		return streamTokenEntry{}, false
	}
	if !time.Now().Before(entry.ExpiresAt) {
		delete(streamTokens, token)
		return streamTokenEntry{}, false
	}
	return entry, true
}

func signRoomParams(jsCode string, rid string, did string) (string, error) {
	vm := goja.New()
	timer := time.AfterFunc(signTimeout, func() {
		vm.Interrupt("stream signing script timed out")
	})
	defer timer.Stop()

	global := vm.GlobalObject()
	_ = vm.Set("window", global)
	_ = vm.Set("document", vm.NewObject())

	cryptoJS := vm.NewObject()
	_ = cryptoJS.Set("MD5", func(call goja.FunctionCall) goja.Value {
		input := ""
		if len(call.Arguments) > 0 {
			input = call.Arguments[0].String()
		}
		sum := md5.Sum([]byte(input))
		hexStr := hex.EncodeToString(sum[:])
		resObj := vm.NewObject()
		_ = resObj.Set("toString", func(goja.FunctionCall) goja.Value {
			return vm.ToValue(hexStr)
		})
		return resObj
	})
	_ = vm.Set("CryptoJS", cryptoJS)

	if _, err := vm.RunString(jsCode); err != nil {
		return "", fmt.Errorf("execute homeH5Enc script: %w", err)
	}

	signVal := vm.Get("ub98484234")
	signFn, ok := goja.AssertFunction(signVal)
	if !ok {
		return "", fmt.Errorf("ub98484234 signer missing in homeH5Enc payload")
	}

	tt := time.Now().Unix()
	out, err := signFn(goja.Undefined(), vm.ToValue(rid), vm.ToValue(did), vm.ToValue(tt))
	if err != nil {
		return "", fmt.Errorf("invoke ub98484234: %w", err)
	}
	return out.String(), nil
}

func GetStreamInfo(rid string, cdn string, rate int, cookie string) (StreamInfo, error) {
	safeRid := strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, rid)
	if safeRid == "" {
		return StreamInfo{}, fmt.Errorf("invalid numeric room id")
	}

	hasAuthCookie := strings.TrimSpace(cookie) != ""
	cookieHeader, did := ensureCookieWithDid(cookie)

	encURL := "https://www.douyu.com/swf_api/homeH5Enc?rids=" + safeRid
	ref := "https://www.douyu.com/" + safeRid
	encReq, err := http.NewRequest(http.MethodGet, encURL, nil)
	if err != nil {
		return StreamInfo{}, err
	}
	encReq.Header.Set("User-Agent", douyuUA)
	encReq.Header.Set("Referer", ref)
	encReq.Header.Set("Cookie", cookieHeader)

	encRespRaw, err := apiClient.Do(encReq)
	if err != nil {
		return StreamInfo{}, err
	}
	encBody, err := io.ReadAll(encRespRaw.Body)
	encRespRaw.Body.Close()
	if err != nil {
		return StreamInfo{}, err
	}
	if encRespRaw.StatusCode != http.StatusOK {
		return StreamInfo{}, fmt.Errorf("homeH5Enc returned HTTP %d", encRespRaw.StatusCode)
	}

	var encResp struct {
		Error int               `json:"error"`
		Data  map[string]string `json:"data"`
	}
	if err := json.Unmarshal(encBody, &encResp); err != nil {
		return StreamInfo{}, err
	}
	jsCode := encResp.Data["room"+safeRid]
	if encResp.Error != 0 || jsCode == "" {
		return StreamInfo{}, fmt.Errorf("failed to fetch Douyu stream signing script")
	}

	signed, err := signRoomParams(jsCode, safeRid, did)
	if err != nil {
		return StreamInfo{}, err
	}

	formBody := fmt.Sprintf(
		"%s&cdn=%s&rate=%d&ver=Douyu_223061205&iar=0&ive=0&hevc=0&fa=0",
		signed,
		url.QueryEscape(cdn),
		rate,
	)

	playURL := "https://www.douyu.com/lapi/live/getH5Play/" + safeRid
	req, err := http.NewRequest(http.MethodPost, playURL, strings.NewReader(formBody))
	if err != nil {
		return StreamInfo{}, err
	}
	req.Header.Set("User-Agent", douyuUA)
	req.Header.Set("Referer", ref)
	req.Header.Set("Cookie", cookieHeader)
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := apiClient.Do(req)
	if err != nil {
		return StreamInfo{}, err
	}
	defer resp.Body.Close()

	playBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return StreamInfo{}, err
	}
	if resp.StatusCode != http.StatusOK {
		return StreamInfo{}, fmt.Errorf("getH5Play returned HTTP %d", resp.StatusCode)
	}

	var playResp struct {
		Error int    `json:"error"`
		Msg   string `json:"msg"`
		Data  struct {
			RtmpURL      string       `json:"rtmp_url"`
			RtmpLive     string       `json:"rtmp_live"`
			RtmpCDN      string       `json:"rtmp_cdn"`
			Rate         int          `json:"rate"`
			CdnsWithName []CdnOption  `json:"cdnsWithName"`
			Multirates   []RateOption `json:"multirates"`
			P2P          int          `json:"p2p"`
		} `json:"data"`
	}
	if err := json.Unmarshal(playBody, &playResp); err != nil {
		return StreamInfo{}, err
	}
	if playResp.Error != 0 || playResp.Data.RtmpURL == "" || playResp.Data.RtmpLive == "" {
		msg := playResp.Msg
		if msg == "" {
			msg = fmt.Sprintf("stream unavailable (code %d)", playResp.Error)
		}
		return StreamInfo{}, fmt.Errorf("%s", msg)
	}

	d := playResp.Data
	upstreamURL := strings.TrimRight(d.RtmpURL, "/") + "/" + strings.TrimLeft(d.RtmpLive, "/")

	tokBytes := make([]byte, 16)
	_, _ = rand.Read(tokBytes)
	token := hex.EncodeToString(tokBytes)

	streamMu.Lock()
	streamTokens[token] = streamTokenEntry{
		URL:       upstreamURL,
		RID:       safeRid,
		ExpiresAt: time.Now().Add(streamTTL),
	}
	streamMu.Unlock()

	usedCDN := d.RtmpCDN
	if usedCDN == "" {
		usedCDN = cdn
	}
	cdns := d.CdnsWithName
	if cdns == nil {
		cdns = []CdnOption{}
	}
	rates := d.Multirates
	if rates == nil {
		rates = []RateOption{}
	}

	return StreamInfo{
		RID:           safeRid,
		ProxyURL:      "/api/stream/" + token + ".flv",
		CDN:           usedCDN,
		Rate:          d.Rate,
		RequestedRate: rate,
		Authenticated: hasAuthCookie,
		CDNs:          cdns,
		Rates:         rates,
		P2P:           d.P2P,
	}, nil
}
