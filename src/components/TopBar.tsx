import {
  ArrowRight,
  ChevronDown,
  LogIn,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { AuthStatus } from '../types/douyu';

interface TopBarProps {
  auth: AuthStatus;
  onToggleSidebar: () => void;
  onGoHome: () => void;
  onSearch: (kw: string) => void;
  onOpenRoom: (rid: string) => void;
  onOpenLogin: () => void;
  onLogout: () => void;
  onSyncFollows: () => Promise<void>;
  syncingFollows?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
}

export function TopBar({
  auth,
  onToggleSidebar,
  onGoHome,
  onSearch,
  onOpenRoom,
  onOpenLogin,
  onLogout,
  onSyncFollows,
  syncingFollows,
  onRefresh,
  refreshing,
}: TopBarProps) {
  const [query, setQuery] = useState('');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuTimerRef = useRef<number | null>(null);
  const trimmed = query.trim();
  const isNumericRid = /^\d{2,12}$/.test(trimmed);

  const clearMenuTimer = useCallback(() => {
    if (menuTimerRef.current !== null) {
      window.clearTimeout(menuTimerRef.current);
      menuTimerRef.current = null;
    }
  }, []);

  const scheduleMenuClose = useCallback(
    (delay: number) => {
      clearMenuTimer();
      menuTimerRef.current = window.setTimeout(() => {
        menuTimerRef.current = null;
        setAccountMenuOpen(false);
      }, delay);
    },
    [clearMenuTimer],
  );

  useEffect(() => {
    if (!accountMenuOpen) {
      clearMenuTimer();
      return;
    }
    scheduleMenuClose(5000);

    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearMenuTimer();
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [accountMenuOpen, clearMenuTimer, scheduleMenuClose]);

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

        {auth.loggedIn && auth.user ? (
          <div
            className="account-menu-wrap"
            ref={menuRef}
            onMouseEnter={() => {
              if (accountMenuOpen) scheduleMenuClose(5000);
            }}
            onMouseMove={() => {
              if (accountMenuOpen) scheduleMenuClose(5000);
            }}
            onMouseLeave={() => {
              if (accountMenuOpen) scheduleMenuClose(1500);
            }}
          >
            <button
              type="button"
              className="account-chip"
              onClick={() => setAccountMenuOpen((o) => !o)}
              aria-expanded={accountMenuOpen}
              title={`已登录：${auth.user.nickname}`}
            >
              {auth.user.avatar ? (
                <img
                  src={auth.user.avatar}
                  alt={auth.user.nickname}
                  className="account-avatar"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span className="account-avatar-fallback">
                  {auth.user.nickname.slice(0, 1).toUpperCase()}
                </span>
              )}
              <span className="account-name">{auth.user.nickname}</span>
              <ChevronDown size={13} />
            </button>

            {accountMenuOpen && (
              <div className="account-popover">
                <div className="account-popover-header">
                  <div className="account-popover-nick">{auth.user.nickname}</div>
                  <div className="account-popover-uid tabular">UID: {auth.user.uid}</div>
                </div>
                <button
                  type="button"
                  className="menu-option"
                  disabled={syncingFollows}
                  onClick={async () => {
                    await onSyncFollows();
                    setAccountMenuOpen(false);
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <UserCheck size={14} />
                    {syncingFollows ? '正在同步关注…' : '同步斗鱼关注'}
                  </span>
                </button>
                <button
                  type="button"
                  className="menu-option danger"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    onLogout();
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <LogOut size={14} />
                    退出登录
                  </span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onOpenLogin}
            title="登录斗鱼账号解锁原画/蓝光画质"
          >
            <LogIn size={14} />
            <span>登录</span>
          </button>
        )}
      </div>
    </header>
  );
}
