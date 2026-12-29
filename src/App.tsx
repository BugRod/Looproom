/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Cast,
  Cloud,
  Disc3,
  Download,
  Heart,
  Layers,
  ListMusic,
  Pause,
  Play,
  Plus,
  Settings,
  ShoppingBag,
  SkipForward,
  Star,
  UserPlus,
  Users,
  Wind,
  X,
} from 'lucide-react';
import type {
  AppView,
  AudioInstrumentProfile,
  AvatarBorderId,
  CastSessionInfo,
  CustomPlaylist,
  GlobalFadeSettings,
  HeartedTrackEntry,
  IncomingJamRequest,
  LoopSettings,
  OutgoingJamState,
  PCloudFolder,
  PCloudStatus,
  ShopColorId,
  ShopState,
  SocialActivityMenu,
  SocialCredentials,
  SocialPCloudBacking,
  SocialUser,
  SyncedManifestEntry,
  Track,
  TrackMetadataOverride,
  TrackPlayStats,
  UserProfile,
  UsernameFontId,
} from './types';
import { LoopAudioEngine, extractWaveformPeaks, type PlaybackSnapshot } from './lib/audioEngine';
import { BUILT_IN_TRACKS, renderDemoTrackBuffer } from './lib/synthTracks';
import { formatTime, normalizeExtendPreset, parseTrackFilename } from './lib/format';
import { getStarEarnRate, getUsernameStyle } from './lib/cosmetics';
import { audioBufferToCompactWavBlob, audioBufferToWavBlob } from './lib/wavEncoder';
import {
  analyzeAudioInstrumentProfile,
  resolveAllPlaylists,
} from './lib/smartPlaylists';
import {
  defaultLoopSettings,
  deleteLocalAudioBlob,
  loadCustomPlaylists,
  loadGlobalFadeSettings,
  loadHeartStats,
  loadHideBuiltIns,
  loadInstrumentProfiles,
  loadLocalAudioBlob,
  loadLocalTrackMeta,
  loadLockedLoops,
  loadOrCreateSocialCredentials,
  loadPlayNextMode,
  loadPlayStats,
  loadPreferredPCloudFolder,
  loadSavedLoopConfigs,
  loadShopState,
  loadTrackMetaOverrides,
  loadUserProfile,
  loadVolume,
  saveCustomPlaylists,
  saveGlobalFadeSettings,
  saveHeartStats,
  saveHideBuiltIns,
  saveInstrumentProfiles,
  saveLocalAudioBlob,
  saveLocalTrackMeta,
  saveLockedLoops,
  saveLoopConfigs,
  savePlayNextMode,
  savePlayStats,
  savePreferredPCloudFolder,
  saveShopState,
  saveSocialCredentials,
  saveTrackMetaOverrides,
  saveUserProfile,
  saveVolume,
} from './lib/storage';
import { usePWAInstall } from './hooks/usePWAInstall';
import { Artwork } from './components/Artwork';
import { AvatarWithBorder } from './components/AvatarWithBorder';
import { CastListenerView } from './components/CastListenerView';
import { CastModal } from './components/CastModal';
import { CloudSyncView } from './components/CloudSyncView';
import { InviteModal } from './components/InviteModal';
import { LibraryView } from './components/LibraryView';
import { PlayerView } from './components/PlayerView';
import { PlaylistsView } from './components/PlaylistsView';
import { ProfileModal } from './components/ProfileModal';
import { SettingsModal } from './components/SettingsModal';
import { ShopModal } from './components/ShopModal';
import { SocialView } from './components/SocialView';

const INITIAL_SNAPSHOT: PlaybackSnapshot = {
  isPlaying: false,
  isFadingOut: false,
  fadeProgress: 0,
  currentTime: 0,
  elapsedTotalTime: 0,
  loopCount: 0,
  extendRemainingSeconds: null,
  duration: BUILT_IN_TRACKS[0].duration,
  currentGain: 1,
};

