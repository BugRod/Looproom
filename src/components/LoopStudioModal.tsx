import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CornerUpLeft,
  Info,
  Lock,
  Magnet,
  Repeat,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { LoopSettings } from '../types';
import type { PlaybackSnapshot } from '../lib/audioEngine';
import { formatTime } from '../lib/format';
import { WaveformEditor } from './WaveformEditor';

interface LoopStudioModalProps {
  open: boolean;
  peaks: Float32Array | null;
  safeDuration: number;
  snapshot: PlaybackSnapshot;
  settings: LoopSettings;
  isLoadingAudio: boolean;
  locked: boolean;
  onClose: () => void;
  onToggleLock: () => void;
  onSeek: (time: number) => void;
  onUpdateSettings: (partial: Partial<LoopSettings>) => void;
  onPreviewSeam: () => void;
}

const ZOOM_LEVELS = [1, 2, 4, 8];
const TIP_VISIBLE_MS = 9500;
const TIP_FADE_MS = 500;

export function LoopStudioModal({
  open,
  peaks,
  safeDuration,
  snapshot,
  settings,
  isLoadingAudio,
  locked,
  onClose,
  onToggleLock,
  onSeek,
  onUpdateSettings,
  onPreviewSeam,
}: LoopStudioModalProps) {
  const [zoom, setZoom] = useState(1);
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoFading, setInfoFading] = useState(false);
  const fadeTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const clearTipTimers = useCallback(() => {
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const hideTipNow = useCallback(() => {
    clearTipTimers();
    setInfoFading(true);
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      setInfoOpen(false);
      setInfoFading(false);
    }, 200);
  }, [clearTipTimers]);

  const toggleTip = useCallback(() => {
    if (infoOpen && !infoFading) {
      hideTipNow();
      return;
    }
    clearTipTimers();
    setInfoFading(false);
    setInfoOpen(true);
    fadeTimerRef.current = window.setTimeout(() => {
      fadeTimerRef.current = null;
      setInfoFading(true);
      hideTimerRef.current = window.setTimeout(() => {
        hideTimerRef.current = null;
        setInfoOpen(false);
        setInfoFading(false);
      }, TIP_FADE_MS);
    }, TIP_VISIBLE_MS);
  }, [infoOpen, infoFading, clearTipTimers, hideTipNow]);

  useEffect(() => {
    if (!open) {
      clearTipTimers();
      setInfoOpen(false);
      setInfoFading(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, clearTipTimers]);

  useEffect(() => () => clearTipTimers(), [clearTipTimers]);

  if (!open) return null;

  const loopLen = Math.max(0, settings.loopEnd - settings.loopStart);

  const nudgeStart = (delta: number) => {
    if (locked) return;
    const next = Math.max(0, Math.min(settings.loopEnd - 0.5, settings.loopStart + delta));
    onUpdateSettings({ loopStart: Number(next.toFixed(2)) });
  };

  const nudgeEnd = (delta: number) => {
    if (locked) return;
    const next = Math.max(settings.loopStart + 0.5, Math.min(safeDuration, settings.loopEnd + delta));
    onUpdateSettings({ loopEnd: Number(next.toFixed(2)) });
  };

  const setStartToPlayhead = () => {
    if (locked) return;
    const next = Math.max(0, Math.min(settings.loopEnd - 0.5, snapshot.currentTime));
    onUpdateSettings({ loopStart: Number(next.toFixed(2)) });
  };

  const setEndToPlayhead = () => {
    if (locked) return;
    const next = Math.max(settings.loopStart + 0.5, Math.min(safeDuration, snapshot.currentTime));
    onUpdateSettings({ loopEnd: Number(next.toFixed(2)) });
  };

  const stepZoom = (dir: 1 | -1) => {
    const idx = ZOOM_LEVELS.indexOf(zoom);
    const nextIdx = Math.max(0, Math.min(ZOOM_LEVELS.length - 1, idx + dir));
    setZoom(ZOOM_LEVELS[nextIdx]);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-end bg-black/65 backdrop-blur-sm sm:justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="loop-studio-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col items-center"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Hovering Test Seam button right above the Loop Studio popup */}
        <button
          type="button"
          onClick={onPreviewSeam}
          disabled={!settings.loopEnabled || isLoadingAudio}
          className="mb-3 inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-full border border-white/[0.14] bg-[#1C1F26] px-5 text-xs font-semibold text-[#F4F3EF] shadow-xl shadow-black/50 transition-colors hover:border-[#3CB371]/50 hover:bg-[#232730] active:scale-[0.98] disabled:opacity-45"
        >
          <CornerUpLeft size={14} className="text-[#3CB371]" />
          <span>Test Seam</span>
        </button>

        {/* Modal / Bottom Sheet Panel */}
        <div className="flex w-full min-h-0 flex-col rounded-t-3xl border border-white/[0.1] bg-[#16181D] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:p-6">
          {/* Mobile drag handle */}
          <div className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-white/[0.14] sm:hidden" />

          {/* Header */}
          <div className="relative flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] pb-3.5">
            <div className="flex items-center gap-2 min-w-0">
              <h2 id="loop-studio-title" className="text-lg font-semibold text-[#F4F3EF]">
                Loop Studio
              </h2>
              <button
                type="button"
                onClick={toggleTip}
                aria-expanded={infoOpen && !infoFading}
                aria-label="How to use Loop Studio"
                title="How to use Loop Studio"
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors ${
                  infoOpen && !infoFading
                    ? 'bg-white/[0.12] text-[#F4F3EF]'
                    : 'text-[#A1A5B0] hover:bg-white/[0.06] hover:text-[#F4F3EF]'
                }`}
              >
                <Info size={16} />
              </button>
            </div>

            {infoOpen && (
              <button
                type="button"
                role="status"
                aria-live="polite"
                onClick={hideTipNow}
                className={`absolute left-0 top-full z-40 mt-2 w-full max-w-[18rem] rounded-xl border border-white/[0.14] bg-[#1F232B] px-3.5 py-2.5 text-left text-xs leading-relaxed text-[#E4E6EB] shadow-2xl shadow-black/70 transition-opacity ${
                  infoFading ? 'opacity-0 duration-500' : 'opacity-100 duration-150'
                }`}
              >
                Drag the A and B markers to adjust the loop window, or tap anywhere on the waveform to seek. Lock the editor to prevent accidental changes.
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Loop Studio"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#A1A5B0] transition-colors hover:bg-white/[0.06] hover:text-[#F4F3EF]"
            >
              <X size={18} />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="overflow-y-auto pt-4 space-y-4">
            {/* Compact Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => onUpdateSettings({ loopEnabled: !settings.loopEnabled })}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium border transition-colors whitespace-nowrap disabled:opacity-45 md:min-h-[32px] md:px-3 ${
                    settings.loopEnabled
                      ? 'border-[#3CB371]/40 bg-[#3CB371]/15 text-[#3CB371]'
                      : 'border-white/[0.08] bg-[#1E2128] text-[#A1A5B0]'
                  }`}
                >
                  <Repeat size={13} />
                  <span>{settings.loopEnabled ? 'Loop On' : 'Off'}</span>
                </button>

                <button
                  type="button"
                  disabled={locked}
                  onClick={() => onUpdateSettings({ snapZeroCrossing: !settings.snapZeroCrossing })}
                  title="Snap loop boundaries to nearest zero-crossing"
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium border transition-colors whitespace-nowrap disabled:opacity-45 md:min-h-[32px] md:px-3 ${
                    settings.snapZeroCrossing
                      ? 'border-white/[0.18] bg-[#262A33] text-[#F4F3EF]'
                      : 'border-white/[0.08] bg-[#1E2128] text-[#6F7480]'
                  }`}
                >
                  <Magnet size={13} />
                  <span className="hidden sm:inline">Zero-Cross Snap</span>
                  <span className="sm:hidden">Snap</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="flex min-h-[38px] items-center rounded-lg border border-white/[0.08] bg-[#121419] p-0.5 md:min-h-[32px]">
                  <button
                    type="button"
                    onClick={() => stepZoom(-1)}
                    disabled={zoom <= 1}
                    aria-label="Zoom out waveform"
                    className="flex h-8 w-8 items-center justify-center rounded text-[#A1A5B0] hover:text-[#F4F3EF] disabled:opacity-35 md:h-6 md:w-6"
                  >
                    <ZoomOut size={14} />
                  </button>
                  <span className="font-mono-tabular px-1.5 text-xs text-[#F4F3EF]">{zoom}×</span>
                  <button
                    type="button"
                    onClick={() => stepZoom(1)}
                    disabled={zoom >= 8}
                    aria-label="Zoom in waveform"
                    className="flex h-8 w-8 items-center justify-center rounded text-[#A1A5B0] hover:text-[#F4F3EF] disabled:opacity-35 md:h-6 md:w-6"
                  >
                    <ZoomIn size={14} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onToggleLock}
                  aria-pressed={locked}
                  aria-label={locked ? 'Unlock loop points' : 'Lock loop points'}
                  title={locked ? 'Unlock loop points' : 'Lock loop points'}
                  className={`flex h-[38px] w-[38px] items-center justify-center rounded-lg border transition-colors md:h-8 md:w-auto md:gap-1.5 md:px-2.5 ${
                    locked
                      ? 'border-[#E5A93C]/50 bg-[#E5A93C]/15 text-[#E5A93C]'
                      : 'border-white/[0.08] bg-[#1E2128] text-[#A1A5B0] hover:text-[#F4F3EF]'
                  }`}
                >
                  {locked ? <Lock size={13} /> : <Unlock size={13} />}
                  <span className="hidden text-xs font-medium md:inline">
                    {locked ? 'Locked' : 'Lock'}
                  </span>
                </button>
              </div>
            </div>

            {/* Compact Waveform */}
            <WaveformEditor
              peaks={peaks}
              duration={safeDuration}
              currentTime={snapshot.currentTime}
              isPlaying={snapshot.isPlaying}
              isFadingOut={snapshot.isFadingOut}
              fadeProgress={snapshot.fadeProgress}
              settings={settings}
              zoom={zoom}
              isLoading={isLoadingAudio}
              locked={locked}
              onSeek={onSeek}
              onChangeLoop={(start, end) =>
                onUpdateSettings({ loopStart: start, loopEnd: end })
              }
            />

            {/* Precision Loop Region Nudge Controls */}
            <div className="space-y-3 border-t border-white/[0.08] pt-3.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#F4F3EF]">Loop Region</h3>
                <span className="font-mono-tabular text-xs text-[#6F7480]">
                  Span {formatTime(loopLen, true)}
                </span>
              </div>

              <div className="grid gap-3.5 md:grid-cols-2 md:gap-5">
                {/* Start A */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#3CB371]">Start (A)</span>
                    <span className="font-mono-tabular text-[#F4F3EF]">
                      {formatTime(settings.loopStart, true)}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => nudgeStart(-0.1)}
                      className="font-mono-tabular min-h-[40px] rounded-lg border border-white/[0.08] bg-[#1E2128] text-[11px] text-[#A1A5B0] active:bg-[#272B34] disabled:opacity-35 md:min-h-[34px] md:rounded-md"
                    >
                      −0.1
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => nudgeStart(-0.01)}
                      className="font-mono-tabular min-h-[40px] rounded-lg border border-white/[0.08] bg-[#1E2128] text-[11px] text-[#A1A5B0] active:bg-[#272B34] disabled:opacity-35 md:min-h-[34px] md:rounded-md"
                    >
                      −10m
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      onClick={setStartToPlayhead}
                      className="min-h-[40px] rounded-lg border border-[#3CB371]/40 bg-[#3CB371]/15 text-xs font-medium text-[#3CB371] active:bg-[#3CB371]/25 disabled:opacity-35 whitespace-nowrap md:min-h-[34px] md:rounded-md md:text-[11px]"
                    >
                      Set A
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => nudgeStart(0.01)}
                      className="font-mono-tabular min-h-[40px] rounded-lg border border-white/[0.08] bg-[#1E2128] text-[11px] text-[#A1A5B0] active:bg-[#272B34] disabled:opacity-35 md:min-h-[34px] md:rounded-md"
                    >
                      +10m
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => nudgeStart(0.1)}
                      className="font-mono-tabular min-h-[40px] rounded-lg border border-white/[0.08] bg-[#1E2128] text-[11px] text-[#A1A5B0] active:bg-[#272B34] disabled:opacity-35 md:min-h-[34px] md:rounded-md"
                    >
                      +0.1
                    </button>
                  </div>
                </div>

                {/* End B */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#E8553A]">End (B)</span>
                    <span className="font-mono-tabular text-[#F4F3EF]">
                      {formatTime(settings.loopEnd, true)}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => nudgeEnd(-0.1)}
                      className="font-mono-tabular min-h-[40px] rounded-lg border border-white/[0.08] bg-[#1E2128] text-[11px] text-[#A1A5B0] active:bg-[#272B34] disabled:opacity-35 md:min-h-[34px] md:rounded-md"
                    >
                      −0.1
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => nudgeEnd(-0.01)}
                      className="font-mono-tabular min-h-[40px] rounded-lg border border-white/[0.08] bg-[#1E2128] text-[11px] text-[#A1A5B0] active:bg-[#272B34] disabled:opacity-35 md:min-h-[34px] md:rounded-md"
                    >
                      −10m
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      onClick={setEndToPlayhead}
                      className="min-h-[40px] rounded-lg border border-[#E8553A]/40 bg-[#E8553A]/15 text-xs font-medium text-[#E8553A] active:bg-[#E8553A]/25 disabled:opacity-35 whitespace-nowrap md:min-h-[34px] md:rounded-md md:text-[11px]"
                    >
                      Set B
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => nudgeEnd(0.01)}
                      className="font-mono-tabular min-h-[40px] rounded-lg border border-white/[0.08] bg-[#1E2128] text-[11px] text-[#A1A5B0] active:bg-[#272B34] disabled:opacity-35 md:min-h-[34px] md:rounded-md"
                    >
                      +10m
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => nudgeEnd(0.1)}
                      className="font-mono-tabular min-h-[40px] rounded-lg border border-white/[0.08] bg-[#1E2128] text-[11px] text-[#A1A5B0] active:bg-[#272B34] disabled:opacity-35 md:min-h-[34px] md:rounded-md"
                    >
                      +0.1
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
