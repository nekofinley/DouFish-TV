import { ArrowRight } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { searchRooms } from '../api/client';
import type { RoomSummary } from '../types/douyu';
import { RoomGrid } from './RoomGrid';

interface SearchViewProps {
  keyword: string;
  refreshTick: number;
  onSelectRoom: (room: RoomSummary) => void;
  onOpenRoomById: (rid: string) => void;
}

export function SearchView({
  keyword,
  refreshTick,
  onSelectRoom,
  onOpenRoomById,
}: SearchViewProps) {
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = keyword.trim();
  const isNumericRid = /^\d{2,12}$/.test(trimmed);

  const runSearch = useCallback(async () => {
    if (!trimmed) {
      setRooms([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await searchRooms(trimmed);
      setRooms(res.rooms);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [trimmed]);

  useEffect(() => {
    runSearch();
  }, [runSearch, refreshTick]);

  return (
    <div>
      <div className="section-header">
        <h2 className="section-title">
          搜索 “{trimmed}”
          {!loading && <span className="count-pill tabular">{rooms.length} 个结果</span>}
        </h2>

        {isNumericRid && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => onOpenRoomById(trimmed)}
          >
            直接进入房间 {trimmed}
            <ArrowRight size={14} />
          </button>
        )}
      </div>

      <RoomGrid
        rooms={rooms}
        loading={loading}
        error={error}
        emptyTitle="没有找到相关直播间"
        emptyDescription="可以尝试输入完整主播昵称、游戏名或直接输入房间号直达。"
        onSelectRoom={onSelectRoom}
        onRetry={runSearch}
      />
    </div>
  );
}