export default function App() {
  const engineRef = useRef<LoopAudioEngine | null>(null);
  const bufferCacheRef = useRef<Map<string, { buffer: AudioBuffer; peaks: Float32Array }>>(
    new Map(),
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [view, setView] = useState<AppView>('player');
  const [localTracks, setLocalTracks] = useState<Track[]>(() => loadLocalTrackMeta());
  const [pcloudTracks, setPCloudTracks] = useState<Track[]>([]);
  const [loopConfigs, setLoopConfigs] = useState<Record<string, SyncedManifestEntry>>(() =>
    loadSavedLoopConfigs(),
  );
  const [playStats, setPlayStats] = useState<Record<string, TrackPlayStats>>(() =>
    loadPlayStats(),
  );
  const [instrumentProfiles, setInstrumentProfiles] = useState<
    Record<string, AudioInstrumentProfile>
  >(() => loadInstrumentProfiles());
  const [customPlaylists, setCustomPlaylists] = useState<CustomPlaylist[]>(() =>
    loadCustomPlaylists(),
  );
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [hideBuiltIns, setHideBuiltIns] = useState<boolean>(() => loadHideBuiltIns());
  const [globalFade, setGlobalFade] = useState<GlobalFadeSettings>(() =>
    loadGlobalFadeSettings(),
  );
  const [lockedLoops, setLockedLoops] = useState<Record<string, boolean>>(() =>
    loadLockedLoops(),
  );
  const [playNextMode, setPlayNextMode] = useState<boolean>(() => loadPlayNextMode());
  const [trackMetaOverrides, setTrackMetaOverrides] = useState<
    Record<string, TrackMetadataOverride>
  >(() => loadTrackMetaOverrides());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile>(() => loadUserProfile());
  const [shopState, setShopState] = useState<ShopState>(() => loadShopState());
  const shopAccRef = useRef<ShopState>(shopState);
  const lastShopSaveMsRef = useRef<number>(0);
  const [heartStats, setHeartStats] = useState<Record<string, HeartedTrackEntry>>(() =>
    loadHeartStats(),
  );
  const totalHearts = useMemo(
    () => Object.values(heartStats).reduce((sum, entry) => sum + (entry.hearts || 0), 0),
    [heartStats],
  );
  const totalHeartsRef = useRef(totalHearts);
  totalHeartsRef.current = totalHearts;

  const [avatarRewardBursts, setAvatarRewardBursts] = useState<
    Array<{ id: number; kind: 'star' | 'heart'; amount: number }>
  >([]);
  const rewardBurstSeqRef = useRef(0);
  const prevStarsRef = useRef(shopState.stars);
  const prevTotalHeartsRef = useRef(totalHearts);
  const suppressNextRewardBurstRef = useRef(false);

  const pushAvatarRewardBurst = useCallback((kind: 'star' | 'heart', amount: number) => {
    if (amount <= 0) return;
    rewardBurstSeqRef.current += 1;
    const id = rewardBurstSeqRef.current;
    setAvatarRewardBursts((prev) => [...prev.slice(-4), { id, kind, amount }]);
    window.setTimeout(() => {
      setAvatarRewardBursts((prev) => prev.filter((item) => item.id !== id));
    }, 1350);
  }, []);

  useEffect(() => {
    const prev = prevStarsRef.current;
    prevStarsRef.current = shopState.stars;
    if (suppressNextRewardBurstRef.current) return;
    if (shopState.stars > prev) {
      pushAvatarRewardBurst('star', shopState.stars - prev);
    }
  }, [shopState.stars, pushAvatarRewardBurst]);

  useEffect(() => {
    const prev = prevTotalHeartsRef.current;
    prevTotalHeartsRef.current = totalHearts;
    if (suppressNextRewardBurstRef.current) return;
    if (totalHearts > prev) {
      pushAvatarRewardBurst('heart', totalHearts - prev);
    }
  }, [totalHearts, pushAvatarRewardBurst]);

  const socialCredsRef = useRef<SocialCredentials | null>(null);
  if (!socialCredsRef.current) {
    socialCredsRef.current = loadOrCreateSocialCredentials();
  }
  const [socialUsers, setSocialUsers] = useState<SocialUser[]>([]);
  const [socialLoading, setSocialLoading] = useState(false);
  const [myHasPin, setMyHasPin] = useState(false);
  const [socialPCloudBacking, setSocialPCloudBacking] = useState<SocialPCloudBacking>('none');
  const [socialLastSyncedAt, setSocialLastSyncedAt] = useState<number | null>(null);
  const [playlistPlayActive, setPlaylistPlayActive] = useState(false);
  const [socialProfileReady, setSocialProfileReady] = useState(false);
  const [incomingJamRequests, setIncomingJamRequests] = useState<IncomingJamRequest[]>([]);
  const seenIncomingJamIdsRef = useRef<Set<string>>(new Set());
  const [jamStates, setJamStates] = useState<Record<string, OutgoingJamState>>({});
  const jamStatesRef = useRef(jamStates);
  jamStatesRef.current = jamStates;
  const [activeJamRoomId, setActiveJamRoomId] = useState<string | null>(null);
  const [respondingJamId, setRespondingJamId] = useState<string | null>(null);

  useEffect(() => {
    let hasUnseen = false;
    for (const req of incomingJamRequests) {
      if (!seenIncomingJamIdsRef.current.has(req.requestId)) {
        seenIncomingJamIdsRef.current.add(req.requestId);
        hasUnseen = true;
      }
    }
    if (hasUnseen) {
      engineRef.current?.playSubtleDing();
    }
  }, [incomingJamRequests]);
  const livePresenceRef = useRef<{
    isPlaying: boolean;
    playingTitle: string | null;
    isPlaylistPlay: boolean;
    activeMenu: SocialActivityMenu;
  }>({ isPlaying: false, playingTitle: null, isPlaylistPlay: false, activeMenu: 'player' });
  const hiddenAtRef = useRef<number | null>(null);
  const [inviteBannerOpen, setInviteBannerOpen] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('invite') === '1';
    } catch {
      return false;
    }
  });
  const pwaInstall = usePWAInstall();

  const handleUpdateProfile = useCallback((next: UserProfile) => {
    setUserProfile(next);
    saveUserProfile(next);
  }, []);

  const handlePurchaseShopItem = useCallback((itemKey: string, price: number): boolean => {
    const cur = shopAccRef.current;
    if (cur.unlockedItems.includes(itemKey) || cur.stars < price) {
      return false;
    }
    const next: ShopState = {
      ...cur,
      stars: cur.stars - price,
      unlockedItems: [...cur.unlockedItems, itemKey],
    };
    shopAccRef.current = next;
    setShopState(next);
    saveShopState(next);
    return true;
  }, []);

  const handleEquipFont = useCallback((usernameFont: UsernameFontId) => {
    setUserProfile((prev) => {
      const next = { ...prev, usernameFont };
      saveUserProfile(next);
      return next;
    });
  }, []);

  const handleEquipUsernameColor = useCallback((usernameColor: ShopColorId) => {
    setUserProfile((prev) => {
      const next = { ...prev, usernameColor };
      saveUserProfile(next);
      return next;
    });
  }, []);

  const handleEquipPlaybackBarColor = useCallback((playbackBarColor: ShopColorId) => {
    setUserProfile((prev) => {
      const next = { ...prev, playbackBarColor };
      saveUserProfile(next);
      return next;
    });
  }, []);

  const handleEquipBorder = useCallback((avatarBorder: AvatarBorderId) => {
    setUserProfile((prev) => {
      const next = { ...prev, avatarBorder };
      saveUserProfile(next);
      return next;
    });
  }, []);

  const handleEquipBorderColor = useCallback((avatarBorderColor: ShopColorId) => {
    setUserProfile((prev) => {
      const next = { ...prev, avatarBorderColor };
      saveUserProfile(next);
      return next;
    });
  }, []);

  const syncMySocialProfile = useCallback(async () => {
    const creds = socialCredsRef.current;
    if (!creds) return;
    try {
      const heartedSongs = Object.values(heartStats).filter((s) => s.hearts > 0);
      const presence = livePresenceRef.current;
      const resp = await fetch('/api/social/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: creds.userId,
          editToken: creds.editToken,
          username: userProfile.username,
          avatarDataUrl: userProfile.avatarDataUrl,
          totalStars: shopState.stars,
          unlockedItems: shopState.unlockedItems,
          usernameFont: userProfile.usernameFont,
          usernameColor: userProfile.usernameColor,
          playbackBarColor: userProfile.playbackBarColor,
          avatarBorder: userProfile.avatarBorder,
          avatarBorderColor: userProfile.avatarBorderColor,
          heartedSongs,
          isPlaying: presence.isPlaying,
          playingTitle: presence.playingTitle,
          isPlaylistPlay: presence.isPlaylistPlay,
          activeMenu: presence.activeMenu,
        }),
      });
      if (resp.ok) {
        setSocialProfileReady(true);
        const data = (await resp.json()) as { hasPin?: boolean };
        if (typeof data.hasPin === 'boolean') {
          setMyHasPin(data.hasPin);
        }
      }
    } catch {
      // Ignore transient offline errors
    }
  }, [userProfile, shopState.stars, shopState.unlockedItems, heartStats]);

  const refreshSocialUsers = useCallback(async () => {
    setSocialLoading(true);
    try {
      const resp = await fetch('/api/social/users', { cache: 'no-store' });
      if (resp.ok) {
        const data = (await resp.json()) as {
          users?: SocialUser[];
          pcloudBacking?: SocialPCloudBacking;
          lastSyncedAt?: number | null;
        };
        if (Array.isArray(data.users)) {
          setSocialUsers(data.users);
        }
        if (data.pcloudBacking) {
          setSocialPCloudBacking(data.pcloudBacking);
        }
        if (data.lastSyncedAt !== undefined) {
          setSocialLastSyncedAt(data.lastSyncedAt);
        }
      }
    } catch {
      // Ignore transient fetch errors
    } finally {
      setSocialLoading(false);
    }
  }, []);

  const handleSetPin = useCallback(async (pin: string): Promise<{ ok: boolean; error?: string }> => {
    const creds = socialCredsRef.current;
    if (!creds) return { ok: false, error: 'Profile credentials unavailable.' };
    // Ensure profile exists on the server before attaching PIN
    await syncMySocialProfile();
    try {
      const resp = await fetch('/api/social/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: creds.userId,
          editToken: creds.editToken,
          pin,
        }),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        return { ok: false, error: data.error || 'Could not save PIN.' };
      }
      setMyHasPin(true);
      void refreshSocialUsers();
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error saving PIN.' };
    }
  }, [syncMySocialProfile, refreshSocialUsers]);

  const handleBindSocialPCloud = useCallback(async (folderId: number) => {
    try {
      const resp = await fetch('/api/social/pcloud/bind', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          pcloudBacking?: SocialPCloudBacking;
          lastSyncedAt?: number | null;
        };
        if (data.pcloudBacking) setSocialPCloudBacking(data.pcloudBacking);
        if (data.lastSyncedAt !== undefined) setSocialLastSyncedAt(data.lastSyncedAt);
        await refreshSocialUsers();
      }
    } catch {
      // Ignore transient errors
    }
  }, [refreshSocialUsers]);

  const handleRecoverProfile = useCallback(
    async (userId: string, pin: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const resp = await fetch('/api/social/recover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId, pin }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          userId?: string;
          editToken?: string;
          username?: string;
          avatarDataUrl?: string | null;
          totalStars?: number;
          unlockedItems?: string[];
          usernameFont?: UsernameFontId;
          usernameColor?: ShopColorId;
          playbackBarColor?: ShopColorId;
          avatarBorder?: AvatarBorderId;
          avatarBorderColor?: ShopColorId;
          heartedSongs?: HeartedTrackEntry[];
        };
        if (!resp.ok || !data.ok || !data.userId || !data.editToken) {
          return { ok: false, error: data.error || 'Incorrect PIN.' };
        }
        const nextCreds: SocialCredentials = {
          userId: data.userId,
          editToken: data.editToken,
        };
        socialCredsRef.current = nextCreds;
        saveSocialCredentials(nextCreds);

        const nextProfile: UserProfile = {
          username: data.username || 'Host',
          avatarDataUrl: data.avatarDataUrl ?? null,
          usernameFont: data.usernameFont ?? 'default',
          usernameColor: data.usernameColor ?? 'default',
          playbackBarColor: data.playbackBarColor ?? 'default',
          avatarBorder: data.avatarBorder ?? 'default',
          avatarBorderColor: data.avatarBorderColor ?? 'default',
        };
        setUserProfile(nextProfile);
        saveUserProfile(nextProfile);

        const recoveredShop: ShopState = {
          stars: typeof data.totalStars === 'number' && data.totalStars > 0 ? data.totalStars : 0,
          starProgressSeconds: 0,
          unlockedItems: Array.isArray(data.unlockedItems) ? data.unlockedItems : [],
        };
        suppressNextRewardBurstRef.current = true;
        shopAccRef.current = recoveredShop;
        setShopState(recoveredShop);
        saveShopState(recoveredShop);

        const nextHearts: Record<string, HeartedTrackEntry> = {};
        if (Array.isArray(data.heartedSongs)) {
          for (const entry of data.heartedSongs) {
            if (entry && entry.trackKey && entry.hearts > 0) {
              nextHearts[entry.trackKey] = entry;
            }
          }
        }
        setHeartStats(nextHearts);
        saveHeartStats(nextHearts);
        setMyHasPin(true);
        window.setTimeout(() => {
          suppressNextRewardBurstRef.current = false;
        }, 150);
        await refreshSocialUsers();
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error recovering profile.' };
      }
    },
    [refreshSocialUsers],
  );

  // Sync own profile and earned hearts to the shared Social directory (every 20s when visible OR while music is playing)
  useEffect(() => {
    void syncMySocialProfile();
    const timer = window.setInterval(() => {
      engineRef.current?.flushPlaybackTime();
      if (document.visibilityState === 'visible' || livePresenceRef.current.isPlaying) {
        void syncMySocialProfile();
      }
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [syncMySocialProfile]);

  // Refresh Social directory every 10s when viewing Social tab
  useEffect(() => {
    if (view !== 'social') return;
    void syncMySocialProfile().then(() => refreshSocialUsers());
    const poll = window.setInterval(() => {
      void refreshSocialUsers();
    }, 10_000);
    return () => window.clearInterval(poll);
  }, [view, syncMySocialProfile, refreshSocialUsers]);

  // Mark user Away on page unload ONLY if nothing is currently playing; keep Vibing when music continues in background/sleep
  useEffect(() => {
    const onPageHide = () => {
      engineRef.current?.flushPlaybackTime();
      if (livePresenceRef.current.isPlaying) {
        return;
      }
      setPlaylistPlayActive(false);
      const creds = socialCredsRef.current;
      if (!creds) return;
      try {
        void fetch('/api/social/offline', {
          method: 'POST',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: creds.userId,
            editToken: creds.editToken,
          }),
        });
      } catch {
        // Ignore unload failures
      }
    };

    const onVisibilityChange = () => {
      engineRef.current?.flushPlaybackTime();
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
        if (livePresenceRef.current.isPlaying) {
          void syncMySocialProfile();
        }
      } else if (document.visibilityState === 'visible') {
        if (
          hiddenAtRef.current !== null &&
          Date.now() - hiddenAtRef.current > 60_000 &&
          !livePresenceRef.current.isPlaying
        ) {
          setPlaylistPlayActive(false);
        }
        hiddenAtRef.current = null;
        void syncMySocialProfile();
      }
    };

    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [syncMySocialProfile]);

  // Live Cast session state (hostToken stays strictly in JS memory)
  const [castModalOpen, setCastModalOpen] = useState(false);
  const [castSession, setCastSession] = useState<CastSessionInfo | null>(null);
  const [castListenerCount, setCastListenerCount] = useState(0);
  const [castStarting, setCastStarting] = useState(false);
  const [castError, setCastError] = useState<string | null>(null);
  const [castAudioNotice, setCastAudioNotice] = useState<string | null>(null);
  const castWsRef = useRef<WebSocket | null>(null);
  const castUploadedTrackRef = useRef<string | null>(null);
  const lastCastPushRef = useRef<{
    sig: string;
    currentTime: number;
    pushedAt: number;
  }>({ sig: '', currentTime: 0, pushedAt: 0 });

  const lastLoopCountRef = useRef<{ trackId: string; count: number }>({
    trackId: BUILT_IN_TRACKS[0].id,
    count: 0,
  });

  const applyTrackMetaOverride = useCallback(
    (track: Track): Track => {
      const ov = trackMetaOverrides[track.id];
      if (!ov) return track;
      return {
        ...track,
        title: ov.title !== undefined ? ov.title : track.title,
        artist: ov.artist !== undefined ? ov.artist : track.artist,
        album: ov.album !== undefined ? ov.album : track.album,
        artworkUrl:
          ov.artworkUrl !== undefined ? (ov.artworkUrl ?? undefined) : track.artworkUrl,
      };
    },
    [trackMetaOverrides],
  );

  const personalTracks = useMemo(
    () => [...localTracks, ...pcloudTracks].map(applyTrackMetaOverride),
    [localTracks, pcloudTracks, applyTrackMetaOverride],
  );

  const allTracks = useMemo(
    () =>
      hideBuiltIns
        ? personalTracks
        : [...BUILT_IN_TRACKS.map(applyTrackMetaOverride), ...personalTracks],
    [hideBuiltIns, personalTracks, applyTrackMetaOverride],
  );

  const resolvedPlaylists = useMemo(
    () => resolveAllPlaylists(personalTracks, playStats, instrumentProfiles, customPlaylists),
    [personalTracks, playStats, instrumentProfiles, customPlaylists],
  );

  const totalPersonalLoops = useMemo(
    () =>
      personalTracks.reduce(
        (sum, t) => sum + (playStats[t.id]?.loopCompletions || 0),
        0,
      ),
    [personalTracks, playStats],
  );

  const [activeTrackId, setActiveTrackId] = useState<string>(() => {
    const initialHide = loadHideBuiltIns();
    const initialLocal = loadLocalTrackMeta();
    if (initialHide) return initialLocal[0]?.id || '';
    return BUILT_IN_TRACKS[0].id;
  });
  const activeTrack = useMemo<Track | null>(
    () => allTracks.find((t) => t.id === activeTrackId) || allTracks[0] || null,
    [allTracks, activeTrackId],
  );

  const [peaks, setPeaks] = useState<Float32Array | null>(null);
  const [snapshot, setSnapshot] = useState<PlaybackSnapshot>(INITIAL_SNAPSHOT);
  const [volume, setVolume] = useState<number>(() => loadVolume());
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  const activeMenu: SocialActivityMenu = profileOpen
    ? 'profile'
    : shopOpen
      ? 'shop'
      : view;

  // Keep live Social presence ref updated and push play/pause/song/menu changes promptly
  livePresenceRef.current = {
    isPlaying: snapshot.isPlaying,
    playingTitle: snapshot.isPlaying && activeTrack ? activeTrack.title : null,
    isPlaylistPlay: playlistPlayActive,
    activeMenu,
  };

  useEffect(() => {
    const t = window.setTimeout(() => {
      void syncMySocialProfile();
    }, 200);
    return () => window.clearTimeout(t);
  }, [snapshot.isPlaying, activeTrack?.id, activeTrack?.title, playlistPlayActive, activeMenu, syncMySocialProfile]);

  // pCloud state
  const [pcloudStatus, setPCloudStatus] = useState<PCloudStatus | null>(null);
  const [pcloudFolders, setPCloudFolders] = useState<PCloudFolder[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<number>(() =>
    loadPreferredPCloudFolder(),
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSavingManifest, setIsSavingManifest] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const getLoopSettings = useCallback(
    (track: Track): LoopSettings => {
      const saved = loopConfigs[track.id];
      if (saved) {
        return {
          loopEnabled: saved.loopEnabled,
          loopStart: saved.loopStart,
          loopEnd: saved.loopEnd,
          fadeOutDuration: globalFade.fadeOutDuration,
          fadeCurve: globalFade.fadeCurve,
          snapZeroCrossing: saved.snapZeroCrossing,
          extendPreset: normalizeExtendPreset(saved.extendPreset),
        };
      }
      return {
        ...defaultLoopSettings(track),
        fadeOutDuration: globalFade.fadeOutDuration,
        fadeCurve: globalFade.fadeCurve,
      };
    },
    [loopConfigs, globalFade],
  );

  const activeSettings = useMemo<LoopSettings | null>(
    () => (activeTrack ? getLoopSettings(activeTrack) : null),
    [getLoopSettings, activeTrack],
  );

  // Persist configs, settings & local tracks
  useEffect(() => {
    saveHideBuiltIns(hideBuiltIns);
  }, [hideBuiltIns]);

  useEffect(() => {
    saveGlobalFadeSettings(globalFade);
  }, [globalFade]);

  useEffect(() => {
    saveLockedLoops(lockedLoops);
  }, [lockedLoops]);

  useEffect(() => {
    savePlayNextMode(playNextMode);
  }, [playNextMode]);

  useEffect(() => {
    saveTrackMetaOverrides(trackMetaOverrides);
  }, [trackMetaOverrides]);

  useEffect(() => {
    saveLoopConfigs(loopConfigs);
  }, [loopConfigs]);

  useEffect(() => {
    saveLocalTrackMeta(localTracks);
  }, [localTracks]);

  useEffect(() => {
    savePlayStats(playStats);
  }, [playStats]);

  useEffect(() => {
    saveInstrumentProfiles(instrumentProfiles);
  }, [instrumentProfiles]);

  useEffect(() => {
    saveCustomPlaylists(customPlaylists);
  }, [customPlaylists]);

  useEffect(() => {
    saveVolume(volume);
    engineRef.current?.setVolume(volume);
  }, [volume]);

  // Track real completed loops per song for the "Most Looped" smart playlist
  useEffect(() => {
    if (lastLoopCountRef.current.trackId !== activeTrackId) {
      lastLoopCountRef.current = { trackId: activeTrackId, count: snapshot.loopCount };
      return;
    }
    if (snapshot.loopCount > lastLoopCountRef.current.count) {
      const delta = snapshot.loopCount - lastLoopCountRef.current.count;
      lastLoopCountRef.current.count = snapshot.loopCount;
      setPlayStats((prev) => {
        const cur = prev[activeTrackId];
        return {
          ...prev,
          [activeTrackId]: {
            loopCompletions: (cur?.loopCompletions || 0) + delta,
            playStarts: cur?.playStarts || 1,
            lastPlayedAt: new Date().toISOString(),
          },
        };
      });
    }
  }, [snapshot.loopCount, activeTrackId]);

  // Initialize audio engine once
  useEffect(() => {
    const engine = new LoopAudioEngine();
    engine.setVolume(loadVolume());
    engine.setCallbacks(
      (snap) => setSnapshot(snap),
      () => {
        // When playback finishes naturally (loop off) or fades out cleanly, stay paused
      },
      (deltaSeconds) => {
        if (deltaSeconds <= 0) return;
        const rate = getStarEarnRate(totalHeartsRef.current);
        const cur = shopAccRef.current;
        const totalSec = cur.starProgressSeconds + deltaSeconds * rate;
        const earnedMinutes = Math.floor(totalSec / 60);
        const remainderSec = totalSec % 60;
        const nextStars = cur.stars + earnedMinutes;
        const next: ShopState = {
          ...cur,
          stars: nextStars,
          starProgressSeconds: remainderSec,
        };
        shopAccRef.current = next;
        const now = Date.now();
        if (earnedMinutes > 0 || now - lastShopSaveMsRef.current > 5000) {
          lastShopSaveMsRef.current = now;
          saveShopState(next);
          if (earnedMinutes > 0) {
            setShopState(next);
          }
        }
      },
    );
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Sync remaining partial star seconds into UI state when Shop opens
  useEffect(() => {
    if (shopOpen) {
      engineRef.current?.flushPlaybackTime();
      setShopState({ ...shopAccRef.current });
    }
  }, [shopOpen]);

  // Load audio buffer whenever active track changes
  const loadTrackAudio = useCallback(
    async (track: Track, autoPlay: boolean) => {
      const engine = engineRef.current;
      if (!engine) return;
      setAudioError(null);

      const cached = bufferCacheRef.current.get(track.id);
      if (cached) {
        setPeaks(cached.peaks);
        const cfg = getLoopSettings(track);
        engine.loadBuffer(cached.buffer, cfg, autoPlay);
        return;
      }

      setIsLoadingAudio(true);
      setPeaks(null);
      try {
        let buffer: AudioBuffer;
        let detectedLoopStart: number | undefined;
        let detectedLoopEnd: number | undefined;

        if (track.source === 'demo' && track.demoKey) {
          const rendered = await renderDemoTrackBuffer(track.demoKey);
          buffer = rendered.buffer;
          detectedLoopStart = rendered.loopStart;
          detectedLoopEnd = rendered.loopEnd;
        } else if (track.source === 'local') {
          const blob = await loadLocalAudioBlob(track.id);
          if (!blob) {
            throw new Error('Local audio file is no longer available in browser storage.');
          }
          const arr = await blob.arrayBuffer();
          buffer = await engine.decodeAudioData(arr);
        } else if (track.source === 'pcloud' && track.pcloudFileId) {
          const resp = await fetch(`/api/pcloud/stream/${track.pcloudFileId}`, {
            credentials: 'include',
          });
          if (!resp.ok) {
            throw new Error(
              resp.status === 401
                ? 'pCloud session expired. Reconnect in Cloud Sync.'
                : 'Could not stream this track from pCloud.',
            );
          }
          const arr = await resp.arrayBuffer();
          buffer = await engine.decodeAudioData(arr);
        } else {
          throw new Error('Unsupported track source.');
        }

        const extractedPeaks = extractWaveformPeaks(buffer, 520);
        bufferCacheRef.current.set(track.id, { buffer, peaks: extractedPeaks });

        // Automatically classify local/pCloud audio tracks by acoustic instrument profile
        if (track.source !== 'demo' && !instrumentProfiles[track.id]) {
          const profile = analyzeAudioInstrumentProfile(buffer);
          setInstrumentProfiles((prev) => ({
            ...prev,
            [track.id]: profile,
          }));
        }

        // Update duration on local/pCloud track metadata once decoded
        if (track.source === 'local') {
          setLocalTracks((prev) =>
            prev.map((t) =>
              t.id === track.id ? { ...t, duration: buffer.duration } : t,
            ),
          );
        } else if (track.source === 'pcloud') {
          setPCloudTracks((prev) =>
            prev.map((t) =>
              t.id === track.id ? { ...t, duration: buffer.duration } : t,
            ),
          );
        }

        const saved = loopConfigs[track.id];
        const cfg: LoopSettings = saved
          ? {
              loopEnabled: saved.loopEnabled,
              loopStart: Math.min(saved.loopStart, Math.max(0, buffer.duration - 0.5)),
              loopEnd: Math.min(saved.loopEnd, buffer.duration),
              fadeOutDuration: globalFade.fadeOutDuration,
              fadeCurve: globalFade.fadeCurve,
              snapZeroCrossing: saved.snapZeroCrossing,
              extendPreset: normalizeExtendPreset(saved.extendPreset),
            }
          : {
              ...defaultLoopSettings(track, buffer.duration),
              fadeOutDuration: globalFade.fadeOutDuration,
              fadeCurve: globalFade.fadeCurve,
              ...(detectedLoopStart !== undefined ? { loopStart: detectedLoopStart } : {}),
              ...(detectedLoopEnd !== undefined ? { loopEnd: detectedLoopEnd } : {}),
            };

        setPeaks(extractedPeaks);
        engine.loadBuffer(buffer, cfg, autoPlay);
      } catch (err) {
        setAudioError(
          err instanceof Error ? err.message : 'Unable to decode audio for playback.',
        );
      } finally {
        setIsLoadingAudio(false);
      }
    },
    [getLoopSettings, loopConfigs, globalFade],
  );

  const pendingAutoPlayRef = useRef(false);
  useEffect(() => {
    if (!activeTrack) {
      engineRef.current?.pause();
      setPeaks(null);
      setSnapshot({ ...INITIAL_SNAPSHOT, duration: 0 });
      return;
    }
    const autoPlay = pendingAutoPlayRef.current;
    pendingAutoPlayRef.current = false;
    void loadTrackAudio(activeTrack, autoPlay);
    // Intentionally trigger only when activeTrack?.id changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTrack?.id]);

  const handleSelectTrack = useCallback(
    (track: Track, autoPlay: boolean, navigateToPlayer = true) => {
      if (autoPlay && view === 'library') {
        setPlaylistPlayActive(false);
      }
      if (track.id === activeTrackId) {
        if (autoPlay && !snapshot.isPlaying) {
          void engineRef.current?.play();
        }
        if (navigateToPlayer) {
          setView('player');
        }
        return;
      }
      pendingAutoPlayRef.current = autoPlay;
      setActiveTrackId(track.id);
      if (navigateToPlayer) {
        setView('player');
      }
    },
    [activeTrackId, snapshot.isPlaying, view],
  );

  const handlePlayPlaylist = useCallback(
    (track: Track) => {
      setPlaylistPlayActive(true);
      handleSelectTrack(track, true, false);
    },
    [handleSelectTrack],
  );

  const handleUpdateSettings = useCallback(
    (partial: Partial<LoopSettings>) => {
      if (!activeTrack || !activeSettings) return;
      const next: LoopSettings = {
        ...activeSettings,
        ...partial,
        fadeOutDuration: globalFade.fadeOutDuration,
        fadeCurve: globalFade.fadeCurve,
      };
      const entry: SyncedManifestEntry = {
        ...next,
        updatedAt: new Date().toISOString(),
      };
      setLoopConfigs((prev) => ({
        ...prev,
        [activeTrack.id]: entry,
      }));
      engineRef.current?.updateSettings(next);
    },
    [activeSettings, activeTrack, globalFade],
  );

  const handleUpdateGlobalFade = useCallback(
    (partial: Partial<GlobalFadeSettings>) => {
      setGlobalFade((prev) => {
        const next = { ...prev, ...partial };
        if (activeSettings) {
          engineRef.current?.updateSettings({
            ...activeSettings,
            fadeOutDuration: next.fadeOutDuration,
            fadeCurve: next.fadeCurve,
          });
        }
        return next;
      });
    },
    [activeSettings],
  );

  const activeLoopLocked = activeTrack ? Boolean(lockedLoops[activeTrack.id]) : false;

  const handleToggleLoopLock = useCallback(() => {
    if (!activeTrack) return;
    setLockedLoops((prev) => ({
      ...prev,
      [activeTrack.id]: !prev[activeTrack.id],
    }));
  }, [activeTrack]);

  const handleTogglePlay = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || !activeTrack) return;
    if (snapshot.isPlaying) {
      engine.pause();
    } else {
      if (view === 'library') {
        setPlaylistPlayActive(false);
      }
      void engine.play();
    }
  }, [snapshot.isPlaying, activeTrack, view]);

  const handlePrev = useCallback(() => {
    if (allTracks.length === 0) return;
    const idx = allTracks.findIndex((t) => t.id === activeTrackId);
    const prevIdx = (idx - 1 + allTracks.length) % allTracks.length;
    handleSelectTrack(allTracks[prevIdx], snapshot.isPlaying);
  }, [allTracks, activeTrackId, handleSelectTrack, snapshot.isPlaying]);

  const handleNextRef = useRef<() => void>(() => {});
  const handleNext = useCallback(() => {
    if (allTracks.length === 0) return;
    const idx = allTracks.findIndex((t) => t.id === activeTrackId);
    const nextIdx = (idx + 1) % allTracks.length;
    handleSelectTrack(allTracks[nextIdx], snapshot.isPlaying);
  }, [allTracks, activeTrackId, handleSelectTrack, snapshot.isPlaying]);

  useEffect(() => {
    handleNextRef.current = () => {
      if (allTracks.length === 0) return;
      const idx = allTracks.findIndex((t) => t.id === activeTrackId);
      const nextIdx = (idx + 1) % allTracks.length;
      pendingAutoPlayRef.current = true;
      setActiveTrackId(allTracks[nextIdx].id);
    };
  }, [allTracks, activeTrackId]);

  const handleFadeOutAndNext = useCallback(() => {
    if (allTracks.length === 0) return;
    if (!snapshot.isPlaying) {
      handleNext();
      return;
    }
    if (snapshot.isFadingOut) {
      engineRef.current?.cancelFade();
      handleNextRef.current();
      return;
    }
    engineRef.current?.triggerFadeOut(
      globalFade.fadeOutDuration,
      globalFade.fadeCurve,
      () => {
        handleNextRef.current();
      },
    );
  }, [allTracks.length, snapshot.isPlaying, snapshot.isFadingOut, handleNext, globalFade]);

  const handlePlayNext = useCallback(() => {
    if (allTracks.length === 0) return;
    engineRef.current?.cancelFade();
    const idx = allTracks.findIndex((t) => t.id === activeTrackId);
    const nextIdx = (idx + 1) % allTracks.length;
    const nextTrack = allTracks[nextIdx];
    if (nextTrack.id === activeTrackId) {
      engineRef.current?.seek(0);
      void engineRef.current?.play();
      return;
    }
    pendingAutoPlayRef.current = true;
    setActiveTrackId(nextTrack.id);
  }, [allTracks, activeTrackId]);

  // Keyboard shortcuts for rapid loop editing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!activeTrack || !activeSettings) return;

      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === '[') {
        if (activeLoopLocked) return;
        const next = Math.max(0, Math.min(activeSettings.loopEnd - 0.5, snapshot.currentTime));
        handleUpdateSettings({ loopStart: Number(next.toFixed(2)) });
      } else if (e.key === ']') {
        if (activeLoopLocked) return;
        const dur = snapshot.duration || activeTrack.duration || 60;
        const next = Math.max(activeSettings.loopStart + 0.5, Math.min(dur, snapshot.currentTime));
        handleUpdateSettings({ loopEnd: Number(next.toFixed(2)) });
      } else if (e.key.toLowerCase() === 'l') {
        if (activeLoopLocked) return;
        handleUpdateSettings({ loopEnabled: !activeSettings.loopEnabled });
      } else if (e.key.toLowerCase() === 'f') {
        if (snapshot.isPlaying) {
          handleFadeOutAndNext();
        }
      } else if (e.key.toLowerCase() === 's') {
        if (activeSettings.loopEnabled && activeSettings.extendPreset !== 'once') {
          engineRef.current?.previewLoopSeam();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleTogglePlay,
    handleUpdateSettings,
    handleFadeOutAndNext,
    activeLoopLocked,
    activeSettings,
    snapshot.currentTime,
    snapshot.duration,
    snapshot.isPlaying,
    activeTrack,
  ]);

  // Import local audio files into IndexedDB + library
  const handleUploadFiles = useCallback(async (fileList: FileList) => {
    const files = Array.from(fileList).filter(
      (f) => f.type.startsWith('audio/') || /\.(mp3|wav|flac|ogg|m4a|aac|opus)$/i.test(f.name),
    );
    if (files.length === 0) return;

    const added: Track[] = [];
    for (const file of files) {
      const id = `local-${crypto.randomUUID()}`;
      try {
        await saveLocalAudioBlob(id, file);
        const { title, artist } = parseTrackFilename(file.name);
        added.push({
          id,
          title,
          artist,
          album: '',
          source: 'local',
          duration: 0,
          sizeBytes: file.size,
          fileName: file.name,
          accentColor: '#E8553A',
          addedAt: new Date().toISOString(),
        });
      } catch {
        setAudioError(`Could not save "${file.name}" in browser storage.`);
      }
    }

    if (added.length > 0) {
      setLocalTracks((prev) => [...added, ...prev]);
      pendingAutoPlayRef.current = false;
      setActiveTrackId(added[0].id);
      setView('player');
    }
  }, []);

  const handleUpdateTrackInfo = useCallback(
    (
      trackId: string,
      info: { title: string; artist: string; album: string; artworkUrl: string | null },
    ) => {
      setTrackMetaOverrides((prev) => ({
        ...prev,
        [trackId]: {
          title: info.title,
          artist: info.artist,
          album: info.album,
          artworkUrl: info.artworkUrl,
        },
      }));
      setLocalTracks((prev) =>
        prev.map((t) =>
          t.id === trackId
            ? {
                ...t,
                title: info.title,
                artist: info.artist,
                album: info.album,
                artworkUrl: info.artworkUrl ?? undefined,
              }
            : t,
        ),
      );
    },
    [],
  );

  const handleDeleteLocalTrack = useCallback(
    (trackId: string) => {
      void deleteLocalAudioBlob(trackId);
      bufferCacheRef.current.delete(trackId);
      setLocalTracks((prev) => prev.filter((t) => t.id !== trackId));
      setTrackMetaOverrides((prev) => {
        if (!(trackId in prev)) return prev;
        const next = { ...prev };
        delete next[trackId];
        return next;
      });
      setLoopConfigs((prev) => {
        const next = { ...prev };
        delete next[trackId];
        return next;
      });
      if (activeTrackId === trackId) {
        setActiveTrackId(hideBuiltIns ? '' : BUILT_IN_TRACKS[0].id);
      }
    },
    [activeTrackId, hideBuiltIns],
  );

  // pCloud API helpers
  const loadPCloudFolders = useCallback(async () => {
    try {
      const resp = await fetch('/api/pcloud/folders', { credentials: 'include' });
      if (!resp.ok) return;
      const data = (await resp.json()) as { folders?: PCloudFolder[] };
      if (Array.isArray(data.folders)) {
        setPCloudFolders(data.folders);
      }
    } catch {
      // Ignore transient folder load failure
    }
  }, []);

  const refreshPCloudStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/auth/pcloud/status', { credentials: 'include' });
      if (!resp.ok) return;
      const status = (await resp.json()) as PCloudStatus;
      setPCloudStatus(status);
      if (status.connected) {
        void loadPCloudFolders();
      } else {
        setPCloudFolders([]);
      }
    } catch {
      // Ignore initial status error
    }
  }, [loadPCloudFolders]);

  useEffect(() => {
    void refreshPCloudStatus();
  }, [refreshPCloudStatus]);

  const handleSelectFolder = useCallback((folderId: number) => {
    setSelectedFolderId(folderId);
    savePreferredPCloudFolder(folderId);
  }, []);

  const handleSyncPCloud = useCallback(async () => {
    setIsSyncing(true);
    setSyncError(null);
    setSyncMessage(null);
    try {
      const resp = await fetch(`/api/pcloud/sync?folderid=${selectedFolderId}`, {
        credentials: 'include',
      });
      const data = (await resp.json()) as {
        tracks?: {
          fileid: number;
          name: string;
          folderPath: string;
          size: number;
          modified: string;
        }[];
        manifest?: { entries?: Record<string, SyncedManifestEntry> } | null;
        syncedAt?: string;
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(data.error || 'Failed to sync pCloud library.');
      }

      const syncedTracks: Track[] = (data.tracks || []).map((f) => {
        const { title, artist } = parseTrackFilename(f.name);
        return {
          id: `pcloud-${f.fileid}`,
          title,
          artist,
          album: f.folderPath === '/' ? 'pCloud Root' : f.folderPath.split('/').pop() || 'pCloud',
          source: 'pcloud',
          duration: 0,
          sizeBytes: f.size,
          folderPath: f.folderPath,
          fileName: f.name,
          pcloudFileId: f.fileid,
          accentColor: '#3CB371',
          addedAt: f.modified || new Date().toISOString(),
        };
      });

      setPCloudTracks(syncedTracks);
      if (data.manifest?.entries && typeof data.manifest.entries === 'object') {
        setLoopConfigs((prev) => ({
          ...prev,
          ...data.manifest!.entries,
        }));
      }
      setLastSyncedAt(data.syncedAt || new Date().toISOString());
      setSyncMessage(
        `Synced ${syncedTracks.length} audio ${syncedTracks.length === 1 ? 'track' : 'tracks'} from pCloud.`,
      );
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setIsSyncing(false);
    }
  }, [selectedFolderId]);

  const handlePushManifest = useCallback(async () => {
    setIsSavingManifest(true);
    setSyncError(null);
    setSyncMessage(null);
    try {
      const resp = await fetch('/api/pcloud/manifest', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          folderId: selectedFolderId,
          entries: loopConfigs,
        }),
      });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        throw new Error(data.error || 'Could not save loop points to pCloud.');
      }
      setSyncMessage('Saved loop points and fade timings to looproom-library.json on pCloud.');
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setIsSavingManifest(false);
    }
  }, [selectedFolderId, loopConfigs]);

  const handleDisconnectPCloud = useCallback(async () => {
    try {
      await fetch('/api/auth/pcloud/logout', {
        method: 'POST',
        credentials: 'include',
      });
    } finally {
      setPCloudStatus((prev) => (prev ? { ...prev, connected: false, email: null } : null));
      setPCloudFolders([]);
      setPCloudTracks([]);
      setSyncMessage(null);
      setSyncError(null);
      if (activeTrack?.source === 'pcloud') {
        setActiveTrackId(hideBuiltIns ? '' : BUILT_IN_TRACKS[0].id);
      }
    }
  }, [activeTrack?.source, hideBuiltIns]);

  const handleExportJson = useCallback(() => {
    const payload = JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        entries: loopConfigs,
      },
      null,
      2,
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'looproom-library.json';
    a.click();
    URL.revokeObjectURL(url);
  }, [loopConfigs]);

  const handleImportJson = useCallback((entries: Record<string, SyncedManifestEntry>) => {
    setLoopConfigs((prev) => ({
      ...prev,
      ...entries,
    }));
  }, []);

  const handleCreatePlaylist = useCallback((name: string) => {
    const next: CustomPlaylist = {
      id: `pl-${crypto.randomUUID()}`,
      name,
      trackIds: [],
      createdAt: new Date().toISOString(),
    };
    setCustomPlaylists((prev) => [...prev, next]);
  }, []);

  const handleDeletePlaylist = useCallback((playlistId: string) => {
    setCustomPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
  }, []);

  const handleToggleTrackInPlaylist = useCallback((playlistId: string, trackId: string) => {
    setCustomPlaylists((prev) =>
      prev.map((p) => {
        if (p.id !== playlistId) return p;
        const exists = p.trackIds.includes(trackId);
        return {
          ...p,
          trackIds: exists
            ? p.trackIds.filter((id) => id !== trackId)
            : [...p.trackIds, trackId],
        };
      }),
    );
  }, []);

  const handleToggleHideBuiltIns = useCallback(
    (next: boolean) => {
      setHideBuiltIns(next);
      if (next && activeTrack?.source === 'demo') {
        engineRef.current?.pause();
        setActiveTrackId(personalTracks[0]?.id || '');
      } else if (!next && !activeTrack) {
        setActiveTrackId(BUILT_IN_TRACKS[0].id);
      }
    },
    [activeTrack, personalTracks],
  );

  const handleResetLoopStats = useCallback(() => {
    setPlayStats({});
  }, []);

  // Build sanitized playback state payload for Cast listeners
  const buildCastPayload = useCallback(() => {
    if (!activeTrack || !activeSettings) return null;
    return {
      trackKey: activeTrack.id,
      title: activeTrack.title,
      artist: activeTrack.artist,
      album: activeTrack.album,
      artworkUrl: activeTrack.artworkUrl || null,
      accentColor: activeTrack.accentColor || '#E8553A',
      duration: snapshot.duration || activeTrack.duration || 0,
      currentTime: snapshot.currentTime,
      isPlaying: snapshot.isPlaying,
      isFadingOut: snapshot.isFadingOut,
      fadeProgress: snapshot.fadeProgress,
      loopEnabled: activeSettings.loopEnabled,
      loopStart: activeSettings.loopStart,
      loopEnd: activeSettings.loopEnd,
      extendPreset: activeSettings.extendPreset,
    };
  }, [activeTrack, activeSettings, snapshot]);

  const uploadCastAudioForTrack = useCallback(
    async (session: CastSessionInfo, track: Track) => {
      const MAX_RAW_CAST_BYTES = 24 * 1024 * 1024;
      const TARGET_COMPACT_BYTES = 22 * 1024 * 1024;
      setCastAudioNotice(null);

      const putAudioBlob = async (payloadBlob: Blob): Promise<Response> =>
        fetch(`/api/cast/rooms/${encodeURIComponent(session.roomId)}/audio`, {
          method: 'PUT',
          headers: {
            'Content-Type': payloadBlob.type || 'audio/mpeg',
            'X-Cast-Host-Token': session.hostToken,
          },
          body: payloadBlob,
        });

      const buildCompactBlob = async (sourceBlob: Blob | null): Promise<Blob | null> => {
        const cached = bufferCacheRef.current.get(track.id);
        let decodedBuffer: AudioBuffer | null = cached?.buffer ?? null;
        if (!decodedBuffer && sourceBlob && engineRef.current) {
          const arr = await sourceBlob.arrayBuffer();
          decodedBuffer = await engineRef.current.decodeAudioData(arr);
        }
        if (!decodedBuffer) return null;
        return audioBufferToCompactWavBlob(decodedBuffer, TARGET_COMPACT_BYTES);
      };

      try {
        let blob: Blob | null = null;
        let usedCompactStream = false;

        if (track.source === 'local') {
          blob = await loadLocalAudioBlob(track.id);
        } else if (track.source === 'pcloud' && track.pcloudFileId) {
          const resp = await fetch(`/api/pcloud/stream/${track.pcloudFileId}`, {
            credentials: 'include',
          });
          if (resp.ok) blob = await resp.blob();
        } else if (track.source === 'demo' && track.demoKey) {
          const cached = bufferCacheRef.current.get(track.id);
          const buf = cached ? cached.buffer : (await renderDemoTrackBuffer(track.demoKey)).buffer;
          const rawWav = audioBufferToWavBlob(buf);
          if (rawWav.size > MAX_RAW_CAST_BYTES) {
            blob = await audioBufferToCompactWavBlob(buf, TARGET_COMPACT_BYTES);
            usedCompactStream = true;
          } else {
            blob = rawWav;
          }
        }

        if (!blob) {
          setCastAudioNotice('Audio unavailable for streaming; listeners still see live progress.');
          return;
        }

        // For large files, render a lightweight downsampled WAV off-thread without disturbing host playback
        if (blob.size > MAX_RAW_CAST_BYTES) {
          const compact = await buildCompactBlob(blob);
          if (compact) {
            blob = compact;
            usedCompactStream = true;
          }
        }

        let uploadResp = await putAudioBlob(blob);
        if (uploadResp.status === 413 && !usedCompactStream) {
          const compact = await buildCompactBlob(blob);
          if (compact) {
            blob = compact;
            usedCompactStream = true;
            uploadResp = await putAudioBlob(blob);
          }
        }

        if (!uploadResp.ok) {
          setCastAudioNotice('Audio stream could not start; listeners still see live progress.');
          return;
        }

        if (usedCompactStream) {
          setCastAudioNotice('Streaming lower-size audio so listeners stay synced without delay.');
        }
        castUploadedTrackRef.current = `${session.roomId}:${track.id}`;
      } catch {
        setCastAudioNotice('Audio stream could not start; listeners still see live progress.');
      }
    },
    [],
  );

  const createCastSessionInternal = useCallback(async (): Promise<CastSessionInfo> => {
    const payload = buildCastPayload();
    const resp = await fetch('/api/cast/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = (await resp.json()) as {
      roomId?: string;
      hostToken?: string;
      joinUrl?: string;
      error?: string;
    };
    if (!resp.ok || !data.roomId || !data.hostToken || !data.joinUrl) {
      throw new Error(data.error || 'Could not start cast session.');
    }
    const nextSession: CastSessionInfo = {
      roomId: data.roomId,
      hostToken: data.hostToken,
      joinUrl: data.joinUrl,
    };
    castUploadedTrackRef.current = null;
    lastCastPushRef.current = { sig: '', currentTime: 0, pushedAt: 0 };
    setCastListenerCount(0);
    setCastSession(nextSession);
    return nextSession;
  }, [buildCastPayload]);

  const handleStartCast = useCallback(async () => {
    setCastStarting(true);
    setCastError(null);
    setCastAudioNotice(null);
    try {
      await createCastSessionInternal();
    } catch (err) {
      setCastError(err instanceof Error ? err.message : 'Could not start cast session.');
    } finally {
      setCastStarting(false);
    }
  }, [createCastSessionInternal]);

  const handleOpenCast = useCallback(() => {
    setCastModalOpen(true);
    if (!castSession && !castStarting) {
      void handleStartCast();
    }
  }, [castSession, castStarting, handleStartCast]);

  const enterJamAsListener = useCallback((roomId: string, hostUserId?: string) => {
    if (hostUserId) {
      setJamStates((prev) => ({
        ...prev,
        [hostUserId]: { requestId: prev[hostUserId]?.requestId ?? null, status: 'accepted' },
      }));
    }
    engineRef.current?.pause();
    setProfileOpen(false);
    setShopOpen(false);
    setSettingsOpen(false);
    setActiveJamRoomId(roomId);
  }, []);

  const handleRequestJam = useCallback(
    async (hostUser: SocialUser) => {
      const creds = socialCredsRef.current;
      if (!creds) return;
      setJamStates((prev) => ({
        ...prev,
        [hostUser.userId]: { requestId: null, status: 'requesting' },
      }));
      try {
        await syncMySocialProfile();
        const resp = await fetch('/api/social/jam/request', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requesterUserId: creds.userId,
            editToken: creds.editToken,
            hostUserId: hostUser.userId,
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          requestId?: string;
          status?: string;
          error?: string;
        };
        if (!resp.ok || !data.ok || !data.requestId) {
          setJamStates((prev) => ({
            ...prev,
            [hostUser.userId]: {
              requestId: null,
              status: 'error',
              error: data.error || 'Could not send Jam request.',
            },
          }));
          return;
        }
        setJamStates((prev) => ({
          ...prev,
          [hostUser.userId]: {
            requestId: data.requestId!,
            status: 'waiting',
          },
        }));
      } catch {
        setJamStates((prev) => ({
          ...prev,
          [hostUser.userId]: {
            requestId: null,
            status: 'error',
            error: 'Network error sending Jam request.',
          },
        }));
      }
    },
    [syncMySocialProfile],
  );

  const handleRespondJamRequest = useCallback(
    async (request: IncomingJamRequest, accept: boolean) => {
      const creds = socialCredsRef.current;
      if (!creds) return;
      setRespondingJamId(request.requestId);
      try {
        let roomId: string | undefined;
        if (accept) {
          const activeCast = castSession ?? (await createCastSessionInternal());
          roomId = activeCast.roomId;
        }
        const resp = await fetch('/api/social/jam/respond', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            hostUserId: creds.userId,
            editToken: creds.editToken,
            requestId: request.requestId,
            accept,
            roomId,
          }),
        });
        if (resp.ok) {
          setIncomingJamRequests((prev) => prev.filter((r) => r.requestId !== request.requestId));
        }
      } catch {
        // Leave banner visible on transient network failure so host can retry
      } finally {
        setRespondingJamId(null);
      }
    },
    [castSession, createCastSessionInternal],
  );

  // Maintain /ws/social WebSocket for real-time Jam requests and host approvals
  useEffect(() => {
    if (!socialProfileReady) return;
    const creds = socialCredsRef.current;
    if (!creds) return;

    let closedByEffect = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closedByEffect) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws/social?userId=${encodeURIComponent(creds.userId)}&token=${encodeURIComponent(creds.editToken)}`;
      ws = new WebSocket(wsUrl);

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            request?: IncomingJamRequest;
            requestId?: string;
            hostUserId?: string;
            roomId?: string;
          };
          if (msg.type === 'jam:request' && msg.request) {
            const incoming = msg.request;
            setIncomingJamRequests((prev) => {
              if (prev.some((r) => r.requestId === incoming.requestId)) return prev;
              return [...prev, incoming];
            });
          } else if (msg.type === 'jam:resolved' && msg.requestId) {
            setIncomingJamRequests((prev) => prev.filter((r) => r.requestId !== msg.requestId));
          } else if (msg.type === 'jam:accepted' && msg.roomId) {
            enterJamAsListener(msg.roomId, msg.hostUserId);
          } else if (msg.type === 'jam:declined' && msg.hostUserId) {
            setJamStates((prev) => ({
              ...prev,
              [msg.hostUserId!]: {
                requestId: msg.requestId ?? null,
                status: 'declined',
              },
            }));
          }
        } catch {
          // Ignore malformed payloads
        }
      };

      ws.onclose = () => {
        if (!closedByEffect) {
          reconnectTimer = window.setTimeout(connect, 3500);
        }
      };
    };

    connect();
    const ping = window.setInterval(() => {
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'social:ping' }));
      }
    }, 25_000);

    return () => {
      closedByEffect = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      window.clearInterval(ping);
      ws?.close();
    };
  }, [socialProfileReady, enterJamAsListener]);

  // Fallback poll while waiting on outgoing Jam requests or as backup for incoming host requests
  const hasWaitingOutgoingJam = Object.values(jamStates).some((s) => s.status === 'waiting');
  useEffect(() => {
    if (!socialProfileReady) return;
    const creds = socialCredsRef.current;
    if (!creds) return;

    const runPoll = async () => {
      if (document.visibilityState !== 'visible' && !livePresenceRef.current.isPlaying) return;
      const outgoingRequestIds = Object.values(jamStatesRef.current)
        .filter((s) => s.status === 'waiting' && s.requestId)
        .map((s) => s.requestId!);
      try {
        const resp = await fetch('/api/social/jam/poll', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: creds.userId,
            editToken: creds.editToken,
            outgoingRequestIds,
          }),
        });
        if (!resp.ok) return;
        const data = (await resp.json()) as {
          incomingPending?: IncomingJamRequest[];
          outgoingUpdates?: Array<{
            requestId: string;
            hostUserId: string;
            status: 'pending' | 'accepted' | 'declined';
            roomId: string | null;
          }>;
        };
        if (Array.isArray(data.incomingPending)) {
          setIncomingJamRequests(data.incomingPending);
        }
        if (Array.isArray(data.outgoingUpdates)) {
          for (const upd of data.outgoingUpdates) {
            if (upd.status === 'accepted' && upd.roomId) {
              enterJamAsListener(upd.roomId, upd.hostUserId);
            } else if (upd.status === 'declined') {
              setJamStates((prev) => ({
                ...prev,
                [upd.hostUserId]: { requestId: upd.requestId, status: 'declined' },
              }));
            }
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    };

    if (view === 'social') {
      void runPoll();
    }
    const intervalMs = hasWaitingOutgoingJam ? 2500 : 12_000;
    const poll = window.setInterval(() => {
      void runPoll();
    }, intervalMs);

    return () => window.clearInterval(poll);
  }, [socialProfileReady, hasWaitingOutgoingJam, view, enterJamAsListener]);

  const handleStopCast = useCallback(async () => {
    const current = castSession;
    setCastSession(null);
    setCastListenerCount(0);
    setCastAudioNotice(null);
    setCastError(null);
    setCastModalOpen(false);
    castUploadedTrackRef.current = null;
    if (castWsRef.current) {
      try {
        if (castWsRef.current.readyState === WebSocket.OPEN) {
          castWsRef.current.send(JSON.stringify({ type: 'cast:stop' }));
        }
        castWsRef.current.close();
      } catch {
        // Ignore
      }
      castWsRef.current = null;
    }
    if (current) {
      try {
        await fetch(`/api/cast/rooms/${encodeURIComponent(current.roomId)}`, {
          method: 'DELETE',
          headers: { 'X-Cast-Host-Token': current.hostToken },
        });
      } catch {
        // Ignore cleanup errors
      }
    }
  }, [castSession]);

  // Maintain host WebSocket while a Cast session is active
  useEffect(() => {
    if (!castSession) return;
    let closedByEffect = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closedByEffect) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws/cast?room=${encodeURIComponent(castSession.roomId)}&role=host&token=${encodeURIComponent(castSession.hostToken)}`;
      const ws = new WebSocket(wsUrl);
      castWsRef.current = ws;

      ws.onopen = () => {
        // Force fresh state sync on (re)connect
        lastCastPushRef.current = { sig: '', currentTime: 0, pushedAt: 0 };
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            listenerCount?: number;
            trackKey?: string;
            delta?: number;
            title?: string;
            artist?: string;
            album?: string;
            artworkUrl?: string | null;
            accentColor?: string;
          };
          if (msg.type === 'cast:listeners' && typeof msg.listenerCount === 'number') {
            setCastListenerCount(msg.listenerCount);
          } else if (
            msg.type === 'cast:heart' &&
            msg.trackKey &&
            typeof msg.delta === 'number' &&
            (msg.delta === 1 || msg.delta === -1)
          ) {
            const trackKey = msg.trackKey;
            const delta = msg.delta;
            setHeartStats((prev) => {
              const existing = prev[trackKey];
              const nextHearts = Math.max(0, (existing?.hearts ?? 0) + delta);
              const nextMap = { ...prev };
              if (nextHearts === 0) {
                delete nextMap[trackKey];
              } else {
                nextMap[trackKey] = {
                  trackKey,
                  title: msg.title || existing?.title || 'Untitled Track',
                  artist: msg.artist || existing?.artist || 'Unknown Artist',
                  album: msg.album ?? existing?.album ?? '',
                  artworkUrl: msg.artworkUrl ?? existing?.artworkUrl ?? null,
                  accentColor: msg.accentColor || existing?.accentColor || '#E8553A',
                  hearts: nextHearts,
                  lastHeartedAt: new Date().toISOString(),
                };
              }
              saveHeartStats(nextMap);
              return nextMap;
            });
          }
        } catch {
          // Ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (castWsRef.current === ws) castWsRef.current = null;
        if (!closedByEffect) {
          reconnectTimer = window.setTimeout(connect, 3000);
        }
      };
    };

    connect();
    const ping = window.setInterval(() => {
      if (castWsRef.current?.readyState === WebSocket.OPEN) {
        castWsRef.current.send(JSON.stringify({ type: 'cast:ping' }));
      }
    }, 25000);

    return () => {
      closedByEffect = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      window.clearInterval(ping);
      if (castWsRef.current) {
        castWsRef.current.close();
        castWsRef.current = null;
      }
    };
  }, [castSession]);

  // Push discrete state changes immediately and calm position heartbeats every 4s
  useEffect(() => {
    if (!castSession) return;
    const payload = buildCastPayload();
    const ws = castWsRef.current;
    if (!payload || !ws || ws.readyState !== WebSocket.OPEN) return;

    const sig = `${payload.trackKey}|${payload.isPlaying}|${payload.isFadingOut}|${payload.loopEnabled}|${payload.loopStart}|${payload.loopEnd}|${payload.extendPreset}|${Math.round(payload.duration)}`;
    const now = Date.now();
    const prev = lastCastPushRef.current;

    const isSameTrackAndPlaying = sig === prev.sig && payload.isPlaying && prev.pushedAt > 0;
    let predictedTime = prev.currentTime;
    if (isSameTrackAndPlaying) {
      const elapsedSec = Math.max(0, (now - prev.pushedAt) / 1000);
      predictedTime = prev.currentTime + elapsedSec;
      const isLooping =
        payload.loopEnabled && payload.extendPreset !== 'once' && payload.loopEnd > payload.loopStart;
      if (isLooping && predictedTime >= payload.loopEnd) {
        const loopLen = Math.max(0.25, payload.loopEnd - payload.loopStart);
        predictedTime = payload.loopStart + ((predictedTime - payload.loopStart) % loopLen);
      }
    }

    const seekJump = Math.abs(payload.currentTime - predictedTime);
    const heartbeatDue = payload.isPlaying && now - prev.pushedAt > 4000;
    const fadeTick = payload.isFadingOut && now - prev.pushedAt > 500;

    if (sig !== prev.sig || seekJump > 1.75 || heartbeatDue || fadeTick) {
      lastCastPushRef.current = { sig, currentTime: payload.currentTime, pushedAt: now };
      ws.send(JSON.stringify({ type: 'cast:update', state: payload }));
    }
  }, [castSession, buildCastPayload]);

  // Upload current track's audio to Cast room whenever casting starts or track changes
  useEffect(() => {
    if (!castSession || !activeTrack) return;
    const key = `${castSession.roomId}:${activeTrack.id}`;
    if (castUploadedTrackRef.current === key) return;
    castUploadedTrackRef.current = key;
    void uploadCastAudioForTrack(castSession, activeTrack);
  }, [castSession, activeTrack, uploadCastAudioForTrack]);

  if (activeJamRoomId) {
    return (
      <CastListenerView
        roomId={activeJamRoomId}
        initialAutoEnableAudio
        onLeave={() => {
          setActiveJamRoomId(null);
          setJamStates((prev) => {
            const next = { ...prev };
            for (const [k, v] of Object.entries(next)) {
              if (v.status === 'accepted') delete next[k];
            }
            return next;
          });
        }}
      />
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#0E0F12] text-[#F4F3EF]">
      {/* Hidden global audio file input for header Add Audio button */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        multiple
        className="sr-only"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleUploadFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Slim Responsive Top Bar */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#0E0F12]/90 backdrop-blur-md">
        <div className="mx-auto flex h-12 max-w-[1200px] items-center justify-between gap-2.5 px-4 md:h-14 md:gap-8 md:px-8">
          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            aria-label={`Open profile (${userProfile.username})`}
            title={userProfile.username}
            className="group relative flex min-w-0 max-w-[155px] shrink items-center gap-2 rounded-full pr-1.5 text-left transition-colors hover:bg-white/[0.05] sm:max-w-[210px]"
          >
            <span className="relative shrink-0">
              <AvatarWithBorder
                avatarDataUrl={userProfile.avatarDataUrl}
                username={userProfile.username}
                borderId={userProfile.avatarBorder}
                borderColor={userProfile.avatarBorderColor}
                size="xs"
              />
              {avatarRewardBursts.map((burst) => (
                <span
                  key={burst.id}
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1/2 top-0 z-30 flex items-center gap-0.5 rounded-full border border-white/[0.14] bg-[#16181D]/95 px-1.5 py-0.5 text-[11px] font-bold shadow-lg shadow-black/50 whitespace-nowrap animate-avatar-reward-rise"
                >
                  {burst.kind === 'star' ? (
                    <Star size={11} className="text-[#FACC15]" fill="#FACC15" />
                  ) : (
                    <Heart size={11} className="text-[#FF3B5C]" fill="#FF3B5C" />
                  )}
                  <span
                    className={
                      burst.kind === 'star' ? 'text-[#FACC15]' : 'text-[#FF3B5C]'
                    }
                  >
                    +{burst.amount}
                  </span>
                </span>
              ))}
            </span>
            <span
              className="truncate text-sm font-semibold tracking-tight text-[#F4F3EF]"
              style={getUsernameStyle(userProfile.usernameFont, userProfile.usernameColor)}
            >
              {userProfile.username}
            </span>
          </button>

          {/* Desktop 3-zone center nav */}
          <nav
            className="hidden items-center gap-6 text-sm font-medium md:flex"
            aria-label="Primary navigation"
          >
            {([
              { id: 'player', label: 'Player' },
              { id: 'library', label: 'Library' },
              { id: 'social', label: 'Social' },
              { id: 'playlists', label: 'Playlists' },
              { id: 'cloud', label: 'Cloud Sync' },
            ] as const).map((item) => {
              const active = view === item.id;
              const hasJamBadge = item.id === 'social' && incomingJamRequests.length > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'playlists') setSelectedPlaylistId(null);
                    setView(item.id);
                  }}
                  className={`relative py-1 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                    active ? 'text-[#F4F3EF]' : 'text-[#A1A5B0] hover:text-[#F4F3EF]'
                  }`}
                >
                  <span>{item.label}</span>
                  {hasJamBadge && (
                    <span
                      className="h-2 w-2 rounded-full bg-[#A855F7]"
                      aria-label={`${incomingJamRequests.length} pending Jam request`}
                    />
                  )}
                  {active && (
                    <span className="absolute -bottom-[17px] left-0 right-0 h-[2px] bg-[#E8553A]" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleOpenCast}
              aria-label={castSession ? `Casting to ${castListenerCount} listeners` : 'Cast now playing'}
              title={castSession ? `Casting (${castListenerCount} listening)` : 'Cast via QR code'}
              className={`relative flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                castSession
                  ? 'border-[#3CB371]/45 bg-[#3CB371]/15 text-[#3CB371]'
                  : 'border-white/[0.08] bg-[#16181D] text-[#A1A5B0] hover:bg-[#1E2128] hover:text-[#F4F3EF]'
              }`}
            >
              <Cast size={15} />
            </button>
            <button
              type="button"
              onClick={() => setInviteOpen(true)}
              aria-label="Invite friends"
              title="Invite via QR code"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#16181D] text-[#A1A5B0] transition-colors hover:bg-[#1E2128] hover:text-[#F4F3EF]"
            >
              <UserPlus size={15} />
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open settings"
              title="Settings"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#16181D] text-[#A1A5B0] transition-colors hover:bg-[#1E2128] hover:text-[#F4F3EF]"
            >
              <Settings size={15} />
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#E8553A] px-3 text-xs font-medium text-[#F4F3EF] transition-colors hover:bg-[#d6482f] whitespace-nowrap shrink-0 md:h-auto md:px-3.5 md:py-1.5"
            >
              <Plus size={14} />
              <span className="hidden sm:inline">Add Audio</span>
              <span className="sm:hidden">Add</span>
            </button>
          </div>
        </div>
      </header>

      {/* Invited Visitor Install Prompt Banner */}
      {inviteBannerOpen && !pwaInstall.isInstalled && (
        <div className="border-b border-white/[0.08] bg-[#16181D] px-4 py-2.5">
          <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#F4F3EF]">
                Add Looproom to your home screen
              </p>
              <p className="truncate text-[11px] text-[#A1A5B0]">
                {pwaInstall.isIOS
                  ? 'Tap Share in Safari, then Add to Home Screen.'
                  : 'Create your profile, cast music, and collect hearts.'}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {pwaInstall.isInstallable && (
                <button
                  type="button"
                  onClick={() => void pwaInstall.install()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#E8553A] px-3 text-xs font-semibold text-[#F4F3EF] hover:bg-[#d6482f]"
                >
                  <Download size={13} />
                  <span>Install</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setInviteBannerOpen(false)}
                aria-label="Dismiss install banner"
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#A1A5B0] hover:bg-white/[0.06] hover:text-[#F4F3EF]"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className={`flex-1 pb-[128px] ${view !== 'player' ? 'md:pb-24' : 'md:pb-16'}`}>
        {view === 'player' && (
          <PlayerView
            tracks={allTracks}
            track={activeTrack}
            peaks={peaks}
            snapshot={snapshot}
            settings={activeSettings}
            loopLocked={activeLoopLocked}
            playNextMode={playNextMode}
            volume={volume}
            playbackBarColor={userProfile.playbackBarColor}
            isLoadingAudio={isLoadingAudio}
            audioError={audioError}
            onTogglePlay={handleTogglePlay}
            onPrev={handlePrev}
            onFadeOutAndNext={handleFadeOutAndNext}
            onPlayNext={handlePlayNext}
            onSeek={(t) => engineRef.current?.seek(t)}
            onVolumeChange={setVolume}
            onUpdateSettings={handleUpdateSettings}
            onToggleLoopLock={handleToggleLoopLock}
            onPreviewSeam={() => engineRef.current?.previewLoopSeam()}
            onCancelFade={() => engineRef.current?.cancelFade()}
            onSelectTrack={handleSelectTrack}
            onAddAudio={() => fileInputRef.current?.click()}
            onOpenCloud={() => setView('cloud')}
          />
        )}

        {view === 'library' && (
          <LibraryView
            tracks={allTracks}
            activeTrackId={activeTrack?.id || ''}
            isPlaying={snapshot.isPlaying}
            getLoopSettings={getLoopSettings}
            onSelectTrack={handleSelectTrack}
            onUpdateTrackInfo={handleUpdateTrackInfo}
            onDeleteLocalTrack={handleDeleteLocalTrack}
            onUploadFiles={(files) => void handleUploadFiles(files)}
          />
        )}

        {view === 'social' && (
          <SocialView
            users={socialUsers}
            currentUserId={socialCredsRef.current?.userId || ''}
            isLoading={socialLoading}
            pcloudBacking={socialPCloudBacking}
            lastSyncedAt={socialLastSyncedAt}
            pcloudConnected={Boolean(pcloudStatus?.connected)}
            jamStates={jamStates}
            incomingJamRequests={incomingJamRequests}
            respondingJamId={respondingJamId}
            onRefresh={() => void syncMySocialProfile().then(() => refreshSocialUsers())}
            onBindPCloud={() => handleBindSocialPCloud(selectedFolderId)}
            onOpenInvite={() => setInviteOpen(true)}
            onRecoverProfile={handleRecoverProfile}
            onRequestJam={(host) => void handleRequestJam(host)}
            onRespondJamRequest={(req, accept) => void handleRespondJamRequest(req, accept)}
          />
        )}

        {view === 'playlists' && (
          <PlaylistsView
            allTracks={personalTracks}
            playlists={resolvedPlaylists}
            playStats={playStats}
            customPlaylists={customPlaylists}
            activeTrackId={activeTrack?.id || ''}
            initialSelectedPlaylistId={selectedPlaylistId}
            onClearInitialSelected={() => setSelectedPlaylistId(null)}
            onSelectTrack={handleSelectTrack}
            onPlayPlaylist={handlePlayPlaylist}
            onCreatePlaylist={handleCreatePlaylist}
            onDeletePlaylist={handleDeletePlaylist}
            onToggleTrackInPlaylist={handleToggleTrackInPlaylist}
          />
        )}

        {view === 'cloud' && (
          <CloudSyncView
            pcloudStatus={pcloudStatus}
            pcloudFolders={pcloudFolders}
            selectedFolderId={selectedFolderId}
            pcloudTrackCount={pcloudTracks.length}
            lastSyncedAt={lastSyncedAt}
            isSyncing={isSyncing}
            isSavingManifest={isSavingManifest}
            syncError={syncError}
            syncMessage={syncMessage}
            onRefreshStatus={refreshPCloudStatus}
            onSelectFolder={handleSelectFolder}
            onSyncLibrary={handleSyncPCloud}
            onPushManifest={handlePushManifest}
            onDisconnect={handleDisconnectPCloud}
            onExportJson={handleExportJson}
            onImportJson={handleImportJson}
          />
        )}
      </main>

      {/* Desktop Docked Mini-Player on Library / Cloud Views */}
      {view !== 'player' && activeTrack && activeSettings && (
        <div className="hidden md:block fixed bottom-0 left-0 right-0 z-30 border-t border-white/[0.08] bg-[#13151A]/95 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-8">
            <button
              type="button"
              onClick={() => setView('player')}
              className="flex min-w-0 flex-1 items-center gap-3 text-left"
            >
              <Artwork track={activeTrack} size="sm" className="h-10 w-10 shrink-0 rounded-md" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-[#F4F3EF]">
                  {activeTrack.title}
                </p>
                <p className="font-mono-tabular truncate text-xs text-[#A1A5B0]">
                  {formatTime(snapshot.currentTime)} / {formatTime(snapshot.duration || activeTrack.duration)}
                  {activeSettings.loopEnabled && activeSettings.extendPreset !== 'once' ? ' · Loop On' : ''}
                </p>
              </div>
            </button>

            <div className="flex items-center gap-2 shrink-0">
              {playNextMode ? (
                <button
                  type="button"
                  onClick={handlePlayNext}
                  aria-label="Play next track"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#1E2128] px-3 py-1.5 text-xs font-medium text-[#F4F3EF] hover:bg-[#272B34] whitespace-nowrap"
                >
                  <SkipForward size={13} />
                  <span>Play Next</span>
                </button>
              ) : (
                snapshot.isPlaying &&
                !snapshot.isFadingOut && (
                  <button
                    type="button"
                    onClick={handleFadeOutAndNext}
                    aria-label="Fade out and play next song"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5A93C]/35 bg-[#E5A93C]/10 px-3 py-1.5 text-xs font-medium text-[#E5A93C] hover:bg-[#E5A93C]/18 whitespace-nowrap"
                  >
                    <Wind size={13} />
                    <span>Fade Next</span>
                  </button>
                )
              )}
              <button
                type="button"
                onClick={handleTogglePlay}
                aria-label={snapshot.isPlaying ? 'Pause' : 'Play'}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F4F3EF] text-[#0E0F12] transition-transform active:scale-95"
              >
                {snapshot.isPlaying ? (
                  <Pause size={16} fill="currentColor" />
                ) : (
                  <Play size={16} className="translate-x-0.5" fill="currentColor" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings Menu (bottom sheet on mobile, dialog on desktop) */}
      <SettingsModal
        open={settingsOpen}
        hideBuiltIns={hideBuiltIns}
        playNextMode={playNextMode}
        globalFade={globalFade}
        isFadingOut={snapshot.isFadingOut}
        fadeProgress={snapshot.fadeProgress}
        personalTrackCount={personalTracks.length}
        totalLoopsRecorded={totalPersonalLoops}
        onClose={() => setSettingsOpen(false)}
        onToggleHideBuiltIns={handleToggleHideBuiltIns}
        onTogglePlayNextMode={setPlayNextMode}
        onUpdateGlobalFade={handleUpdateGlobalFade}
        onResetLoopStats={handleResetLoopStats}
      />

      {/* Me Profile Modal */}
      <ProfileModal
        open={profileOpen}
        profile={userProfile}
        stars={shopState.stars}
        heartStats={heartStats}
        hasPin={myHasPin}
        onClose={() => setProfileOpen(false)}
        onUpdateProfile={handleUpdateProfile}
        onSetPin={handleSetPin}
      />

      {/* Stars Shop Modal */}
      <ShopModal
        open={shopOpen}
        stars={shopState.stars}
        totalHearts={totalHearts}
        starProgressSeconds={shopState.starProgressSeconds}
        unlockedItems={shopState.unlockedItems}
        profile={userProfile}
        onClose={() => setShopOpen(false)}
        onPurchaseItem={handlePurchaseShopItem}
        onEquipFont={handleEquipFont}
        onEquipUsernameColor={handleEquipUsernameColor}
        onEquipPlaybackBarColor={handleEquipPlaybackBarColor}
        onEquipBorder={handleEquipBorder}
        onEquipBorderColor={handleEquipBorderColor}
      />

      {/* Cast QR Code Modal */}
      <CastModal
        open={castModalOpen}
        session={castSession}
        track={activeTrack}
        listenerCount={castListenerCount}
        isStarting={castStarting}
        error={castError}
        audioNotice={castAudioNotice}
        onClose={() => setCastModalOpen(false)}
        onStopCast={() => void handleStopCast()}
        onRetryStart={() => void handleStartCast()}
      />

      {/* Invite Friends QR Modal */}
      <InviteModal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
      />

      {/* Hovering Bottom-Right Controls above bottom bar: Mini Play button above Shop button */}
      <div
        className={`fixed right-4 z-40 flex flex-col items-end gap-2.5 bottom-[calc(72px+env(safe-area-inset-bottom))] ${
          view !== 'player' && activeTrack && activeSettings ? 'md:bottom-20' : 'md:bottom-5'
        }`}
      >
        {view !== 'player' && activeTrack && (
          <button
            type="button"
            onClick={handleTogglePlay}
            aria-label={snapshot.isPlaying ? 'Pause current track' : 'Play current track'}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.16] bg-[#1E2128]/95 text-[#F4F3EF] shadow-xl shadow-black/50 backdrop-blur-md transition-transform hover:border-white/[0.26] hover:bg-[#262A34] active:scale-95"
          >
            {snapshot.isPlaying ? (
              <Pause size={16} fill="currentColor" />
            ) : (
              <Play size={16} className="translate-x-0.5" fill="currentColor" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => setShopOpen(true)}
          aria-label="Open Shop"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/[0.14] bg-[#16181D]/95 px-3.5 py-2 text-xs font-semibold text-[#F4F3EF] shadow-xl shadow-black/50 backdrop-blur-md transition-transform hover:border-white/[0.24] hover:bg-[#1E2128] active:scale-[0.97]"
        >
          <ShoppingBag size={15} className="text-[#E8553A]" />
          <span>Shop</span>
        </button>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar — Social centered in 5-col grid */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-40 grid h-[60px] grid-cols-5 border-t border-white/[0.08] bg-[#111318]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] md:hidden"
        aria-label="Mobile navigation"
      >
        {([
          { id: 'player', label: 'Player', icon: Disc3 },
          { id: 'library', label: 'Library', icon: ListMusic },
          { id: 'social', label: 'Social', icon: Users },
          { id: 'playlists', label: 'Playlists', icon: Layers },
          { id: 'cloud', label: 'Cloud', icon: Cloud },
        ] as const).map((item) => {
          const active = view === item.id;
          const Icon = item.icon;
          const hasJamBadge = item.id === 'social' && incomingJamRequests.length > 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === 'playlists') setSelectedPlaylistId(null);
                setView(item.id);
              }}
              className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 transition-colors ${
                active ? 'text-[#E8553A]' : 'text-[#8C919E]'
              }`}
            >
              <span className="relative">
                <Icon size={20} strokeWidth={active ? 2.2 : 1.8} />
                {hasJamBadge && (
                  <span className="absolute -right-1.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#111318] bg-[#A855F7]" />
                )}
              </span>
              <span className="text-[11px] font-medium leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
