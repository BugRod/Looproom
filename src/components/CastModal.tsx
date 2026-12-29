import { useEffect, useState } from 'react';
import { Check, Copy, Radio, Square, Users, X } from 'lucide-react';
import QRCode from 'qrcode';
import type { CastSessionInfo, Track } from '../types';
import { Artwork } from './Artwork';

interface CastModalProps {
  open: boolean;
  session: CastSessionInfo | null;
  track: Track | null;
  listenerCount: number;
  isStarting: boolean;
  error: string | null;
  audioNotice: string | null;
  onClose: () => void;
  onStopCast: () => void;
  onRetryStart: () => void;
}

export function CastModal({
  open,
  session,
  track,
  listenerCount,
  isStarting,
  error,
  audioNotice,
  onClose,
  onStopCast,
  onRetryStart,
}: CastModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) {
      setCopied(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    let cancelled = false;
    if (!session?.joinUrl) {
      setQrDataUrl(null);
      return;
    }
    QRCode.toDataURL(session.joinUrl, {
      width: 280,
      margin: 2,
      color: {
        dark: '#0E0F12',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [session?.joinUrl]);

  if (!open) return null;

  const handleCopyLink = async () => {
    if (!session?.joinUrl) return;
    try {
      await navigator.clipboard.writeText(session.joinUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cast-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-md flex-col rounded-t-3xl border border-white/[0.1] bg-[#16181D] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-white/[0.14] sm:hidden" />

        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] pb-3.5">
          <div className="flex items-center gap-2">
            <Radio size={18} className="text-[#3CB371]" />
            <h2 id="cast-modal-title" className="text-lg font-semibold text-[#F4F3EF]">
              Cast Now Playing
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cast menu"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#A1A5B0] transition-colors hover:bg-white/[0.06] hover:text-[#F4F3EF]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto pt-5 space-y-5">
          {error ? (
            <div className="rounded-xl border border-[#E8553A]/35 bg-[#E8553A]/10 p-4 text-center space-y-3">
              <p className="text-xs leading-relaxed text-[#F4F3EF]">{error}</p>
              <button
                type="button"
                onClick={onRetryStart}
                className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-[#E8553A] px-4 text-xs font-medium text-[#F4F3EF] hover:bg-[#d6482f]"
              >
                Try Again
              </button>
            </div>
          ) : isStarting || !session ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div className="h-44 w-44 rounded-2xl bg-white/[0.06]" />
              <p className="mt-4 text-xs text-[#A1A5B0]">Starting live listening session...</p>
            </div>
          ) : (
            <>
              <div className="flex flex-col items-center text-center">
                <div className="overflow-hidden rounded-2xl bg-white p-2.5 shadow-xl shadow-black/40">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="QR code to listen to what is currently playing"
                      className="h-48 w-48 sm:h-52 sm:w-52"
                    />
                  ) : (
                    <div className="h-48 w-48 sm:h-52 sm:w-52 bg-neutral-100" />
                  )}
                </div>
                <p className="mt-3 text-xs leading-relaxed text-[#A1A5B0]">
                  Scan this QR code with a phone camera to open the live Now Playing page.
                </p>
              </div>

              {track && (
                <div className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#1E2128] p-2.5">
                  <Artwork track={track} size="sm" className="h-11 w-11 shrink-0 rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[#F4F3EF]">{track.title}</p>
                    <p className="truncate text-xs text-[#A1A5B0]">{track.artist}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 text-xs text-[#3CB371]">
                    <Users size={13} />
                    <span className="font-mono-tabular font-medium">{listenerCount}</span>
                  </div>
                </div>
              )}

              {audioNotice && (
                <p className="rounded-lg border border-[#E5A93C]/30 bg-[#E5A93C]/10 px-3 py-2 text-[11px] leading-relaxed text-[#E5A93C]">
                  {audioNotice}
                </p>
              )}

              <div className="space-y-2">
                <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#121419] p-1.5 pl-3">
                  <span className="font-mono-tabular min-w-0 flex-1 truncate text-[11px] text-[#A1A5B0]">
                    {session.joinUrl}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg bg-[#262A33] px-3 text-xs font-medium text-[#F4F3EF] transition-colors hover:bg-[#313641] whitespace-nowrap"
                  >
                    {copied ? (
                      <>
                        <Check size={13} className="text-[#3CB371]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy size={13} />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-xs text-[#6F7480]">
                    {listenerCount === 0
                      ? 'Waiting for listeners to join'
                      : `${listenerCount} ${listenerCount === 1 ? 'listener' : 'listeners'} connected`}
                  </span>
                  <button
                    type="button"
                    onClick={onStopCast}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E8553A]/40 bg-[#E8553A]/12 px-3.5 text-xs font-medium text-[#E8553A] transition-colors hover:bg-[#E8553A]/20 whitespace-nowrap"
                  >
                    <Square size={11} fill="currentColor" />
                    <span>Stop Casting</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
