import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Express, Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { getAppUrl, isAllowedRequestOrigin } from './oauthHelpers.ts';

const ROOM_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours inactivity expiry
const HOST_DISCONNECT_GRACE_MS = 60 * 1000; // 60s grace for temporary blips
const MAX_ROOMS = 100;
const MAX_LISTENERS_PER_ROOM = 50;
const MAX_AUDIO_BYTES = 35 * 1024 * 1024; // 35 MB per room
const MAX_TOTAL_AUDIO_BYTES = 120 * 1024 * 1024; // 120 MB server cap

const ALLOWED_EXTEND_PRESETS = new Set([
  'once',
  'loops-2',
  'loops-4',
  '15m',
  '30m',
  'endless',
]);

const ALLOWED_AUDIO_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/flac',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/opus',
  'audio/webm',
]);

export interface PublicCastState {
  roomId: string;
  trackKey: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl: string | null;
  accentColor: string;
  duration: number;
  currentTime: number;
  isPlaying: boolean;
  isFadingOut: boolean;
  fadeProgress: number;
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  extendPreset: string;
  hasAudio: boolean;
  audioVersion: number;
  listenerCount: number;
  updatedAt: number;
  serverNow: number;
}

interface StoredAudio {
  buffer: Buffer;
  contentType: string;
  version: number;
  updatedAt: number;
}

interface CastRoom {
  roomId: string;
  hostTokenHash: Buffer;
  state: Omit<PublicCastState, 'listenerCount' | 'serverNow' | 'hasAudio' | 'audioVersion'>;
  audio: StoredAudio | null;
  audioVersion: number;
  hostSocket: WebSocket | null;
  listeners: Set<WebSocket>;
  heartsByTrack: Map<string, Set<string>>;
  createdAt: number;
  lastActiveAt: number;
  disconnectTimer: NodeJS.Timeout | null;
}

const globalCast = globalThis as typeof globalThis & {
  __looproomCastRooms?: Map<string, CastRoom>;
};

const rooms = (globalCast.__looproomCastRooms ??= new Map());

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function verifyHostToken(room: CastRoom, rawToken: string | undefined): boolean {
  if (!rawToken || typeof rawToken !== 'string' || rawToken.length > 256) return false;
  const candidateHash = sha256Buffer(rawToken);
  return (
    candidateHash.length === room.hostTokenHash.length &&
    crypto.timingSafeEqual(candidateHash, room.hostTokenHash)
  );
}

function sanitizeText(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return cleaned.slice(0, maxLen) || fallback;
}

function sanitizeArtworkUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 512) return null;
  // Allow only same-origin asset paths or explicit HTTPS URLs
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

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function buildPublicState(room: CastRoom): PublicCastState {
  return {
    ...room.state,
    hasAudio: Boolean(room.audio),
    audioVersion: room.audioVersion,
    listenerCount: room.listeners.size,
    serverNow: Date.now(),
  };
}

function totalAudioBytes(): number {
  let sum = 0;
  for (const r of rooms.values()) {
    if (r.audio) sum += r.audio.buffer.length;
  }
  return sum;
}

function evictExpiredRooms(): void {
  const now = Date.now();
  for (const [id, room] of rooms.entries()) {
    if (now - room.lastActiveAt > ROOM_TTL_MS) {
      closeRoom(id, false);
    }
  }
}

function evictOldestAudioIfNeeded(incomingBytes: number, excludeRoomId: string): void {
  while (totalAudioBytes() + incomingBytes > MAX_TOTAL_AUDIO_BYTES) {
    let oldestRoom: CastRoom | null = null;
    for (const room of rooms.values()) {
      if (room.roomId === excludeRoomId || !room.audio) continue;
      if (!oldestRoom || room.audio.updatedAt < (oldestRoom.audio?.updatedAt ?? Infinity)) {
        oldestRoom = room;
      }
    }
    if (!oldestRoom) break;
    oldestRoom.audio = null;
    broadcastState(oldestRoom);
  }
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore transient send errors
    }
  }
}

