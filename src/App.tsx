import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchHotRooms, syncDouyuFollows } from './api/client';
import { CategoriesView } from './components/CategoriesView';
import { FeaturedHero } from './components/FeaturedHero';
import { FollowingView } from './components/FollowingView';
import { HistoryView } from './components/HistoryView';
import { LoginModal } from './components/LoginModal';
import { PlayerView } from './components/PlayerView';
import { RoomGrid } from './components/RoomGrid';
import { SearchView } from './components/SearchView';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { useAuth } from './hooks/useAuth';
import { useStore } from './hooks/useStore';
import type { NavTab, RoomSummary } from './types/douyu';

export function App() {
  const {
    store,
    isFavorite,
    toggleFavorite,
    recordHistory,
    clearHistory,
    patchSettings,
    saveBlockedKeywords,
    replaceStore,
  } = useStore();

  const { auth, authKey, applyUser, logout } = useAuth();
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [syncingFollows, setSyncingFollows] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!syncNotice) return;
    const timer = window.setTimeout(() => {
      setSyncNotice(null);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [syncNotice]);

  const [activeTab, setActiveTab] = useState<NavTab>('hot');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [quickFilter, setQuickFilter] = useState<string>('全部');

  // Hot rooms state
  const [hotRooms, setHotRooms] = useState<RoomSummary[]>([]);
  const [hotPage, setHotPage] = useState(1);
  const [hotPageCount, setHotPageCount] = useState(1);
  const [hotLoading, setHotLoading] = useState(true);
  const [hotLoadingMore, setHotLoadingMore] = useState(false);
  const [hotError, setHotError] = useState<string | null>(null);

  const loadHot = useCallback(async (page: number, append: boolean) => {
    if (append) {
      setHotLoadingMore(true);
    } else {
      setHotLoading(true);
      setHotError(null);
    }
    try {
      const data = await fetchHotRooms(page);
      setHotPage(page);
      setHotPageCount(data.pageCount);
      setHotRooms((prev) => (append ? [...prev, ...data.rooms] : data.rooms));
    } catch (err) {
      setHotError((err as Error).message);
    } finally {
      setHotLoading(false);
      setHotLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    loadHot(1, false);
  }, [loadHot, refreshTick]);

  const quickCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of hotRooms) {
      if (!r.categoryName) continue;
      counts.set(r.categoryName, (counts.get(r.categoryName) ?? 0) + 1);
    }
    const top = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([name]) => name);
    return ['全部', ...top];
  }, [hotRooms]);

  const displayedHotRooms = useMemo(() => {
    if (quickFilter === '全部') {
      return hotRooms.length > 5 ? hotRooms.slice(5) : hotRooms;
    }
    return hotRooms.filter((r) => r.categoryName === quickFilter);
  }, [hotRooms, quickFilter]);

  const handleOpenRoom = useCallback((roomOrRid: RoomSummary | string) => {
    const rid = typeof roomOrRid === 'string' ? roomOrRid : roomOrRid.rid;
    setActiveRoomId(rid);
  }, []);

  const handleSelectTab = useCallback((tab: NavTab) => {
    setActiveRoomId(null);
    setActiveTab(tab);
  }, []);

  const handleSearch = useCallback((kw: string) => {
    setSearchKeyword(kw);
    setActiveRoomId(null);
    setActiveTab('search');
  }, []);

  const handleRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  const handleSyncFollows = useCallback(async () => {
    setSyncingFollows(true);
    setSyncNotice(null);
    try {
      const res = await syncDouyuFollows();
      replaceStore(res.store);
      setSyncNotice(
        res.added > 0
          ? `已从斗鱼同步 ${res.synced} 个关注，新增 ${res.added} 位主播`
          : `已检查 ${res.synced} 个斗鱼关注，本地列表已最新`,
      );
    } catch (err) {
      setSyncNotice((err as Error).message || '同步斗鱼关注失败');
    } finally {
      setSyncingFollows(false);
    }
  }, [replaceStore]);

  return (
    <div className="app-root">
      <TopBar
        auth={auth}
        onToggleSidebar={() => setSidebarCollapsed((c) => !c)}
        onGoHome={() => {
          setActiveRoomId(null);
          setActiveTab('hot');
          setQuickFilter('全部');
        }}
        onSearch={handleSearch}
        onOpenRoom={handleOpenRoom}
        onOpenLogin={() => setLoginModalOpen(true)}
        onLogout={logout}
        onSyncFollows={handleSyncFollows}
        syncingFollows={syncingFollows}
        onRefresh={!activeRoomId && activeTab !== 'history' ? handleRefresh : undefined}
        refreshing={activeTab === 'hot' && hotLoading}
      />

      <div className="app-body">
        <Sidebar
          activeTab={activeTab}
          collapsed={activeRoomId ? true : sidebarCollapsed}
          favoriteCount={store.favorites.length}
          inPlayer={Boolean(activeRoomId)}
          onSelectTab={handleSelectTab}
        />

        <div className="main-column">
          {activeRoomId ? (
            <PlayerView
              rid={activeRoomId}
              settings={store.settings}
              blockedKeywords={store.blockedKeywords}
              isLoggedIn={auth.loggedIn}
              authKey={authKey}
              isFavorite={isFavorite}
              onBack={() => setActiveRoomId(null)}
              onToggleFavorite={toggleFavorite}
              onRecordHistory={recordHistory}
              onPatchSettings={patchSettings}
              onSaveKeywords={saveBlockedKeywords}
              onOpenLogin={() => setLoginModalOpen(true)}
            />
          ) : (
            <main className="content-scroll">
              {activeTab === 'hot' && (
                <>
                  {quickCategories.length > 1 && (
                    <div className="quick-filter-bar" role="tablist" aria-label="快捷分区筛选">
                      {quickCategories.map((cate) => (
                        <button
                          key={cate}
                          type="button"
                          role="tab"
                          aria-selected={quickFilter === cate}
                          className={`filter-chip ${quickFilter === cate ? 'active' : ''}`}
                          onClick={() => setQuickFilter(cate)}
                        >
                          {cate}
                        </button>
                      ))}
                    </div>
                  )}

                  {quickFilter === '全部' && hotRooms.length > 0 && (
                    <FeaturedHero rooms={hotRooms} onSelect={handleOpenRoom} />
                  )}

                  <div className="section-header">
                    <h2 className="section-title">
                      {quickFilter === '全部' ? '正在热播' : quickFilter}
                    </h2>
                  </div>

                  <RoomGrid
                    rooms={displayedHotRooms}
                    loading={hotLoading}
                    loadingMore={hotLoadingMore}
                    hasMore={quickFilter === '全部' && hotPage < hotPageCount}
                    error={hotError}
                    onSelectRoom={handleOpenRoom}
                    onLoadMore={() => loadHot(hotPage + 1, true)}
                    onRetry={() => loadHot(1, false)}
                  />
                </>
              )}

              {activeTab === 'categories' && (
                <CategoriesView refreshTick={refreshTick} onSelectRoom={handleOpenRoom} />
              )}

              {activeTab === 'following' && (
                <FollowingView
                  favorites={store.favorites}
                  refreshTick={refreshTick}
                  loggedIn={auth.loggedIn}
                  syncingFollows={syncingFollows}
                  syncNotice={syncNotice}
                  onDismissSyncNotice={() => setSyncNotice(null)}
                  onOpenLogin={() => setLoginModalOpen(true)}
                  onSyncFollows={handleSyncFollows}
                  onSelectRoom={handleOpenRoom}
                  onRemoveFavorite={(rid) =>
                    toggleFavorite({
                      rid,
                      title: '',
                      nickname: '',
                      avatar: '',
                      cover: '',
                      categoryName: '',
                    })
                  }
                />
              )}

              {activeTab === 'history' && (
                <HistoryView
                  history={store.history}
                  onSelectRoom={handleOpenRoom}
                  onClearHistory={clearHistory}
                />
              )}

              {activeTab === 'search' && (
                <SearchView
                  keyword={searchKeyword}
                  refreshTick={refreshTick}
                  onSelectRoom={handleOpenRoom}
                  onOpenRoomById={handleOpenRoom}
                />
              )}
            </main>
          )}
        </div>
      </div>

      <LoginModal
        open={loginModalOpen}
        onClose={() => setLoginModalOpen(false)}
        onSuccess={(user) => {
          applyUser(user);
        }}
      />
    </div>
  );
}

export default App;
