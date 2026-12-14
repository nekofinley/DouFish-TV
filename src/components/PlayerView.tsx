import {
  ArrowLeft,
  Check,
  Copy,
  Flame,
  Heart,
  Info,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchRoomDetail, formatHot } from '../api/client';
import { useDanmu } from '../hooks/useDanmu';
import type { PlayerSettings, RoomDetail, SavedRoom } from '../types/douyu';
import type { DanmuCanvasHandle } from './DanmuCanvas';
import { DanmuChatPanel } from './DanmuChatPanel';
import { LivePlayer } from './LivePlayer';

interface PlayerViewProps {
  rid: string;
  settings: PlayerSettings;
  blockedKeywords: string[];
  isLoggedIn: boolean;
  authKey: string;
  isFavorite: (rid: string) => boolean;
  onBack: () => void;
  onToggleFavorite: (room: Omit<SavedRoom, 'addedAt'>) => void;
  onRecordHistory: (room: Omit<SavedRoom, 'addedAt'>) => void;
  onPatchSettings: (partial: Partial<PlayerSettings>) => void;
  onSaveKeywords: (keywords: string[]) => void;
  onOpenLogin: () => void;
}

export function PlayerView({
  rid,
  settings,
  blockedKeywords,
  isLoggedIn,
  authKey,
  isFavorite,
  onBack,
  onToggleFavorite,
  onRecordHistory,
  onPatchSettings,
  onSaveKeywords,
  onOpenLogin,
}: PlayerViewProps) {
  const [detail, setDetail] = useState<RoomDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);

  const danmuCanvasRef = useRef<DanmuCanvasHandle | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const info = await fetchRoomDetail(rid);
      setDetail(info);
      onRecordHistory({
        rid: info.rid,
        title: info.title,
        nickname: info.nickname,
        avatar: info.avatar,
        cover: info.cover,
        categoryName: info.categoryName,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [rid, onRecordHistory]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const activeRid = detail?.rid || rid;
  const danmuActive = Boolean(detail?.isLive);

  const { messages, status, clearMessages } = useDanmu(
    activeRid,
    danmuActive,
    blockedKeywords,
    settings.showEnterMessages,
    (msg) => {
      danmuCanvasRef.current?.push(msg.text, msg.color);
    },
  );

  const handleCopyRid = async () => {
    try {
      await navigator.clipboard.writeText(activeRid);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  if (loading && !detail) {
    return (
      <div className="content-scroll">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
          <ArrowLeft size={14} />
          返回列表
        </button>
        <div className="state-panel" style={{ marginTop: 18 }}>
          <Loader2 size={28} className="spin" style={{ color: 'var(--accent-primary)' }} />
          <p style={{ marginTop: 10 }}>正在读取房间 {rid} 信息…</p>
        </div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="content-scroll">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
          <ArrowLeft size={14} />
          返回列表
        </button>
        <div className="state-panel" style={{ marginTop: 18 }}>
          <h3>无法打开直播间 {rid}</h3>
          <p>{error || '房间信息解析失败'}</p>
          <button type="button" className="btn btn-primary" onClick={loadDetail}>
            重试连接
          </button>
        </div>
      </div>
    );
  }

  const faved = isFavorite(detail.rid);

  return (
    <div className="player-workspace">
      <div className="player-main">
        <div className="player-topbar">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onBack}
            title="返回浏览"
          >
            <ArrowLeft size={14} />
            返回
          </button>

          <div className="player-topbar-meta">
            {detail.categoryName && (
              <span className="hero-cate-tag">{detail.categoryName}</span>
            )}
            <button
              type="button"
              onClick={handleCopyRid}
              className="btn btn-ghost btn-sm tabular"
              title="复制房间号"
            >
              房间 #{detail.rid}
              {copied ? <Check size={12} color="var(--status-online)" /> : <Copy size={12} />}
            </button>
          </div>
        </div>

        {detail.isLive ? (
          <LivePlayer
            rid={detail.rid}
            settings={settings}
            blockedKeywords={blockedKeywords}
            theaterMode={theaterMode}
            isLoggedIn={isLoggedIn}
            authKey={authKey}
            danmuRef={danmuCanvasRef}
            onToggleTheater={() => setTheaterMode((v) => !v)}
            onPatchSettings={onPatchSettings}
            onSaveKeywords={onSaveKeywords}
            onOpenLogin={onOpenLogin}
          />
        ) : (
          <div className="video-stage">
            {detail.cover && (
              <img
                src={detail.cover}
                alt={detail.title}
                className="video-element"
                style={{ opacity: 0.2 }}
                referrerPolicy="no-referrer"
              />
            )}
            <div className="video-overlay-center">
              <div style={{ fontSize: 18, fontWeight: 600 }}>主播暂未开播</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                {detail.nickname} 当前休息中，你可以关注主播或稍后重新检测。
              </div>
              <button type="button" className="btn btn-primary" onClick={loadDetail}>
                <RefreshCw size={14} />
                重新检测开播
              </button>
            </div>
          </div>
        )}

        <div className="player-below-info">
          <h1 className="player-watch-title">
            {detail.title || `${detail.nickname} 的直播间`}
          </h1>

          <div className="player-channel-row">
            <div className="player-channel-left">
              {detail.avatar && (
                <img
                  src={detail.avatar}
                  alt={detail.nickname}
                  className="player-avatar"
                  referrerPolicy="no-referrer"
                />
              )}

              <div>
                <div style={{ fontSize: 14.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                  {detail.nickname}
                </div>
                <div className="player-room-meta">
                  {detail.isLive ? (
                    <span className={`status-chip ${detail.isLoop ? 'loop' : 'live'}`}>
                      <span className="live-dot" />
                      {detail.isLoop ? '视频轮播' : 'LIVE'}
                    </span>
                  ) : (
                    <span className="status-chip offline">未开播</span>
                  )}

                  {detail.hot && (
                    <span className="room-heat">
                      <Flame size={12} color="var(--accent-live)" />
                      {formatHot(detail.hot)} 热度
                    </span>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              className={`btn btn-sm ${faved ? 'btn-secondary' : 'btn-primary'}`}
              onClick={() =>
                onToggleFavorite({
                  rid: detail.rid,
                  title: detail.title,
                  nickname: detail.nickname,
                  avatar: detail.avatar,
                  cover: detail.cover,
                  categoryName: detail.categoryName,
                })
              }
            >
              <Heart size={14} fill={faved ? 'currentColor' : 'none'} />
              {faved ? '已关注' : '关注'}
            </button>
          </div>

          {detail.notice && (
            <div className="room-notice-box">
              <Info size={15} style={{ flexShrink: 0, marginTop: 2, color: 'var(--text-secondary)' }} />
              <span>{detail.notice}</span>
            </div>
          )}
        </div>
      </div>

      {!theaterMode && (
        <DanmuChatPanel
          messages={messages}
          status={danmuActive ? status : 'error'}
          onClear={() => {
            clearMessages();
            danmuCanvasRef.current?.clear();
          }}
        />
      )}
    </div>
  );
}
