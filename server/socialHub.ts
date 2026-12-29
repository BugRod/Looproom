import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Express, Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  ALLOWED_PCLOUD_API_HOSTS,
  SESSION_COOKIE_NAME,
  getAppUrl,
  getSession,
  isAllowedRequestOrigin,
  isValidPCloudContentHost,
} from './oauthHelpers.ts';

const MAX_USERS = 500;
const USER_TTL_MS = 180 * 24 * 60 * 60 * 1000; // 180 days for recoverable profiles
const ONLINE_WINDOW_MS = 60 * 1000; // 60 seconds heartbeat window when idle
const PLAYING_ONLINE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes tolerance while actively playing in background/sleep
const MAX_AVATAR_DATA_URL_LEN = 120_000;
const MAX_HEARTED_SONGS = 100;
const SOCIAL_DB_FILENAME = 'looproom-social.json';
const MAX_SOCIAL_DB_BYTES = 5 * 1024 * 1024;
const PIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const MAX_PIN_FAILS_PER_IP = 5;
const MAX_PIN_FAILS_PER_USER = 8;

const ALLOWED_FONTS = new Set(['default', 'sans', 'rubik', 'minecraft', 'papyrus']);
const ALLOWED_COLORS = new Set([
  'default',
  'blue',
  'pink',
  'indigo',
  'blurple',
  'teal',
  'red',
  'light-yellow',
]);
const ALLOWED_BORDERS = new Set(['default', 'dotted', 'dotted-line', 'twinkle-star']);
const ALLOWED_SHOP_ITEMS = new Set([
  'font:sans',
  'font:rubik',
  'font:minecraft',
  'font:papyrus',
  'color:blue',
  'color:pink',
  'color:indigo',
  'color:blurple',
  'color:teal',
  'color:red',
  'color:light-yellow',
  'border:dotted',
  'border:dotted-line',
  'border:twinkle-star',
]);
const ALLOWED_MENUS = new Set([
  'player',
  'library',
  'social',
  'playlists',
  'cloud',
  'shop',
  'profile',
]);

export interface SocialHeartedSong {
  trackKey: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl: string | null;
  accentColor: string;
  hearts: number;
  lastHeartedAt: string;
}

export interface PublicSocialUser {
  userId: string;
  username: string;
  avatarDataUrl: string | null;
  totalHearts: number;
  totalStars: number;
  usernameFont: string;
  usernameColor: string;
  playbackBarColor: string;
  avatarBorder: string;
  avatarBorderColor: string;
  hasPin: boolean;
  isOnline: boolean;
  isPlaying: boolean;
  playingTitle: string | null;
  isPlaylistPlay: boolean;
  activeMenu: string | null;
  offlineAt: number | null;
  lastSeenAt: number;
  heartedSongs: SocialHeartedSong[];
}

interface StoredSocialUser {
  userId: string;
  editTokenHash: string; // hex sha256
  pinSalt: string | null; // hex
  pinHash: string | null; // hex scrypt
  username: string;
  avatarDataUrl: string | null;
  totalHearts: number;
  totalStars?: number;
  unlockedItems?: string[];
  usernameFont?: string;
  usernameColor?: string;
  playbackBarColor?: string;
  avatarBorder?: string;
  avatarBorderColor?: string;
  isPlaying?: boolean;
  playingTitle?: string | null;
  isPlaylistPlay?: boolean;
  activeMenu?: string | null;
  offlineAt?: number | null;
  lastSeenAt: number;
  updatedAt: number;
  heartedSongs: SocialHeartedSong[];
}

interface PCloudBackingConfig {
  accessToken: string;
  apiHost: string;
  folderId: number;
  source: 'env' | 'connected';
}

interface PinAttemptEntry {
  count: number;
  firstAt: number;
  lockedUntil: number;
}

interface JamRequestRecord {
  requestId: string;
  hostUserId: string;
  requesterUserId: string;
  requesterUsername: string;
  requesterAvatarDataUrl: string | null;
  status: 'pending' | 'accepted' | 'declined';
  roomId: string | null;
  createdAt: number;
  updatedAt: number;
}

const JAM_REQUEST_TTL_MS = 2 * 60 * 1000;

const globalSocial = globalThis as typeof globalThis & {
  __looproomSocialUsers?: Map<string, StoredSocialUser>;
  __looproomSocialPCloud?: PCloudBackingConfig | null;
  __looproomSocialLastSyncAt?: number | null;
  __looproomSocialPinFails?: Map<string, PinAttemptEntry>;
  __looproomSocialWriteQueue?: Promise<void>;
  __looproomSocialSaveTimer?: NodeJS.Timeout | null;
  __looproomJamRequests?: Map<string, JamRequestRecord>;
  __looproomSocialSockets?: Map<string, Set<WebSocket>>;
};

const socialUsers = (globalSocial.__looproomSocialUsers ??= new Map());
const pinFails = (globalSocial.__looproomSocialPinFails ??= new Map());
const jamRequests = (globalSocial.__looproomJamRequests ??= new Map());
const socialSockets = (globalSocial.__looproomSocialSockets ??= new Map());

function evictExpiredJamRequests(): void {
  const now = Date.now();
  for (const [id, rec] of jamRequests.entries()) {
    if (now - rec.updatedAt > JAM_REQUEST_TTL_MS) {
      jamRequests.delete(id);
    }
  }
}