function broadcastState(room: CastRoom): void {
  const msg = { type: 'cast:state', state: buildPublicState(room) };
  for (const listener of room.listeners) {
    sendJson(listener, msg);
  }
  if (room.hostSocket) {
    sendJson(room.hostSocket, {
      type: 'cast:listeners',
      listenerCount: room.listeners.size,
    });
  }
}

function closeRoom(roomId: string, notifyEnded = true): void {
  const room = rooms.get(roomId);
  if (!room) return;
  if (room.disconnectTimer) {
    clearTimeout(room.disconnectTimer);
    room.disconnectTimer = null;
  }
  rooms.delete(roomId);
  for (const listener of room.listeners) {
    if (notifyEnded) {
      sendJson(listener, { type: 'cast:ended' });
    }
    try {
      listener.close(1000, 'Cast ended');
    } catch {
      // Ignore
    }
  }
  room.listeners.clear();
  if (room.hostSocket) {
    try {
      room.hostSocket.close(1000, 'Cast ended');
    } catch {
      // Ignore
    }
    room.hostSocket = null;
  }
  room.audio = null;
}

function applyIncomingState(room: CastRoom, raw: Record<string, unknown>): void {
  const duration = clampFinite(raw['duration'], 0, 24 * 3600, room.state.duration);
  const currentTime = clampFinite(
    raw['currentTime'],
    0,
    Math.max(duration, 24 * 3600),
    room.state.currentTime,
  );
  const loopStart = clampFinite(raw['loopStart'], 0, Math.max(duration, 24 * 3600), room.state.loopStart);
  const loopEnd = clampFinite(raw['loopEnd'], loopStart, Math.max(duration, 24 * 3600), room.state.loopEnd);
  const presetRaw = typeof raw['extendPreset'] === 'string' ? raw['extendPreset'] : room.state.extendPreset;

  const nextTrackKey = sanitizeText(raw['trackKey'], 160, room.state.trackKey);
  // Clear stale audio if the track changed and the new audio hasn't uploaded yet
  if (nextTrackKey && nextTrackKey !== room.state.trackKey) {
    room.audio = null;
  }

  room.state = {
    roomId: room.roomId,
    trackKey: nextTrackKey,
    title: sanitizeText(raw['title'], 160, 'Untitled Track'),
    artist: sanitizeText(raw['artist'], 120, 'Unknown Artist'),
    album: sanitizeText(raw['album'], 120, ''),
    artworkUrl: sanitizeArtworkUrl(raw['artworkUrl']),
    accentColor: sanitizeHexColor(raw['accentColor']),
    duration,
    currentTime,
    isPlaying: Boolean(raw['isPlaying']),
    isFadingOut: Boolean(raw['isFadingOut']),
    fadeProgress: clampFinite(raw['fadeProgress'], 0, 1, 0),
    loopEnabled: Boolean(raw['loopEnabled']),
    loopStart,
    loopEnd,
    extendPreset: ALLOWED_EXTEND_PRESETS.has(presetRaw) ? presetRaw : 'once',
    updatedAt: Date.now(),
  };
  room.lastActiveAt = Date.now();
}

function getSafeRoomId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (!/^[A-Za-z0-9_-]{8,32}$/.test(raw)) return null;
  return raw;
}

function getHeaderToken(req: Request): string | undefined {
  const header = req.headers['x-cast-host-token'];
  return typeof header === 'string' ? header : undefined;
}

function getSafeListenerId(raw: string | null): string {
  if (raw && /^[A-Za-z0-9_-]{8,48}$/.test(raw)) {
    return raw;
  }
  return crypto.randomBytes(12).toString('base64url');
}

