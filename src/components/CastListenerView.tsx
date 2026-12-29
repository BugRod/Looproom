import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Disc3, Heart, Users, Volume2, VolumeX } from 'lucide-react';
import type { CastState } from '../types';
import { formatTime } from '../lib/format';

interface CastListenerViewProps {
  roomId: string;
  onLeave?: () => void;
  initialAutoEnableAudio?: boolean;
}

type ConnectionStatus = 'loading' | 'live' | 'reconnecting' | 'ended' | 'not-found';

type PitchAudioElement = HTMLAudioElement & {
  preservesPitch?: boolean;
  mozPreservesPitch?: boolean;
  webkitPreservesPitch?: boolean;
};

function isStateLooping(state: CastState): boolean {
  return state.loopEnabled && state.extendPreset !== 'once' && state.loopEnd > state.loopStart;
}

function wrapIntoLoop(pos: number, state: CastState): number {
  if (!isStateLooping(state) || pos < state.loopEnd) return pos;
  const loopLen = Math.max(0.25, state.loopEnd - state.loopStart);
  return state.loopStart + ((pos - state.loopStart) % loopLen);
}

function computeLivePosition(state: CastState, serverOffsetMs: number, atClientMs = Date.now()): number {
  const duration = Math.max(0, state.duration);
  if (!state.isPlaying) {
    return Math.min(Math.max(0, state.currentTime), duration || state.currentTime);
  }
  const serverNow = atClientMs + serverOffsetMs;
  const elapsedSec = Math.max(0, (serverNow - state.updatedAt) / 1000);
  const raw = state.currentTime + elapsedSec;
  if (isStateLooping(state) && raw >= state.loopEnd) {
    return wrapIntoLoop(raw, state);
  }
  return duration > 0 ? Math.min(raw, duration) : raw;
}

function computeSignedDrift(targetPos: number, actualPos: number, state: CastState): number {
  const raw = targetPos - actualPos;
  if (!isStateLooping(state)) return raw;
  const loopLen = Math.max(0.25, state.loopEnd - state.loopStart);
  // Treat distance across the loop seam as the shortest wrap-around delta
  if (raw > loopLen * 0.5) return raw - loopLen;
  if (raw < -loopLen * 0.5) return raw + loopLen;
  return raw;
}

function enablePreservesPitch(audio: PitchAudioElement): void {
  try {
    if ('preservesPitch' in audio) audio.preservesPitch = true;
    if ('mozPreservesPitch' in audio) audio.mozPreservesPitch = true;
    if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = true;
  } catch {
    // Ignore unsupported browser flags
  }
}

function safeSeek(audio: HTMLAudioElement, targetPos: number): void {
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
  const clamped = Math.max(0, Math.min(targetPos, Math.max(0, audio.duration - 0.15)));
  try {
    audio.currentTime = clamped;
  } catch {
    // Ignore seek before buffered/ready
  }
}

function getOrCreateListenerId(roomId: string): string {
  const storageKey = `looproom_cast_listener_${roomId}`;
  try {
    const existing = sessionStorage.getItem(storageKey);
    if (existing && /^[A-Za-z0-9_-]{8,48}$/.test(existing)) {
      return existing;
    }
  } catch {
    // Ignore storage errors
  }
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    sessionStorage.setItem(storageKey, id);
  } catch {
    // Ignore
  }
  return id;
}

