import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import express from 'express';
import { WebSocketServer } from 'ws';
import {
  DOUYU_UA,
  batchCheckLiveStatus,
  getCategories,
  getCategoryRooms,
  getHotRooms,
  getRoomDetail,
  resolveRoomId,
  searchRooms,
} from './douyu/api.js';
import { DouyuDanmuBridge } from './douyu/danmu.js';
import {
  clearStoredAuth,
  createLoginQr,
  fetchDouyuFollows,
  getAuthCookie,
  getPublicAuthStatus,
  loginWithCookie,
  pollLoginQr,
} from './douyu/auth.js';
import { getStreamInfo, getStreamTargetByToken } from './douyu/stream.js';
import {
  addFavorite,
  addHistory,
  clearHistory,
  getStore,
  mergeFavorites,
  removeFavorite,
  setBlockedKeywords,
  updateSettings,
} from './store.js';

const PORT = Number(process.env.PORT || 3456);
const app = express();
app.use(express.json());

// REST API routes
app.get('/api/rooms/hot', async (req, res) => {
  try {
    const page = Number(req.query.page ?? 1);
    const data = await getHotRooms(page);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

app.get('/api/categories', async (_req, res) => {
  try {
    const data = await getCategories();
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

app.get('/api/categories/:cid2/rooms', async (req, res) => {
  try {
    const page = Number(req.query.page ?? 1);
    const data = await getCategoryRooms(req.params.cid2, page);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

app.get('/api/search', async (req, res) => {
  try {
    const kw = String(req.query.kw ?? '');
    const page = Number(req.query.page ?? 1);
    const data = await searchRooms(kw, page);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

app.get('/api/room/:rid', async (req, res) => {
  try {
    const detail = await getRoomDetail(req.params.rid);
    res.json(detail);
  } catch (err) {
    res.status(404).json({ error: (err as Error).message });
  }
});

app.get('/api/room/:rid/stream', async (req, res) => {
  try {
    const realRid = await resolveRoomId(req.params.rid);
    const cdn = typeof req.query.cdn === 'string' ? req.query.cdn : '';
    const rate = req.query.rate !== undefined ? Number(req.query.rate) : 0;
    const cookie = await getAuthCookie();
    const info = await getStreamInfo(realRid, { cdn, rate, cookie });
    res.json(info);
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

app.get('/api/stream/:token.flv', async (req, res) => {
  const entry = getStreamTargetByToken(req.params.token);
  if (!entry) {
    res.status(404).json({ error: 'Stream token expired or invalid' });
    return;
  }

  const controller = new AbortController();
  req.on('close', () => {
    controller.abort();
  });

  try {
    const upstream = await fetch(entry.url, {
      headers: {
        'User-Agent': DOUYU_UA,
        Referer: 'https://www.douyu.com/',
      },
      signal: controller.signal,
    });

    if (!upstream.ok || !upstream.body) {
      if (!res.headersSent) {
        res.status(502).json({ error: `Upstream stream HTTP ${upstream.status}` });
      }
      return;
    }

    res.status(200);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'video/x-flv');
    res.setHeader('Cache-Control', 'no-cache, no-store');
    res.setHeader('X-Accel-Buffering', 'no');

    const nodeStream = Readable.fromWeb(upstream.body as unknown as NodeReadableStream);
    nodeStream.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    res.on('error', () => {
      controller.abort();
      nodeStream.destroy();
    });

    nodeStream.pipe(res);
  } catch (err) {
    if ((err as Error).name !== 'AbortError' && !res.headersSent) {
      res.status(502).json({ error: (err as Error).message });
    }
  }
});

// Local persistence store endpoints
app.get('/api/store', async (_req, res) => {
  res.json(await getStore());
});

app.put('/api/store/settings', async (req, res) => {
  res.json(await updateSettings(req.body ?? {}));
});

app.post('/api/store/favorites', async (req, res) => {
  const body = req.body ?? {};
  if (!body.rid) {
    res.status(400).json({ error: 'Missing rid' });
    return;
  }
  res.json(await addFavorite(body));
});

app.delete('/api/store/favorites/:rid', async (req, res) => {
  res.json(await removeFavorite(req.params.rid));
});

app.post('/api/store/history', async (req, res) => {
  const body = req.body ?? {};
  if (!body.rid) {
    res.status(400).json({ error: 'Missing rid' });
    return;
  }
  res.json(await addHistory(body));
});

app.delete('/api/store/history', async (_req, res) => {
  res.json(await clearHistory());
});

app.put('/api/store/blocked-keywords', async (req, res) => {
  const keywords = Array.isArray(req.body?.keywords) ? req.body.keywords : [];
  res.json(await setBlockedKeywords(keywords));
});

// Auth & Douyu account endpoints
app.get('/api/auth/status', async (_req, res) => {
  res.json(await getPublicAuthStatus());
});

app.post('/api/auth/qr/create', async (_req, res) => {
  try {
    res.json(await createLoginQr());
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

app.get('/api/auth/qr/poll', async (req, res) => {
  try {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    res.json(await pollLoginQr(code));
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

app.post('/api/auth/cookie', async (req, res) => {
  try {
    const cookie = typeof req.body?.cookie === 'string' ? req.body.cookie : '';
    if (!cookie.trim()) {
      res.status(400).json({ error: '请输入 Douyu Cookie' });
      return;
    }
    res.json(await loginWithCookie(cookie));
  } catch (err) {
    res.status(401).json({ error: (err as Error).message });
  }
});

app.post('/api/auth/logout', async (_req, res) => {
  await clearStoredAuth();
  res.json({ loggedIn: false, user: null });
});

app.post('/api/auth/sync-follows', async (_req, res) => {
  try {
    const cookie = await getAuthCookie();
    if (!cookie) {
      res.status(401).json({ error: '请先登录斗鱼账号' });
      return;
    }
    const follows = await fetchDouyuFollows(cookie);
    const { store, added } = await mergeFavorites(follows);
    res.json({ synced: follows.length, added, store });
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

app.get('/api/favorites/live', async (_req, res) => {
  try {
    const store = await getStore();
    const rids = store.favorites.map((f) => f.rid);
    const liveMap = await batchCheckLiveStatus(rids);

    const enriched = store.favorites
      .map((fav) => {
        const detail = liveMap.get(fav.rid);
        return {
          ...fav,
          title: detail?.title || fav.title,
          nickname: detail?.nickname || fav.nickname,
          avatar: detail?.avatar || fav.avatar,
          cover: detail?.cover || fav.cover,
          categoryName: detail?.categoryName || fav.categoryName,
          hot: detail?.hot || '',
          isLive: detail?.isLive ?? false,
          isLoop: detail?.isLoop ?? false,
        };
      })
      .sort((a, b) => Number(b.isLive) - Number(a.isLive));

    res.json({ favorites: enriched });
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

// Serve production Vite build when available
const distDir = path.resolve(process.cwd(), 'dist');
const distIndex = path.join(distDir, 'index.html');
if (fs.existsSync(distIndex)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/ws/')) {
      next();
      return;
    }
    res.sendFile(distIndex);
  });
}

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url || '/', 'http://127.0.0.1');
  const match = url.pathname.match(/^\/ws\/danmu\/([a-zA-Z0-9_-]+)$/);
  if (!match) {
    socket.destroy();
    return;
  }

  wss.handleUpgrade(request, socket, head, (ws) => {
    const inputRid = match[1];
    let bridge: DouyuDanmuBridge | null = null;
    let closed = false;

    ws.on('close', () => {
      closed = true;
      bridge?.close();
      bridge = null;
    });

    ws.on('error', () => {
      closed = true;
      bridge?.close();
      bridge = null;
    });

    resolveRoomId(inputRid)
      .then((realRid) => {
        if (closed || ws.readyState !== ws.OPEN) return;
        bridge = new DouyuDanmuBridge(realRid, (event) => {
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify(event));
          }
        });
      })
      .catch((err) => {
        if (ws.readyState === ws.OPEN) {
          ws.send(
            JSON.stringify({
              kind: 'status',
              status: 'error',
              message: (err as Error).message,
            }),
          );
          ws.close();
        }
      });
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`DouFish server listening at http://127.0.0.1:${PORT}`);
});
