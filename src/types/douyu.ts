export interface RoomSummary {
  rid: string;
  title: string;
  nickname: string;
  avatar: string;
  cover: string;
  hot: number | string;
  categoryName: string;
  cid2: number | string;
  isLive: boolean;
  labels?: string[];
}

export interface Category1 {
  cate1Id: number;
  cate1Name: string;
  shortName: string;
}

export interface Category2 {
  cate1Id: number;
  cate2Id: number;
  cate2Name: string;
  shortName: string;
  pic: string;
  icon: string;
  count: number;
}

export interface RoomDetail {
  rid: string;
  inputRid: string;
  title: string;
  nickname: string;
  avatar: string;
  cover: string;
  categoryName: string;
  hot: string;
  isLive: boolean;
  isLoop: boolean;
  notice: string;
  startTime: number;
}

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
  requestedRate?: number;
  authenticated?: boolean;
  cdns: CdnOption[];
  rates: RateOption[];
  p2p: number;
}

export interface AuthUser {
  uid: string;
  nickname: string;
  avatar: string;
}

export interface AuthStatus {
  loggedIn: boolean;
  user: AuthUser | null;
  updatedAt?: number;
}

export interface QrCreateResponse {
  code: string;
  url: string;
  expire: number;
}

export interface QrPollResponse {
  status: 'waiting' | 'scanned' | 'confirmed' | 'expired' | 'error';
  message?: string;
  user?: AuthUser | null;
}

export interface SyncFollowsResponse {
  synced: number;
  added: number;
  store: StoreData;
}

export interface SavedRoom {
  rid: string;
  title: string;
  nickname: string;
  avatar: string;
  cover: string;
  categoryName: string;
  addedAt: number;
}

export interface FavoriteLiveRoom extends SavedRoom {
  hot: string;
  isLive: boolean;
  isLoop: boolean;
}

export interface HistoryEntry extends SavedRoom {
  watchedAt: number;
}

export interface PlayerSettings {
  volume: number;
  muted: boolean;
  preferredRate: number;
  danmuEnabled: boolean;
  danmuOpacity: number;
  danmuFontSize: number;
  danmuSpeed: 'slow' | 'normal' | 'fast';
  danmuArea: number;
  showEnterMessages: boolean;
}

export interface StoreData {
  favorites: SavedRoom[];
  history: HistoryEntry[];
  blockedKeywords: string[];
  settings: PlayerSettings;
}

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

export type NavTab = 'hot' | 'categories' | 'following' | 'history' | 'search';
