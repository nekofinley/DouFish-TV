import { HeartOff, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { fetchFavoritesLiveStatus } from '../api/client';
import type { FavoriteLiveRoom, RoomSummary, SavedRoom } from '../types/douyu';
import { RoomCard } from './RoomCard';

interface FollowingViewProps {
  favorites: SavedRoom[];
  refreshTick: number;
  onSelectRoom: (room: RoomSummary) => void;
  onRemoveFavorite: (rid: string) => void;
}

export function FollowingView({
  favorites,
  refreshTick,
  onSelectRoom,
  onRemoveFavorite,
}: FollowingViewProps) {
  const [liveRooms, setLiveRooms] = useState<FavoriteLiveRoom[]>([]);
  const [loading, setLoading] = useState(false);

  const checkLive = useCallback(async () => {
    if (favorites.length === 0) {
      setLiveRooms([]);
      return;
    }
    setLoading(true);
    try {
      const data = await fetchFavoritesLiveStatus();
      setLiveRooms(data.favorites);
    } catch {
      setLiveRooms(
        favorites.map((f) => ({
          ...f,
          hot: '',
          isLive: false,
          isLoop: false,
        })),
      );
    } finally {
      setLoading(false);
    }
  }, [favorites]);

  useEffect(() => {
    checkLive();
  }, [checkLive, refreshTick]);

  if (favorites.length === 0) {
    return (
      <div className="state-panel">
        <h3>还没有关注任何主播</h3>
        <p>进入任意直播间后点击右上角“关注”，即可在这里集中查看开播状态。</p>
      </div>
    );
  }

  const online = liveRooms.filter((r) => r.isLive);
  const offline = liveRooms.filter((r) => !r.isLive);

  return (
    <div>
      <div className="section-header">
        <h2 className="section-title">
          我的关注
          <span className="count-pill tabular">
            {online.length} 位正在直播 / 共 {favorites.length} 位
          </span>
        </h2>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={checkLive}
          disabled={loading}
        >
          <RefreshCw size={13} className={loading ? 'spin' : ''} />
          {loading ? '正在刷新状态…' : '刷新开播状态'}
        </button>
      </div>

      {online.length > 0 && (
        <section style={{ marginBottom: 28 }}>
          <h3 style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--status-online)' }}>
            正在直播 ({online.length})
          </h3>
          <div className="room-grid">
            {online.map((room) => (
              <div key={room.rid} style={{ position: 'relative' }}>
                <RoomCard
                  room={{
                    rid: room.rid,
                    title: room.title,
                    nickname: room.nickname,
                    avatar: room.avatar,
                    cover: room.cover,
                    hot: room.hot,
                    categoryName: room.categoryName,
                    cid2: 0,
                    isLive: true,
                  }}
                  onSelect={onSelectRoom}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ position: 'absolute', right: 8, bottom: 12 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveFavorite(room.rid);
                  }}
                  title="取消关注"
                >
                  <HeartOff size={13} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {offline.length > 0 && (
        <section>
          <h3 style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--text-secondary)' }}>
            暂未开播 ({offline.length})
          </h3>
          <div className="room-grid">
            {offline.map((room) => (
              <div key={room.rid} style={{ position: 'relative' }}>
                <RoomCard
                  room={{
                    rid: room.rid,
                    title: room.title,
                    nickname: room.nickname,
                    avatar: room.avatar,
                    cover: room.cover,
                    hot: room.hot,
                    categoryName: room.categoryName,
                    cid2: 0,
                    isLive: false,
                  }}
                  onSelect={onSelectRoom}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ position: 'absolute', right: 8, bottom: 12 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveFavorite(room.rid);
                  }}
                  title="取消关注"
                >
                  <HeartOff size={13} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