function pushSocialEvent(userId: string, payload: Record<string, unknown>): void {
  const sockets = socialSockets.get(userId);
  if (!sockets) return;
  const serialized = JSON.stringify(payload);
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(serialized);
      } catch {
        // Ignore transient WS errors
      }
    }
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function hashPin(pin: string, saltHex: string): string {
  return crypto.scryptSync(pin, Buffer.from(saltHex, 'hex'), 64).toString('hex');
}

function isValidPin(pin: unknown): pin is string {
  return typeof pin === 'string' && /^\d{6,12}$/.test(pin);
}

function verifyEditToken(existing: StoredSocialUser, rawToken: string): boolean {
  return timingSafeHexEqual(sha256Hex(rawToken), existing.editTokenHash);
}

function sanitizeText(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return cleaned.slice(0, maxLen) || fallback;
}

function sanitizeAvatarDataUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  if (value.length > MAX_AVATAR_DATA_URL_LEN) return null;
  if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value)) {
    return value;
  }
  return null;
}

function sanitizeArtworkUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 512) return null;
  if (trimmed.startsWith('/src/assets/') || trimmed.startsWith('/assets/')) {
    if (trimmed.includes('..')) return null;
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function sanitizeHexColor(value: unknown): string {
  if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)) {
    return value;
  }
  return '#E8553A';
}

function sanitizeHeartedSongs(raw: unknown): SocialHeartedSong[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SocialHeartedSong[] = [];
  for (const item of raw) {
    if (out.length >= MAX_HEARTED_SONGS) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const trackKey = sanitizeText(rec['trackKey'], 160, '');
    if (!trackKey || seen.has(trackKey)) continue;
    const heartsNum = Math.floor(Number(rec['hearts']));
    if (!Number.isFinite(heartsNum) || heartsNum <= 0) continue;
    seen.add(trackKey);

    const lastHeartedRaw = typeof rec['lastHeartedAt'] === 'string' ? rec['lastHeartedAt'] : '';
    const lastHeartedAt = Number.isNaN(Date.parse(lastHeartedRaw))
      ? new Date().toISOString()
      : new Date(lastHeartedRaw).toISOString();

    out.push({
      trackKey,
      title: sanitizeText(rec['title'], 160, 'Untitled Track'),
      artist: sanitizeText(rec['artist'], 120, 'Unknown Artist'),
      album: sanitizeText(rec['album'], 120, ''),
      artworkUrl: sanitizeArtworkUrl(rec['artworkUrl']),
      accentColor: sanitizeHexColor(rec['accentColor']),
      hearts: Math.min(100_000, heartsNum),
      lastHeartedAt,
    });
  }
  out.sort((a, b) => {
    if (b.hearts !== a.hearts) return b.hearts - a.hearts;
    return b.lastHeartedAt.localeCompare(a.lastHeartedAt);
  });
  return out;
}

function sanitizeStars(value: unknown): number {
  const num = Math.floor(Number(value));
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(10_000_000, num);
}

function sanitizeUnlockedItems(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out = new Set<string>();
  for (const item of value) {
    if (typeof item === 'string' && ALLOWED_SHOP_ITEMS.has(item)) {
      out.add(item);
    }
  }
  return Array.from(out).sort();
}

function sanitizeChoice(value: unknown, allowSet: Set<string>): string {
  return typeof value === 'string' && allowSet.has(value) ? value : 'default';
}

function evictExpiredUsers(): void {
  const now = Date.now();
  for (const [id, user] of socialUsers.entries()) {
    if (now - user.lastSeenAt > USER_TTL_MS) {
      socialUsers.delete(id);
    }
  }
}

function getLockoutRemainingSeconds(key: string): number {
  const entry = pinFails.get(key);
  if (!entry) return 0;
  const now = Date.now();
  if (entry.lockedUntil > now) {
    return Math.ceil((entry.lockedUntil - now) / 1000);
  }
  if (now - entry.firstAt > PIN_LOCKOUT_MS) {
    pinFails.delete(key);
  }
  return 0;
}

function recordPinFailure(key: string, maxFails: number): void {
  const now = Date.now();
  const prev = pinFails.get(key);
  if (!prev || now - prev.firstAt > PIN_LOCKOUT_MS) {
    pinFails.set(key, { count: 1, firstAt: now, lockedUntil: 0 });
    return;
  }
  const count = prev.count + 1;
  pinFails.set(key, {
    count,
    firstAt: prev.firstAt,
    lockedUntil: count >= maxFails ? now + PIN_LOCKOUT_MS : 0,
  });
}

function getBackingConfig(): PCloudBackingConfig | null {
  if (globalSocial.__looproomSocialPCloud) {
    return globalSocial.__looproomSocialPCloud;
  }
  const envToken = process.env['PCLOUD_SOCIAL_ACCESS_TOKEN']?.trim();
  if (envToken) {
    const rawHost = (process.env['PCLOUD_SOCIAL_API_HOST'] || 'api.pcloud.com').trim().toLowerCase();
    const apiHost = ALLOWED_PCLOUD_API_HOSTS.has(rawHost) ? rawHost : 'api.pcloud.com';
    const rawFolder = Number(process.env['PCLOUD_SOCIAL_FOLDER_ID'] || '0');
    const folderId = Number.isSafeInteger(rawFolder) && rawFolder >= 0 ? rawFolder : 0;
    globalSocial.__looproomSocialPCloud = {
      accessToken: envToken,
      apiHost,
      folderId,
      source: 'env',
    };
    return globalSocial.__looproomSocialPCloud;
  }
  return null;
}

