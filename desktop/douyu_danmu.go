package main

import (
	"context"
	"encoding/binary"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gorilla/websocket"
)

type DanmuStatusEvent struct {
	Kind    string `json:"kind"`
	Status  string `json:"status"`
	Message string `json:"message,omitempty"`
}

type DanmuChatEvent struct {
	Kind       string `json:"kind"`
	ID         string `json:"id"`
	UID        string `json:"uid"`
	Nickname   string `json:"nickname"`
	Text       string `json:"text"`
	Level      int    `json:"level"`
	Color      string `json:"color"`
	BadgeName  string `json:"badgeName"`
	BadgeLevel int    `json:"badgeLevel"`
	TS         int64  `json:"ts"`
}

type DanmuEnterEvent struct {
	Kind     string `json:"kind"`
	UID      string `json:"uid"`
	Nickname string `json:"nickname"`
	Level    int    `json:"level"`
	TS       int64  `json:"ts"`
}

var douyuColors = map[string]string{
	"1": "#FF4D4F",
	"2": "#3B9EFF",
	"3": "#52C41A",
	"4": "#FF8F1F",
	"5": "#B37FEB",
	"6": "#FF85C0",
}

var danmuEndpoints = []string{
	"wss://danmuproxy.douyu.com:8506/",
	"wss://danmuproxy.douyu.com:8505/",
	"wss://danmuproxy.douyu.com:8504/",
	"wss://danmuproxy.douyu.com:8503/",
	"wss://danmuproxy.douyu.com:8502/",
	"wss://danmuproxy.douyu.com:8501/",
}

func EncodeSttPacket(payload string) []byte {
	body := append([]byte(payload), 0)
	pktLen := uint32(8 + len(body))
	buf := make([]byte, 4+pktLen)
	binary.LittleEndian.PutUint32(buf[0:4], pktLen)
	binary.LittleEndian.PutUint32(buf[4:8], pktLen)
	binary.LittleEndian.PutUint16(buf[8:10], 689)
	buf[10] = 0
	buf[11] = 0
	copy(buf[12:], body)
	return buf
}

func unescapeStt(s string) string {
	// Replace @S before @A so @AS remains @S
	s = strings.ReplaceAll(s, "@S", "/")
	s = strings.ReplaceAll(s, "@A", "@")
	return s
}

func parseSttRecord(raw string) map[string]string {
	out := make(map[string]string)
	for _, part := range strings.Split(raw, "/") {
		if part == "" {
			continue
		}
		idx := strings.Index(part, "@=")
		if idx == -1 {
			continue
		}
		key := unescapeStt(part[:idx])
		val := unescapeStt(part[idx+2:])
		out[key] = val
	}
	return out
}

func DecodeSttBuffer(buf []byte) []map[string]string {
	var messages []map[string]string
	offset := 0
	for offset+12 <= len(buf) {
		pktLen := int(binary.LittleEndian.Uint32(buf[offset : offset+4]))
		if pktLen < 8 || offset+4+pktLen > len(buf) {
			break
		}
		end := offset + 4 + pktLen
		if end > offset+12 && buf[end-1] == 0 {
			end--
		}
		text := string(buf[offset+12 : end])
		if text != "" {
			messages = append(messages, parseSttRecord(text))
		}
		offset += 4 + pktLen
	}
	return messages
}

func RunDanmuBridge(ctx context.Context, rid string, send func(any) error) {
	dialer := websocket.Dialer{
		HandshakeTimeout: 8 * time.Second,
		TLSClientConfig:  douyuTLSConfig(),
	}
	headers := http.Header{}
	headers.Set("User-Agent", douyuUA)
	headers.Set("Origin", "https://www.douyu.com")

	endpointIdx := 0
	attempt := 0

	for {
		if ctx.Err() != nil {
			return
		}

		status := "connecting"
		if attempt > 0 {
			status = "reconnecting"
		}
		if err := send(DanmuStatusEvent{Kind: "status", Status: status}); err != nil {
			return
		}

		endpoint := danmuEndpoints[endpointIdx%len(danmuEndpoints)]
		endpointIdx++

		conn, _, err := dialer.DialContext(ctx, endpoint, headers)
		if err != nil {
			attempt++
			delay := time.Duration(math.Min(10000, 1000*math.Pow(1.5, math.Min(float64(attempt), 5)))) * time.Millisecond
			select {
			case <-ctx.Done():
				return
			case <-time.After(delay):
				continue
			}
		}

		attempt = 0
		_ = conn.WriteMessage(websocket.BinaryMessage, EncodeSttPacket(fmt.Sprintf("type@=loginreq/roomid@=%s/", rid)))
		_ = conn.WriteMessage(websocket.BinaryMessage, EncodeSttPacket(fmt.Sprintf("type@=joingroup/rid@=%s/gid@=-9999/", rid)))
		if err := send(DanmuStatusEvent{Kind: "status", Status: "connected"}); err != nil {
			_ = conn.Close()
			return
		}

		connCtx, cancelConn := context.WithCancel(ctx)
		go func() {
			<-connCtx.Done()
			_ = conn.Close()
		}()

		go func() {
			ticker := time.NewTicker(45 * time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-connCtx.Done():
					return
				case <-ticker.C:
					if err := conn.WriteMessage(websocket.BinaryMessage, EncodeSttPacket("type@=mrkl/")); err != nil {
						return
					}
				}
			}
		}()

		for {
			_, data, err := conn.ReadMessage()
			if err != nil {
				break
			}
			now := time.Now().UnixMilli()
			for _, rec := range DecodeSttBuffer(data) {
				switch rec["type"] {
				case "chatmsg":
					text := rec["txt"]
					if text == "" {
						continue
					}
					nick := rec["nn"]
					if nick == "" {
						nick = "匿名用户"
					}
					color := douyuColors[rec["col"]]
					if color == "" {
						color = "#FFFFFF"
					}
					lvl, _ := strconv.Atoi(rec["level"])
					bLvl, _ := strconv.Atoi(rec["bl"])
					id := rec["cid"]
					if id == "" {
						id = fmt.Sprintf("%d", now)
					}
					if err := send(DanmuChatEvent{
						Kind:       "chat",
						ID:         id,
						UID:        rec["uid"],
						Nickname:   nick,
						Text:       text,
						Level:      lvl,
						Color:      color,
						BadgeName:  rec["bnn"],
						BadgeLevel: bLvl,
						TS:         now,
					}); err != nil {
						cancelConn()
						return
					}
				case "uenter":
					lvl, _ := strconv.Atoi(rec["level"])
					if err := send(DanmuEnterEvent{
						Kind:     "enter",
						UID:      rec["uid"],
						Nickname: rec["nn"],
						Level:    lvl,
						TS:       now,
					}); err != nil {
						cancelConn()
						return
					}
				}
			}
		}

		cancelConn()
		if ctx.Err() != nil {
			return
		}
		attempt++
		delay := time.Duration(math.Min(10000, 1000*math.Pow(1.5, math.Min(float64(attempt), 5)))) * time.Millisecond
		select {
		case <-ctx.Done():
			return
		case <-time.After(delay):
		}
	}
}
