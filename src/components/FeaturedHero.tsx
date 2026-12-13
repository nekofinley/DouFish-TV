import { Flame, Play } from 'lucide-react';
import { useState } from 'react';
import { formatHot } from '../api/client';
import type { RoomSummary } from '../types/douyu';

interface FeaturedHeroProps {
  rooms: RoomSummary[];
  onSelect: (room: RoomSummary) => void;
}

export function FeaturedHero({ rooms, onSelect }: FeaturedHeroProps) {
  const featured = rooms.slice(0, 5);
  const [activeIndex, setActiveIndex] = useState(0);

  if (featured.length === 0) return null;

  const current = featured[activeIndex] ?? featured[0];

  return (
    <section className="hero-stage" aria-label="焦点直播">
      <div
        className="hero-media"
        onClick={() => onSelect(current)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(current);
          }
        }}
      >
        {current.cover && (
          <img
            src={current.cover}
            alt={current.title}
            className="hero-cover"
            referrerPolicy="no-referrer"
          />
        )}
        <span className="hero-live-badge">
          <span className="live-dot" />
          LIVE
        </span>
      </div>

      <div className="hero-panel">
        <div>
          <div className="hero-kicker">
            <span className="hero-cate-tag">{current.categoryName || '热门直播'}</span>
            <span className="tabular">#{current.rid}</span>
          </div>

          <h2 className="hero-title" title={current.title}>
            {current.title || `${current.nickname} 的直播间`}
          </h2>

          <div className="hero-streamer">
            {current.avatar ? (
              <img
                src={current.avatar}
                alt={current.nickname}
                className="hero-avatar"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="hero-avatar" />
            )}
            <div className="hero-streamer-meta">
              <div className="hero-nick">{current.nickname}</div>
              <div className="hero-stats">
                <span className="room-heat">
                  <Flame size={12} color="var(--accent-live)" />
                  {formatHot(current.hot)} 热度
                </span>
              </div>
            </div>
          </div>

          <div className="hero-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onSelect(current)}
            >
              <Play size={14} fill="currentColor" />
              立即观看
            </button>
          </div>
        </div>

        <div className="hero-switcher" role="tablist" aria-label="焦点直播切换">
          {featured.map((room, idx) => (
            <button
              key={room.rid}
              type="button"
              role="tab"
              aria-selected={idx === activeIndex}
              className={`hero-slot ${idx === activeIndex ? 'active' : ''}`}
              onClick={() => setActiveIndex(idx)}
              title={`${room.nickname} · ${room.title}`}
            >
              0{idx + 1}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