export function CastListenerView({
  roomId,
  onLeave,
  initialAutoEnableAudio = false,
}: CastListenerViewProps) {
  const [status, setStatus] = useState<ConnectionStatus>('loading');
  const [castState, setCastState] = useState<CastState | null>(null);
  const [displaySeconds, setDisplaySeconds] = useState(0);
  const [artworkFailed, setArtworkFailed] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(initialAutoEnableAudio);
  const [audioError, setAudioError] = useState<string | null>(null);
  const manualAudioTapRef = useRef(false);
  const [heartBurst, setHeartBurst] = useState<{ id: number; mode: 'add' | 'remove' } | null>(null);

  const serverOffsetRef = useRef(0);
  const hasOffsetRef = useRef(false);
  const pingSentAtRef = useRef<number | null>(null);
  const castStateRef = useRef<CastState | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const audioRef = useRef<PitchAudioElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const listenerIdRef = useRef<string>('');
  if (!listenerIdRef.current) {
    listenerIdRef.current = getOrCreateListenerId(roomId);
  }
  const heartedByTrackRef = useRef<Map<string, boolean>>(new Map());
  const lastTapAtRef = useRef(0);
  const lastHeartToggleAtRef = useRef(0);
  const heartBurstTimerRef = useRef<number | null>(null);
  const heartBurstSeqRef = useRef(0);

  const loadedAudioVersionRef = useRef<number>(-1);
  const wasPlayingRef = useRef(false);
  const lastHardSeekAtRef = useRef(0);
  const pendingInitialSeekRef = useRef(false);
  const lastDisplaySecRef = useRef(-1);
  const fadeSampleRef = useRef<{ progress: number; atMs: number; active: boolean }>({
    progress: 0,
    atMs: 0,
    active: false,
  });

  useEffect(() => {
    return () => {
      if (heartBurstTimerRef.current !== null) {
        window.clearTimeout(heartBurstTimerRef.current);
      }
    };
  }, []);

  // Reset artwork error whenever song changes
  useEffect(() => {
    setArtworkFailed(false);
  }, [castState?.artworkUrl, castState?.trackKey]);

  // Initial state fetch + live WebSocket subscription with RTT-smoothed clock offset
  useEffect(() => {
    let closedByEffect = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const updateOffset = (serverNow: number, rttMs?: number) => {
      if (!Number.isFinite(serverNow)) return;
      const estimatedServerNow = serverNow + (rttMs ? rttMs * 0.5 : 0);
      const sample = estimatedServerNow - Date.now();
      if (!hasOffsetRef.current) {
        serverOffsetRef.current = sample;
        hasOffsetRef.current = true;
      } else {
        // Gentle EWMA smoothing so individual packet spikes never jerk the clock
        serverOffsetRef.current = serverOffsetRef.current * 0.8 + sample * 0.2;
      }
    };

    const applyState = (next: CastState) => {
      const prev = castStateRef.current;
      updateOffset(next.serverNow);

      // Smooth fade tracking so listener volume doesn't step coarsely
      if (next.isFadingOut) {
        fadeSampleRef.current = {
          progress: next.fadeProgress,
          atMs: Date.now(),
          active: true,
        };
      } else {
        fadeSampleRef.current = { progress: 0, atMs: Date.now(), active: false };
      }

      castStateRef.current = next;
      setCastState(next);
      setStatus('live');

      // Detect discrete host changes that genuinely warrant a one-time seek on the audio element
      const audio = audioRef.current;
      if (!audio || !prev || !next.hasAudio) return;

      const sameVersion = loadedAudioVersionRef.current === next.audioVersion;
      if (!sameVersion || !prev.isPlaying || !next.isPlaying || audio.paused || audio.seeking) return;

      // Predict where the previous state placed playback at the moment this update was created
      const elapsedBetweenUpdates = Math.max(0, (next.updatedAt - prev.updatedAt) / 1000);
      let predicted = prev.isPlaying ? prev.currentTime + elapsedBetweenUpdates : prev.currentTime;
      if (isStateLooping(prev) && prev.isPlaying && predicted >= prev.loopEnd) {
        predicted = wrapIntoLoop(predicted, prev);
      }

      const hostJump = Math.abs(computeSignedDrift(next.currentTime, predicted, next));
      // Only snap immediately for genuine user seeks / abrupt discontinuities (> 2s)
      if (hostJump > 2.0 && audio.readyState >= 2) {
        const targetPos = computeLivePosition(next, serverOffsetRef.current);
        audio.playbackRate = 1.0;
        safeSeek(audio, targetPos);
        lastHardSeekAtRef.current = Date.now();
      }
    };

    const fetchInitial = async () => {
      try {
        const resp = await fetch(`/api/cast/rooms/${encodeURIComponent(roomId)}`, {
          cache: 'no-store',
        });
        if (closedByEffect) return;
        if (resp.status === 404 || resp.status === 400) {
          setStatus('not-found');
          return;
        }
        if (resp.ok) {
          const data = (await resp.json()) as { state?: CastState };
          if (data.state) applyState(data.state);
        }
      } catch {
        // WebSocket connect will retry
      }
    };

    const sendPing = () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        pingSentAtRef.current = Date.now();
        ws.send(JSON.stringify({ type: 'cast:ping' }));
      }
    };

    const connectWs = () => {
      if (closedByEffect) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws/cast?room=${encodeURIComponent(roomId)}&role=listener&listenerId=${encodeURIComponent(listenerIdRef.current)}`;
      ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        sendPing();
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            state?: CastState;
            serverNow?: number;
            trackKey?: string;
            hearted?: boolean;
          };
          if (msg.type === 'cast:state' && msg.state) {
            applyState(msg.state);
          } else if (msg.type === 'cast:heart-ack' && msg.trackKey && typeof msg.hearted === 'boolean') {
            heartedByTrackRef.current.set(msg.trackKey, msg.hearted);
          } else if (msg.type === 'cast:ended') {
            setStatus('ended');
            audioRef.current?.pause();
            ws?.close();
          } else if (msg.type === 'cast:pong' && typeof msg.serverNow === 'number') {
            const sentAt = pingSentAtRef.current;
            pingSentAtRef.current = null;
            const rtt = sentAt ? Math.max(0, Date.now() - sentAt) : undefined;
            if (!rtt || rtt < 1500) {
              updateOffset(msg.serverNow, rtt);
            }
          }
        } catch {
          // Ignore malformed payloads
        }
      };

      ws.onclose = () => {
        if (wsRef.current === ws) wsRef.current = null;
        if (closedByEffect) return;
        setStatus((prev) => {
          if (prev === 'ended' || prev === 'not-found') return prev;
          reconnectTimer = window.setTimeout(connectWs, 2500);
          return 'reconnecting';
        });
      };
    };

    void fetchInitial().then(() => {
      if (!closedByEffect) connectWs();
    });

    const pingInterval = window.setInterval(sendPing, 20000);

    return () => {
      closedByEffect = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      window.clearInterval(pingInterval);
      wsRef.current = null;
      ws?.close();
    };
  }, [roomId]);

  // Smooth 60fps progress bar via direct DOM ref + gentle pitch-preserving audio sync
  useEffect(() => {
    let rafId: number | null = null;
    let lastSyncCheckMs = 0;

    const tick = (rafNow: number) => {
      const s = castStateRef.current;
      if (s) {
        const audio = audioRef.current;
        const useAudioClock = Boolean(
          audio &&
            audioEnabled &&
            s.hasAudio &&
            loadedAudioVersionRef.current === s.audioVersion &&
            !audio.paused &&
            !audio.seeking &&
            audio.readyState >= 2,
        );

        const pos = useAudioClock && audio
          ? audio.currentTime
          : computeLivePosition(s, serverOffsetRef.current);

        // Update progress bar directly in the DOM for stutter-free 60fps motion without React churn
        const safeDuration = Math.max(0.5, s.duration || 1);
        const pct = Math.max(0, Math.min(100, (pos / safeDuration) * 100));
        if (progressBarRef.current) {
          progressBarRef.current.style.width = `${pct}%`;
        }

        // Only re-render time label when the displayed whole second changes
        const wholeSec = Math.floor(Math.max(0, pos));
        if (wholeSec !== lastDisplaySecRef.current) {
          lastDisplaySecRef.current = wholeSec;
          setDisplaySeconds(wholeSec);
        }

        // Handle local seamless looping on the listener's <audio> right at loopEnd
        if (useAudioClock && audio && isStateLooping(s)) {
          if (audio.currentTime >= s.loopEnd - 0.04) {
            safeSeek(audio, s.loopStart);
            lastHardSeekAtRef.current = Date.now();
          }
        }

        // Apply gentle fade volume when host is fading out
        if (audio && audioEnabled && s.hasAudio) {
          const targetVol = fadeSampleRef.current.active
            ? Math.max(0.05, 1 - fadeSampleRef.current.progress)
            : 1;
          if (Math.abs(audio.volume - targetVol) > 0.02) {
            try {
              audio.volume = targetVol;
            } catch {
              // Ignore read-only volume on iOS Safari
            }
          }
        }

        // Throttle drift correction checks to twice per second and only when fully buffered
        if (useAudioClock && audio && audio.readyState >= 3 && rafNow - lastSyncCheckMs > 500) {
          lastSyncCheckMs = rafNow;
          const targetPos = computeLivePosition(s, serverOffsetRef.current);
          const drift = computeSignedDrift(targetPos, audio.currentTime, s);
          const absDrift = Math.abs(drift);
          const nowMs = Date.now();

          if (absDrift > 3.5 && nowMs - lastHardSeekAtRef.current > 3000) {
            // Major drift (e.g. phone slept or heavy network pause): snap once with cooldown
            audio.playbackRate = 1.0;
            safeSeek(audio, targetPos);
            lastHardSeekAtRef.current = nowMs;
          } else if (absDrift > 0.45 && absDrift <= 3.5) {
            // Subtle drift: imperceptibly glide back into sync using pitch-preserving rate nudge
            const rate = drift > 0 ? 1.02 : 0.98;
            if (audio.playbackRate !== rate) {
              enablePreservesPitch(audio);
              audio.playbackRate = rate;
            }
          } else if (audio.playbackRate !== 1.0) {
            audio.playbackRate = 1.0;
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [audioEnabled]);

  // Manage audio source loading and play/pause transitions ONLY — never re-seek on heartbeats!
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !castState) return;

    if (!audioEnabled || !castState.hasAudio || status === 'ended') {
      if (!audio.paused) audio.pause();
      audio.playbackRate = 1.0;
      wasPlayingRef.current = false;
      return;
    }

    const expectedSrc = `/api/cast/rooms/${encodeURIComponent(roomId)}/audio?v=${castState.audioVersion}`;
    const versionChanged = loadedAudioVersionRef.current !== castState.audioVersion;

    if (versionChanged) {
      loadedAudioVersionRef.current = castState.audioVersion;
      pendingInitialSeekRef.current = true;
      audio.playbackRate = 1.0;
      enablePreservesPitch(audio);
      if (audio.getAttribute('src') !== expectedSrc) {
        audio.src = expectedSrc;
        audio.load();
      }
    }

    const wasPlaying = wasPlayingRef.current;
    wasPlayingRef.current = castState.isPlaying;

    if (!castState.isPlaying) {
      if (!audio.paused) audio.pause();
      audio.playbackRate = 1.0;
      return;
    }

    const startAligned = () => {
      const latest = castStateRef.current;
      if (!latest || !latest.isPlaying) return;
      if (pendingInitialSeekRef.current) {
        pendingInitialSeekRef.current = false;
        const targetPos = computeLivePosition(latest, serverOffsetRef.current);
        safeSeek(audio, targetPos);
        lastHardSeekAtRef.current = Date.now();
      }
      if (audio.paused) {
        enablePreservesPitch(audio);
        audio.play().catch(() => {
          if (manualAudioTapRef.current) {
            setAudioError('Tap Listen Live again to start audio in your browser.');
          }
          setAudioEnabled(false);
        });
      }
    };

    // Only initiate play/seek when transitioning to playing, loading a new version, or actually paused
    if (versionChanged || !wasPlaying || audio.paused) {
      if (!wasPlaying && !versionChanged && audio.readyState >= 1) {
        // Resuming from pause: snap once if drifted noticeably
        const targetPos = computeLivePosition(castState, serverOffsetRef.current);
        if (Math.abs(computeSignedDrift(targetPos, audio.currentTime, castState)) > 0.35) {
          pendingInitialSeekRef.current = true;
        }
      }
      if (audio.readyState >= 1) {
        startAligned();
      } else {
        audio.addEventListener('loadedmetadata', startAligned, { once: true });
        return () => {
          audio.removeEventListener('loadedmetadata', startAligned);
        };
      }
    }
  }, [
    audioEnabled,
    castState?.audioVersion,
    castState?.hasAudio,
    castState?.isPlaying,
    roomId,
    status,
  ]);

  const handleToggleAudio = () => {
    manualAudioTapRef.current = true;
    setAudioError(null);
    const next = !audioEnabled;
    setAudioEnabled(next);
    const audio = audioRef.current;
    if (!next) {
      audio?.pause();
      if (audio) audio.playbackRate = 1.0;
      wasPlayingRef.current = false;
      return;
    }
    const s = castStateRef.current;
    if (!audio || !s || !s.hasAudio) return;
    enablePreservesPitch(audio);
    pendingInitialSeekRef.current = true;

    const expectedSrc = `/api/cast/rooms/${encodeURIComponent(roomId)}/audio?v=${s.audioVersion}`;
    if (loadedAudioVersionRef.current !== s.audioVersion || audio.getAttribute('src') !== expectedSrc) {
      loadedAudioVersionRef.current = s.audioVersion;
      audio.src = expectedSrc;
      audio.load();
    }

    if (s.isPlaying) {
      const targetPos = computeLivePosition(s, serverOffsetRef.current);
      if (audio.readyState >= 1) {
        pendingInitialSeekRef.current = false;
        safeSeek(audio, targetPos);
        lastHardSeekAtRef.current = Date.now();
      }
      void audio.play().catch(() => {
        setAudioError('Browser blocked playback. Please tap again.');
        setAudioEnabled(false);
      });
    }
  };

  const triggerHeartToggle = () => {
    const now = Date.now();
    // Guard against firing twice when a device emits both double-tap and dblclick
    if (now - lastHeartToggleAtRef.current < 320) return;
    lastHeartToggleAtRef.current = now;

    const current = castStateRef.current;
    if (!current || !current.trackKey) return;

    const wasHearted = Boolean(heartedByTrackRef.current.get(current.trackKey));
    const nextHearted = !wasHearted;
    heartedByTrackRef.current.set(current.trackKey, nextHearted);

    heartBurstSeqRef.current += 1;
    setHeartBurst({ id: heartBurstSeqRef.current, mode: nextHearted ? 'add' : 'remove' });
    if (heartBurstTimerRef.current !== null) {
      window.clearTimeout(heartBurstTimerRef.current);
    }
    heartBurstTimerRef.current = window.setTimeout(() => {
      setHeartBurst(null);
      heartBurstTimerRef.current = null;
    }, nextHearted ? 860 : 560);

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'cast:heart',
          trackKey: current.trackKey,
          hearted: nextHearted,
        }),
      );
    }
  };

  const handleArtworkTouchEnd = () => {
    const now = Date.now();
    if (now - lastTapAtRef.current <= 320) {
      lastTapAtRef.current = 0;
      triggerHeartToggle();
    } else {
      lastTapAtRef.current = now;
    }
  };

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#0E0F12] px-6 text-center text-[#F4F3EF]">
        <Disc3 size={28} className="animate-spin text-[#E8553A]" />
        <p className="mt-3 text-sm text-[#A1A5B0]">Connecting to Now Playing...</p>
      </div>
    );
  }

  if (status === 'not-found' || status === 'ended' || !castState) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#0E0F12] px-6 text-center text-[#F4F3EF]">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/[0.08] bg-[#16181D]">
          <Disc3 size={28} className="text-[#6F7480]" />
        </div>
        <h1 className="mt-5 text-xl font-semibold tracking-tight">
          {status === 'ended' ? 'Session ended' : 'Session unavailable'}
        </h1>
        <p className="mt-2 max-w-xs text-sm leading-relaxed text-[#A1A5B0]">
          {status === 'ended'
            ? 'The host has stopped casting this listening session.'
            : 'This cast link has expired or could not be found. Ask the host for a fresh QR code.'}
        </p>
        {onLeave ? (
          <button
            type="button"
            onClick={onLeave}
            className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-xl border border-white/[0.1] bg-[#16181D] px-5 text-sm font-medium text-[#F4F3EF] transition-colors hover:bg-[#1E2128]"
          >
            Back to Looproom
          </button>
        ) : (
          <a
            href="/"
            className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-xl border border-white/[0.1] bg-[#16181D] px-5 text-sm font-medium text-[#F4F3EF] transition-colors hover:bg-[#1E2128]"
          >
            Open Looproom
          </a>
        )}
      </div>
    );
  }

  const safeDuration = Math.max(0.5, castState.duration || 1);
  const initialPct = Math.max(0, Math.min(100, (displaySeconds / safeDuration) * 100));
  const isLoopActive = isStateLooping(castState);
  const loopLeftPct = Math.max(0, Math.min(100, (castState.loopStart / safeDuration) * 100));
  const loopWidthPct = Math.max(
    0,
    Math.min(100 - loopLeftPct, ((castState.loopEnd - castState.loopStart) / safeDuration) * 100),
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#0E0F12] text-[#F4F3EF]">
      <audio ref={audioRef} playsInline preload="auto" />

      <header className="flex h-14 items-center justify-between border-b border-white/[0.08] px-5">
        <div className="flex items-center gap-3">
          {onLeave && (
            <button
              type="button"
              onClick={onLeave}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#16181D] px-3 text-xs font-medium text-[#F4F3EF] transition-colors hover:bg-[#1E2128]"
            >
              <ArrowLeft size={14} />
              <span>Leave Jam</span>
            </button>
          )}
          <span className="text-base font-semibold tracking-tight text-[#F4F3EF]">
            Looproom
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs text-[#A1A5B0]">
          <span className="inline-flex items-center gap-1.5">
            <Users size={13} className="text-[#3CB371]" />
            <span className="font-mono-tabular">{castState.listenerCount}</span>
          </span>
          <span className={status === 'reconnecting' ? 'text-[#E5A93C]' : 'text-[#3CB371]'}>
            {status === 'reconnecting' ? 'Reconnecting' : 'Live'}
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-6 py-10">
        {/* Album Art (double-tap to toggle heart; intentionally no upfront visual indicator) */}
        <div
          onTouchEnd={handleArtworkTouchEnd}
          onDoubleClick={triggerHeartToggle}
          className="relative h-64 w-64 touch-manipulation select-none overflow-hidden rounded-2xl border border-white/[0.08] bg-[#16181D] shadow-2xl shadow-black/50 sm:h-72 sm:w-72"
        >
          {castState.artworkUrl && !artworkFailed ? (
            <img
              src={castState.artworkUrl}
              alt={`${castState.title} album art`}
              referrerPolicy="no-referrer"
              draggable={false}
              onError={() => setArtworkFailed(true)}
              className="pointer-events-none h-full w-full object-cover"
            />
          ) : (
            <div
              className="pointer-events-none flex h-full w-full items-center justify-center"
              style={{
                background: `linear-gradient(135deg, ${castState.accentColor}38, #16181D 72%)`,
              }}
            >
              <Disc3 size={56} className="text-[#F4F3EF]/75" />
            </div>
          )}

          {heartBurst && (
            <div
              key={heartBurst.id}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
            >
              {heartBurst.mode === 'add' ? (
                <Heart
                  size={104}
                  strokeWidth={0}
                  fill="#FF3B5C"
                  className="animate-cast-heart-pop drop-shadow-[0_10px_28px_rgba(0,0,0,0.55)]"
                />
              ) : (
                <Heart
                  size={84}
                  strokeWidth={2.2}
                  className="animate-cast-heart-remove text-[#F4F3EF]/85 drop-shadow-[0_6px_18px_rgba(0,0,0,0.55)]"
                />
              )}
            </div>
          )}
        </div>

        {/* Song Name & Artist */}
        <div className="mt-7 w-full text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-[#F4F3EF] [text-wrap:balance]">
            {castState.title}
          </h1>
          <p className="mt-1.5 truncate text-sm text-[#A1A5B0]">
            {castState.artist}
            {castState.album ? ` · ${castState.album}` : ''}
          </p>
        </div>

        {/* Live Playback Bar */}
        <div className="mt-7 w-full space-y-2">
          <div className="relative h-2 w-full overflow-hidden rounded-full bg-white/[0.1]">
            {isLoopActive && (
              <div
                className="absolute top-0 bottom-0 bg-[#3CB371]/35"
                style={{ left: `${loopLeftPct}%`, width: `${loopWidthPct}%` }}
              />
            )}
            <div
              ref={progressBarRef}
              className={`absolute left-0 top-0 bottom-0 ${
                castState.isFadingOut ? 'bg-[#E5A93C]' : 'bg-[#F4F3EF]'
              }`}
              style={{ width: `${initialPct}%` }}
            />
          </div>

          <div className="font-mono-tabular flex items-center justify-between text-xs text-[#A1A5B0]">
            <span>{formatTime(displaySeconds)}</span>
            <span className="text-[11px] text-[#6F7480]">
              {castState.isFadingOut
                ? 'Fading out'
                : castState.isPlaying
                  ? isLoopActive
                    ? 'Looping'
                    : 'Playing'
                  : 'Paused'}
            </span>
            <span>{formatTime(castState.duration)}</span>
          </div>
        </div>

        {/* Audio Join Button */}
        <div className="mt-8 flex w-full flex-col items-center gap-2.5">
          {castState.hasAudio ? (
            <button
              type="button"
              onClick={handleToggleAudio}
              className={`inline-flex min-h-[48px] w-full max-w-xs items-center justify-center gap-2.5 rounded-full px-6 text-sm font-semibold transition-colors active:scale-[0.98] ${
                audioEnabled
                  ? 'border border-white/[0.14] bg-[#1E2128] text-[#F4F3EF]'
                  : 'bg-[#F4F3EF] text-[#0E0F12]'
              }`}
            >
              {audioEnabled ? <Volume2 size={18} className="text-[#3CB371]" /> : <VolumeX size={18} />}
              <span>{audioEnabled ? 'Audio On · Mute' : 'Listen Live'}</span>
            </button>
          ) : (
            <p className="text-xs text-[#6F7480]">
              Showing live progress · audio stream loading...
            </p>
          )}
          {audioError && (
            <p className="text-center text-xs text-[#E5A93C]">{audioError}</p>
          )}
        </div>
      </main>
    </div>
  );
}
