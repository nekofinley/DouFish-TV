import { Plus, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import type { PlayerSettings } from '../types/douyu';

interface DanmuSettingsPopoverProps {
  settings: PlayerSettings;
  blockedKeywords: string[];
  onPatchSettings: (partial: Partial<PlayerSettings>) => void;
  onSaveKeywords: (keywords: string[]) => void;
}

export function DanmuSettingsPopover({
  settings,
  blockedKeywords,
  onPatchSettings,
  onSaveKeywords,
}: DanmuSettingsPopoverProps) {
  const [kwInput, setKwInput] = useState('');

  const handleAddKeyword = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = kwInput.trim();
    if (!trimmed) return;
    if (!blockedKeywords.includes(trimmed)) {
      onSaveKeywords([...blockedKeywords, trimmed]);
    }
    setKwInput('');
  };

  return (
    <div
      className="ctrl-popover ctrl-popover-wide"
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-label="弹幕设置"
    >
      <div className="setting-row-inline">
        <span style={{ fontSize: 13, fontWeight: 600 }}>开启屏幕弹幕</span>
        <button
          type="button"
          className={`btn btn-sm ${settings.danmuEnabled ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => onPatchSettings({ danmuEnabled: !settings.danmuEnabled })}
        >
          {settings.danmuEnabled ? '已开启' : '已关闭'}
        </button>
      </div>

      <div className="setting-row">
        <div className="setting-label">
          <span>不透明度</span>
          <span className="tabular">{Math.round(settings.danmuOpacity * 100)}%</span>
        </div>
        <input
          type="range"
          min={20}
          max={100}
          value={Math.round(settings.danmuOpacity * 100)}
          onChange={(e) => onPatchSettings({ danmuOpacity: Number(e.target.value) / 100 })}
          style={{ accentColor: 'var(--accent-live)' }}
        />
      </div>

      <div className="setting-row">
        <div className="setting-label">
          <span>字体大小</span>
          <span className="tabular">{settings.danmuFontSize}px</span>
        </div>
        <input
          type="range"
          min={15}
          max={32}
          value={settings.danmuFontSize}
          onChange={(e) => onPatchSettings({ danmuFontSize: Number(e.target.value) })}
          style={{ accentColor: 'var(--accent-live)' }}
        />
      </div>

      <div className="setting-row">
        <div className="setting-label">
          <span>弹幕速度</span>
        </div>
        <div className="segmented">
          {(
            [
              { id: 'slow', label: '慢速' },
              { id: 'normal', label: '适中' },
              { id: 'fast', label: '快速' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              className={`seg-btn ${settings.danmuSpeed === item.id ? 'active' : ''}`}
              onClick={() => onPatchSettings({ danmuSpeed: item.id })}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-label">
          <span>显示区域</span>
        </div>
        <div className="segmented segmented-4">
          {[
            { val: 0.25, label: '1/4屏' },
            { val: 0.5, label: '半屏' },
            { val: 0.75, label: '3/4屏' },
            { val: 1, label: '全屏' },
          ].map((item) => (
            <button
              key={item.val}
              type="button"
              className={`seg-btn ${settings.danmuArea === item.val ? 'active' : ''}`}
              onClick={() => onPatchSettings({ danmuArea: item.val })}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="setting-row-inline" style={{ marginBottom: 10 }}>
        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>显示进房提示</span>
        <button
          type="button"
          className={`btn btn-sm ${settings.showEnterMessages ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => onPatchSettings({ showEnterMessages: !settings.showEnterMessages })}
        >
          {settings.showEnterMessages ? '显示' : '隐藏'}
        </button>
      </div>

      <div className="setting-row" style={{ marginBottom: 0 }}>
        <div className="setting-label">
          <span>屏蔽关键词 ({blockedKeywords.length})</span>
        </div>
        <form onSubmit={handleAddKeyword} style={{ display: 'flex', gap: 6 }}>
          <input
            type="text"
            className="search-input"
            style={{ height: 28, padding: '0 8px', fontSize: 12 }}
            value={kwInput}
            onChange={(e) => setKwInput(e.target.value)}
            placeholder="添加屏蔽词…"
          />
          <button type="submit" className="btn btn-secondary btn-sm" aria-label="添加屏蔽词">
            <Plus size={13} />
          </button>
        </form>
        {blockedKeywords.length > 0 && (
          <div className="keyword-chips">
            {blockedKeywords.map((kw) => (
              <span key={kw} className="keyword-chip">
                {kw}
                <button
                  type="button"
                  onClick={() => onSaveKeywords(blockedKeywords.filter((item) => item !== kw))}
                  aria-label={`移除屏蔽词 ${kw}`}
                  style={{ display: 'inline-flex', padding: 0 }}
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
