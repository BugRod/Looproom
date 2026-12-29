import type {
  AudioInstrumentProfile,
  AvatarBorderId,
  CustomPlaylist,
  GlobalFadeSettings,
  HeartedTrackEntry,
  LoopSettings,
  ShopColorId,
  ShopState,
  SocialCredentials,
  SyncedManifestEntry,
  Track,
  TrackMetadataOverride,
  TrackPlayStats,
  UserProfile,
  UsernameFontId,
} from '../types';
import { ALL_SHOP_ITEM_KEYS } from './cosmetics';

const CONFIGS_KEY = 'looproom_loop_configs_v1';
const LOCAL_TRACKS_KEY = 'looproom_local_tracks_v1';
const PCLOUD_FOLDER_KEY = 'looproom_pcloud_folder_v1';
const VOLUME_KEY = 'looproom_volume_v1';
const PLAY_STATS_KEY = 'looproom_play_stats_v1';
const PROFILES_KEY = 'looproom_instrument_profiles_v1';
const PLAYLISTS_KEY = 'looproom_custom_playlists_v1';
const HIDE_BUILTINS_KEY = 'looproom_hide_builtins_v1';
const GLOBAL_FADE_KEY = 'looproom_global_fade_v1';
const LOCKED_LOOPS_KEY = 'looproom_locked_loops_v1';
const USER_PROFILE_KEY = 'looproom_user_profile_v1';
const HEART_STATS_KEY = 'looproom_heart_stats_v1';
const SOCIAL_CREDS_KEY = 'looproom_social_creds_v1';
const SHOP_STATE_KEY = 'looproom_shop_state_v1';
const PLAY_NEXT_MODE_KEY = 'looproom_play_next_mode_v1';
const TRACK_META_OVERRIDES_KEY = 'looproom_track_meta_overrides_v1';

