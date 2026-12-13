import { Flame, Grid2x2, Heart, History } from 'lucide-react';
import type { NavTab } from '../types/douyu';

interface SidebarProps {
  activeTab: NavTab;
  collapsed: boolean;
  favoriteCount: number;
  inPlayer: boolean;
  onSelectTab: (tab: NavTab) => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Flame }> = [
  { id: 'hot', label: '热门直播', icon: Flame },
  { id: 'categories', label: '全部分类', icon: Grid2x2 },
  { id: 'following', label: '我的关注', icon: Heart },
  { id: 'history', label: '观看历史', icon: History },
];

export function Sidebar({
  activeTab,
  collapsed,
  favoriteCount,
  inPlayer,
  onSelectTab,
}: SidebarProps) {
  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
      <nav className="nav-list" aria-label="主导航">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = !inPlayer && activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${isActive ? 'active' : ''}`}
              onClick={() => onSelectTab(item.id)}
              title={item.label}
            >
              <Icon size={18} />
              <span className="nav-label">{item.label}</span>
              {item.id === 'following' && favoriteCount > 0 && (
                <span className="nav-badge">{favoriteCount}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <span className="sidebar-footer-text">直连直播流 · 零广告</span>
      </div>
    </aside>
  );
}
