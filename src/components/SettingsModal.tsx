import { useEffect, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type { FadeCurve, GlobalFadeSettings } from '../types';
import { FADE_CURVE_OPTIONS } from '../lib/format';
import { FadeCurvePreview } from './FadeCurvePreview';

interface SettingsModalProps {
  open: boolean;
  hideBuiltIns: boolean;
  playNextMode: boolean;
  globalFade: GlobalFadeSettings;
  isFadingOut: boolean;
  fadeProgress: number;
  personalTrackCount: number;
  totalLoopsRecorded: number;
  onClose: () => void;
  onToggleHideBuiltIns: (next: boolean) => void;
  onTogglePlayNextMode: (next: boolean) => void;
  onUpdateGlobalFade: (partial: Partial<GlobalFadeSettings>) => void;
  onResetLoopStats: () => void;
}

export function SettingsModal({
  open,
  hideBuiltIns,
  playNextMode,
  globalFade,
  isFadingOut,
  fadeProgress,
  personalTrackCount,
  totalLoopsRecorded,
  onClose,
  onToggleHideBuiltIns,
  onTogglePlayNextMode,
  onUpdateGlobalFade,
  onResetLoopStats,
}: SettingsModalProps) {
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!open) {
      setConfirmReset(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-md flex-col rounded-t-3xl border border-white/[0.1] bg-[#16181D] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile drag handle */}
        <div className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-white/[0.14] sm:hidden" />

        <div className="flex shrink-0 items-center justify-between pb-4 border-b border-white/[0.08]">
          <h2 id="settings-title" className="text-lg font-semibold text-[#F4F3EF]">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#A1A5B0] transition-colors hover:bg-white/[0.06] hover:text-[#F4F3EF]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto divide-y divide-white/[0.07]">
          {/* Global Fade Out Settings */}
          <div className="space-y-4 py-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#F4F3EF]">Fade Out</p>
                <p className="mt-0.5 text-xs leading-relaxed text-[#A1A5B0]">
                  Applies globally when fading out or advancing to the next song.
                </p>
              </div>
              <span className="font-mono-tabular shrink-0 text-xs font-medium text-[#E5A93C]">
                {globalFade.fadeOutDuration.toFixed(1)}s
              </span>
            </div>

            <div className="flex items-center gap-3.5">
              <div className="min-w-0 flex-1 space-y-1.5">
                <input
                  type="range"
                  min={0.5}
                  max={30}
                  step={0.5}
                  value={globalFade.fadeOutDuration}
                  onChange={(e) =>
                    onUpdateGlobalFade({ fadeOutDuration: Number(e.target.value) })
                  }
                  aria-label="Global fade-out duration in seconds"
                  className="studio-slider w-full min-h-[32px]"
                />
                <div className="font-mono-tabular flex justify-between text-[10px] text-[#6F7480]">
                  <span>0.5s</span>
                  <span>15s</span>
                  <span>30s</span>
                </div>
              </div>
              <FadeCurvePreview
                curve={globalFade.fadeCurve}
                progress={fadeProgress}
                active={isFadingOut}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              {FADE_CURVE_OPTIONS.map((opt) => {
                const active = globalFade.fadeCurve === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onUpdateGlobalFade({ fadeCurve: opt.value as FadeCurve })}
                    className={`min-h-[42px] rounded-xl px-3 py-2 text-left text-xs transition-colors border md:min-h-[38px] md:rounded-lg md:py-1.5 ${
                      active
                        ? 'border-[#E5A93C]/45 bg-[#E5A93C]/12 text-[#F4F3EF]'
                        : 'border-white/[0.06] bg-[#1E2128] text-[#A1A5B0] hover:text-[#F4F3EF]'
                    }`}
                  >
                    <span className="block font-medium">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Toggle Fade Out Now vs Play Next button */}
          <div className="flex items-center justify-between gap-4 py-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#F4F3EF]">Play Next instead of Fade Out</p>
              <p className="mt-0.5 text-xs leading-relaxed text-[#A1A5B0]">
                Switch the Fade Out Now button on the player into a Play Next button to skip immediately.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={playNextMode}
              aria-label="Play Next instead of Fade Out"
              onClick={() => onTogglePlayNextMode(!playNextMode)}
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                playNextMode
                  ? 'border-[#E8553A] bg-[#E8553A]'
                  : 'border-white/[0.14] bg-[#262A33]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-[#F4F3EF] transition-transform ${
                  playNextMode ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Hide Built-in Songs Toggle */}
          <div className="flex items-center justify-between gap-4 py-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#F4F3EF]">Hide built-in songs</p>
              <p className="mt-0.5 text-xs leading-relaxed text-[#A1A5B0]">
                Remove the 4 built-in demo tracks from the player and library. Built-in tracks are never included in playlists.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={hideBuiltIns}
              aria-label="Hide built-in songs"
              onClick={() => onToggleHideBuiltIns(!hideBuiltIns)}
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                hideBuiltIns
                  ? 'border-[#E8553A] bg-[#E8553A]'
                  : 'border-white/[0.14] bg-[#262A33]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-[#F4F3EF] transition-transform ${
                  hideBuiltIns ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Library summary */}
          <div className="flex items-center justify-between py-4 text-xs text-[#A1A5B0]">
            <span>Personal tracks saved</span>
            <span className="font-mono-tabular text-[#F4F3EF]">
              {personalTrackCount} {personalTrackCount === 1 ? 'track' : 'tracks'}
            </span>
          </div>

          {/* Reset loop stats */}
          <div className="flex items-center justify-between gap-4 py-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#F4F3EF]">Loop listening history</p>
              <p className="mt-0.5 text-xs text-[#A1A5B0]">
                {totalLoopsRecorded} total {totalLoopsRecorded === 1 ? 'loop' : 'loops'} recorded for Most Looped.
              </p>
            </div>

            {confirmReset ? (
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onResetLoopStats();
                    setConfirmReset(false);
                  }}
                  className="min-h-[36px] rounded-lg bg-[#E8553A] px-3 text-xs font-medium text-[#F4F3EF]"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="min-h-[36px] rounded-lg bg-[#1E2128] px-2.5 text-xs font-medium text-[#A1A5B0]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={totalLoopsRecorded === 0}
                onClick={() => setConfirmReset(true)}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1E2128] px-3 text-xs font-medium text-[#F4F3EF] transition-colors hover:bg-[#272B34] disabled:opacity-40 whitespace-nowrap"
              >
                <RotateCcw size={13} />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Keyboard shortcut hint (desktop only) */}
        <div className="mt-2 hidden shrink-0 border-t border-white/[0.07] pt-3.5 text-[11px] text-[#6F7480] md:block">
          Shortcuts: <span className="font-mono-tabular text-[#A1A5B0]">Space</span> Play/Pause ·{' '}
          <span className="font-mono-tabular text-[#A1A5B0]">[ / ]</span> Set A/B ·{' '}
          <span className="font-mono-tabular text-[#A1A5B0]">L</span> Loop ·{' '}
          <span className="font-mono-tabular text-[#A1A5B0]">F</span> Fade Out &amp; Next ·{' '}
          <span className="font-mono-tabular text-[#A1A5B0]">S</span> Test Seam
        </div>
      </div>
    </div>
  );
}