async function pcloudJson<T>(
  cfg: PCloudBackingConfig,
  endpoint: string,
  query: Record<string, string>,
): Promise<T> {
  const url = new URL(`https://${cfg.apiHost}/${endpoint}`);
  for (const [k, v] of Object.entries(query)) {
    url.searchParams.set(k, v);
  }
  const resp = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${cfg.accessToken}`,
      Accept: 'application/json',
    },
  });
  if (!resp.ok) {
    throw new Error(`pCloud HTTP ${resp.status}`);
  }
  return (await resp.json()) as T;
}

async function loadSocialDbFromPCloud(cfg: PCloudBackingConfig): Promise<void> {
  const listData = await pcloudJson<{
    result?: number;
    metadata?: {
      contents?: Array<{ name?: string; isfolder?: boolean; fileid?: number }>;
    };
  }>(cfg, 'listfolder', {
    folderid: String(cfg.folderId),
    recursive: '0',
  });

  if (listData.result && listData.result !== 0) return;

  const dbFile = listData.metadata?.contents?.find(
    (c) => !c.isfolder && c.name === SOCIAL_DB_FILENAME && typeof c.fileid === 'number',
  );
  if (!dbFile || typeof dbFile.fileid !== 'number') {
    globalSocial.__looproomSocialLastSyncAt = Date.now();
    return;
  }

  const linkData = await pcloudJson<{
    result?: number;
    hosts?: string[];
    path?: string;
  }>(cfg, 'getfilelink', {
    fileid: String(dbFile.fileid),
  });

  const host = linkData.hosts?.[0];
  if (
    linkData.result !== 0 ||
    !host ||
    !linkData.path ||
    !isValidPCloudContentHost(host) ||
    !linkData.path.startsWith('/')
  ) {
    return;
  }

  const resp = await fetch(`https://${host}${linkData.path}`);
  if (!resp.ok) return;
  const text = await resp.text();
  if (text.length > MAX_SOCIAL_DB_BYTES) return;

  const parsed = JSON.parse(text) as { version?: number; users?: unknown };
  if (!parsed || !Array.isArray(parsed.users)) return;

  for (const raw of parsed.users) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const userId = typeof rec['userId'] === 'string' ? rec['userId'].trim() : '';
    const editTokenHash = typeof rec['editTokenHash'] === 'string' ? rec['editTokenHash'].trim() : '';
    if (!/^[A-Za-z0-9_-]{12,48}$/.test(userId) || !/^[a-f0-9]{64}$/.test(editTokenHash)) {
      continue;
    }
    const pinSalt =
      typeof rec['pinSalt'] === 'string' && /^[a-f0-9]{32}$/.test(rec['pinSalt'])
        ? rec['pinSalt']
        : null;
    const pinHash =
      typeof rec['pinHash'] === 'string' && /^[a-f0-9]{128}$/.test(rec['pinHash'])
        ? rec['pinHash']
        : null;
    const heartedSongs = sanitizeHeartedSongs(rec['heartedSongs']);
    const totalHearts = heartedSongs.reduce((s, item) => s + item.hearts, 0);
    const updatedAt = Number.isFinite(Number(rec['updatedAt'])) ? Number(rec['updatedAt']) : 0;
    const lastSeenAt = Number.isFinite(Number(rec['lastSeenAt'])) ? Number(rec['lastSeenAt']) : updatedAt;

    const totalStars = sanitizeStars(rec['totalStars']);
    const unlockedItems = sanitizeUnlockedItems(rec['unlockedItems']);
    const usernameFont = sanitizeChoice(rec['usernameFont'], ALLOWED_FONTS);
    const usernameColor = sanitizeChoice(rec['usernameColor'], ALLOWED_COLORS);
    const playbackBarColor = sanitizeChoice(rec['playbackBarColor'], ALLOWED_COLORS);
    const avatarBorder = sanitizeChoice(rec['avatarBorder'], ALLOWED_BORDERS);
    const avatarBorderColor = sanitizeChoice(rec['avatarBorderColor'], ALLOWED_COLORS);

    const incoming: StoredSocialUser = {
      userId,
      editTokenHash,
      pinSalt: pinSalt && pinHash ? pinSalt : null,
      pinHash: pinSalt && pinHash ? pinHash : null,
      username: sanitizeText(rec['username'], 40, 'Host'),
      avatarDataUrl: sanitizeAvatarDataUrl(rec['avatarDataUrl']),
      totalHearts,
      totalStars,
      unlockedItems,
      usernameFont,
      usernameColor,
      playbackBarColor,
      avatarBorder,
      avatarBorderColor,
      isPlaying: false,
      playingTitle: null,
      isPlaylistPlay: false,
      activeMenu: null,
      offlineAt: lastSeenAt,
      lastSeenAt,
      updatedAt,
      heartedSongs,
    };

    const existing = socialUsers.get(userId);
    if (!existing || incoming.updatedAt >= existing.updatedAt) {
      socialUsers.set(userId, incoming);
    }
  }

  globalSocial.__looproomSocialLastSyncAt = Date.now();
}

