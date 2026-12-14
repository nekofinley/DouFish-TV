import crypto from 'node:crypto';
import vm from 'node:vm';
import { DOUYU_UA } from './api.js';
import { ensureCookieWithDid } from './auth.js';

export interface CdnOption {
  name: string;
  cdn: string;
  isH265?: boolean;
}

export interface RateOption {
  name: string;
  rate: number;
  highBit?: number;
  bit?: number;
  diamondFan?: number;
}

export interface StreamInfo {
  rid: string;
  proxyUrl: string;
  cdn: string;
  rate: number;
  requestedRate: number;
  authenticated: boolean;
  cdns: CdnOption[];
  rates: RateOption[];
  p2p: number;
}

interface StreamTokenEntry {
  url: string;
  rid: string;
  expiresAt: number;
}

const STREAM_TTL_MS = 2 * 60 * 60 * 1000;
const streamTokenMap = new Map<string, StreamTokenEntry>();

// Periodically prune expired stream tokens
setInterval(() => {
  const now = Date.now();
  for (const [token, entry] of streamTokenMap.entries()) {
    if (entry.expiresAt <= now) {
      streamTokenMap.delete(token);
    }
  }
}, 5 * 60 * 1000).unref();

export function getStreamTargetByToken(token: string): StreamTokenEntry | null {
  const entry = streamTokenMap.get(token);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    streamTokenMap.delete(token);
    return null;
  }
  return entry;
}

function signRoomParams(jsCode: string, rid: string, did: string): string {
  const tt = Math.floor(Date.now() / 1000);
  const sandbox: Record<string, unknown> = {
    CryptoJS: {
      MD5: (input: unknown) => ({
        toString: () => crypto.createHash('md5').update(String(input)).digest('hex'),
      }),
    },
    window: {},
    document: {},
  };
  sandbox.window = sandbox;

  const context = vm.createContext(sandbox);
  vm.runInContext(jsCode, context, { timeout: 2000 });

  const signFn = sandbox.ub98484234;
  if (typeof signFn !== 'function') {
    throw new Error('ub98484234 signer missing in homeH5Enc payload');
  }
  return String((signFn as (r: string, d: string, t: number) => string)(rid, did, tt));
}

export async function getStreamInfo(
  rid: string,
  options: { cdn?: string; rate?: number; cookie?: string } = {},
): Promise<StreamInfo> {
  const safeRid = rid.replace(/[^\d]/g, '');
  if (!safeRid) {
    throw new Error('Invalid numeric room id for stream');
  }

  const hasAuthCookie = Boolean(options.cookie?.trim());
  const { cookieHeader, did } = ensureCookieWithDid(options.cookie ?? '');

  const encRes = await fetch(`https://www.douyu.com/swf_api/homeH5Enc?rids=${safeRid}`, {
    headers: {
      'User-Agent': DOUYU_UA,
      Referer: `https://www.douyu.com/${safeRid}`,
      Cookie: cookieHeader,
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!encRes.ok) {
    throw new Error(`homeH5Enc returned HTTP ${encRes.status}`);
  }
  const encJson = (await encRes.json()) as {
    error: number;
    data?: Record<string, string>;
  };

  const jsCode = encJson.data?.[`room${safeRid}`];
  if (encJson.error !== 0 || !jsCode) {
    throw new Error('Failed to fetch Douyu stream signing script');
  }

  const signed = signRoomParams(jsCode, safeRid, did);
  const cdn = options.cdn ?? '';
  const rate = Number.isFinite(options.rate) ? Number(options.rate) : 0;

  // Use iar=0 so Douyu respects the requested rate, and keep hevc=0 for H.264 MSE FLV decoding
  const body = `${signed}&cdn=${encodeURIComponent(cdn)}&rate=${rate}&ver=Douyu_223061205&iar=0&ive=0&hevc=0&fa=0`;

  const playRes = await fetch(`https://www.douyu.com/lapi/live/getH5Play/${safeRid}`, {
    method: 'POST',
    headers: {
      'User-Agent': DOUYU_UA,
      Referer: `https://www.douyu.com/${safeRid}`,
      Cookie: cookieHeader,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
    signal: AbortSignal.timeout(10000),
  });

  if (!playRes.ok) {
    throw new Error(`getH5Play returned HTTP ${playRes.status}`);
  }

  const playJson = (await playRes.json()) as {
    error: number;
    msg?: string;
    data?: {
      rtmp_url?: string;
      rtmp_live?: string;
      rtmp_cdn?: string;
      rate?: number;
      cdnsWithName?: CdnOption[];
      multirates?: RateOption[];
      p2p?: number;
    };
  };

  if (playJson.error !== 0 || !playJson.data?.rtmp_url || !playJson.data?.rtmp_live) {
    throw new Error(playJson.msg || `Stream unavailable (code ${playJson.error})`);
  }

  const d = playJson.data;
  const upstreamUrl = `${d.rtmp_url}/${d.rtmp_live}`;
  const token = crypto.randomBytes(16).toString('hex');

  streamTokenMap.set(token, {
    url: upstreamUrl,
    rid: safeRid,
    expiresAt: Date.now() + STREAM_TTL_MS,
  });

  return {
    rid: safeRid,
    proxyUrl: `/api/stream/${token}.flv`,
    cdn: String(d.rtmp_cdn ?? cdn),
    rate: Number(d.rate ?? rate),
    requestedRate: rate,
    authenticated: hasAuthCookie,
    cdns: Array.isArray(d.cdnsWithName) ? d.cdnsWithName : [],
    rates: Array.isArray(d.multirates) ? d.multirates : [],
    p2p: Number(d.p2p ?? 0),
  };
}
