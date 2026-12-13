import { useCallback, useEffect, useRef, useState } from 'react';
import type { DanmuEvent } from '../types/douyu';

export type ChatEntry =
  | Extract<DanmuEvent, { kind: 'chat' }>
  | Extract<DanmuEvent, { kind: 'enter' }>;

export function useDanmu(
  rid: string,
  enabled: boolean,
  blockedKeywords: string[],
  showEnterMessages: boolean,
  onNewChat?: (msg: Extract<DanmuEvent, { kind: 'chat' }>) => void,
) {
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [status, setStatus] = useState<'connecting' | 'connected' | 'reconnecting' | 'error'>(
    'connecting',
  );

  const blockedRef = useRef(blockedKeywords);
  blockedRef.current = blockedKeywords;

  const showEnterRef = useRef(showEnterMessages);
  showEnterRef.current = showEnterMessages;

  const onNewChatRef = useRef(onNewChat);
  onNewChatRef.current = onNewChat;

  const clearMessages = useCallback(() => {
    setMessages([]);
  }, []);

  useEffect(() => {
    if (!rid || !enabled) {
      return;
    }

    setMessages([]);
    setStatus('connecting');

    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws/danmu/${encodeURIComponent(rid)}`;
      ws = new WebSocket(url);

      ws.onopen = () => {
        attempt = 0;
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        try {
          const payload = JSON.parse(String(event.data)) as DanmuEvent;
          if (payload.kind === 'status') {
            setStatus(payload.status);
            return;
          }

          if (payload.kind === 'enter') {
            if (!showEnterRef.current) return;
            setMessages((prev) => [...prev.slice(-299), payload]);
            return;
          }

          if (payload.kind === 'chat') {
            const lowerText = payload.text.toLowerCase();
            const isBlocked = blockedRef.current.some(
              (kw) => kw && lowerText.includes(kw.toLowerCase()),
            );
            if (isBlocked) return;

            onNewChatRef.current?.(payload);
            setMessages((prev) => [...prev.slice(-299), payload]);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        attempt += 1;
        setStatus('reconnecting');
        const delay = Math.min(8000, 1200 * Math.pow(1.4, Math.min(attempt, 5)));
        reconnectTimer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        // onclose handles reconnect
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (ws) {
        ws.close();
      }
    };
  }, [rid, enabled]);

  return { messages, status, clearMessages };
}
