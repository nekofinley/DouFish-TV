import { ArrowRight, Menu, RefreshCw, Search, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';

interface TopBarProps {
  onToggleSidebar: () => void;
  onGoHome: () => void;
  onSearch: (kw: string) => void;
  onOpenRoom: (rid: string) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
}

export function TopBar({
  onToggleSidebar,
  onGoHome,
  onSearch,
  onOpenRoom,
  onRefresh,
  refreshing,
}: TopBarProps) {
  const [query, setQuery] = useState('');
  const trimmed = query.trim();
  const isNumericRid = /^\d{2,12}$/.test(trimmed);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!trimmed) return;
    onSearch(trimmed);
  };

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="icon-btn"
          onClick={onToggleSidebar}
          title="展开 / 收起导航"
          aria-label="展开或收起导航栏"
        >
          <Menu size={19} />
        </button>

        <button
          type="button"
          className="brand-btn"
          onClick={onGoHome}
          title="返回热门直播首页"
        >
          <span className="brand-mark" aria-hidden="true">
            TV
          </span>
          <span className="brand-name">DouFish</span>
        </button>
      </div>

      <div className="topbar-center">
        <form className="search-form" onSubmit={handleSubmit}>
          <div className="search-combo">
            <div className="search-input-wrap">
              <Search size={15} className="search-icon" />
              <input
                type="text"
                className="search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索主播、游戏或输入房间号 (如 6657)"
                aria-label="搜索主播、游戏或房间号"
              />
              {query && (
                <button
                  type="button"
                  className="search-clear"
                  onClick={() => setQuery('')}
                  aria-label="清空搜索"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <button type="submit" className="search-submit-btn" aria-label="搜索">
              <Search size={14} />
              <span>搜索</span>
            </button>
          </div>

          {isNumericRid && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onOpenRoom(trimmed)}
              title={`直接进入房间 ${trimmed}`}
            >
              直达 {trimmed}
              <ArrowRight size={14} />
            </button>
          )}
        </form>
      </div>

      <div className="topbar-right">
        {onRefresh && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onRefresh}
            disabled={refreshing}
            title="刷新列表"
            aria-label="刷新当前列表"
          >
            <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
            <span>刷新</span>
          </button>
        )}
      </div>
    </header>
  );
}
