import { Flame } from 'lucide-react';
import { formatHot } from '../api/client';
import type { RoomSummary } from '../types/douyu';

interface RoomCardProps {
  room: RoomSummary;
  onSelect: (room: RoomSummary) => void;
  extraMeta?: string;
}

export function RoomCard({ room, onSelect, extraMeta }: RoomCardProps) {
  const hasHot = room.hot !== '' && room.hot !== undefined && room.hot !== null;

  return (
    <button
      type="button"
      className="room-card"
      onClick={() => onSelect(room)}
    >
      <div className="room-cover-wrap">
        {room.cover ? (
          <img
            src={room.cover}
            alt={room.title}
            className="room-cover"
            loading="lazy"
            referrerPolicy="no-referrer"
          />
        ) : null}

        {room.categoryName && (
          <span className="room-badge-top-left">{room.categoryName}</span>
        )}

        <span className={`room-live-tag ${room.isLive ? '' : 'offline'}`}>
          <span className="live-dot" />
          {room.isLive ? 'LIVE' : '未开播'}
        </span>

        {extraMeta ? (
          <span className="room-heat-badge">{extraMeta}</span>
        ) : hasHot ? (
          <span className="room-heat-badge">
            <Flame size={11} />
            {formatHot(room.hot)}
          </span>
        ) : null}
      </div>

      <div className="room-card-body">
        {room.avatar ? (
          <img
            src={room.avatar}
            alt={room.nickname}
            className="room-avatar"
            loading="lazy"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="room-avatar" />
        )}
        <div className="room-meta">
          <div className="room-title" title={room.title}>
            {room.title || `${room.nickname} 的直播间`}
          </div>
          <div className="room-nick">
            {room.nickname || `房间 ${room.rid}`} · <span className="tabular">#{room.rid}</span>
          </div>
        </div>
      </div>
    </button>
  );
}
