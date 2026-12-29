import { useEffect, useRef, useState } from 'react';
import {
  AudioWaveform,
  Check,
  Cloud,
  Infinity as InfinityIcon,
  Pause,
  Play,
  Plus,
  Repeat,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import type { ExtendPreset, LoopSettings, ShopColorId, Track } from '../types';
import type { PlaybackSnapshot } from '../lib/audioEngine';
import { getShopColorHex } from '../lib/cosmetics';
import {
  EXTEND_PRESET_OPTIONS,
  formatTime,
  getExtendTargetSeconds,
} from '../lib/format';
import { Artwork } from './Artwork';
import { LoopStudioModal } from './LoopStudioModal';

interface PlayerViewProps {
  tracks: Track[];
  track: Track | null;
  peaks: Float32Array | null;
  snapshot: PlaybackSnapshot;
  settings: LoopSettings | null;
  loopLocked: boolean;
  playNextMode: boolean;
  volume: number;
  playbackBarColor?: ShopColorId;
  isLoadingAudio: boolean;
  audioError: string | null;
  onTogglePlay: () => void;
  onPrev: () => void;
  onFadeOutAndNext: () => void;
  onPlayNext: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (vol: number) => void;
  onUpdateSettings: (partial: Partial<LoopSettings>) => void;
  onToggleLoopLock: () => void;
  onPreviewSeam: () => void;
  onCancelFade: () => void;
  onSelectTrack: (track: Track, autoPlay: boolean) => void;
  onAddAudio: () => void;
  onOpenCloud: () => void;
}

export function PlayerView({
  tracks,
  track,
  peaks,
  snapshot,
  settings,
  loopLocked,
  playNextMode,
  volume,
  playbackBarColor,
  isLoadingAudio,
  audioError,
  onTogglePlay,
  onPrev,
  onFadeOutAndNext,
  onPlayNext,
  onSeek,
  onVolumeChange,
  onUpdateSettings,
  onToggleLoopLock,
  onPreviewSeam,
  onCancelFade,
  onSelectTrack,
  onAddAudio,
  onOpenCloud,
}: PlayerViewProps) {
  const [loopStudioOpen, setLoopStudioOpen] = useState(false);
  const [extendMenuOpen, setExtendMenuOpen] = useState(false);
  const mobileExtendRef = useRef<HTMLDivElement | null>(null);
  const desktopExtendRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!extendMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        mobileExtendRef.current?.contains(target) ||
        desktopExtendRef.current?.contains(target)
      ) {
        return;
      }
      setExtendMenuOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExtendMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [extendMenuOpen]);

  if (!track || !settings) {
    return (
      <div className="mx-auto flex w-full max-w-[640px] flex-col items-center justify-center px-5 py-16 text-center md:py-28">
        <h1 className="text-2xl font-semibold tracking-tight text-[#F4F3EF]">
          Your library is empty
        </h1>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-[#A1A5B0]">
          Built-in songs are currently hidden. Add local audio files or connect pCloud to start looping your own music library.
        </p>
        <div className="mt-6 flex flex-col gap-2.5 w-full sm:w-auto sm:flex-row">
          <button
            type="button"
            onClick={onAddAudio}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#E8553A] px-5 text-sm font-medium text-[#F4F3EF] transition-colors hover:bg-[#d6482f]"
          >
            <Plus size={16} />
            <span>Add Audio Files</span>
          </button>
          <button
            type="button"
            onClick={onOpenCloud}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-[#16181D] px-5 text-sm font-medium text-[#F4F3EF] transition-colors hover:bg-[#1E2128]"
          >
            <Cloud size={16} />
            <span>Connect pCloud</span>
          </button>
        </div>
      </div>
    );
  }

  const safeDuration = Math.max(0.5, snapshot.duration || track.duration || 30);
  const isLoopActive = settings.loopEnabled && settings.extendPreset !== 'once';
  const currentExtendOption =
    EXTEND_PRESET_OPTIONS.find((opt) => opt.value === settings.extendPreset) ??
    EXTEND_PRESET_OPTIONS[0];
  const extendTotal = isLoopActive
    ? getExtendTargetSeconds(settings.extendPreset, settings.loopStart, settings.loopEnd)
    : null;

  const handleSelectExtendPreset = (preset: ExtendPreset) => {
    if (preset === 'once') {
      onUpdateSettings({ extendPreset: 'once' });
    } else {
      onUpdateSettings({ extendPreset: preset, loopEnabled: true });
    }
    setExtendMenuOpen(false);
  };

  const renderExtendIcon = (iconSize: number) => {
    if (settings.extendPreset === 'once') {
      return <Repeat size={iconSize} />;
    }
    if (settings.extendPreset === 'endless') {
      return <InfinityIcon size={iconSize + 1} />;
    }
    return (
      <span className="font-mono-tabular text-[11px] font-semibold leading-none tracking-tight">
        {currentExtendOption.shortLabel}
      </span>
    );
  };

  const renderExtendMenu = (alignClass: string) => (
    <div
      role="menu"
      aria-label="Extend playback options"
      className={`absolute top-full z-50 mt-2 w-56 rounded-xl border border-white/[0.12] bg-[#16181D] p-1.5 shadow-2xl shadow-black/60 ${alignClass}`}
    >
      <div className="flex items-center justify-between px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-[#6F7480]">
        <span>Extend Playback</span>
        {extendTotal !== null && (
          <span className="font-mono-tabular text-[#A1A5B0]">
            {formatTime(extendTotal)}
          </span>
        )}
      </div>
      <div className="space-y-0.5">
        {EXTEND_PRESET_OPTIONS.map((opt) => {
          const active = settings.extendPreset === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="menuitemradio"
              aria-checked={active}
              onClick={() => handleSelectExtendPreset(opt.value)}
              className={`flex min-h-[42px] w-full items-center justify-between rounded-lg px-2.5 text-left text-xs font-medium transition-colors md:min-h-[36px] ${
                active
                  ? 'bg-[#E8553A]/15 text-[#F4F3EF]'
                  : 'text-[#C8CBD3] hover:bg-white/[0.06] hover:text-[#F4F3EF]'
              }`}
            >
              <span>{opt.label}</span>
              {active ? (
                <Check size={14} className="shrink-0 text-[#E8553A]" />
              ) : (
                <span className="font-mono-tabular text-[11px] text-[#6F7480]">
                  {opt.shortLabel}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  const sourceLabel =
    track.source === 'demo'
      ? 'Built-In'
      : track.source === 'pcloud'
        ? 'pCloud'
        : 'Local';

  const displayArtist =
    track.artist &&
    track.artist !== 'Personal Library' &&
    track.artist !== 'Local Audio'
      ? track.artist
      : '';
  const displayAlbum =
    track.album &&
    track.album !== 'Local Audio' &&
    track.album !== 'Personal Library'
      ? track.album
      : '';

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 py-4 md:px-8 md:py-10 space-y-5 md:space-y-8">
      {/* Now Playing Hero — Compact horizontal header on phones so waveform stays above the fold */}
      <section className="flex flex-col gap-4 md:flex-row md:items-stretch md:gap-10">
        {/* Track Identity (Row on phone, artwork column on desktop) */}
        <div className="flex items-center gap-4 md:contents">
          <div className="shrink-0">
            <Artwork
              track={track}
              size="lg"
              className="h-20 w-20 rounded-xl border border-white/[0.08] sm:h-24 sm:w-24 md:h-64 md:w-64 md:rounded-2xl"
            />
          </div>

          <div className="min-w-0 flex-1 md:hidden">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-medium text-[#A1A5B0]">
              <span>{sourceLabel}</span>
              {track.bpm && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">{track.bpm} BPM</span>
                </>
              )}
              {isLoopActive ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#3CB371]">
                    Loop{snapshot.loopCount > 0 ? ` ×${snapshot.loopCount}` : ' On'}
                  </span>
                </>
              ) : (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Play Once</span>
                </>
              )}
            </div>
            <h1 className="mt-1 truncate text-xl font-semibold tracking-tight text-[#F4F3EF]">
              {track.title}
            </h1>
            {(displayArtist || displayAlbum) && (
              <p className="truncate text-sm text-[#A1A5B0]">
                {displayArtist}
                {displayArtist && displayAlbum ? ' · ' : ''}
                {displayAlbum}
              </p>
            )}
          </div>
        </div>

        {/* Desktop Right Column + Mobile Transport */}
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-4 md:gap-6">
          <div className="hidden md:block">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-[#A1A5B0]">
              <span>{sourceLabel}</span>
              {track.bpm && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">{track.bpm} BPM</span>
                </>
              )}
              {isLoopActive ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#3CB371]">
                    Loop Active{snapshot.loopCount > 0 ? ` (×${snapshot.loopCount})` : ''}
                  </span>
                </>
              ) : (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Play Once</span>
                </>
              )}
              {snapshot.isFadingOut && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#E5A93C]">
                    Fading out {Math.round(snapshot.fadeProgress * 100)}%
                  </span>
                </>
              )}
            </div>

            <h1 className="mt-2.5 text-4xl font-semibold tracking-tight text-[#F4F3EF] [text-wrap:balance]">
              {track.title}
            </h1>
            {(displayArtist || displayAlbum) && (
              <p className="mt-1.5 text-base text-[#A1A5B0]">
                {displayArtist}
                {displayArtist && displayAlbum ? ' · ' : ''}
                {displayAlbum}
              </p>
            )}
          </div>

          {audioError && (
            <p
              role="alert"
              className="rounded-lg border border-[#E8553A]/35 bg-[#E8553A]/10 px-3.5 py-2.5 text-xs text-[#F4F3EF]"
            >
              {audioError}
            </p>
          )}

          {/* Slim Playback Progress Scrubber + Readout + Transport */}
          <div className="space-y-3 md:space-y-4">
            <div className="space-y-1.5">
              <div className="relative flex h-5 items-center">
                <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.1]">
                  {isLoopActive && (
                    <div
                      className="absolute top-0 bottom-0 bg-[#3CB371]/35"
                      style={{
                        left: `${Math.max(0, Math.min(100, (settings.loopStart / safeDuration) * 100))}%`,
                        width: `${Math.max(0, Math.min(100, ((settings.loopEnd - settings.loopStart) / safeDuration) * 100))}%`,
                      }}
                    />
                  )}
                  <div
                    className="absolute left-0 top-0 bottom-0 transition-colors"
                    style={{
                      width: `${Math.max(0, Math.min(100, (snapshot.currentTime / safeDuration) * 100))}%`,
                      backgroundColor: snapshot.isFadingOut
                        ? '#E5A93C'
                        : (getShopColorHex(playbackBarColor) ?? '#F4F3EF'),
                    }}
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={safeDuration}
                  step={0.1}
                  value={Math.min(snapshot.currentTime, safeDuration)}
                  onChange={(e) => onSeek(Number(e.target.value))}
                  aria-label="Seek playback position"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </div>

              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <div className="font-mono-tabular flex items-baseline gap-2">
                  <span className="text-base font-medium text-[#F4F3EF] md:text-lg">
                    {formatTime(snapshot.currentTime, true)}
                  </span>
                  <span className="text-[#6F7480]">/ {formatTime(safeDuration, true)}</span>
                </div>

                <div className="font-mono-tabular flex items-center gap-3 text-[11px] text-[#A1A5B0] md:text-xs">
                  {snapshot.isFadingOut && (
                    <span className="text-[#E5A93C] md:hidden">
                      Fading {Math.round(snapshot.fadeProgress * 100)}%
                    </span>
                  )}
                  {snapshot.extendRemainingSeconds !== null && (
                    <span>{formatTime(snapshot.extendRemainingSeconds)} left</span>
                  )}
                  {snapshot.elapsedTotalTime > 0 && snapshot.loopCount > 0 && (
                    <span>{formatTime(snapshot.elapsedTotalTime)} total</span>
                  )}
                </div>
              </div>
            </div>

            {/* Mobile Transport Layout: Centered Big Controls + Loop Studio + Extend Pop-Down */}
            <div className="space-y-3 md:hidden">
              <div className="flex items-center justify-center gap-2.5 sm:gap-4">
                <button
                  type="button"
                  onClick={() => setLoopStudioOpen(true)}
                  aria-haspopup="dialog"
                  aria-label="Open Loop Studio"
                  title="Loop Studio"
                  className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors active:scale-95 ${
                    loopLocked
                      ? 'border-[#E5A93C]/50 bg-[#E5A93C]/12 text-[#E5A93C]'
                      : isLoopActive
                        ? 'border-[#3CB371]/45 bg-[#3CB371]/12 text-[#3CB371]'
                        : 'border-white/[0.08] bg-[#16181D] text-[#A1A5B0]'
                  }`}
                >
                  <AudioWaveform size={18} />
                </button>

                <button
                  type="button"
                  onClick={onPrev}
                  aria-label="Previous track"
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.08] bg-[#16181D] text-[#A1A5B0] active:scale-95"
                >
                  <SkipBack size={19} />
                </button>

                <button
                  type="button"
                  onClick={onTogglePlay}
                  disabled={isLoadingAudio}
                  aria-label={snapshot.isPlaying ? 'Pause' : 'Play'}
                  className="flex h-14 w-14 items-center justify-center rounded-full bg-[#F4F3EF] text-[#0E0F12] transition-transform active:scale-95 disabled:opacity-50"
                >
                  {snapshot.isPlaying ? (
                    <Pause size={23} fill="currentColor" />
                  ) : (
                    <Play size={23} className="translate-x-0.5" fill="currentColor" />
                  )}
                </button>

                {playNextMode ? (
                  <button
                    type="button"
                    onClick={onPlayNext}
                    aria-label="Play next track"
                    title="Play next track"
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.08] bg-[#16181D] text-[#A1A5B0] transition-colors active:scale-95"
                  >
                    <SkipForward size={19} />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onFadeOutAndNext}
                    aria-label={
                      snapshot.isFadingOut
                        ? 'Skip to next song now'
                        : snapshot.isPlaying
                          ? 'Fade out and play next song'
                          : 'Next track'
                    }
                    title={
                      snapshot.isFadingOut
                        ? 'Skip to next song now'
                        : snapshot.isPlaying
                          ? 'Fade out and play next song'
                          : 'Next track'
                    }
                    className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors active:scale-95 ${
                      snapshot.isFadingOut
                        ? 'border-[#E5A93C]/70 bg-[#E5A93C]/22 text-[#E5A93C]'
                        : 'border-[#E5A93C]/35 bg-[#E5A93C]/10 text-[#E5A93C] active:bg-[#E5A93C]/20'
                    }`}
                  >
                    <Wind size={19} />
                  </button>
                )}

                <div ref={mobileExtendRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setExtendMenuOpen((open) => !open)}
                    aria-haspopup="menu"
                    aria-expanded={extendMenuOpen}
                    aria-label={`Extend playback: ${currentExtendOption.label}`}
                    title={`Extend: ${currentExtendOption.label}`}
                    className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors active:scale-95 ${
                      settings.extendPreset === 'once'
                        ? 'border-white/[0.08] bg-[#16181D] text-[#A1A5B0]'
                        : 'border-[#E8553A]/55 bg-[#E8553A]/15 text-[#E8553A]'
                    }`}
                  >
                    {renderExtendIcon(18)}
                  </button>
                  {extendMenuOpen && renderExtendMenu('right-0')}
                </div>
              </div>

              {snapshot.isFadingOut && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={onCancelFade}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#E5A93C]/40 bg-[#E5A93C]/15 px-5 text-xs font-medium text-[#E5A93C] whitespace-nowrap"
                  >
                    <Wind size={15} />
                    <span>Cancel Fade</span>
                  </button>
                </div>
              )}
            </div>

            {/* Desktop Transport Row */}
            <div className="hidden md:flex md:flex-wrap md:items-center md:justify-between md:gap-4">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setLoopStudioOpen(true)}
                  aria-haspopup="dialog"
                  aria-label="Open Loop Studio"
                  title="Loop Studio"
                  className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors ${
                    loopLocked
                      ? 'border-[#E5A93C]/50 bg-[#E5A93C]/12 text-[#E5A93C] hover:bg-[#E5A93C]/20'
                      : isLoopActive
                        ? 'border-[#3CB371]/45 bg-[#3CB371]/12 text-[#3CB371] hover:bg-[#3CB371]/20'
                        : 'border-white/[0.08] bg-[#16181D] text-[#A1A5B0] hover:bg-[#1E2128] hover:text-[#F4F3EF]'
                  }`}
                >
                  <AudioWaveform size={18} />
                </button>

                <button
                  type="button"
                  onClick={onPrev}
                  aria-label="Previous track"
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.08] bg-[#16181D] text-[#A1A5B0] transition-colors hover:bg-[#1E2128] hover:text-[#F4F3EF]"
                >
                  <SkipBack size={18} />
                </button>

                <button
                  type="button"
                  onClick={onTogglePlay}
                  disabled={isLoadingAudio}
                  aria-label={snapshot.isPlaying ? 'Pause' : 'Play'}
                  className="flex h-14 w-14 items-center justify-center rounded-full bg-[#F4F3EF] text-[#0E0F12] transition-transform duration-150 hover:scale-[1.03] active:scale-[0.97] disabled:opacity-50"
                >
                  {snapshot.isPlaying ? (
                    <Pause size={22} fill="currentColor" />
                  ) : (
                    <Play size={22} className="translate-x-0.5" fill="currentColor" />
                  )}
                </button>

                {playNextMode ? (
                  <button
                    type="button"
                    onClick={onPlayNext}
                    aria-label="Play next track"
                    title="Play next track"
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.08] bg-[#16181D] text-[#A1A5B0] transition-colors hover:bg-[#1E2128] hover:text-[#F4F3EF]"
                  >
                    <SkipForward size={18} />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onFadeOutAndNext}
                    aria-label={
                      snapshot.isFadingOut
                        ? 'Skip to next song now'
                        : snapshot.isPlaying
                          ? 'Fade out and play next song'
                          : 'Next track'
                    }
                    title={
                      snapshot.isFadingOut
                        ? 'Skip to next song now'
                        : snapshot.isPlaying
                          ? 'Fade out and play next song'
                          : 'Next track'
                    }
                    className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors ${
                      snapshot.isFadingOut
                        ? 'border-[#E5A93C]/70 bg-[#E5A93C]/22 text-[#E5A93C]'
                        : 'border-[#E5A93C]/35 bg-[#E5A93C]/10 text-[#E5A93C] hover:bg-[#E5A93C]/18'
                    }`}
                  >
                    <Wind size={18} />
                  </button>
                )}

                <div ref={desktopExtendRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setExtendMenuOpen((open) => !open)}
                    aria-haspopup="menu"
                    aria-expanded={extendMenuOpen}
                    aria-label={`Extend playback: ${currentExtendOption.label}`}
                    title={`Extend: ${currentExtendOption.label}`}
                    className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors ${
                      settings.extendPreset === 'once'
                        ? 'border-white/[0.08] bg-[#16181D] text-[#A1A5B0] hover:bg-[#1E2128] hover:text-[#F4F3EF]'
                        : 'border-[#E8553A]/55 bg-[#E8553A]/15 text-[#E8553A] hover:bg-[#E8553A]/22'
                    }`}
                  >
                    {renderExtendIcon(17)}
                  </button>
                  {extendMenuOpen && renderExtendMenu('left-0')}
                </div>

                {snapshot.isFadingOut && (
                  <button
                    type="button"
                    onClick={onCancelFade}
                    className="ml-2 inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#E5A93C]/40 bg-[#E5A93C]/15 px-3.5 text-xs font-medium text-[#E5A93C] transition-colors hover:bg-[#E5A93C]/25 whitespace-nowrap"
                  >
                    <Wind size={14} />
                    <span>Cancel Fade</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2.5 min-w-[140px]">
                <button
                  type="button"
                  onClick={() => onVolumeChange(volume > 0 ? 0 : 0.8)}
                  aria-label={volume === 0 ? 'Unmute' : 'Mute'}
                  className="text-[#A1A5B0] hover:text-[#F4F3EF]"
                >
                  {volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={volume}
                  onChange={(e) => onVolumeChange(Number(e.target.value))}
                  aria-label="Master volume"
                  className="studio-slider w-24"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      <LoopStudioModal
        open={loopStudioOpen}
        peaks={peaks}
        safeDuration={safeDuration}
        snapshot={snapshot}
        settings={settings}
        isLoadingAudio={isLoadingAudio}
        locked={loopLocked}
        onClose={() => setLoopStudioOpen(false)}
        onToggleLock={onToggleLoopLock}
        onSeek={onSeek}
        onUpdateSettings={onUpdateSettings}
        onPreviewSeam={onPreviewSeam}
      />

      {/* Up Next Track Switcher — clean stacked list on mobile, grid on desktop */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#F4F3EF]">Up Next</h2>
          <span className="font-mono-tabular text-xs text-[#6F7480]">
            {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-4 md:gap-4">
          {tracks.slice(0, 8).map((item) => {
            const active = item.id === track.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTrack(item, true)}
                className={`flex min-h-[60px] items-center gap-3 rounded-xl border p-2.5 text-left transition-colors ${
                  active
                    ? 'border-[#E8553A]/45 bg-[#1C1F26]'
                    : 'border-white/[0.06] bg-[#16181D] active:bg-[#1E2128] hover:bg-[#1B1E25]'
                }`}
              >
                <Artwork track={item} size="sm" className="h-11 w-11 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1">
                  <p
                    className={`truncate text-sm font-medium ${
                      active ? 'text-[#E8553A]' : 'text-[#F4F3EF]'
                    }`}
                  >
                    {item.title}
                  </p>
                  <p className="truncate text-xs text-[#A1A5B0]">
                    {item.artist === 'Personal Library' || item.artist === 'Local Audio'
                      ? ''
                      : item.artist}
                  </p>
                </div>
                <span className="font-mono-tabular text-[11px] text-[#6F7480] md:hidden">
                  {item.duration > 0 ? formatTime(item.duration) : ''}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
