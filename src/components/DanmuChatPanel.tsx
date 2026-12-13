import { ArrowDown, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ChatEntry } from '../hooks/useDanmu';

interface DanmuChatPanelProps {
  messages: ChatEntry[];
  status: 'connecting' | 'connected' | 'reconnecting' | 'error';
  onClear: () => void;
}

const STATUS_LABEL: Record<DanmuChatPanelProps['status'], string> = {
  connecting: '连接弹幕中',
  connected: '弹幕已连接',
  reconnecting: '重连弹幕中',
  error: '弹幕连接异常',
};

export function DanmuChatPanel({ messages, status, onClear }: DanmuChatPanelProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);

  useEffect(() => {
    if (!autoScroll) return;
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, autoScroll]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setAutoScroll(distanceToBottom < 36);
  };

  const jumpToBottom = () => {
    setAutoScroll(true);
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  };

  return (
    <aside className="chat-sidebar" aria-label="实时弹幕">
      <div className="chat-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>实时弹幕</span>
          <span className="chat-status">
            <span className={`chat-status-dot ${status}`} />
            {STATUS_LABEL[status]}
          </span>
        </div>

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onClear}
          title="清屏"
          aria-label="清空弹幕列表"
        >
          <Trash2 size={13} />
        </button>
      </div>

      <div className="chat-list-wrap">
        <div ref={listRef} className="chat-list" onScroll={handleScroll}>
          {messages.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', fontSize: 12.5, padding: '16px 4px' }}>
              等待弹幕数据进入…
            </div>
          ) : (
            messages.map((msg, idx) => {
              if (msg.kind === 'enter') {
                return (
                  <div key={`enter-${msg.uid}-${msg.ts}-${idx}`} className="chat-item enter">
                    欢迎 {msg.nickname} 进入直播间
                  </div>
                );
              }
              return (
                <div key={`${msg.id}-${idx}`} className="chat-item">
                  {msg.badgeName && (
                    <span className="chat-badge">
                      {msg.badgeName}
                      {msg.badgeLevel > 0 ? ` ${msg.badgeLevel}` : ''}
                    </span>
                  )}
                  {msg.level > 0 && <span className="chat-level">Lv.{msg.level}</span>}
                  <span className="chat-nick">{msg.nickname}:</span>
                  <span style={{ color: msg.color !== '#FFFFFF' ? msg.color : 'var(--text-primary)' }}>
                    {msg.text}
                  </span>
                </div>
              );
            })
          )}
        </div>

        {!autoScroll && (
          <button type="button" className="chat-jump-bottom" onClick={jumpToBottom}>
            <ArrowDown size={12} style={{ marginRight: 4, verticalAlign: -1 }} />
            回到底部
          </button>
        )}
      </div>
    </aside>
  );
}
