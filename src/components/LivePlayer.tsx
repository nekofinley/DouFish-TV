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
} from 'lucide-react';
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { fetchRoomStream } from '../api/client';
import type { PlayerSettings, StreamInfo } from '../types/douyu';
import { DanmuCanvas, type DanmuCanvasHandle } from './DanmuCanvas';
import { DanmuSettingsPopover } from './DanmuSettingsPopover';

interface LivePlayerProps {
  rid: string;
  settings: PlayerSettings;
  blockedKeywords: string[];
  theaterMode: boolean;
  danmuRef: RefObject<DanmuCanvasHandle | null>;
  onToggleTheater: () => void;
  onPatchSettings: (partial: Partial<PlayerSettings>) => void;
  onSaveKeywords: (keywords: string[]) => void;
}

export function LivePlayer({
  rid,
  settings,
  blockedKeywords,
  theaterMode,
  danmuRef,
  onToggleTheater,
  onPatchSettings,
  onSaveKeywords,
}: LivePlayerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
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
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [openMenu, setOpenMenu] = useState<'rate' | 'cdn' | 'danmu' | null>(null);

  const hideTimerRef = useRef<number | null>(null);

  const bumpControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
    }
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 2800);
  }, []);

  useEffect(() => {
    setSelectedCdn('');
    setSelectedRate(settings.preferredRate);
    setOpenMenu(null);
    setAutoplayMutedNotice(false);
  }, [rid, settings.preferredRate]);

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
        if (!selectedCdn && info.cdn) {
          setSelectedCdn(info.cdn);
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
        video.volume = settings.volume;
        video.muted = settings.muted;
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
  }, [rid, selectedCdn, selectedRate, reloadNonce]);

  // Sync volume/mute onto video element
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = settings.volume;
    if (!autoplayMutedNotice) {
      video.muted = settings.muted;
    }
  }, [settings.volume, settings.muted, autoplayMutedNotice]);

  // Track fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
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

  const toggleFullscreen = useCallback(() => {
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
      } else if (key === 'm') {
        toggleMute();
      } else if (key === 'f') {
        toggleFullscreen();
      } else if (key === 't') {
        onToggleTheater();
      } else if (key === 'd') {
        onPatchSettings({ danmuEnabled: !settings.danmuEnabled });
      } else if (key === 'r') {
        setReloadNonce((n) => n + 1);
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
    settings.danmuEnabled,
  ]);

  const currentRateLabel =
    streamInfo?.rates.find((r) => r.rate === (streamInfo?.rate ?? selectedRate))?.name ?? '原画';
  const currentCdnLabel =
    streamInfo?.cdns.find((c) => c.cdn === (selectedCdn || streamInfo?.cdn))?.name ?? '默认线路';

  return (
    <div
      ref={stageRef}
      className={`video-stage ${theaterMode ? 'theater' : ''}`}
      onMouseMove={bumpControls}
      onClick={() => {
        if (openMenu) {
          setOpenMenu(null);
        } else {
          bumpControls();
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

      {autoplayMutedNotice && (
        <button
          type="button"
          className="unmute-banner"
          onClick={(e) => {
            e.stopPropagation();
            toggleMute();
          }}
        >
          <VolumeX size={15} />
          浏览器限制自动有声播放，点击恢复声音
        </button>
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
        className={`player-controls ${controlsVisible || paused || openMenu ? 'visible' : ''}`}
        onClick={(e) => e.stopPropagation()}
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

          <div className="ctrl-menu-wrap">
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
            <div className="ctrl-menu-wrap">
              <button
                type="button"
                className={`ctrl-btn ${openMenu === 'rate' ? 'active' : ''}`}
                onClick={() => setOpenMenu((m) => (m === 'rate' ? null : 'rate'))}
              >
                {currentRateLabel}
              </button>
              {openMenu === 'rate' && (
                <div className="ctrl-popover">
                  {streamInfo.rates.map((r) => (
                    <button
                      key={r.rate}
                      type="button"
                      className={`menu-option ${
                        (streamInfo.rate ?? selectedRate) === r.rate ? 'selected' : ''
                      }`}
                      onClick={() => {
                        setSelectedRate(r.rate);
                        onPatchSettings({ preferredRate: r.rate });
                        setOpenMenu(null);
                      }}
                    >
                      <span>{r.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* CDN selector */}
          {streamInfo && streamInfo.cdns.length > 0 && (
            <div className="ctrl-menu-wrap">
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
                      className={`menu-option ${
                        (selectedCdn || streamInfo.cdn) === c.cdn ? 'selected' : ''
                      }`}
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