export function registerCastRoutes(app: Express): void {
  // Create a new Cast session (host)
  app.post('/api/cast/session', (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin.' });
      return;
    }

    evictExpiredRooms();
    while (rooms.size >= MAX_ROOMS) {
      const oldestId = rooms.keys().next().value;
      if (!oldestId) break;
      closeRoom(oldestId, true);
    }

    const roomId = crypto.randomBytes(8).toString('base64url');
    const hostToken = crypto.randomBytes(24).toString('base64url');
    const now = Date.now();

    const room: CastRoom = {
      roomId,
      hostTokenHash: sha256Buffer(hostToken),
      state: {
        roomId,
        trackKey: '',
        title: 'Untitled Track',
        artist: 'Looproom',
        album: '',
        artworkUrl: null,
        accentColor: '#E8553A',
        duration: 0,
        currentTime: 0,
        isPlaying: false,
        isFadingOut: false,
        fadeProgress: 0,
        loopEnabled: false,
        loopStart: 0,
        loopEnd: 0,
        extendPreset: 'once',
        updatedAt: now,
      },
      audio: null,
      audioVersion: 0,
      hostSocket: null,
      listeners: new Set(),
      heartsByTrack: new Map(),
      createdAt: now,
      lastActiveAt: now,
      disconnectTimer: null,
    };

    if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
      applyIncomingState(room, req.body as Record<string, unknown>);
    }

    rooms.set(roomId, room);

    const joinUrl = `${getAppUrl()}/cast/${roomId}`;
    res.status(201).json({
      roomId,
      hostToken,
      joinUrl,
      state: buildPublicState(room),
    });
  });

  // Public read of current Cast room state (never leaks hostToken)
  app.get('/api/cast/rooms/:roomId', (req: Request, res: Response) => {
    evictExpiredRooms();
    const roomId = getSafeRoomId(req.params['roomId']);
    if (!roomId) {
      res.status(400).json({ error: 'Invalid session ID.' });
      return;
    }
    const room = rooms.get(roomId);
    if (!room) {
      res.status(404).json({ error: 'Session not found or ended.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ state: buildPublicState(room) });
  });

  // Host uploads the active track's audio bytes so listeners can hear live playback
  app.put('/api/cast/rooms/:roomId/audio', (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin.' });
      return;
    }
    const roomId = getSafeRoomId(req.params['roomId']);
    if (!roomId) {
      res.status(400).json({ error: 'Invalid session ID.' });
      return;
    }
    const room = rooms.get(roomId);
    if (!room) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    if (!verifyHostToken(room, getHeaderToken(req))) {
      res.status(401).json({ error: 'Invalid host credentials.' });
      return;
    }

    const rawCt = (req.headers['content-type'] || 'audio/mpeg').split(';')[0].trim().toLowerCase();
    const contentType = ALLOWED_AUDIO_TYPES.has(rawCt) ? rawCt : 'audio/mpeg';

    const chunks: Buffer[] = [];
    let received = 0;
    let aborted = false;

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      received += chunk.length;
      if (received > MAX_AUDIO_BYTES) {
        aborted = true;
        res.status(413).json({ error: 'Audio track exceeds 35 MB cast limit.' });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      if (received === 0) {
        res.status(400).json({ error: 'Empty audio payload.' });
        return;
      }
      const buffer = Buffer.concat(chunks, received);
      evictOldestAudioIfNeeded(buffer.length, room.roomId);
      room.audioVersion += 1;
      room.audio = {
        buffer,
        contentType,
        version: room.audioVersion,
        updatedAt: Date.now(),
      };
      room.lastActiveAt = Date.now();
      broadcastState(room);
      res.json({ ok: true, audioVersion: room.audioVersion });
    });

    req.on('error', () => {
      if (!aborted && !res.headersSent) {
        res.status(500).json({ error: 'Failed to receive audio.' });
      }
    });
  });

  // Listener audio stream with safe HTTP Range support (206 Partial Content)
  app.get('/api/cast/rooms/:roomId/audio', (req: Request, res: Response) => {
    evictExpiredRooms();
    const roomId = getSafeRoomId(req.params['roomId']);
    if (!roomId) {
      res.status(400).json({ error: 'Invalid session ID.' });
      return;
    }
    const room = rooms.get(roomId);
    if (!room || !room.audio) {
      res.status(404).json({ error: 'Audio stream unavailable.' });
      return;
    }

    const { buffer, contentType } = room.audio;
    const total = buffer.length;
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');

    const range = req.headers.range;
    if (typeof range === 'string') {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (match) {
        const startStr = match[1];
        const endStr = match[2];
        let start = startStr ? Number.parseInt(startStr, 10) : 0;
        let end = endStr ? Number.parseInt(endStr, 10) : total - 1;
        if (!startStr && endStr) {
          start = Math.max(0, total - Number.parseInt(endStr, 10));
          end = total - 1;
        }
        if (
          Number.isFinite(start) &&
          Number.isFinite(end) &&
          start >= 0 &&
          start < total &&
          end >= start
        ) {
          end = Math.min(end, total - 1);
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
          res.setHeader('Content-Length', String(end - start + 1));
          res.end(buffer.subarray(start, end + 1));
          return;
        }
        res.status(416);
        res.setHeader('Content-Range', `bytes */${total}`);
        res.end();
        return;
      }
    }

    res.status(200);
    res.setHeader('Content-Length', String(total));
    res.end(buffer);
  });

  // Explicit host stop route
  app.delete('/api/cast/rooms/:roomId', (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin.' });
      return;
    }
    const roomId = getSafeRoomId(req.params['roomId']);
    if (!roomId) {
      res.status(400).json({ error: 'Invalid session ID.' });
      return;
    }
    const room = rooms.get(roomId);
    if (!room) {
      res.json({ ok: true });
      return;
    }
    if (!verifyHostToken(room, getHeaderToken(req))) {
      res.status(401).json({ error: 'Invalid host credentials.' });
      return;
    }
    closeRoom(roomId, true);
    res.json({ ok: true });
  });
}