const DB_NAME = 'looproom_audio_db';
const DB_VERSION = 1;
const STORE_NAME = 'audio_files';

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLocalAudioBlob(trackId: string, blob: Blob): Promise<void> {
  const db = await openAudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(blob, trackId);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function loadLocalAudioBlob(trackId: string): Promise<Blob | null> {
  const db = await openAudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(trackId);
    req.onsuccess = () => {
      db.close();
      resolve(req.result instanceof Blob ? req.result : null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

export async function deleteLocalAudioBlob(trackId: string): Promise<void> {
  const db = await openAudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(trackId);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export function loadSavedLoopConfigs(): Record<string, SyncedManifestEntry> {
  try {
    const raw = localStorage.getItem(CONFIGS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, SyncedManifestEntry>;
    }
    return {};
  } catch {
    return {};
  }
}

export function saveLoopConfigs(configs: Record<string, SyncedManifestEntry>): void {
  try {
    localStorage.setItem(CONFIGS_KEY, JSON.stringify(configs));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPlayStats(): Record<string, TrackPlayStats> {
  try {
    const raw = localStorage.getItem(PLAY_STATS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, TrackPlayStats>;
    }
    return {};
  } catch {
    return {};
  }
}

export function savePlayStats(stats: Record<string, TrackPlayStats>): void {
  try {
    localStorage.setItem(PLAY_STATS_KEY, JSON.stringify(stats));
  } catch {
    // Ignore
  }
}

export function loadInstrumentProfiles(): Record<string, AudioInstrumentProfile> {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, AudioInstrumentProfile>;
    }
    return {};
  } catch {
    return {};
  }
}

export function saveInstrumentProfiles(
  profiles: Record<string, AudioInstrumentProfile>,
): void {
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
  } catch {
    // Ignore
  }
}

export function loadCustomPlaylists(): CustomPlaylist[] {
  try {
    const raw = localStorage.getItem(PLAYLISTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as CustomPlaylist[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomPlaylists(playlists: CustomPlaylist[]): void {
  try {
    localStorage.setItem(PLAYLISTS_KEY, JSON.stringify(playlists));
  } catch {
    // Ignore
  }
}

export function loadHideBuiltIns(): boolean {
  try {
    return localStorage.getItem(HIDE_BUILTINS_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveHideBuiltIns(hide: boolean): void {
  try {
    localStorage.setItem(HIDE_BUILTINS_KEY, hide ? 'true' : 'false');
  } catch {
    // Ignore
  }
}

export const DEFAULT_GLOBAL_FADE: GlobalFadeSettings = {
  fadeOutDuration: 5.0,
  fadeCurve: 'equal-power',
};

export function loadGlobalFadeSettings(): GlobalFadeSettings {
  try {
    const raw = localStorage.getItem(GLOBAL_FADE_KEY);
    if (!raw) return DEFAULT_GLOBAL_FADE;
    const parsed = JSON.parse(raw) as Partial<GlobalFadeSettings> | null;
    const dur = Number(parsed?.fadeOutDuration);
    const validCurves = ['linear', 'equal-power', 'exponential', 's-curve'];
    return {
      fadeOutDuration: Number.isFinite(dur) ? Math.max(0.5, Math.min(30, dur)) : 5.0,
      fadeCurve:
        typeof parsed?.fadeCurve === 'string' && validCurves.includes(parsed.fadeCurve)
          ? parsed.fadeCurve
          : 'equal-power',
    };
  } catch {
    return DEFAULT_GLOBAL_FADE;
  }
}

export function saveGlobalFadeSettings(settings: GlobalFadeSettings): void {
  try {
    localStorage.setItem(GLOBAL_FADE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore
  }
}

export function loadLockedLoops(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(LOCKED_LOOPS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, boolean>;
    }
    return {};
  } catch {
    return {};
  }
}

export function saveLockedLoops(locked: Record<string, boolean>): void {
  try {
    localStorage.setItem(LOCKED_LOOPS_KEY, JSON.stringify(locked));
  } catch {
    // Ignore
  }
}

const VALID_FONTS = new Set<UsernameFontId>(['default', 'sans', 'rubik', 'minecraft', 'papyrus']);
const VALID_COLORS = new Set<ShopColorId>([
  'default',
  'blue',
  'pink',
  'indigo',
  'blurple',
  'teal',
  'red',
  'light-yellow',
]);
const VALID_BORDERS = new Set<AvatarBorderId>(['default', 'dotted', 'dotted-line', 'twinkle-star']);

export const DEFAULT_USER_PROFILE: UserProfile = {
  username: 'Host',
  avatarDataUrl: null,
  usernameFont: 'default',
  usernameColor: 'default',
  playbackBarColor: 'default',
  avatarBorder: 'default',
  avatarBorderColor: 'default',
};

export function loadUserProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(USER_PROFILE_KEY);
    if (!raw) return DEFAULT_USER_PROFILE;
    const parsed = JSON.parse(raw) as Partial<UserProfile> | null;
    const username =
      typeof parsed?.username === 'string' && parsed.username.trim().length > 0
        ? parsed.username.trim().slice(0, 40)
        : DEFAULT_USER_PROFILE.username;
    const avatarDataUrl =
      typeof parsed?.avatarDataUrl === 'string' &&
      /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(parsed.avatarDataUrl)
        ? parsed.avatarDataUrl
        : null;
    const usernameFont =
      parsed?.usernameFont && VALID_FONTS.has(parsed.usernameFont)
        ? parsed.usernameFont
        : 'default';
    const usernameColor =
      parsed?.usernameColor && VALID_COLORS.has(parsed.usernameColor)
        ? parsed.usernameColor
        : 'default';
    const playbackBarColor =
      parsed?.playbackBarColor && VALID_COLORS.has(parsed.playbackBarColor)
        ? parsed.playbackBarColor
        : 'default';
    const avatarBorder =
      parsed?.avatarBorder && VALID_BORDERS.has(parsed.avatarBorder)
        ? parsed.avatarBorder
        : 'default';
    const avatarBorderColor =
      parsed?.avatarBorderColor && VALID_COLORS.has(parsed.avatarBorderColor)
        ? parsed.avatarBorderColor
        : 'default';
    return {
      username,
      avatarDataUrl,
      usernameFont,
      usernameColor,
      playbackBarColor,
      avatarBorder,
      avatarBorderColor,
    };
  } catch {
    return DEFAULT_USER_PROFILE;
  }
}

export function saveUserProfile(profile: UserProfile): void {
  try {
    localStorage.setItem(USER_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export const DEFAULT_SHOP_STATE: ShopState = {
  stars: 0,
  starProgressSeconds: 0,
  unlockedItems: [],
};

export function loadShopState(): ShopState {
  try {
    const raw = localStorage.getItem(SHOP_STATE_KEY);
    if (!raw) return DEFAULT_SHOP_STATE;
    const parsed = JSON.parse(raw) as Partial<ShopState> | null;
    const starsNum = Math.floor(Number(parsed?.stars));
    const stars = Number.isFinite(starsNum) && starsNum > 0 ? Math.min(10_000_000, starsNum) : 0;
    const progNum = Number(parsed?.starProgressSeconds);
    const starProgressSeconds =
      Number.isFinite(progNum) && progNum >= 0 && progNum < 60 ? progNum : 0;
    const unlockedItems = Array.isArray(parsed?.unlockedItems)
      ? Array.from(
          new Set(
            parsed.unlockedItems.filter(
              (id): id is string => typeof id === 'string' && ALL_SHOP_ITEM_KEYS.has(id),
            ),
          ),
        )
      : [];
    return { stars, starProgressSeconds, unlockedItems };
  } catch {
    return DEFAULT_SHOP_STATE;
  }
}

export function saveShopState(state: ShopState): void {
  try {
    localStorage.setItem(SHOP_STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadHeartStats(): Record<string, HeartedTrackEntry> {
  try {
    const raw = localStorage.getItem(HEART_STATS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, HeartedTrackEntry>;
    }
    return {};
  } catch {
    return {};
  }
}

export function saveHeartStats(stats: Record<string, HeartedTrackEntry>): void {
  try {
    localStorage.setItem(HEART_STATS_KEY, JSON.stringify(stats));
  } catch {
    // Ignore
  }
}

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function loadOrCreateSocialCredentials(): SocialCredentials {
  try {
    const raw = localStorage.getItem(SOCIAL_CREDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SocialCredentials> | null;
      if (
        typeof parsed?.userId === 'string' &&
        /^[A-Za-z0-9_-]{12,48}$/.test(parsed.userId) &&
        typeof parsed?.editToken === 'string' &&
        parsed.editToken.length >= 16
      ) {
        return { userId: parsed.userId, editToken: parsed.editToken };
      }
    }
  } catch {
    // Ignore
  }
  const fresh: SocialCredentials = {
    userId: `u_${randomHex(10)}`,
    editToken: randomHex(20),
  };
  try {
    localStorage.setItem(SOCIAL_CREDS_KEY, JSON.stringify(fresh));
  } catch {
    // Ignore
  }
  return fresh;
}

export function saveSocialCredentials(creds: SocialCredentials): void {
  try {
    localStorage.setItem(SOCIAL_CREDS_KEY, JSON.stringify(creds));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalTrackMeta(): Track[] {
  try {
    const raw = localStorage.getItem(LOCAL_TRACKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return (parsed as Track[]).map((track) => ({
      ...track,
      artist:
        track.artist === 'Personal Library' || track.artist === 'Local Audio'
          ? 'Unknown Artist'
          : track.artist,
      album:
        track.album === 'Local Audio' || track.album === 'Personal Library'
          ? ''
          : track.album,
    }));
  } catch {
    return [];
  }
}

export function saveLocalTrackMeta(tracks: Track[]): void {
  try {
    localStorage.setItem(LOCAL_TRACKS_KEY, JSON.stringify(tracks));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPlayNextMode(): boolean {
  try {
    return localStorage.getItem(PLAY_NEXT_MODE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function savePlayNextMode(enabled: boolean): void {
  try {
    localStorage.setItem(PLAY_NEXT_MODE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore
  }
}

export function loadTrackMetaOverrides(): Record<string, TrackMetadataOverride> {
  try {
    const raw = localStorage.getItem(TRACK_META_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, TrackMetadataOverride>;
    }
    return {};
  } catch {
    return {};
  }
}

export function saveTrackMetaOverrides(
  overrides: Record<string, TrackMetadataOverride>,
): void {
  try {
    localStorage.setItem(TRACK_META_OVERRIDES_KEY, JSON.stringify(overrides));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPreferredPCloudFolder(): number {
  try {
    const raw = localStorage.getItem(PCLOUD_FOLDER_KEY);
    const num = Number(raw);
    return Number.isSafeInteger(num) && num >= 0 ? num : 0;
  } catch {
    return 0;
  }
}

export function savePreferredPCloudFolder(folderId: number): void {
  try {
    localStorage.setItem(PCLOUD_FOLDER_KEY, String(folderId));
  } catch {
    // Ignore
  }
}

export function loadVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_KEY);
    if (raw === null) return 0.8;
    const num = Number(raw);
    if (!Number.isFinite(num)) return 0.8;
    return Math.max(0, Math.min(1, num));
  } catch {
    return 0.8;
  }
}

export function saveVolume(volume: number): void {
  try {
    localStorage.setItem(VOLUME_KEY, String(Math.max(0, Math.min(1, volume))));
  } catch {
    // Ignore
  }
}

export function defaultLoopSettings(track: Track, duration?: number): LoopSettings {
  const dur = duration && duration > 0 ? duration : track.duration || 60;
  const start =
    track.defaultLoopStart !== undefined
      ? Math.min(track.defaultLoopStart, dur * 0.8)
      : Math.min(4, dur * 0.12);
  const end =
    track.defaultLoopEnd !== undefined
      ? Math.min(track.defaultLoopEnd, dur)
      : Math.max(start + 1, dur * 0.92);
  return {
    loopEnabled: true,
    loopStart: Math.max(0, Number(start.toFixed(2))),
    loopEnd: Math.max(start + 0.5, Number(end.toFixed(2))),
    fadeOutDuration: 5.0,
    fadeCurve: 'equal-power',
    snapZeroCrossing: true,
    extendPreset: 'once',
  };
}