async function saveSocialDbToPCloud(cfg: PCloudBackingConfig): Promise<void> {
  evictExpiredUsers();
  const payload = JSON.stringify(
    {
      version: 1,
      updatedAt: new Date().toISOString(),
      users: Array.from(socialUsers.values()),
    },
    null,
    2,
  );
  if (Buffer.byteLength(payload, 'utf8') > MAX_SOCIAL_DB_BYTES) {
    throw new Error('Social database exceeded maximum allowed size.');
  }

  const form = new FormData();
  form.append(
    'file',
    new Blob([payload], { type: 'application/json' }),
    SOCIAL_DB_FILENAME,
  );

  const uploadUrl = new URL(`https://${cfg.apiHost}/uploadfile`);
  uploadUrl.searchParams.set('folderid', String(cfg.folderId));
  uploadUrl.searchParams.set('filename', SOCIAL_DB_FILENAME);
  uploadUrl.searchParams.set('nopartial', '1');

  const resp = await fetch(uploadUrl.toString(), {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.accessToken}` },
    body: form,
  });
  const data = (await resp.json()) as { result?: number; error?: string };
  if (!resp.ok || (data.result && data.result !== 0)) {
    throw new Error(data.error || 'Failed to save social database to pCloud');
  }
  globalSocial.__looproomSocialLastSyncAt = Date.now();
}

function enqueuePCloudSave(): void {
  const cfg = getBackingConfig();
  if (!cfg) return;

  const prev = globalSocial.__looproomSocialWriteQueue ?? Promise.resolve();
  globalSocial.__looproomSocialWriteQueue = prev
    .then(() => saveSocialDbToPCloud(cfg))
    .catch((err) => {
      console.error('pCloud social DB save error:', err instanceof Error ? err.message : err);
    });
}

function schedulePCloudSave(immediate = false): void {
  if (!getBackingConfig()) return;
  if (globalSocial.__looproomSocialSaveTimer) {
    clearTimeout(globalSocial.__looproomSocialSaveTimer);
    globalSocial.__looproomSocialSaveTimer = null;
  }
  if (immediate) {
    enqueuePCloudSave();
    return;
  }
  globalSocial.__looproomSocialSaveTimer = setTimeout(() => {
    globalSocial.__looproomSocialSaveTimer = null;
    enqueuePCloudSave();
  }, 1500);
}

export async function bindSocialPCloudHost(config: {
  accessToken: string;
  apiHost: string;
  folderId?: number;
}): Promise<void> {
  // Prefer explicit env token if configured
  if (process.env['PCLOUD_SOCIAL_ACCESS_TOKEN']?.trim()) return;
  if (!ALLOWED_PCLOUD_API_HOSTS.has(config.apiHost)) return;
  const folderId =
    typeof config.folderId === 'number' && Number.isSafeInteger(config.folderId) && config.folderId >= 0
      ? config.folderId
      : 0;
  const nextCfg: PCloudBackingConfig = {
    accessToken: config.accessToken,
    apiHost: config.apiHost,
    folderId,
    source: 'connected',
  };
  globalSocial.__looproomSocialPCloud = nextCfg;
  try {
    await loadSocialDbFromPCloud(nextCfg);
    enqueuePCloudSave();
  } catch (err) {
    console.error('pCloud social DB initial load error:', err instanceof Error ? err.message : err);
  }
}

export async function initSocialPCloudFromEnv(): Promise<void> {
  const cfg = getBackingConfig();
  if (!cfg || cfg.source !== 'env') return;
  try {
    await loadSocialDbFromPCloud(cfg);
    console.log(`Loaded ${socialUsers.size} social profile(s) from pCloud.`);
  } catch (err) {
    console.error('pCloud social DB startup load error:', err instanceof Error ? err.message : err);
  }
}

function toPublicUser(u: StoredSocialUser, now: number): PublicSocialUser {
  const activelyPlaying = Boolean(u.isPlaying && u.playingTitle);
  const activeWindowMs = activelyPlaying ? PLAYING_ONLINE_WINDOW_MS : ONLINE_WINDOW_MS;
  const isOnline = !u.offlineAt && now - u.lastSeenAt <= activeWindowMs;
  const offlineAt = isOnline ? null : (u.offlineAt ?? u.lastSeenAt + activeWindowMs);
  const isPlaylistPlay = isOnline && Boolean(u.isPlaylistPlay);
  const isPlaying = isOnline && activelyPlaying;
  const activeMenu =
    isOnline && typeof u.activeMenu === 'string' && ALLOWED_MENUS.has(u.activeMenu)
      ? u.activeMenu
      : null;
  return {
    userId: u.userId,
    username: u.username,
    avatarDataUrl: u.avatarDataUrl,
    totalHearts: u.totalHearts,
    totalStars: u.totalStars ?? 0,
    usernameFont: u.usernameFont ?? 'default',
    usernameColor: u.usernameColor ?? 'default',
    playbackBarColor: u.playbackBarColor ?? 'default',
    avatarBorder: u.avatarBorder ?? 'default',
    avatarBorderColor: u.avatarBorderColor ?? 'default',
    hasPin: Boolean(u.pinHash && u.pinSalt),
    isOnline,
    isPlaying,
    playingTitle: isPlaying ? (u.playingTitle ?? null) : null,
    isPlaylistPlay,
    activeMenu,
    offlineAt,
    lastSeenAt: u.lastSeenAt,
    heartedSongs: u.heartedSongs,
  };
}

export function registerSocialRoutes(app: Express): void {
  // Public canonical app URL for Invite QR codes
  app.get('/api/invite/info', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ appUrl: getAppUrl() });
  });

  // Upsert the current user's public profile and hearted songs (protected by per-device editToken)
  app.post('/api/social/profile', (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin.' });
      return;
    }

    evictExpiredUsers();
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid payload.' });
      return;
    }

    const userId = typeof body['userId'] === 'string' ? body['userId'].trim() : '';
    const editToken = typeof body['editToken'] === 'string' ? body['editToken'].trim() : '';
    if (!/^[A-Za-z0-9_-]{12,48}$/.test(userId) || editToken.length < 16 || editToken.length > 128) {
      res.status(400).json({ error: 'Invalid profile credentials.' });
      return;
    }

    const existing = socialUsers.get(userId);
    if (existing && !verifyEditToken(existing, editToken)) {
      res.status(401).json({ error: 'Unauthorized profile update.' });
      return;
    }

    if (!existing && socialUsers.size >= MAX_USERS) {
      let oldestId: string | null = null;
      let oldestAt = Infinity;
      for (const [id, u] of socialUsers.entries()) {
        if (u.lastSeenAt < oldestAt) {
          oldestAt = u.lastSeenAt;
          oldestId = id;
        }
      }
      if (oldestId) socialUsers.delete(oldestId);
    }

    const username = sanitizeText(body['username'], 40, 'Host');
    const avatarDataUrl = sanitizeAvatarDataUrl(body['avatarDataUrl']);
    const heartedSongs = sanitizeHeartedSongs(body['heartedSongs']);
    const totalHearts = heartedSongs.reduce((sum, s) => sum + s.hearts, 0);
    const totalStars =
      body['totalStars'] !== undefined ? sanitizeStars(body['totalStars']) : (existing?.totalStars ?? 0);
    const unlockedItems =
      body['unlockedItems'] !== undefined
        ? sanitizeUnlockedItems(body['unlockedItems'])
        : (existing?.unlockedItems ?? []);
    const usernameFont =
      body['usernameFont'] !== undefined
        ? sanitizeChoice(body['usernameFont'], ALLOWED_FONTS)
        : (existing?.usernameFont ?? 'default');
    const usernameColor =
      body['usernameColor'] !== undefined
        ? sanitizeChoice(body['usernameColor'], ALLOWED_COLORS)
        : (existing?.usernameColor ?? 'default');
    const playbackBarColor =
      body['playbackBarColor'] !== undefined
        ? sanitizeChoice(body['playbackBarColor'], ALLOWED_COLORS)
        : (existing?.playbackBarColor ?? 'default');
    const avatarBorder =
      body['avatarBorder'] !== undefined
        ? sanitizeChoice(body['avatarBorder'], ALLOWED_BORDERS)
        : (existing?.avatarBorder ?? 'default');
    const avatarBorderColor =
      body['avatarBorderColor'] !== undefined
        ? sanitizeChoice(body['avatarBorderColor'], ALLOWED_COLORS)
        : (existing?.avatarBorderColor ?? 'default');
    const rawPlayingTitle = sanitizeText(body['playingTitle'], 160, '');
    const isPlaying = Boolean(body['isPlaying']) && Boolean(rawPlayingTitle);
    const playingTitle = isPlaying ? rawPlayingTitle : null;
    const isPlaylistPlay = Boolean(body['isPlaylistPlay']);
    const rawMenu = body['activeMenu'];
    const activeMenu =
      typeof rawMenu === 'string' && ALLOWED_MENUS.has(rawMenu)
        ? rawMenu
        : (existing?.activeMenu ?? 'player');
    const now = Date.now();

    const changedMeaningfully =
      !existing ||
      existing.username !== username ||
      existing.avatarDataUrl !== avatarDataUrl ||
      existing.totalHearts !== totalHearts ||
      (existing.totalStars ?? 0) !== totalStars ||
      (existing.usernameFont ?? 'default') !== usernameFont ||
      (existing.usernameColor ?? 'default') !== usernameColor ||
      (existing.playbackBarColor ?? 'default') !== playbackBarColor ||
      (existing.avatarBorder ?? 'default') !== avatarBorder ||
      (existing.avatarBorderColor ?? 'default') !== avatarBorderColor ||
      JSON.stringify(existing.unlockedItems ?? []) !== JSON.stringify(unlockedItems) ||
      JSON.stringify(existing.heartedSongs) !== JSON.stringify(heartedSongs);

    socialUsers.set(userId, {
      userId,
      editTokenHash: existing ? existing.editTokenHash : sha256Hex(editToken),
      pinSalt: existing ? existing.pinSalt : null,
      pinHash: existing ? existing.pinHash : null,
      username,
      avatarDataUrl,
      totalHearts,
      totalStars,
      unlockedItems,
      usernameFont,
      usernameColor,
      playbackBarColor,
      avatarBorder,
      avatarBorderColor,
      isPlaying,
      playingTitle,
      isPlaylistPlay,
      activeMenu,
      offlineAt: null,
      lastSeenAt: now,
      updatedAt: changedMeaningfully ? now : (existing?.updatedAt ?? now),
      heartedSongs,
    });

    if (changedMeaningfully) {
      schedulePCloudSave(false);
    }

    res.json({
      ok: true,
      totalHearts,
      totalStars,
      hasPin: Boolean(existing?.pinHash && existing?.pinSalt),
      lastSeenAt: now,
    });
  });

  // Mark a user Away immediately when they close or leave the app
  app.post('/api/social/offline', (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin.' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const userId = typeof body?.['userId'] === 'string' ? body['userId'].trim() : '';
    const editToken = typeof body?.['editToken'] === 'string' ? body['editToken'].trim() : '';
    if (!/^[A-Za-z0-9_-]{12,48}$/.test(userId) || editToken.length < 16 || editToken.length > 128) {
      res.status(400).json({ error: 'Invalid profile credentials.' });
      return;
    }

    const existing = socialUsers.get(userId);
    if (!existing) {
      res.json({ ok: true });
      return;
    }
    if (!verifyEditToken(existing, editToken)) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }

    existing.offlineAt = Date.now();
    existing.isPlaying = false;
    existing.playingTitle = null;
    existing.isPlaylistPlay = false;
    existing.activeMenu = null;
    res.json({ ok: true });
  });

  // Set or change the user's 6-12 digit recovery PIN (salted scrypt hash only)
  app.post('/api/social/pin', (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin.' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const userId = typeof body?.['userId'] === 'string' ? body['userId'].trim() : '';
    const editToken = typeof body?.['editToken'] === 'string' ? body['editToken'].trim() : '';
    const pin = body?.['pin'];

    if (!/^[A-Za-z0-9_-]{12,48}$/.test(userId) || editToken.length < 16 || editToken.length > 128) {
      res.status(400).json({ error: 'Invalid profile credentials.' });
      return;
    }
    if (!isValidPin(pin)) {
      res.status(400).json({ error: 'PIN must be 6 to 12 digits.' });
      return;
    }

    const existing = socialUsers.get(userId);
    if (!existing) {
      res.status(404).json({ error: 'Profile not synced yet. Please try again.' });
      return;
    }
    if (!verifyEditToken(existing, editToken)) {
      res.status(401).json({ error: 'Unauthorized PIN update.' });
      return;
    }

    const saltHex = crypto.randomBytes(16).toString('hex');
    existing.pinSalt = saltHex;
    existing.pinHash = hashPin(pin, saltHex);
    existing.updatedAt = Date.now();
    existing.lastSeenAt = Date.now();

    schedulePCloudSave(true);
    res.json({ ok: true, hasPin: true });
  });

  // Recover a PIN-protected profile (rate-limited, rotates editToken on success)
  app.post('/api/social/recover', (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin.' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const userId = typeof body?.['userId'] === 'string' ? body['userId'].trim() : '';
    const pin = body?.['pin'];

    if (!/^[A-Za-z0-9_-]{12,48}$/.test(userId) || !isValidPin(pin)) {
      res.status(400).json({ error: 'Enter a valid 6 to 12 digit PIN.' });
      return;
    }

    const ip = req.ip || 'unknown';
    const ipKey = `${userId}:${ip}`;
    const userKey = `${userId}:*`;

    const waitSec = Math.max(
      getLockoutRemainingSeconds(ipKey),
      getLockoutRemainingSeconds(userKey),
    );
    if (waitSec > 0) {
      const mins = Math.max(1, Math.ceil(waitSec / 60));
      res.status(429).json({
        error: `Too many failed attempts. Try again in ${mins} min.`,
      });
      return;
    }

    const user = socialUsers.get(userId);
    if (!user || !user.pinHash || !user.pinSalt) {
      recordPinFailure(ipKey, MAX_PIN_FAILS_PER_IP);
      res.status(401).json({ error: 'Incorrect PIN.' });
      return;
    }

    const candidateHash = hashPin(pin, user.pinSalt);
    if (!timingSafeHexEqual(candidateHash, user.pinHash)) {
      recordPinFailure(ipKey, MAX_PIN_FAILS_PER_IP);
      recordPinFailure(userKey, MAX_PIN_FAILS_PER_USER);
      res.status(401).json({ error: 'Incorrect PIN.' });
      return;
    }

    pinFails.delete(ipKey);
    pinFails.delete(userKey);

    // Rotate editToken so the recovered device cleanly owns the profile
    const newEditToken = crypto.randomBytes(24).toString('hex');
    user.editTokenHash = sha256Hex(newEditToken);
    user.lastSeenAt = Date.now();
    user.updatedAt = Date.now();

    schedulePCloudSave(true);

    res.json({
      ok: true,
      userId: user.userId,
      editToken: newEditToken,
      username: user.username,
      avatarDataUrl: user.avatarDataUrl,
      heartedSongs: user.heartedSongs,
      totalHearts: user.totalHearts,
      totalStars: user.totalStars ?? 0,
      unlockedItems: user.unlockedItems ?? [],
      usernameFont: user.usernameFont ?? 'default',
      usernameColor: user.usernameColor ?? 'default',
      playbackBarColor: user.playbackBarColor ?? 'default',
      avatarBorder: user.avatarBorder ?? 'default',
      avatarBorderColor: user.avatarBorderColor ?? 'default',
      hasPin: true,
    });
  });

  // Allow the connected pCloud host to bind/reload the shared Social DB file explicitly
  app.post('/api/social/pcloud/bind', async (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin.' });
      return;
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSession(sid);
    if (!session) {
      res.status(401).json({ error: 'Connect pCloud in Cloud Sync first.' });
      return;
    }

    const rawFolder = req.body?.folderId;
    const parsedFolder =
      rawFolder === undefined || rawFolder === null || rawFolder === '' ? 0 : Number(rawFolder);
    if (!Number.isSafeInteger(parsedFolder) || parsedFolder < 0) {
      res.status(400).json({ error: 'Invalid folder ID.' });
      return;
    }

    try {
      await bindSocialPCloudHost({
        accessToken: session.accessToken,
        apiHost: session.apiHost,
        folderId: parsedFolder,
      });
      const cfg = getBackingConfig();
      res.json({
        ok: true,
        pcloudBacking: cfg?.source ?? 'none',
        lastSyncedAt: globalSocial.__looproomSocialLastSyncAt ?? null,
        userCount: socialUsers.size,
      });
    } catch {
      res.status(500).json({ error: 'Failed to sync Social database with pCloud.' });
    }
  });

  // Public list of active & recent Looproom users (never leaks editTokenHash, pinHash, or pinSalt)
  app.get('/api/social/users', (_req: Request, res: Response) => {
    evictExpiredUsers();
    const now = Date.now();
    const cfg = getBackingConfig();
    const users: PublicSocialUser[] = Array.from(socialUsers.values())
      .map((u) => toPublicUser(u, now))
      .sort((a, b) => {
        if (b.totalHearts !== a.totalHearts) return b.totalHearts - a.totalHearts;
        const nameCmp = a.username.localeCompare(b.username);
        if (nameCmp !== 0) return nameCmp;
        return a.userId.localeCompare(b.userId);
      });

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      users,
      serverNow: now,
      pcloudBacking: cfg?.source ?? 'none',
      lastSyncedAt: globalSocial.__looproomSocialLastSyncAt ?? null,
    });
  });

  // Request to join a Vibing host's Jam session
  app.post('/api/social/jam/request', (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin.' });
      return;
    }

    evictExpiredJamRequests();
    const body = req.body as Record<string, unknown> | undefined;
    const requesterUserId =
      typeof body?.['requesterUserId'] === 'string' ? body['requesterUserId'].trim() : '';
    const editToken =
      typeof body?.['editToken'] === 'string' ? body['editToken'].trim() : '';
    const hostUserId =
      typeof body?.['hostUserId'] === 'string' ? body['hostUserId'].trim() : '';

    if (
      !/^[A-Za-z0-9_-]{12,48}$/.test(requesterUserId) ||
      !/^[A-Za-z0-9_-]{12,48}$/.test(hostUserId) ||
      editToken.length < 16 ||
      editToken.length > 128
    ) {
      res.status(400).json({ error: 'Invalid Jam request parameters.' });
      return;
    }
    if (requesterUserId === hostUserId) {
      res.status(400).json({ error: 'You cannot join your own Jam.' });
      return;
    }

    const requester = socialUsers.get(requesterUserId);
    if (!requester || !verifyEditToken(requester, editToken)) {
      res.status(401).json({ error: 'Profile not synced or unauthorized.' });
      return;
    }

    const host = socialUsers.get(hostUserId);
    if (!host) {
      res.status(404).json({ error: 'Host profile not found.' });
      return;
    }
    const now = Date.now();
    const publicHost = toPublicUser(host, now);
    if (!publicHost.isOnline || !publicHost.isPlaying || !publicHost.playingTitle) {
      res.status(409).json({ error: 'Host is no longer Vibing.' });
      return;
    }

    // Reuse recent pending request between same host & requester
    for (const existing of jamRequests.values()) {
      if (
        existing.hostUserId === hostUserId &&
        existing.requesterUserId === requesterUserId &&
        existing.status === 'pending' &&
        now - existing.createdAt < 45_000
      ) {
        pushSocialEvent(hostUserId, {
          type: 'jam:request',
          request: {
            requestId: existing.requestId,
            hostUserId: existing.hostUserId,
            requesterUserId: existing.requesterUserId,
            requesterUsername: existing.requesterUsername,
            requesterAvatarDataUrl: existing.requesterAvatarDataUrl,
            createdAt: existing.createdAt,
          },
        });
        res.json({ ok: true, requestId: existing.requestId, status: existing.status });
        return;
      }
    }

    const requestId = crypto.randomBytes(10).toString('base64url');
    const record: JamRequestRecord = {
      requestId,
      hostUserId,
      requesterUserId,
      requesterUsername: requester.username,
      requesterAvatarDataUrl: requester.avatarDataUrl,
      status: 'pending',
      roomId: null,
      createdAt: now,
      updatedAt: now,
    };
    jamRequests.set(requestId, record);

    pushSocialEvent(hostUserId, {
      type: 'jam:request',
      request: {
        requestId: record.requestId,
        hostUserId: record.hostUserId,
        requesterUserId: record.requesterUserId,
        requesterUsername: record.requesterUsername,
        requesterAvatarDataUrl: record.requesterAvatarDataUrl,
        createdAt: record.createdAt,
      },
    });

    res.status(201).json({ ok: true, requestId, status: 'pending' });
  });

  // Host responds (accept + Cast roomId, or decline) to a Jam request
  app.post('/api/social/jam/respond', (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin.' });
      return;
    }

    evictExpiredJamRequests();
    const body = req.body as Record<string, unknown> | undefined;
    const hostUserId =
      typeof body?.['hostUserId'] === 'string' ? body['hostUserId'].trim() : '';
    const editToken =
      typeof body?.['editToken'] === 'string' ? body['editToken'].trim() : '';
    const requestId =
      typeof body?.['requestId'] === 'string' ? body['requestId'].trim() : '';
    const accept = Boolean(body?.['accept']);
    const rawRoomId = typeof body?.['roomId'] === 'string' ? body['roomId'].trim() : '';

    if (
      !/^[A-Za-z0-9_-]{12,48}$/.test(hostUserId) ||
      !/^[A-Za-z0-9_-]{8,32}$/.test(requestId) ||
      editToken.length < 16 ||
      editToken.length > 128
    ) {
      res.status(400).json({ error: 'Invalid Jam response parameters.' });
      return;
    }

    const host = socialUsers.get(hostUserId);
    if (!host || !verifyEditToken(host, editToken)) {
      res.status(401).json({ error: 'Unauthorized host.' });
      return;
    }

    const rec = jamRequests.get(requestId);
    if (!rec || rec.hostUserId !== hostUserId) {
      res.status(404).json({ error: 'Jam request expired or not found.' });
      return;
    }

    if (accept && !/^[A-Za-z0-9_-]{8,32}$/.test(rawRoomId)) {
      res.status(400).json({ error: 'A valid Cast room ID is required to accept.' });
      return;
    }

    rec.status = accept ? 'accepted' : 'declined';
    rec.roomId = accept ? rawRoomId : null;
    rec.updatedAt = Date.now();

    if (accept && rec.roomId) {
      pushSocialEvent(rec.requesterUserId, {
        type: 'jam:accepted',
        requestId: rec.requestId,
        hostUserId: rec.hostUserId,
        hostUsername: host.username,
        roomId: rec.roomId,
      });
    } else {
      pushSocialEvent(rec.requesterUserId, {
        type: 'jam:declined',
        requestId: rec.requestId,
        hostUserId: rec.hostUserId,
      });
    }

    pushSocialEvent(hostUserId, {
      type: 'jam:resolved',
      requestId: rec.requestId,
    });

    res.json({ ok: true, status: rec.status, roomId: rec.roomId });
  });

  // Fallback polling for incoming pending host Jam requests & outgoing request status updates
  app.post('/api/social/jam/poll', (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin.' });
      return;
    }

    evictExpiredJamRequests();
    const body = req.body as Record<string, unknown> | undefined;
    const userId = typeof body?.['userId'] === 'string' ? body['userId'].trim() : '';
    const editToken = typeof body?.['editToken'] === 'string' ? body['editToken'].trim() : '';
    const rawOutgoing = Array.isArray(body?.['outgoingRequestIds'])
      ? (body['outgoingRequestIds'] as unknown[])
      : [];

    if (!/^[A-Za-z0-9_-]{12,48}$/.test(userId) || editToken.length < 16 || editToken.length > 128) {
      res.status(400).json({ error: 'Invalid credentials.' });
      return;
    }

    const user = socialUsers.get(userId);
    if (!user || !verifyEditToken(user, editToken)) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }

    const incomingPending = [];
    for (const rec of jamRequests.values()) {
      if (rec.hostUserId === userId && rec.status === 'pending') {
        incomingPending.push({
          requestId: rec.requestId,
          hostUserId: rec.hostUserId,
          requesterUserId: rec.requesterUserId,
          requesterUsername: rec.requesterUsername,
          requesterAvatarDataUrl: rec.requesterAvatarDataUrl,
          createdAt: rec.createdAt,
        });
      }
    }

    const outgoingUpdates: Array<{
      requestId: string;
      hostUserId: string;
      status: 'pending' | 'accepted' | 'declined';
      roomId: string | null;
    }> = [];
    for (const id of rawOutgoing) {
      if (typeof id !== 'string') continue;
      const rec = jamRequests.get(id);
      if (rec && rec.requesterUserId === userId) {
        outgoingUpdates.push({
          requestId: rec.requestId,
          hostUserId: rec.hostUserId,
          status: rec.status,
          roomId: rec.roomId,
        });
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({ incomingPending, outgoingUpdates });
  });
}

const socialWss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 });

export function handleSocialUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
  socialWss.handleUpgrade(req, socket, head, (ws) => {
    socialWss.emit('connection', ws, req);
  });
}

socialWss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
  let url: URL;
  try {
    url = new URL(req.url || '/', 'http://localhost');
  } catch {
    ws.close(1008, 'Bad request');
    return;
  }

  const userId = url.searchParams.get('userId')?.trim() || '';
  const token = url.searchParams.get('token')?.trim() || '';
  if (!/^[A-Za-z0-9_-]{12,48}$/.test(userId) || token.length < 16 || token.length > 128) {
    ws.close(1008, 'Invalid credentials');
    return;
  }

  const existing = socialUsers.get(userId);
  if (!existing || !verifyEditToken(existing, token)) {
    ws.close(1008, 'Unauthorized social socket');
    return;
  }

  let set = socialSockets.get(userId);
  if (!set) {
    set = new Set();
    socialSockets.set(userId, set);
  }
  set.add(ws);

  // Flush any pending incoming Jam requests right away on connect
  evictExpiredJamRequests();
  for (const rec of jamRequests.values()) {
    if (rec.hostUserId === userId && rec.status === 'pending') {
      try {
        ws.send(
          JSON.stringify({
            type: 'jam:request',
            request: {
              requestId: rec.requestId,
              hostUserId: rec.hostUserId,
              requesterUserId: rec.requesterUserId,
              requesterUsername: rec.requesterUsername,
              requesterAvatarDataUrl: rec.requesterAvatarDataUrl,
              createdAt: rec.createdAt,
            },
          }),
        );
      } catch {
        // Ignore
      }
    }
  }

  ws.on('message', (rawBuf) => {
    try {
      const msg = JSON.parse(rawBuf.toString('utf8')) as Record<string, unknown>;
      if (msg['type'] === 'social:ping') {
        ws.send(JSON.stringify({ type: 'social:pong', serverNow: Date.now() }));
      }
    } catch {
      // Ignore malformed client frames
    }
  });

  ws.on('close', () => {
    const group = socialSockets.get(userId);
    if (!group) return;
    group.delete(ws);
    if (group.size === 0) {
      socialSockets.delete(userId);
    }
  });
});

