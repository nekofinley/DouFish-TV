package main

import (
	"context"
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"

	"github.com/jchv/go-webview2"
)

var (
	user32                  = syscall.NewLazyDLL("user32.dll")
	dwmapi                  = syscall.NewLazyDLL("dwmapi.dll")
	procGetWindowLongPtrW   = user32.NewProc("GetWindowLongPtrW")
	procSetWindowLongPtrW   = user32.NewProc("SetWindowLongPtrW")
	procGetWindowPlacement  = user32.NewProc("GetWindowPlacement")
	procSetWindowPlacement  = user32.NewProc("SetWindowPlacement")
	procMonitorFromWindow   = user32.NewProc("MonitorFromWindow")
	procGetMonitorInfoW     = user32.NewProc("GetMonitorInfoW")
	procSetWindowPos        = user32.NewProc("SetWindowPos")
	procDwmSetWindowAttr    = dwmapi.NewProc("DwmSetWindowAttribute")
)

const (
	gwlStyle            = -16
	wsOverlappedWindow  = 0x00CF0000
	wsMaximize          = 0x01000000
	monitorDefaultNear  = 2
	swpNoOwnerZOrder    = 0x0200
	swpFrameChanged     = 0x0020
	swpShowWindow       = 0x0040
	dwmwaDarkMode       = 20
	dwmwaDarkModeLegacy = 19
)

type winPoint struct {
	X int32
	Y int32
}

type winRect struct {
	Left   int32
	Top    int32
	Right  int32
	Bottom int32
}

type windowPlacement struct {
	Length           uint32
	Flags            uint32
	ShowCmd          uint32
	PtMinPosition    winPoint
	PtMaxPosition    winPoint
	RcNormalPosition winRect
}

type monitorInfo struct {
	CbSize    uint32
	RcMonitor winRect
	RcWork    winRect
	DwFlags   uint32
}

func enableDarkTitleBar(hwnd uintptr) {
	if hwnd == 0 {
		return
	}
	var useDark int32 = 1
	ret, _, _ := procDwmSetWindowAttr.Call(hwnd, dwmwaDarkMode, uintptr(unsafe.Pointer(&useDark)), 4)
	if ret != 0 {
		_, _, _ = procDwmSetWindowAttr.Call(hwnd, dwmwaDarkModeLegacy, uintptr(unsafe.Pointer(&useDark)), 4)
	}
}

type fullscreenController struct {
	hwnd         uintptr
	isFullscreen bool
	savedStyle   uintptr
	placement    windowPlacement
}

func (fc *fullscreenController) set(enable bool) bool {
	if fc.hwnd == 0 {
		return false
	}

	if enable == fc.isFullscreen {
		return fc.isFullscreen
	}

	if enable {
		style, _, _ := procGetWindowLongPtrW.Call(fc.hwnd, ^uintptr(15)) // GWL_STYLE = -16
		fc.savedStyle = style
		fc.placement.Length = uint32(unsafe.Sizeof(fc.placement))
		procGetWindowPlacement.Call(fc.hwnd, uintptr(unsafe.Pointer(&fc.placement)))

		var mi monitorInfo
		mi.CbSize = uint32(unsafe.Sizeof(mi))
		hMon, _, _ := procMonitorFromWindow.Call(fc.hwnd, monitorDefaultNear)
		ok, _, _ := procGetMonitorInfoW.Call(hMon, uintptr(unsafe.Pointer(&mi)))
		if ok == 0 {
			return false
		}

		newStyle := style &^ uintptr(wsOverlappedWindow|wsMaximize)
		procSetWindowLongPtrW.Call(fc.hwnd, ^uintptr(15), newStyle)
		procSetWindowPos.Call(
			fc.hwnd,
			0,
			uintptr(mi.RcMonitor.Left),
			uintptr(mi.RcMonitor.Top),
			uintptr(mi.RcMonitor.Right-mi.RcMonitor.Left),
			uintptr(mi.RcMonitor.Bottom-mi.RcMonitor.Top),
			swpNoOwnerZOrder|swpFrameChanged|swpShowWindow,
		)
		fc.isFullscreen = true
		return true
	}

	restoreStyle := fc.savedStyle &^ uintptr(wsMaximize)
	if restoreStyle == 0 {
		restoreStyle = wsOverlappedWindow
	}
	procSetWindowLongPtrW.Call(fc.hwnd, ^uintptr(15), restoreStyle)
	procSetWindowPlacement.Call(fc.hwnd, uintptr(unsafe.Pointer(&fc.placement)))
	procSetWindowPos.Call(fc.hwnd, 0, 0, 0, 0, 0, 0x0002|0x0001|0x0004|swpNoOwnerZOrder|swpFrameChanged)
	fc.isFullscreen = false
	return false
}

func (fc *fullscreenController) toggle() bool {
	return fc.set(!fc.isFullscreen)
}

func webViewDataDir() string {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		if dir, err := os.UserCacheDir(); err == nil {
			base = dir
		}
	}
	if base == "" {
		return ""
	}
	dir := filepath.Join(base, "DouFish", "WebView2")
	_ = os.MkdirAll(dir, 0o755)
	return dir
}

func main() {
	serveOnlyPort := flag.Int("serve-only", 0, "Run embedded HTTP/WS server without opening GUI window")
	flag.Parse()

	store := NewLocalStore()
	authStore := NewAuthStore()
	handler := NewServerHandler(store, authStore)

	listenAddr := "127.0.0.1:0"
	if *serveOnlyPort > 0 {
		listenAddr = fmt.Sprintf("127.0.0.1:%d", *serveOnlyPort)
	}

	ln, err := net.Listen("tcp", listenAddr)
	if err != nil {
		os.Exit(1)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	baseURL := fmt.Sprintf("http://127.0.0.1:%d", port)

	srv := &http.Server{Handler: handler}
	go func() {
		_ = srv.Serve(ln)
	}()

	if *serveOnlyPort > 0 {
		fmt.Printf("DouFish server listening at %s\n", baseURL)
		sigCh := make(chan os.Signal, 1)
		signal.Notify(sigCh, os.Interrupt, syscall.SIGTERM)
		<-sigCh
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
		return
	}

	w := webview2.NewWithOptions(webview2.WebViewOptions{
		DataPath:  webViewDataDir(),
		AutoFocus: true,
		WindowOptions: webview2.WindowOptions{
			Title:  "DouFish — 斗鱼第三方客户端",
			Width:  1360,
			Height: 840,
			Center: true,
		},
	})
	if w == nil {
		os.Exit(1)
	}
	defer w.Destroy()

	hwnd := uintptr(w.Window())
	enableDarkTitleBar(hwnd)

	fsCtrl := &fullscreenController{hwnd: hwnd}
	// w.Bind callbacks already run synchronously on the WebView2 UI thread;
	// dispatching back to the UI thread and waiting on a channel deadlocks.
	_ = w.Bind("__doufishToggleFullscreen", func() (bool, error) {
		return fsCtrl.toggle(), nil
	})
	_ = w.Bind("__doufishSetFullscreen", func(enable bool) (bool, error) {
		return fsCtrl.set(enable), nil
	})

	w.Navigate(baseURL + "/")
	w.Run()

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
}