const castWss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
let castCleanupStarted = false;

export function handleCastUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
  castWss.handleUpgrade(req, socket, head, (ws) => {
    castWss.emit('connection', ws, req);
  });
}

export function initCastWebSocketHub(): void {
  if (!castCleanupStarted) {
    castCleanupStarted = true;
    const cleanupInterval = setInterval(evictExpiredRooms, 5 * 60 * 1000);
    cleanupInterval.unref?.();
  }
}

castWss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    let url: URL;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      ws.close(1008, 'Bad request');
      return;
    }

    const roomId = getSafeRoomId(url.searchParams.get('room'));
    const role = url.searchParams.get('role');
    if (!roomId || (role !== 'host' && role !== 'listener')) {
      ws.close(1008, 'Invalid parameters');
      return;
    }

    const room = rooms.get(roomId);
    if (!room) {
      sendJson(ws, { type: 'cast:ended' });
      ws.close(1000, 'Session not found');
      return;
    }

    if (role === 'host') {
      const token = url.searchParams.get('token') ?? undefined;
      if (!verifyHostToken(room, token)) {
        ws.close(1008, 'Unauthorized host');
        return;
      }

      if (room.disconnectTimer) {
        clearTimeout(room.disconnectTimer);
        room.disconnectTimer = null;
      }
      if (room.hostSocket && room.hostSocket !== ws) {
        try {
          room.hostSocket.close(1000, 'Replaced by new host connection');
        } catch {
          // Ignore
        }
      }
      room.hostSocket = ws;
      room.lastActiveAt = Date.now();
      sendJson(ws, {
        type: 'cast:listeners',
        listenerCount: room.listeners.size,
      });

      ws.on('message', (rawBuf) => {
        try {
          const msg = JSON.parse(rawBuf.toString('utf8')) as Record<string, unknown>;
          const type = msg['type'];
          if (type === 'cast:update' && msg['state'] && typeof msg['state'] === 'object') {
            applyIncomingState(room, msg['state'] as Record<string, unknown>);
            broadcastState(room);
          } else if (type === 'cast:stop') {
            closeRoom(roomId, true);
          } else if (type === 'cast:ping') {
            room.lastActiveAt = Date.now();
            sendJson(ws, { type: 'cast:pong', serverNow: Date.now() });
          }
        } catch {
          // Ignore malformed client frames
        }
      });

      ws.on('close', () => {
        if (room.hostSocket === ws) {
          room.hostSocket = null;
          room.disconnectTimer = setTimeout(() => {
            room.disconnectTimer = null;
            if (!room.hostSocket) {
              closeRoom(roomId, true);
            }
          }, HOST_DISCONNECT_GRACE_MS);
        }
      });
    } else {
      if (room.listeners.size >= MAX_LISTENERS_PER_ROOM) {
        ws.close(1013, 'Room full');
        return;
      }
      const listenerId = getSafeListenerId(url.searchParams.get('listenerId'));
      let lastHeartAt = 0;

      room.listeners.add(ws);
      room.lastActiveAt = Date.now();
      sendJson(ws, { type: 'cast:state', state: buildPublicState(room) });
      // Restore whether this listener has already hearted the active track
      if (room.state.trackKey) {
        const currentSet = room.heartsByTrack.get(room.state.trackKey);
        sendJson(ws, {
          type: 'cast:heart-ack',
          trackKey: room.state.trackKey,
          hearted: Boolean(currentSet?.has(listenerId)),
        });
      }
      // Notify host about updated listener count
      if (room.hostSocket) {
        sendJson(room.hostSocket, {
          type: 'cast:listeners',
          listenerCount: room.listeners.size,
        });
      }

      ws.on('message', (rawBuf) => {
        try {
          const msg = JSON.parse(rawBuf.toString('utf8')) as Record<string, unknown>;
          if (msg['type'] === 'cast:ping') {
            sendJson(ws, { type: 'cast:pong', serverNow: Date.now() });
          } else if (msg['type'] === 'cast:heart') {
            const now = Date.now();
            if (now - lastHeartAt < 250) return;
            lastHeartAt = now;

            const trackKey = room.state.trackKey;
            if (!trackKey) return;
            const requestedTrack =
              typeof msg['trackKey'] === 'string' ? sanitizeText(msg['trackKey'], 160, '') : '';
            if (requestedTrack && requestedTrack !== trackKey) return;

            let trackHearts = room.heartsByTrack.get(trackKey);
            if (!trackHearts) {
              trackHearts = new Set();
              room.heartsByTrack.set(trackKey, trackHearts);
            }

            const alreadyHearted = trackHearts.has(listenerId);
            const targetHearted =
              typeof msg['hearted'] === 'boolean' ? msg['hearted'] : !alreadyHearted;

            let delta = 0;
            if (targetHearted && !alreadyHearted) {
              trackHearts.add(listenerId);
              delta = 1;
            } else if (!targetHearted && alreadyHearted) {
              trackHearts.delete(listenerId);
              delta = -1;
            }

            sendJson(ws, {
              type: 'cast:heart-ack',
              trackKey,
              hearted: targetHearted,
            });

            if (delta !== 0 && room.hostSocket) {
              sendJson(room.hostSocket, {
                type: 'cast:heart',
                trackKey,
                delta,
                title: room.state.title,
                artist: room.state.artist,
                album: room.state.album,
                artworkUrl: room.state.artworkUrl,
                accentColor: room.state.accentColor,
              });
            }
          }
        } catch {
          // Ignore
        }
      });

      ws.on('close', () => {
        room.listeners.delete(ws);
        if (room.hostSocket) {
          sendJson(room.hostSocket, {
            type: 'cast:listeners',
            listenerCount: room.listeners.size,
          });
        }
      });
    }
  });

