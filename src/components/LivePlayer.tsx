import mpegts from 'mpegts.js';
import {
  Loader2,
  Maximize,
  MessageSquare,
  MessageSquareOff,
  Minimize,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  Settings,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  type FocusEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { fetchRoomStream } from '../api/client';
import type { PlayerSettings, RateOption, StreamInfo } from '../types/douyu';
import { DanmuCanvas, type DanmuCanvasHandle } from './DanmuCanvas';
import { DanmuSettingsPopover } from './DanmuSettingsPopover';

interface DouFishWindow extends Window {
  __doufishToggleFullscreen?: () => Promise<boolean>;
  __doufishSetFullscreen?: (enable: boolean) => Promise<boolean>;
}

interface LivePlayerProps {
  rid: string;
  settings: PlayerSettings;
  blockedKeywords: string[];
  theaterMode: boolean;
  isLoggedIn: boolean;
  authKey: string;
  danmuRef: RefObject<DanmuCanvasHandle | null>;
  onToggleTheater: () => void;
  onPatchSettings: (partial: Partial<PlayerSettings>) => void;
  onSaveKeywords: (keywords: string[]) => void;
  onOpenLogin: () => void;
}

function requiresLoginForRate(option: RateOption | undefined, rateValue: number): boolean {
  if (rateValue === 0 || rateValue === 8) return true;
  if (option && typeof option.bit === 'number' && option.bit > 4000) return true;
  return false;
}

export function LivePlayer({
  rid,
  settings,
  blockedKeywords,
  theaterMode,
  isLoggedIn,
  authKey,
  danmuRef,
  onToggleTheater,
  onPatchSettings,
  onSaveKeywords,
  onOpenLogin,
}: LivePlayerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerRef = useRef<mpegts.Player | null>(null);

  const [streamInfo, setStreamInfo] = useState<StreamInfo | null>(null);
  const [selectedCdn, setSelectedCdn] = useState('');
  const [selectedRate, setSelectedRate] = useState<number>(settings.preferredRate);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [loadingStream, setLoadingStream] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [autoplayMutedNotice, setAutoplayMutedNotice] = useState(false);
  const [rateNotice, setRateNotice] = useState<{ text: string; needsLogin: boolean } | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [openMenu, setOpenMenu] = useState<'rate' | 'cdn' | 'danmu' | null>(null);

  const hideControlsTimerRef = useRef<number | null>(null);
  const hideMenuTimerRef = useRef<number | null>(null);
  const rateNoticeTimerRef = useRef<number | null>(null);
  const controlsHoveredRef = useRef(false);
  const menuHoveredRef = useRef(false);
  const menuFocusWithinRef = useRef(false);
  const rateNoticeHoveredRef = useRef(false);
  const lastMousePosRef = useRef<{ x: number; y: number } | null>(null);

  const openMenuRef = useRef(openMenu);
  openMenuRef.current = openMenu;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const preferredRateRef = useRef(settings.preferredRate);
  preferredRateRef.current = settings.preferredRate;
  const volumeRef = useRef(settings.volume);
  volumeRef.current = settings.volume;
  const mutedRef = useRef(settings.muted);
  mutedRef.current = settings.muted;
  const loggedInRef = useRef(isLoggedIn);
  loggedInRef.current = isLoggedIn;

  const clearControlsTimer = useCallback(() => {
    if (hideControlsTimerRef.current !== null) {
      window.clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
  }, []);

  const clearMenuTimer = useCallback(() => {
    if (hideMenuTimerRef.current !== null) {
      window.clearTimeout(hideMenuTimerRef.current);
      hideMenuTimerRef.current = null;
    }
  }, []);

  const scheduleControlsHide = useCallback(
    (delay = 2200) => {
      clearControlsTimer();
      if (pausedRef.current || openMenuRef.current !== null || controlsHoveredRef.current) {
        return;
      }
      hideControlsTimerRef.current = window.setTimeout(() => {
        hideControlsTimerRef.current = null;
        if (!pausedRef.current && openMenuRef.current === null && !controlsHoveredRef.current) {
          setControlsVisible(false);
        }
      }, delay);
    },
    [clearControlsTimer],
  );

  const bumpControls = useCallback(
    (delay = 2200) => {
      setControlsVisible(true);
      scheduleControlsHide(delay);
    },
    [scheduleControlsHide],
  );

  const scheduleMenuClose = useCallback(
    (delay: number) => {
      clearMenuTimer();
      if (menuFocusWithinRef.current) {
        return;
      }
      hideMenuTimerRef.current = window.setTimeout(() => {
        hideMenuTimerRef.current = null;
        if (menuFocusWithinRef.current) {
          return;
        }
        menuHoveredRef.current = false;
        setOpenMenu(null);
      }, delay);
    },
    [clearMenuTimer],
  );

  // Clean up all timers on unmount
  useEffect(() => {
    return () => {
      clearControlsTimer();
      clearMenuTimer();
      if (rateNoticeTimerRef.current !== null) {
        window.clearTimeout(rateNoticeTimerRef.current);
      }
    };
  }, [clearControlsTimer, clearMenuTimer]);

  // Auto-close active menu (danmu / rate / cdn) after inactivity
  useEffect(() => {
    if (openMenu === null) {
      clearMenuTimer();
      menuHoveredRef.current = false;
      menuFocusWithinRef.current = false;
      scheduleControlsHide(1400);
      return;
    }

    clearControlsTimer();
    setControlsVisible(true);
    scheduleMenuClose(openMenu === 'danmu' ? 4500 : 3500);
  }, [openMenu, clearControlsTimer, clearMenuTimer, scheduleControlsHide, scheduleMenuClose]);

  // Close open popover when clicking outside the player control bar
  useEffect(() => {
    if (openMenu === null) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (controlsRef.current && !controlsRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, [openMenu]);

  // Auto-dismiss rate fallback banner after timeout (pauses while hovered)
  useEffect(() => {
    if (rateNoticeTimerRef.current !== null) {
      window.clearTimeout(rateNoticeTimerRef.current);
      rateNoticeTimerRef.current = null;
    }
    if (!rateNotice) {
      rateNoticeHoveredRef.current = false;
      return;
    }
    if (rateNoticeHoveredRef.current) {
      return;
    }
    const delay = rateNotice.needsLogin ? 7000 : 4500;
    rateNoticeTimerRef.current = window.setTimeout(() => {
      rateNoticeTimerRef.current = null;
      if (!rateNoticeHoveredRef.current) {
        setRateNotice(null);
      }
    }, delay);
    return () => {
      if (rateNoticeTimerRef.current !== null) {
        window.clearTimeout(rateNoticeTimerRef.current);
        rateNoticeTimerRef.current = null;
      }
    };
  }, [rateNotice]);

  // Reset hover state and schedule auto-hide whenever fullscreen mode changes
  useEffect(() => {
    controlsHoveredRef.current = false;
    lastMousePosRef.current = null;
    bumpControls(2200);
  }, [isFullscreen, bumpControls]);

  // Only reset CDN / rate / notices when switching to a different room
  useEffect(() => {
    setSelectedCdn('');
    setSelectedRate(preferredRateRef.current);
    setOpenMenu(null);
    setAutoplayMutedNotice(false);
    setRateNotice(null);
    controlsHoveredRef.current = false;
    bumpControls(2400);
  }, [rid, bumpControls]);

  // Fetch signed stream URL & attach mpegts.js
  useEffect(() => {
    let cancelled = false;

    const destroyPlayer = () => {
      if (playerRef.current) {
        try {
          playerRef.current.pause();
          playerRef.current.unload();
          playerRef.current.detachMediaElement();
          playerRef.current.destroy();
        } catch {
          // ignore cleanup error
        }
        playerRef.current = null;
      }
    };

    const start = async () => {
      destroyPlayer();
      setLoadingStream(true);
      setStreamError(null);
      setAutoplayMutedNotice(false);

      try {
        const info = await fetchRoomStream(rid, {
          cdn: selectedCdn || undefined,
          rate: selectedRate,
        });
        if (cancelled) return;

        setStreamInfo(info);

        if (info.rate !== selectedRate) {
          const reqOpt = info.rates.find((r) => r.rate === selectedRate);
          const actOpt = info.rates.find((r) => r.rate === info.rate);
          const reqName = reqOpt?.name ?? `画质(${selectedRate})`;
          const actName = actOpt?.name ?? `画质(${info.rate})`;
          const needsLogin =
            !(info.authenticated ?? loggedInRef.current) &&
            requiresLoginForRate(reqOpt, selectedRate);
          setRateNotice({
            text: needsLogin
              ? `「${reqName}」需登录斗鱼账号，已自动切换为「${actName}」`
              : `当前画质不可用，已自动切换为「${actName}」`,
            needsLogin,
          });
        } else {
          setRateNotice(null);
        }

        const video = videoRef.current;
        if (!video) return;

        if (!mpegts.getFeatureList().mseLivePlayback) {
          throw new Error('当前浏览器不支持 MSE 直播流解码');
        }

        const player = mpegts.createPlayer(
          {
            type: 'flv',
            isLive: true,
            url: info.proxyUrl,
            hasAudio: true,
            hasVideo: true,
          },
          {
            enableWorker: false,
            enableStashBuffer: false,
            stashInitialSize: 128,
            liveBufferLatencyChasing: true,
            liveBufferLatencyMaxLatency: 1.8,
            liveBufferLatencyMinRemain: 0.4,
            autoCleanupSourceBuffer: true,
            autoCleanupMaxBackwardDuration: 15,
            autoCleanupMinBackwardDuration: 8,
          },
        );

        playerRef.current = player;

        player.on(mpegts.Events.ERROR, (errType, errDetail) => {
          if (cancelled) return;
          setStreamError(`流媒体中断 (${String(errType)}: ${String(errDetail)})`);
          setLoadingStream(false);
        });

        player.attachMediaElement(video);
        video.volume = volumeRef.current;
        video.muted = mutedRef.current;
        player.load();

        try {
          await video.play();
          if (!cancelled) {
            setPaused(false);
            setLoadingStream(false);
          }
        } catch {
          // Autoplay with audio may be blocked by browser policy; fallback to muted autoplay
          if (!cancelled && video) {
            video.muted = true;
            try {
              await video.play();
              setAutoplayMutedNotice(true);
              setPaused(false);
              setLoadingStream(false);
            } catch {
              setPaused(true);
              setLoadingStream(false);
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          setStreamError((err as Error).message);
          setLoadingStream(false);
        }
      }
    };

    start();

    return () => {
      cancelled = true;
      destroyPlayer();
    };
  }, [rid, selectedCdn, selectedRate, reloadNonce, authKey]);

  // Sync volume/mute onto video element
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = settings.volume;
    if (!autoplayMutedNotice) {
      video.muted = settings.muted;
    }
  }, [settings.volume, settings.muted, autoplayMutedNotice]);

  // Track fullscreen changes & restore native fullscreen on unmount
  const isFullscreenRef = useRef(isFullscreen);
  isFullscreenRef.current = isFullscreen;

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      const dfWin = window as DouFishWindow;
      if (isFullscreenRef.current && typeof dfWin.__doufishSetFullscreen === 'function') {
        dfWin.__doufishSetFullscreen(false).catch(() => undefined);
      }
    };
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => undefined);
      setPaused(false);
    } else {
      video.pause();
      setPaused(true);
    }
  }, []);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (autoplayMutedNotice && video) {
      video.muted = false;
      setAutoplayMutedNotice(false);
      onPatchSettings({ muted: false });
      return;
    }
    onPatchSettings({ muted: !settings.muted });
  }, [autoplayMutedNotice, settings.muted, onPatchSettings]);

  const toggleFullscreen = useCallback(async () => {
    controlsHoveredRef.current = false;
    setOpenMenu(null);
    const dfWin = window as DouFishWindow;
    if (typeof dfWin.__doufishToggleFullscreen === 'function') {
      try {
        const nextFs = await dfWin.__doufishToggleFullscreen();
        setIsFullscreen(Boolean(nextFs));
      } catch {
        // ignore
      }
      return;
    }

    const stage = stageRef.current;
    if (!stage) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      stage.requestFullscreen().catch(() => undefined);
    }
  }, []);

  const togglePip = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // ignore
    }
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === ' ') {
        e.preventDefault();
        togglePlay();
        bumpControls(2000);
      } else if (key === 'm') {
        toggleMute();
        bumpControls(2000);
      } else if (key === 'f') {
        toggleFullscreen();
      } else if (key === 'escape') {
        if (openMenuRef.current !== null) {
          setOpenMenu(null);
        } else if (isFullscreenRef.current) {
          toggleFullscreen();
        }
      } else if (key === 't') {
        onToggleTheater();
      } else if (key === 'd') {
        onPatchSettings({ danmuEnabled: !settings.danmuEnabled });
        bumpControls(2000);
      } else if (key === 'r') {
        setReloadNonce((n) => n + 1);
        bumpControls(2000);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    togglePlay,
    toggleMute,
    toggleFullscreen,
    onToggleTheater,
    onPatchSettings,
    bumpControls,
    settings.danmuEnabled,
  ]);

  const activeRate = streamInfo?.rate ?? selectedRate;
  const currentRateLabel =
    streamInfo?.rates.find((r) => r.rate === activeRate)?.name ?? '原画';
  const activeCdn = selectedCdn || streamInfo?.cdn || '';
  const currentCdnLabel =
    streamInfo?.cdns.find((c) => c.cdn === activeCdn)?.name ?? '默认线路';

  const isNativeFs =
    isFullscreen && typeof (window as DouFishWindow).__doufishToggleFullscreen === 'function';
  const showControls = controlsVisible || paused || openMenu !== null;

  const isTextInputElement = (el: EventTarget | null) => {
    const node = el as HTMLElement | null;
    if (!node) return false;
    if (node.tagName === 'TEXTAREA' || node.isContentEditable) return true;
    if (node.tagName === 'INPUT') {
      const type = (node as HTMLInputElement).type;
      return type !== 'range' && type !== 'checkbox' && type !== 'radio' && type !== 'button';
    }
    return false;
  };

  const getMenuHandlers = (menuKey: 'rate' | 'cdn' | 'danmu') => {
    const idleDelay = menuKey === 'danmu' ? 4500 : 3500;
    const refreshIdle = () => {
      if (openMenuRef.current === menuKey && !menuFocusWithinRef.current) {
        scheduleMenuClose(idleDelay);
      }
    };
    return {
      onMouseEnter: () => {
        if (openMenuRef.current === menuKey) {
          menuHoveredRef.current = true;
          refreshIdle();
        }
      },
      onMouseMove: refreshIdle,
      onPointerDown: refreshIdle,
      onChange: refreshIdle,
      onKeyDown: refreshIdle,
      onMouseLeave: () => {
        if (openMenuRef.current === menuKey) {
          menuHoveredRef.current = false;
          if (!menuFocusWithinRef.current) {
            scheduleMenuClose(1200);
          }
        }
      },
      onFocusCapture: (e: FocusEvent) => {
        if (openMenuRef.current === menuKey && isTextInputElement(e.target)) {
          menuFocusWithinRef.current = true;
          clearMenuTimer();
        }
      },
      onBlurCapture: () => {
        if (openMenuRef.current === menuKey) {
          menuFocusWithinRef.current = false;
          scheduleMenuClose(menuHoveredRef.current ? idleDelay : 1200);
        }
      },
    };
  };

  return (
    <div
      ref={stageRef}
      className={`video-stage ${theaterMode ? 'theater' : ''} ${
        isFullscreen ? 'is-fullscreen' : ''
      } ${isNativeFs ? 'native-fullscreen' : ''} ${
        !showControls && !loadingStream && !streamError ? 'controls-hidden' : ''
      }`}
      onMouseMove={(e) => {
        const prev = lastMousePosRef.current;
        if (prev && prev.x === e.clientX && prev.y === e.clientY) {
          return;
        }
        lastMousePosRef.current = { x: e.clientX, y: e.clientY };
        bumpControls(2200);
      }}
      onMouseLeave={() => {
        controlsHoveredRef.current = false;
        lastMousePosRef.current = null;
        if (!pausedRef.current && openMenuRef.current === null) {
          clearControlsTimer();
          setControlsVisible(false);
        }
      }}
      onClick={() => {
        if (openMenu) {
          setOpenMenu(null);
        } else {
          bumpControls(2200);
        }
      }}
      onDoubleClick={toggleFullscreen}
    >
      <video
        ref={videoRef}
        className="video-element"
        playsInline
        onPlaying={() => {
          setLoadingStream(false);
          setPaused(false);
        }}
        onWaiting={() => setLoadingStream(true)}
        onPause={() => setPaused(true)}
        onPlay={() => setPaused(false)}
      />

      <DanmuCanvas
        ref={danmuRef}
        enabled={settings.danmuEnabled}
        paused={paused}
        settings={settings}
      />

      {(autoplayMutedNotice || rateNotice) && (
        <div className="video-top-banners" onClick={(e) => e.stopPropagation()}>
          {autoplayMutedNotice && (
            <button
              type="button"
              className="unmute-banner"
              onClick={toggleMute}
            >
              <VolumeX size={15} />
              浏览器限制自动有声播放，点击恢复声音
            </button>
          )}

          {rateNotice && (
            <div
              className="rate-notice-banner"
              onMouseEnter={() => {
                rateNoticeHoveredRef.current = true;
                if (rateNoticeTimerRef.current !== null) {
                  window.clearTimeout(rateNoticeTimerRef.current);
                  rateNoticeTimerRef.current = null;
                }
              }}
              onMouseLeave={() => {
                rateNoticeHoveredRef.current = false;
                if (rateNotice) {
                  rateNoticeTimerRef.current = window.setTimeout(() => {
                    rateNoticeTimerRef.current = null;
                    if (!rateNoticeHoveredRef.current) {
                      setRateNotice(null);
                    }
                  }, 2500);
                }
              }}
            >
              <span>{rateNotice.text}</span>
              {rateNotice.needsLogin && (
                <button
                  type="button"
                  className="rate-notice-login-btn"
                  onClick={() => {
                    onOpenLogin();
                  }}
                >
                  立即登录
                </button>
              )}
              <button
                type="button"
                className="rate-notice-close"
                onClick={() => setRateNotice(null)}
                aria-label="关闭提示"
              >
                <X size={13} />
              </button>
            </div>
          )}
        </div>
      )}

      {(loadingStream || streamError) && (
        <div className="video-overlay-center">
          {streamError ? (
            <>
              <div style={{ fontSize: 15, fontWeight: 600 }}>视频流加载失败</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{streamError}</div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={(e) => {
                  e.stopPropagation();
                  setReloadNonce((n) => n + 1);
                }}
              >
                <RefreshCw size={14} />
                重新拉流
              </button>
            </>
          ) : (
            <>
              <Loader2 size={30} className="spin" style={{ color: 'var(--accent-live)' }} />
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>正在连接直播流…</div>
            </>
          )}
        </div>
      )}

      <div
        ref={controlsRef}
        className={`player-controls ${showControls ? 'visible' : ''}`}
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={() => {
          controlsHoveredRef.current = true;
          clearControlsTimer();
          setControlsVisible(true);
        }}
        onMouseLeave={() => {
          controlsHoveredRef.current = false;
          scheduleControlsHide(1600);
        }}
      >
        <div className="controls-group">
          <button
            type="button"
            className="ctrl-btn"
            onClick={togglePlay}
            title={paused ? '播放 (Space)' : '暂停 (Space)'}
            aria-label={paused ? '播放' : '暂停'}
          >
            {paused ? <Play size={17} /> : <Pause size={17} />}
          </button>

          <button
            type="button"
            className="ctrl-btn"
            onClick={() => setReloadNonce((n) => n + 1)}
            title="刷新直播流 (R)"
            aria-label="刷新直播流"
          >
            <RefreshCw size={15} />
          </button>

          <div className="volume-wrap">
            <button
              type="button"
              className="ctrl-btn"
              onClick={toggleMute}
              title="静音 (M)"
              aria-label="静音切换"
            >
              {settings.muted || autoplayMutedNotice || settings.volume === 0 ? (
                <VolumeX size={17} />
              ) : (
                <Volume2 size={17} />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={settings.muted || autoplayMutedNotice ? 0 : Math.round(settings.volume * 100)}
              onChange={(e) => {
                const vol = Number(e.target.value) / 100;
                setAutoplayMutedNotice(false);
                onPatchSettings({ volume: vol, muted: vol === 0 });
              }}
              className="volume-slider"
              aria-label="音量"
            />
          </div>

          <span className="ctrl-live-pill">
            <span className="live-dot" />
            LIVE
          </span>
        </div>

        <div className="controls-group">
          {/* Danmu toggle + settings */}
          <button
            type="button"
            className={`ctrl-btn ${settings.danmuEnabled ? 'active' : ''}`}
            onClick={() => onPatchSettings({ danmuEnabled: !settings.danmuEnabled })}
            title="开关屏幕弹幕 (D)"
            aria-label="开关屏幕弹幕"
          >
            {settings.danmuEnabled ? <MessageSquare size={16} /> : <MessageSquareOff size={16} />}
            <span>弹幕</span>
          </button>

          <div className="ctrl-menu-wrap" {...getMenuHandlers('danmu')}>
            <button
              type="button"
              className={`ctrl-btn ${openMenu === 'danmu' ? 'active' : ''}`}
              onClick={() => setOpenMenu((m) => (m === 'danmu' ? null : 'danmu'))}
              title="弹幕设置"
              aria-label="弹幕设置"
            >
              <Settings size={15} />
            </button>

            {openMenu === 'danmu' && (
              <DanmuSettingsPopover
                settings={settings}
                blockedKeywords={blockedKeywords}
                onPatchSettings={onPatchSettings}
                onSaveKeywords={onSaveKeywords}
              />
            )}
          </div>

          {/* Quality rate selector */}
          {streamInfo && streamInfo.rates.length > 0 && (
            <div className="ctrl-menu-wrap" {...getMenuHandlers('rate')}>
              <button
                type="button"
                className={`ctrl-btn ${openMenu === 'rate' ? 'active' : ''}`}
                onClick={() => setOpenMenu((m) => (m === 'rate' ? null : 'rate'))}
              >
                {currentRateLabel}
              </button>
              {openMenu === 'rate' && (
                <div className="ctrl-popover ctrl-popover-rate">
                  {streamInfo.rates.map((r) => {
                    const isSelected = (streamInfo.rate ?? selectedRate) === r.rate;
                    const needsLogin = !isLoggedIn && requiresLoginForRate(r, r.rate);
                    return (
                      <button
                        key={r.rate}
                        type="button"
                        className={`menu-option ${isSelected ? 'selected' : ''}`}
                        onClick={() => {
                          setOpenMenu(null);
                          if (r.rate === streamInfo.rate && r.rate === selectedRate) {
                            return;
                          }
                          if (r.rate === selectedRate) {
                            setReloadNonce((n) => n + 1);
                            return;
                          }
                          setSelectedRate(r.rate);
                          onPatchSettings({ preferredRate: r.rate });
                        }}
                      >
                        <span>{r.name}</span>
                        {needsLogin && <span className="rate-lock-tag">需登录</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* CDN selector */}
          {streamInfo && streamInfo.cdns.length > 0 && (
            <div className="ctrl-menu-wrap" {...getMenuHandlers('cdn')}>
              <button
                type="button"
                className={`ctrl-btn ${openMenu === 'cdn' ? 'active' : ''}`}
                onClick={() => setOpenMenu((m) => (m === 'cdn' ? null : 'cdn'))}
              >
                {currentCdnLabel}
              </button>
              {openMenu === 'cdn' && (
                <div className="ctrl-popover">
                  {streamInfo.cdns.map((c) => (
                    <button
                      key={c.cdn}
                      type="button"
                      className={`menu-option ${activeCdn === c.cdn ? 'selected' : ''}`}
                      onClick={() => {
                        setSelectedCdn(c.cdn);
                        setOpenMenu(null);
                      }}
                    >
                      <span>{c.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            className="ctrl-btn"
            onClick={togglePip}
            title="画中画"
            aria-label="画中画"
          >
            <PictureInPicture2 size={16} />
          </button>

          <button
            type="button"
            className="ctrl-btn"
            onClick={onToggleTheater}
            title={theaterMode ? '显示弹幕侧栏 (T)' : '剧场模式 (T)'}
            aria-label="切换剧场模式"
          >
            {theaterMode ? <PanelRightOpen size={16} /> : <PanelRightClose size={16} />}
          </button>

          <button
            type="button"
            className="ctrl-btn"
            onClick={toggleFullscreen}
            title="全屏 (F)"
            aria-label="全屏切换"
          >
            {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          </button>
        </div>
      </div>
    </div>
  );
}
