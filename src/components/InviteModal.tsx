import { useEffect, useState } from 'react';
import { Check, Copy, Download, Smartphone, X } from 'lucide-react';
import QRCode from 'qrcode';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface InviteModalProps {
  open: boolean;
  onClose: () => void;
}

export function InviteModal({ open, onClose }: InviteModalProps) {
  const [inviteUrl, setInviteUrl] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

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
    if (!open) return;
    let cancelled = false;

    const loadUrl = async () => {
      let base = window.location.origin;
      try {
        const resp = await fetch('/api/invite/info', { cache: 'no-store' });
        if (resp.ok) {
          const data = (await resp.json()) as { appUrl?: string };
          if (data.appUrl && /^https?:\/\//.test(data.appUrl)) {
            base = data.appUrl.replace(/\/+$/, '');
          }
        }
      } catch {
        // Fall back to current origin
      }

      const target = `${base}/?invite=1`;
      if (cancelled) return;
      setInviteUrl(target);

      try {
        const qr = await QRCode.toDataURL(target, {
          width: 440,
          margin: 2,
          color: { dark: '#0E0F12', light: '#FFFFFF' },
        });
        if (!cancelled) setQrDataUrl(qr);
      } catch {
        if (!cancelled) setQrDataUrl(null);
      }
    };

    void loadUrl();
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invite-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-sm flex-col rounded-t-3xl border border-white/[0.1] bg-[#16181D] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-white/[0.14] sm:hidden" />

        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] pb-4">
          <h2 id="invite-modal-title" className="text-lg font-semibold text-[#F4F3EF]">
            Invite Friends
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invite"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#A1A5B0] transition-colors hover:bg-white/[0.06] hover:text-[#F4F3EF]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto pt-5 flex flex-col items-center text-center">
          <div className="flex h-56 w-56 items-center justify-center overflow-hidden rounded-2xl bg-white p-2.5 shadow-lg">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="QR code to install Looproom"
                className="h-full w-full object-contain"
              />
            ) : (
              <div className="h-full w-full animate-pulse rounded-xl bg-black/10" />
            )}
          </div>

          <p className="mt-4 text-sm font-medium text-[#F4F3EF]">
            Scan to install Looproom
          </p>
          <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#A1A5B0]">
            Opens the installable mobile app so friends can make their own profile, cast music, and collect hearts.
          </p>

          <div className="mt-3 flex w-full items-start gap-2 rounded-xl border border-white/[0.06] bg-[#0E0F12]/70 px-3 py-2.5 text-left text-[11px] leading-relaxed text-[#8C919E]">
            <Smartphone size={14} className="mt-0.5 shrink-0 text-[#A1A5B0]" />
            <span>
              Adds straight to their phone’s home screen as a full-screen web app (a native Android APK can’t be compiled here).
            </span>
          </div>

          <div className="mt-4 flex w-full flex-col gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              disabled={!inviteUrl}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-[#1E2128] px-4 text-sm font-medium text-[#F4F3EF] transition-colors hover:bg-[#262A34] disabled:opacity-50"
            >
              {copied ? <Check size={16} className="text-[#3CB371]" /> : <Copy size={16} />}
              <span>{copied ? 'Link Copied' : 'Copy Invite Link'}</span>
            </button>

            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={() => void install()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#E8553A] px-4 text-sm font-semibold text-[#F4F3EF] transition-colors hover:bg-[#d6482f]"
              >
                <Download size={16} />
                <span>Install App on This Device</span>
              </button>
            )}

            {!isInstalled && !isInstallable && isIOS && (
              <p className="pt-1 text-[11px] text-[#8C919E]">
                On iPhone/iPad: tap Share, then Add to Home Screen.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
