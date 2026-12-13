import WebSocket from 'ws';
import { DOUYU_UA } from './api.js';

export type DanmuEvent =
  | {
      kind: 'status';
      status: 'connecting' | 'connected' | 'reconnecting' | 'error';
      message?: string;
    }
  | {
      kind: 'chat';
      id: string;
      uid: string;
      nickname: string;
      text: string;
      level: number;
      color: string;
      badgeName: string;
      badgeLevel: number;
      ts: number;
    }
  | {
      kind: 'enter';
      uid: string;
      nickname: string;
      level: number;
      ts: number;
    };

const DOUYU_COLORS: Record<string, string> = {
  '1': '#FF4D4F',
  '2': '#3B9EFF',
  '3': '#52C41A',
  '4': '#FF8F1F',
  '5': '#B37FEB',
  '6': '#FF85C0',
};

const DANMU_ENDPOINTS = [
  'wss://danmuproxy.douyu.com:8506/',
  'wss://danmuproxy.douyu.com:8505/',
  'wss://danmuproxy.douyu.com:8504/',
  'wss://danmuproxy.douyu.com:8503/',
  'wss://danmuproxy.douyu.com:8502/',
  'wss://danmuproxy.douyu.com:8501/',
];

export function encodeSttPacket(payload: string): Buffer {
  const body = Buffer.from(`${payload}\0`, 'utf8');
  const len = 8 + body.length;
  const buf = Buffer.allocUnsafe(4 + len);
  buf.writeInt32LE(len, 0);
  buf.writeInt32LE(len, 4);
  buf.writeInt16LE(689, 8);
  buf.writeInt8(0, 10);
  buf.writeInt8(0, 11);
  body.copy(buf, 12);
  return buf;
}

function unescapeStt(str: string): string {
  // Replace @S first, then @A so escaped @AS stays @S rather than turning into /
  return str.replace(/@S/g, '/').replace(/@A/g, '@');
}

export function parseSttRecord(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  const parts = raw.split('/');
  for (const part of parts) {
    if (!part) continue;
    const idx = part.indexOf('@=');
    if (idx === -1) continue;
    const key = unescapeStt(part.slice(0, idx));
    const val = unescapeStt(part.slice(idx + 2));
    result[key] = val;
  }
  return result;
}

export function decodeSttBuffer(buf: Buffer): Array<Record<string, string>> {
  const messages: Array<Record<string, string>> = [];
  let offset = 0;

  while (offset + 12 <= buf.length) {
    const len = buf.readInt32LE(offset);
    if (len < 8 || offset + 4 + len > buf.length) {
      break;
    }
    // Strip trailing null byte if present
    let end = offset + 4 + len;
    if (end > offset + 12 && buf[end - 1] === 0) {
      end -= 1;
    }
    const text = buf.toString('utf8', offset + 12, end);
    if (text) {
      messages.push(parseSttRecord(text));
    }
    offset += 4 + len;
  }

  return messages;
}

export class DouyuDanmuBridge {
  private readonly rid: string;
  private readonly onEvent: (ev: DanmuEvent) => void;
  private ws: WebSocket | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private closed = false;
  private endpointIdx = 0;
  private attempt = 0;

  constructor(rid: string, onEvent: (ev: DanmuEvent) => void) {
    this.rid = rid;
    this.onEvent = onEvent;
    this.connect();
  }

  private connect(): void {
    if (this.closed) return;

    const url = DANMU_ENDPOINTS[this.endpointIdx % DANMU_ENDPOINTS.length];
    this.endpointIdx += 1;
    this.onEvent({ kind: 'status', status: this.attempt > 0 ? 'reconnecting' : 'connecting' });

    const ws = new WebSocket(url, {
      headers: {
        'User-Agent': DOUYU_UA,
        Origin: 'https://www.douyu.com',
      },
      handshakeTimeout: 8000,
    });
    this.ws = ws;

    ws.on('open', () => {
      if (this.closed) {
        ws.close();
        return;
      }
      this.attempt = 0;
      ws.send(encodeSttPacket(`type@=loginreq/roomid@=${this.rid}/`));
      ws.send(encodeSttPacket(`type@=joingroup/rid@=${this.rid}/gid@=-9999/`));
      this.onEvent({ kind: 'status', status: 'connected' });

      this.stopHeartbeat();
      this.heartbeatTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(encodeSttPacket('type@=mrkl/'));
        }
      }, 45000);
    });

    ws.on('message', (data: WebSocket.RawData) => {
      if (this.closed) return;
      const buf = Array.isArray(data)
        ? Buffer.concat(data)
        : Buffer.isBuffer(data)
          ? data
          : Buffer.from(data as ArrayBuffer);

      const records = decodeSttBuffer(buf);
      for (const rec of records) {
        if (rec.type === 'chatmsg') {
          const text = rec.txt ?? '';
          if (!text) continue;
          this.onEvent({
            kind: 'chat',
            id: rec.cid || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            uid: rec.uid || '',
            nickname: rec.nn || '匿名用户',
            text,
            level: Number(rec.level ?? 0),
            color: DOUYU_COLORS[rec.col] ?? '#FFFFFF',
            badgeName: rec.bnn ?? '',
            badgeLevel: Number(rec.bl ?? 0),
            ts: Date.now(),
          });
        } else if (rec.type === 'uenter') {
          this.onEvent({
            kind: 'enter',
            uid: rec.uid || '',
            nickname: rec.nn || '',
            level: Number(rec.level ?? 0),
            ts: Date.now(),
          });
        }
      }
    });

    ws.on('close', () => {
      this.stopHeartbeat();
      if (!this.closed) {
        this.scheduleReconnect();
      }
    });

    ws.on('error', () => {
      // 'close' event will follow and trigger reconnect
    });
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer) return;
    this.attempt += 1;
    const delay = Math.min(10000, 1000 * Math.pow(1.5, Math.min(this.attempt, 5)));
    this.onEvent({ kind: 'status', status: 'reconnecting' });
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  public close(): void {
    this.closed = true;
    this.stopHeartbeat();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.terminate();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
