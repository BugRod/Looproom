import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Disc3,
  Eye,
  EyeOff,
  Heart,
  Lock,
  Pencil,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { HeartedTrackEntry, UserProfile } from '../types';
import { getUsernameStyle } from '../lib/cosmetics';
import { AvatarWithBorder } from './AvatarWithBorder';

interface ProfileModalProps {
  open: boolean;
  profile: UserProfile;
  stars: number;
  heartStats: Record<string, HeartedTrackEntry>;
  hasPin: boolean;
  onClose: () => void;
  onUpdateProfile: (next: UserProfile) => void;
  onSetPin: (pin: string) => Promise<{ ok: boolean; error?: string }>;
}

const ALLOWED_AVATAR_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

async function cropAvatarToDataUrl(file: File): Promise<string | null> {
  if (!ALLOWED_AVATAR_TYPES.has(file.type)) return null;
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = objectUrl;
    });

    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Center-crop to a crisp square avatar
    const srcSide = Math.min(img.naturalWidth || size, img.naturalHeight || size);
    const sx = Math.max(0, ((img.naturalWidth || srcSide) - srcSide) / 2);
    const sy = Math.max(0, ((img.naturalHeight || srcSide) - srcSide) / 2);
    ctx.drawImage(img, sx, sy, srcSide, srcSide, 0, 0, size, size);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    if (!dataUrl.startsWith('data:image/jpeg;base64,')) return null;
    return dataUrl;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function ProfileModal({
  open,
  profile,
  stars,
  heartStats,
  hasPin,
  onClose,
  onUpdateProfile,
  onSetPin,
}: ProfileModalProps) {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(profile.username);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [failedArtKeys, setFailedArtKeys] = useState<Record<string, boolean>>({});
  const [pinFormOpen, setPinFormOpen] = useState(false);
  const [pinDraft, setPinDraft] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [pinSaving, setPinSaving] = useState(false);
  const [pinMessage, setPinMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraftName(profile.username);
  }, [profile.username]);

  useEffect(() => {
    if (!open) {
      setEditingName(false);
      setAvatarError(null);
      setPinFormOpen(false);
      setPinDraft('');
      setPinMessage(null);
      setShowPin(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingName) {
          setEditingName(false);
          setDraftName(profile.username);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, editingName, onClose, profile.username]);

  useEffect(() => {
    if (editingName) {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    }
  }, [editingName]);

  const heartedSongs = useMemo(() => {
    return Object.values(heartStats)
      .filter((entry) => entry.hearts > 0)
      .sort((a, b) => {
        if (b.hearts !== a.hearts) return b.hearts - a.hearts;
        return b.lastHeartedAt.localeCompare(a.lastHeartedAt);
      });
  }, [heartStats]);

  const totalHearts = useMemo(
    () => heartedSongs.reduce((sum, entry) => sum + entry.hearts, 0),
    [heartedSongs],
  );

  if (!open) return null;

  const commitName = () => {
    const cleaned = draftName.trim().slice(0, 40) || 'Host';
    setDraftName(cleaned);
    setEditingName(false);
    if (cleaned !== profile.username) {
      onUpdateProfile({ ...profile, username: cleaned });
    }
  };

  const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setAvatarError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
      setAvatarError('Choose a PNG, JPG, WebP, or GIF image.');
      return;
    }
    const dataUrl = await cropAvatarToDataUrl(file);
    if (!dataUrl) {
      setAvatarError('Could not load that image.');
      return;
    }
    onUpdateProfile({ ...profile, avatarDataUrl: dataUrl });
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinMessage(null);
    const digits = pinDraft.replace(/\D/g, '');
    if (!/^\d{6,12}$/.test(digits)) {
      setPinMessage({ kind: 'err', text: 'Enter 6 to 12 digits.' });
      return;
    }
    setPinSaving(true);
    try {
      const result = await onSetPin(digits);
      if (result.ok) {
        setPinDraft('');
        setPinFormOpen(false);
        setShowPin(false);
        setPinMessage({ kind: 'ok', text: 'Recovery PIN saved.' });
      } else {
        setPinMessage({ kind: 'err', text: result.error || 'Could not save PIN.' });
      }
    } finally {
      setPinSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-md flex-col rounded-t-3xl border border-white/[0.1] bg-[#16181D] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile drag handle */}
        <div className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-white/[0.14] sm:hidden" />

        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] pb-4">
          <h2 id="profile-modal-title" className="text-lg font-semibold text-[#F4F3EF]">
            Check me out!
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#A1A5B0] transition-colors hover:bg-white/[0.06] hover:text-[#F4F3EF]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto pt-5">
          {/* Profile Picture, Username & Total Hearts Score */}
          <div className="flex flex-col items-center text-center pb-5 border-b border-white/[0.08]">
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(e) => void handleAvatarFile(e)}
              className="hidden"
            />

            <div className="relative">
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                aria-label="Change profile picture"
                className="group relative flex h-24 w-24 items-center justify-center rounded-full transition-transform active:scale-[0.97]"
              >
                <AvatarWithBorder
                  avatarDataUrl={profile.avatarDataUrl}
                  username={profile.username}
                  borderId={profile.avatarBorder}
                  borderColor={profile.avatarBorderColor}
                  size="lg"
                />
                <span className="absolute inset-1 flex items-center justify-center rounded-full bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                  <Camera size={20} className="text-[#F4F3EF]" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                aria-label="Upload photo"
                className="absolute -bottom-0.5 -right-0.5 z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#16181D] bg-[#E8553A] text-[#F4F3EF] transition-colors hover:bg-[#d6482f]"
              >
                <Camera size={14} />
              </button>
            </div>

            {profile.avatarDataUrl && (
              <button
                type="button"
                onClick={() => onUpdateProfile({ ...profile, avatarDataUrl: null })}
                className="mt-2.5 inline-flex items-center gap-1 text-xs text-[#6F7480] transition-colors hover:text-[#E8553A]"
              >
                <Trash2 size={11} />
                <span>Remove photo</span>
              </button>
            )}

            {avatarError && (
              <p className="mt-2 text-xs text-[#E5A93C]">{avatarError}</p>
            )}

            {/* Editable Username */}
            <div className="mt-4 w-full max-w-xs">
              {editingName ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    commitName();
                  }}
                  className="flex items-center justify-center gap-2"
                >
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={draftName}
                    maxLength={40}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={commitName}
                    aria-label="Username"
                    className="h-9 min-w-0 flex-1 rounded-lg border border-white/[0.18] bg-[#0E0F12] px-3 text-center text-base font-semibold text-[#F4F3EF] outline-none focus:border-[#E8553A]"
                  />
                  <button
                    type="submit"
                    aria-label="Save username"
                    onMouseDown={(e) => e.preventDefault()}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E8553A] text-[#F4F3EF] hover:bg-[#d6482f]"
                  >
                    <Check size={16} />
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingName(true)}
                  className="group inline-flex max-w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-lg font-semibold tracking-tight text-[#F4F3EF] transition-colors hover:bg-white/[0.05]"
                  aria-label="Edit username"
                >
                  <span
                    className="truncate"
                    style={getUsernameStyle(profile.usernameFont, profile.usernameColor)}
                  >
                    {profile.username}
                  </span>
                  <Pencil
                    size={13}
                    className="shrink-0 text-[#6F7480] transition-colors group-hover:text-[#F4F3EF]"
                  />
                </button>
              )}
            </div>

            {/* Hearts & Stars Score underneath username */}
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-5">
              <div className="flex items-center gap-1.5">
                <Heart size={18} className="text-[#FF3B5C]" fill="#FF3B5C" />
                <span className="font-mono-tabular text-2xl font-semibold leading-none text-[#F4F3EF]">
                  {totalHearts}
                </span>
                <span className="text-xs text-[#A1A5B0]">
                  {totalHearts === 1 ? 'heart' : 'hearts'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Star size={18} className="text-[#FACC15]" fill="#FACC15" />
                <span className="font-mono-tabular text-2xl font-semibold leading-none text-[#F4F3EF]">
                  {stars}
                </span>
                <span className="text-xs text-[#A1A5B0]">
                  {stars === 1 ? 'star' : 'stars'}
                </span>
              </div>
            </div>

            {/* Recovery PIN control */}
            <div className="mt-4 w-full max-w-xs">
              {!pinFormOpen ? (
                <button
                  type="button"
                  onClick={() => {
                    setPinMessage(null);
                    setPinFormOpen(true);
                  }}
                  className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0E0F12]/70 px-3 text-xs font-medium text-[#A1A5B0] transition-colors hover:bg-[#1E2128] hover:text-[#F4F3EF]"
                >
                  {hasPin ? (
                    <>
                      <ShieldCheck size={14} className="text-[#3CB371]" />
                      <span className="text-[#F4F3EF]">PIN enabled</span>
                      <span className="text-[#6F7480]">· Change</span>
                    </>
                  ) : (
                    <>
                      <Lock size={13} />
                      <span>Set Recovery PIN</span>
                    </>
                  )}
                </button>
              ) : (
                <form
                  onSubmit={(e) => void handleSavePin(e)}
                  className="rounded-xl border border-white/[0.1] bg-[#0E0F12]/80 p-3 text-left"
                >
                  <p className="text-[11px] leading-relaxed text-[#A1A5B0]">
                    Use a 6–12 digit PIN to recover this profile from the Social menu.
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showPin ? 'text' : 'password'}
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={12}
                        value={pinDraft}
                        onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, ''))}
                        placeholder="6–12 digit PIN"
                        aria-label="Recovery PIN"
                        className="font-mono-tabular h-9 w-full rounded-lg border border-white/[0.14] bg-[#16181D] pl-3 pr-9 text-sm text-[#F4F3EF] outline-none focus:border-[#E8553A]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPin((v) => !v)}
                        aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[#6F7480] hover:text-[#F4F3EF]"
                      >
                        {showPin ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={pinSaving}
                      className="h-9 shrink-0 rounded-lg bg-[#E8553A] px-3 text-xs font-semibold text-[#F4F3EF] hover:bg-[#d6482f] disabled:opacity-50"
                    >
                      {pinSaving ? '...' : 'Save'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPinFormOpen(false);
                        setPinDraft('');
                        setPinMessage(null);
                      }}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] text-[#A1A5B0] hover:text-[#F4F3EF]"
                      aria-label="Cancel PIN edit"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </form>
              )}

              {pinMessage && (
                <p
                  className={`mt-2 text-xs ${
                    pinMessage.kind === 'ok' ? 'text-[#3CB371]' : 'text-[#E5A93C]'
                  }`}
                >
                  {pinMessage.text}
                </p>
              )}
            </div>
          </div>

          {/* Hearted Songs List */}
          <div className="pt-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6F7480]">
                Hearted Songs
              </h3>
              {heartedSongs.length > 0 && (
                <span className="font-mono-tabular text-xs text-[#6F7480]">
                  {heartedSongs.length}
                </span>
              )}
            </div>

            {heartedSongs.length === 0 ? (
              <div className="rounded-xl border border-white/[0.06] bg-[#0E0F12]/60 px-4 py-7 text-center">
                <p className="text-sm font-medium text-[#A1A5B0]">No hearts yet</p>
                <p className="mt-1 text-xs leading-relaxed text-[#6F7480]">
                  Songs hearted by cast listeners will appear here.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-white/[0.06]">
                {heartedSongs.map((entry) => {
                  const showArt = Boolean(entry.artworkUrl) && !failedArtKeys[entry.trackKey];
                  return (
                    <li
                      key={entry.trackKey}
                      className="flex items-center gap-3 py-2.5"
                    >
                      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-white/[0.08] bg-[#0E0F12]">
                        {showArt ? (
                          <img
                            src={entry.artworkUrl!}
                            alt={`${entry.title} art`}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedArtKeys((prev) => ({ ...prev, [entry.trackKey]: true }))
                            }
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div
                            className="flex h-full w-full items-center justify-center"
                            style={{
                              background: `linear-gradient(135deg, ${entry.accentColor || '#E8553A'}38, #16181D 75%)`,
                            }}
                          >
                            <Disc3 size={18} className="text-[#A1A5B0]" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[#F4F3EF]">
                          {entry.title}
                        </p>
                        <p className="truncate text-xs text-[#6F7480]">
                          {entry.artist}
                        </p>
                      </div>

                      <div className="font-mono-tabular flex shrink-0 items-center gap-1.5 text-sm font-medium text-[#F4F3EF]">
                        <Heart size={13} className="text-[#FF3B5C]" fill="#FF3B5C" />
                        <span>{entry.hearts}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
