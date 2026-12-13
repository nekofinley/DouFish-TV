import { Trash2 } from 'lucide-react';
import { formatRelativeTime } from '../api/client';
import type { HistoryEntry, RoomSummary } from '../types/douyu';
import { RoomCard } from './RoomCard';

interface HistoryViewProps {
  history: HistoryEntry[];
  onSelectRoom: (room: RoomSummary) => void;
  onClearHistory: () => void;
}

export function HistoryView({ history, onSelectRoom, onClearHistory }: HistoryViewProps) {
  if (history.length === 0) {
    return (
      <div className="state-panel">
        <h3>暂无观看记录</h3>
        <p>观看过的直播间会按时间顺序记录在这里，方便下次快速回到现场。</p>
      </div>
    );
  }

  return (
    <div>
      <div className="section-header">
        <h2 className="section-title">
          最近观看
          <span className="count-pill tabular">{history.length}</span>
        </h2>
        <button type="button" className="btn btn-danger-ghost btn-sm" onClick={onClearHistory}>
          <Trash2 size={13} />
          清空历史
        </button>
      </div>

      <div className="room-grid">
        {history.map((item) => (
          <RoomCard
            key={item.rid}
            room={{
              rid: item.rid,
              title: item.title,
              nickname: item.nickname,
              avatar: item.avatar,
              cover: item.cover,
              hot: '',
              categoryName: item.categoryName,
              cid2: 0,
              isLive: true,
            }}
            extraMeta={formatRelativeTime(item.watchedAt)}
            onSelect={onSelectRoom}
          />
        ))}
      </div>
    </div>
  );
}
