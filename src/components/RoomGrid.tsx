import { Loader2 } from 'lucide-react';
import type { RoomSummary } from '../types/douyu';
import { RoomCard } from './RoomCard';

interface RoomGridProps {
  rooms: RoomSummary[];
  loading: boolean;
  loadingMore?: boolean;
  hasMore?: boolean;
  error?: string | null;
  emptyTitle?: string;
  emptyDescription?: string;
  onSelectRoom: (room: RoomSummary) => void;
  onLoadMore?: () => void;
  onRetry?: () => void;
}

export function RoomGrid({
  rooms,
  loading,
  loadingMore,
  hasMore,
  error,
  emptyTitle = '暂无直播间',
  emptyDescription = '当前条件下没有找到正在开播的房间。',
  onSelectRoom,
  onLoadMore,
  onRetry,
}: RoomGridProps) {
  if (loading && rooms.length === 0) {
    return (
      <div className="room-grid" aria-label="加载中">
        {Array.from({ length: 12 }).map((_, i) => (
          <div key={i} className="room-card" style={{ pointerEvents: 'none' }}>
            <div className="room-cover-wrap skeleton" />
            <div className="room-card-body">
              <div className="room-avatar skeleton" />
              <div className="room-meta">
                <div
                  className="skeleton"
                  style={{ height: 14, borderRadius: 4, marginBottom: 6, width: '85%' }}
                />
                <div className="skeleton" style={{ height: 12, borderRadius: 4, width: '50%' }} />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (error && rooms.length === 0) {
    return (
      <div className="state-panel">
        <h3>加载失败</h3>
        <p>{error}</p>
        {onRetry && (
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            重试加载
          </button>
        )}
      </div>
    );
  }

  if (rooms.length === 0) {
    return (
      <div className="state-panel">
        <h3>{emptyTitle}</h3>
        <p>{emptyDescription}</p>
      </div>
    );
  }

  return (
    <>
      <div className="room-grid">
        {rooms.map((room) => (
          <RoomCard key={room.rid} room={room} onSelect={onSelectRoom} />
        ))}
      </div>

      {hasMore && onLoadMore && (
        <div className="load-more-row">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onLoadMore}
            disabled={loadingMore}
          >
            {loadingMore && <Loader2 size={15} className="spin" />}
            {loadingMore ? '正在加载…' : '加载更多直播间'}
          </button>
        </div>
      )}
    </>
  );
}
