export type TrackSource = 'demo' | 'local' | 'pcloud';

export type FadeCurve = 'linear' | 'equal-power' | 'exponential' | 's-curve';

export type ExtendPreset = 'once' | 'loops-2' | 'loops-4' | '15m' | '30m' | 'endless';

export interface GlobalFadeSettings {
  fadeOutDuration: number; // seconds (0.5 - 30)
  fadeCurve: FadeCurve;
}

export interface LoopSettings {
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  fadeOutDuration: number; // seconds (0.5 - 30)
  fadeCurve: FadeCurve;
  snapZeroCrossing: boolean;
  extendPreset: ExtendPreset;
}

export type InstrumentFamily =
  | 'keys-warm'
  | 'plucked-acoustic'
  | 'pads-ambient'
  | 'synth-rhythm';

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  source: TrackSource;
  duration: number; // seconds (0 if not decoded yet)
  artworkUrl?: string;
  accentColor?: string;
  bpm?: number;
  instruments?: string[];
  instrumentFamily?: InstrumentFamily;
  sizeBytes?: number;
  folderPath?: string;
  fileName?: string;
  pcloudFileId?: number;
  demoKey?: 'harbor' | 'courtyard' | 'observatory' | 'express';
  defaultLoopStart?: number;
  defaultLoopEnd?: number;
  addedAt: string;
}

export interface TrackPlayStats {
  loopCompletions: number;
  playStarts: number;
  lastPlayedAt: string;
}

export interface AudioInstrumentProfile {
  family: InstrumentFamily;
  label: string;
  brightness: number; // 0..1
  bassWeight: number; // 0..1
  percussiveness: number; // 0..1
}

export interface CustomPlaylist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: string;
}

export interface PCloudStatus {
  configured: boolean;
  connected: boolean;
  apiHost?: string;
  email?: string | null;
  quota?: number | null;
  usedQuota?: number | null;
  callbackUrl?: string;
}

export interface PCloudFolder {
  folderid: number;
  name: string;
  path: string;
}

export interface SyncedManifestEntry {
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  fadeOutDuration: number;
  fadeCurve: FadeCurve;
  snapZeroCrossing: boolean;
  extendPreset: ExtendPreset;
  updatedAt: string;
}

export type AppView = 'player' | 'library' | 'social' | 'playlists' | 'cloud';

export type SocialActivityMenu =
  | 'player'
  | 'library'
  | 'social'
  | 'playlists'
  | 'cloud'
  | 'shop'
  | 'profile';

export interface TrackMetadataOverride {
  title?: string;
  artist?: string;
  album?: string;
  artworkUrl?: string | null;
}

export interface CastState {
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

export interface CastSessionInfo {
  roomId: string;
  hostToken: string;
  joinUrl: string;
}

export type UsernameFontId = 'default' | 'sans' | 'rubik' | 'minecraft' | 'papyrus';

export type ShopColorId =
  | 'default'
  | 'blue'
  | 'pink'
  | 'indigo'
  | 'blurple'
  | 'teal'
  | 'red'
  | 'light-yellow';

export type AvatarBorderId = 'default' | 'dotted' | 'dotted-line' | 'twinkle-star';

export type ShopCategory = 'fonts' | 'colors' | 'borders';

export interface ShopState {
  stars: number;
  starProgressSeconds: number;
  unlockedItems: string[];
}

export interface UserProfile {
  username: string;
  avatarDataUrl: string | null;
  usernameFont: UsernameFontId;
  usernameColor: ShopColorId;
  playbackBarColor: ShopColorId;
  avatarBorder: AvatarBorderId;
  avatarBorderColor: ShopColorId;
}

export interface HeartedTrackEntry {
  trackKey: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl?: string | null;
  accentColor?: string;
  hearts: number;
  lastHeartedAt: string;
}

export interface SocialUser {
  userId: string;
  username: string;
  avatarDataUrl: string | null;
  totalHearts: number;
  totalStars?: number;
  usernameFont?: UsernameFontId;
  usernameColor?: ShopColorId;
  playbackBarColor?: ShopColorId;
  avatarBorder?: AvatarBorderId;
  avatarBorderColor?: ShopColorId;
  hasPin?: boolean;
  isOnline: boolean;
  isPlaying?: boolean;
  playingTitle?: string | null;
  isPlaylistPlay?: boolean;
  activeMenu?: SocialActivityMenu | null;
  offlineAt?: number | null;
  lastSeenAt: number;
  heartedSongs: HeartedTrackEntry[];
}

export type SocialPCloudBacking = 'env' | 'connected' | 'none';

export interface SocialCredentials {
  userId: string;
  editToken: string;
}

export interface IncomingJamRequest {
  requestId: string;
  hostUserId: string;
  requesterUserId: string;
  requesterUsername: string;
  requesterAvatarDataUrl: string | null;
  createdAt: number;
}

export interface OutgoingJamState {
  requestId: string | null;
  status: 'requesting' | 'waiting' | 'accepted' | 'declined' | 'error';
  error?: string;
}

