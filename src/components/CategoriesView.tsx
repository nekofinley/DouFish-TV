import { ArrowLeft, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchCategories, fetchCategoryRooms } from '../api/client';
import type { Category1, Category2, RoomSummary } from '../types/douyu';
import { RoomGrid } from './RoomGrid';

interface CategoriesViewProps {
  refreshTick: number;
  onSelectRoom: (room: RoomSummary) => void;
}

export function CategoriesView({ refreshTick, onSelectRoom }: CategoriesViewProps) {
  const [cate1, setCate1] = useState<Category1[]>([]);
  const [cate2, setCate2] = useState<Category2[]>([]);
  const [selectedCate1, setSelectedCate1] = useState<number | 'all'>('all');
  const [filterText, setFilterText] = useState('');
  const [loadingCates, setLoadingCates] = useState(true);
  const [cateError, setCateError] = useState<string | null>(null);

  const [activeCate2, setActiveCate2] = useState<Category2 | null>(null);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [roomsError, setRoomsError] = useState<string | null>(null);

  const loadCategories = useCallback(async () => {
    setLoadingCates(true);
    setCateError(null);
    try {
      const data = await fetchCategories();
      setCate1(data.cate1);
      setCate2(data.cate2);
    } catch (err) {
      setCateError((err as Error).message);
    } finally {
      setLoadingCates(false);
    }
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  const loadCategoryRooms = useCallback(
    async (cid2: number, targetPage: number, append: boolean) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoadingRooms(true);
        setRoomsError(null);
      }
      try {
        const data = await fetchCategoryRooms(cid2, targetPage);
        setPage(targetPage);
        setPageCount(data.pageCount);
        setRooms((prev) => (append ? [...prev, ...data.rooms] : data.rooms));
      } catch (err) {
        setRoomsError((err as Error).message);
      } finally {
        setLoadingRooms(false);
        setLoadingMore(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (activeCate2) {
      loadCategoryRooms(activeCate2.cate2Id, 1, false);
    }
  }, [activeCate2, refreshTick, loadCategoryRooms]);

  const filteredCate2 = useMemo(() => {
    const kw = filterText.trim().toLowerCase();
    return cate2.filter((item) => {
      if (selectedCate1 !== 'all' && item.cate1Id !== selectedCate1) {
        return false;
      }
      if (kw && !item.cate2Name.toLowerCase().includes(kw) && !item.shortName.toLowerCase().includes(kw)) {
        return false;
      }
      return true;
    });
  }, [cate2, selectedCate1, filterText]);

  if (activeCate2) {
    return (
      <div>
        <div className="section-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setActiveCate2(null);
                setRooms([]);
              }}
            >
              <ArrowLeft size={14} />
              返回分类
            </button>
            <h2 className="section-title">
              {activeCate2.cate2Name}
              <span className="count-pill tabular">{activeCate2.count} 场直播</span>
            </h2>
          </div>
        </div>

        <RoomGrid
          rooms={rooms}
          loading={loadingRooms}
          loadingMore={loadingMore}
          hasMore={page < pageCount}
          error={roomsError}
          onSelectRoom={onSelectRoom}
          onLoadMore={() => loadCategoryRooms(activeCate2.cate2Id, page + 1, true)}
          onRetry={() => loadCategoryRooms(activeCate2.cate2Id, 1, false)}
        />
      </div>
    );
  }

  return (
    <div>
      <div className="section-header">
        <h2 className="section-title">
          游戏与分区
          <span className="count-pill tabular">{filteredCate2.length}</span>
        </h2>

        <div className="search-input-wrap" style={{ width: 240 }}>
          <Search size={14} className="search-icon" />
          <input
            type="text"
            className="search-input"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="筛选分区名称…"
            aria-label="筛选分区名称"
          />
        </div>
      </div>

      <div className="cate-tabs" role="tablist" aria-label="一级分类">
        <button
          type="button"
          className={`cate-pill ${selectedCate1 === 'all' ? 'active' : ''}`}
          onClick={() => setSelectedCate1('all')}
        >
          全部
        </button>
        {cate1.map((c) => (
          <button
            key={c.cate1Id}
            type="button"
            className={`cate-pill ${selectedCate1 === c.cate1Id ? 'active' : ''}`}
            onClick={() => setSelectedCate1(c.cate1Id)}
          >
            {c.cate1Name}
          </button>
        ))}
      </div>

      {loadingCates ? (
        <div className="cate-grid">
          {Array.from({ length: 18 }).map((_, i) => (
            <div key={i} className="cate-card" style={{ pointerEvents: 'none' }}>
              <div className="cate-icon skeleton" />
              <div className="skeleton" style={{ width: '70%', height: 14, borderRadius: 4 }} />
              <div className="skeleton" style={{ width: '40%', height: 11, borderRadius: 4 }} />
            </div>
          ))}
        </div>
      ) : cateError ? (
        <div className="state-panel">
          <h3>分类加载失败</h3>
          <p>{cateError}</p>
          <button type="button" className="btn btn-primary" onClick={loadCategories}>
            重新加载
          </button>
        </div>
      ) : filteredCate2.length === 0 ? (
        <div className="state-panel">
          <h3>没有匹配的分区</h3>
          <p>换个关键词或切换上方大区分类试试。</p>
        </div>
      ) : (
        <div className="cate-grid">
          {filteredCate2.map((item) => (
            <button
              key={item.cate2Id}
              type="button"
              className="cate-card"
              onClick={() => setActiveCate2(item)}
            >
              {item.icon || item.pic ? (
                <img
                  src={item.icon || item.pic}
                  alt={item.cate2Name}
                  className="cate-icon"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="cate-icon" />
              )}
              <span className="cate-name" title={item.cate2Name}>
                {item.cate2Name}
              </span>
              <span className="cate-count tabular">{item.count} 在播</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
