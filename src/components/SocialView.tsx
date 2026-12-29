import { useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  Cloud,
  Disc3,
  Eye,
  EyeOff,
  Heart,
  Layers,
  ListMusic,
  Lock,
  Play,
  Radio,
  RefreshCw,
  ShoppingBag,
  Star,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  IncomingJamRequest,
  OutgoingJamState,
  SocialActivityMenu,
  SocialPCloudBacking,
  SocialUser,
} from '../types';
import { getUsernameStyle } from '../lib/cosmetics';
import { AvatarWithBorder } from './AvatarWithBorder';

interface SocialViewProps {
  users: SocialUser[];
  currentUserId: string;
  isLoading: boolean;
  pcloudBacking: SocialPCloudBacking;
  lastSyncedAt: number | null;
  pcloudConnected: boolean;
  jamStates: Record<string, OutgoingJamState>;
  incomingJamRequests: IncomingJamRequest[];
  respondingJamId: string | null;
  onRefresh: () => void;
  onBindPCloud: () => Promise<void>;
  onOpenInvite: () => void;
  onRecoverProfile: (userId: string, pin: string) => Promise<{ ok: boolean; error?: string }>;
  onRequestJam: (hostUser: SocialUser) => void;
  onRespondJamRequest: (request: IncomingJamRequest, accept: boolean) => void;
}

const SNOOZE_AFTER_MS = 5 * 60 * 1000;

interface ResolvedSocialStatus {
  kind: 'awake' | 'vibing' | 'away' | 'snoozing';
  label: string;
  color: string;
  shape: 'circle' | 'play';
}

function resolveUserStatus(user: SocialUser, nowMs: number): ResolvedSocialStatus {
  if (user.isOnline) {
    if (user.isPlaying && user.playingTitle) {
      return {
        kind: 'vibing',
        label: `Vibing to ${user.playingTitle}`,
        color: '#A855F7',
        shape: 'play',
      };
    }
    return {
      kind: 'awake',
      label: 'Awake',
      color: '#3CB371',
      shape: user.isPlaylistPlay ? 'play' : 'circle',
    };
  }

  const offlineSince = user.offlineAt ?? user.lastSeenAt;
  const offlineElapsed = Math.max(0, nowMs - offlineSince);
  if (offlineElapsed >= SNOOZE_AFTER_MS) {
    return {
      kind: 'snoozing',
      label: 'Snoozing',
      color: '#EF4444',
      shape: 'circle',
    };
  }

  return {
    kind: 'away',
    label: 'Away',
    color: '#FACC15',
    shape: 'circle',
  };
}

function getActiveMenuInfo(menu?: SocialActivityMenu | null) {
  switch (menu) {
    case 'player':
      return { label: 'Player', Icon: Disc3 };
    case 'library':
      return { label: 'Library', Icon: ListMusic };
    case 'social':
      return { label: 'Social', Icon: Users };
    case 'playlists':
      return { label: 'Playlists', Icon: Layers };
    case 'cloud':
      return { label: 'Cloud', Icon: Cloud };
    case 'shop':
      return { label: 'Shop', Icon: ShoppingBag };
    case 'profile':
      return { label: 'Profile', Icon: User };
    default:
      return null;
  }
}

function StatusAvatarBadge({
  status,
  activeMenu,
  borderBg,
  size = 'sm',
}: {
  status: ResolvedSocialStatus;
  activeMenu?: SocialActivityMenu | null;
  borderBg: string;
  size?: 'sm' | 'lg';
}) {
  const menuInfo = status.kind === 'awake' || status.kind === 'vibing' ? getActiveMenuInfo(activeMenu) : null;
  const statusIconSize = size === 'lg' ? 17 : 13;
  const menuIconSize = size === 'lg' ? 13 : 10;

  return (
    <span
      className={`absolute flex items-center gap-[1px] ${
        size === 'lg' ? '-bottom-1 -right-2' : '-bottom-1 -right-2'
      }`}
    >
      {status.shape === 'play' ? (
        <span
          className={`flex items-center justify-center rounded-full border-2 ${
            size === 'lg' ? 'h-6 w-6' : 'h-4 w-4'
          }`}
          style={{ backgroundColor: borderBg, borderColor: borderBg }}
          aria-label={status.label}
          title={status.label}
        >
          <Play
            size={statusIconSize}
            fill={status.color}
            color={status.color}
            className="translate-x-[0.5px]"
          />
        </span>
      ) : (
        <span
          className={`rounded-full border-2 ${
            size === 'lg' ? 'h-4 w-4' : 'h-3 w-3'
          }`}
          style={{ backgroundColor: status.color, borderColor: borderBg }}
          aria-label={status.label}
          title={status.label}
        />
      )}

      {menuInfo && (
        <span
          className={`flex items-center justify-center rounded-full border-2 bg-[#16181D] text-[#F4F3EF] ${
            size === 'lg' ? 'h-6 w-6' : 'h-[18px] w-[18px]'
          }`}
          style={{ borderColor: borderBg }}
          aria-label={`Viewing ${menuInfo.label}`}
          title={`Viewing ${menuInfo.label}`}
        >
          <menuInfo.Icon size={menuIconSize} strokeWidth={2.2} />
        </span>
      )}
    </span>
  );
}

export function SocialView({
  users,
  currentUserId,
  isLoading,
  pcloudBacking,
  lastSyncedAt,
  pcloudConnected,
  jamStates,
  incomingJamRequests,
  respondingJamId,
  onRefresh,
  onBindPCloud,
  onOpenInvite,
  onRecoverProfile,
  onRequestJam,
  onRespondJamRequest,
}: SocialViewProps) {
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [invitesOpen, setInvitesOpen] = useState(false);
  const [failedArtKeys, setFailedArtKeys] = useState<Record<string, boolean>>({});
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [recoverPin, setRecoverPin] = useState('');
  const [showRecoverPin, setShowRecoverPin] = useState(false);
  const [recoverLoading, setRecoverLoading] = useState(false);
  const [recoverError, setRecoverError] = useState<string | null>(null);
  const [bindingPCloud, setBindingPCloud] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Advance local clock every 10s so Away -> Snoozing updates promptly at 5 minutes
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 10_000);
    return () => window.clearInterval(timer);
  }, []);

  const sortedUsers = useMemo(() => {
    return [...users].sort((a, b) => {
      if (b.totalHearts !== a.totalHearts) return b.totalHearts - a.totalHearts;
      const nameCmp = a.username.localeCompare(b.username);
      if (nameCmp !== 0) return nameCmp;
      return a.userId.localeCompare(b.userId);
    });
  }, [users]);

  const selectedUser = selectedUserId
    ? sortedUsers.find((u) => u.userId === selectedUserId) ?? null
    : null;

  useEffect(() => {
    setRecoverOpen(false);
    setRecoverPin('');
    setRecoverError(null);
    setShowRecoverPin(false);
  }, [selectedUserId]);

  useEffect(() => {
    if (!selectedUser && !invitesOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (invitesOpen) setInvitesOpen(false);
        else setSelectedUserId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedUser, invitesOpen]);

  const awakeCount = sortedUsers.filter((u) => u.isOnline).length;

  const handleBindClick = async () => {
    setBindingPCloud(true);
    setNotice(null);
    try {
      await onBindPCloud();
      setNotice('Synced Social profiles with pCloud.');
    } finally {
      setBindingPCloud(false);
    }
  };

  const handleRecoverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    setRecoverError(null);
    const digits = recoverPin.replace(/\D/g, '');
    if (!/^\d{6,12}$/.test(digits)) {
      setRecoverError('Enter a 6 to 12 digit PIN.');
      return;
    }
    setRecoverLoading(true);
    try {
      const result = await onRecoverProfile(selectedUser.userId, digits);
      if (result.ok) {
        setNotice(`Resumed profile "${selectedUser.username}".`);
        setSelectedUserId(null);
      } else {
        setRecoverError(result.error || 'Incorrect PIN.');
      }
    } finally {
      setRecoverLoading(false);
    }
  };

  const selectedStatus = selectedUser ? resolveUserStatus(selectedUser, nowMs) : null;

  return (
    <section className="mx-auto w-full max-w-2xl px-4 py-5 md:px-8 md:py-8">
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-[#F4F3EF] md:text-2xl">
            Social
          </h1>
          <p className="mt-0.5 text-xs text-[#A1A5B0]">
            {sortedUsers.length === 0
              ? 'No active profiles yet'
              : `${awakeCount} awake · ${sortedUsers.length} ${sortedUsers.length === 1 ? 'listener' : 'listeners'}`}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {(incomingJamRequests.length > 0 || invitesOpen) && (
            <button
              type="button"
              onClick={() => setInvitesOpen(true)}
              aria-label={`Join Jam requests (${incomingJamRequests.length})`}
              title="Join Jam requests"
              className="relative flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#C084FC]/50 bg-[#A855F7] px-2.5 text-xs font-semibold text-[#F4F3EF] shadow-lg shadow-[#A855F7]/25 transition-colors hover:bg-[#9333EA]"
            >
              <Users size={15} />
              {incomingJamRequests.length > 0 && (
                <span className="font-mono-tabular text-[11px] leading-none">
                  {incomingJamRequests.length}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh active users"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] bg-[#16181D] text-[#A1A5B0] transition-colors hover:bg-[#1E2128] hover:text-[#F4F3EF]"
          >
            <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            onClick={onOpenInvite}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#E8553A] px-3 text-xs font-medium text-[#F4F3EF] transition-colors hover:bg-[#d6482f]"
          >
            <UserPlus size={14} />
            <span>Invite</span>
          </button>
        </div>
      </div>

      {/* Subtle pCloud shared DB status line */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#8C919E]">
        <div className="flex items-center gap-1.5">
          <Cloud
            size={13}
            className={pcloudBacking === 'none' ? 'text-[#6F7480]' : 'text-[#3CB371]'}
          />
          <span>
            {pcloudBacking === 'none'
              ? 'Saved in server memory until pCloud is connected'
              : lastSyncedAt
                ? `Backed by pCloud · synced ${new Date(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                : 'Backed by pCloud'}
          </span>
        </div>

        {pcloudConnected && (
          <button
            type="button"
            onClick={() => void handleBindClick()}
            disabled={bindingPCloud}
            className="text-xs font-medium text-[#F4F3EF] underline-offset-2 hover:underline disabled:opacity-50"
          >
            {bindingPCloud ? 'Syncing...' : pcloudBacking === 'none' ? 'Use pCloud DB' : 'Sync pCloud'}
          </button>
        )}
      </div>

      {notice && (
        <p className="mt-3 rounded-xl border border-[#3CB371]/25 bg-[#3CB371]/10 px-3 py-2 text-xs text-[#3CB371]">
          {notice}
        </p>
      )}

      {sortedUsers.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-white/[0.07] bg-[#16181D] px-6 py-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#1E2128] text-[#A1A5B0]">
            <User size={22} />
          </div>
          <p className="mt-4 text-sm font-medium text-[#F4F3EF]">
            No other profiles online yet
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-[#A1A5B0]">
            Invite friends with the QR code so they can join with their own profile and earn hearts.
          </p>
          <button
            type="button"
            onClick={onOpenInvite}
            className="mt-5 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#E8553A] px-4 text-sm font-medium text-[#F4F3EF] transition-colors hover:bg-[#d6482f]"
          >
            <UserPlus size={15} />
            <span>Share Invite QR</span>
          </button>
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-white/[0.06]">
          {sortedUsers.map((user) => {
            const isMe = user.userId === currentUserId;
            const status = resolveUserStatus(user, nowMs);
            return (
              <li key={user.userId}>
                <button
                  type="button"
                  onClick={() => setSelectedUserId(user.userId)}
                  className="flex w-full items-center gap-4 rounded-xl px-2 py-3 text-left transition-colors hover:bg-white/[0.04] active:bg-white/[0.06]"
                >
                  <div className="relative h-12 w-12 shrink-0">
                    <AvatarWithBorder
                      avatarDataUrl={user.avatarDataUrl}
                      username={user.username}
                      borderId={user.avatarBorder}
                      borderColor={user.avatarBorderColor}
                      size="sm"
                    />
                    <StatusAvatarBadge
                      status={status}
                      activeMenu={user.activeMenu}
                      borderBg="#0E0F12"
                      size="sm"
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p
                        className="truncate text-sm font-semibold text-[#F4F3EF]"
                        style={getUsernameStyle(user.usernameFont, user.usernameColor)}
                      >
                        {user.username}
                      </p>
                      {user.hasPin && (
                        <Lock size={11} className="shrink-0 text-[#6F7480]" aria-label="PIN protected" />
                      )}
                      {isMe && (
                        <span className="shrink-0 text-[11px] font-medium text-[#6F7480]">
                          You
                        </span>
                      )}
                    </div>
                    <p
                      className="mt-0.5 truncate text-xs font-medium"
                      style={{ color: status.color }}
                    >
                      {status.label}
                    </p>
                  </div>

                  <div className="font-mono-tabular flex shrink-0 items-center gap-3 text-sm font-medium text-[#F4F3EF]">
                    <span className="inline-flex items-center gap-1">
                      <Star size={13} className="text-[#FACC15]" fill="#FACC15" />
                      <span>{user.totalStars ?? 0}</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Heart size={14} className="text-[#FF3B5C]" fill="#FF3B5C" />
                      <span>{user.totalHearts}</span>
                    </span>
                  </div>

                  <ChevronRight size={16} className="shrink-0 text-[#6F7480]" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {/* User Detail Sheet showing earned hearts, hearted songs, and PIN recovery */}
      {selectedUser && selectedStatus && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="social-user-title"
          onClick={() => setSelectedUserId(null)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-3xl border border-white/[0.1] bg-[#16181D] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-white/[0.14] sm:hidden" />

            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] pb-4">
              <h2 id="social-user-title" className="text-base font-semibold text-[#F4F3EF]">
                Profile
              </h2>
              <button
                type="button"
                onClick={() => setSelectedUserId(null)}
                aria-label="Close profile"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#A1A5B0] transition-colors hover:bg-white/[0.06] hover:text-[#F4F3EF]"
              >
                <X size={18} />
              </button>
            </div>

            <div className="overflow-y-auto pt-5">
              <div className="flex flex-col items-center border-b border-white/[0.08] pb-5 text-center">
                <div className="relative h-24 w-24">
                  <AvatarWithBorder
                    avatarDataUrl={selectedUser.avatarDataUrl}
                    username={selectedUser.username}
                    borderId={selectedUser.avatarBorder}
                    borderColor={selectedUser.avatarBorderColor}
                    size="lg"
                  />
                  <StatusAvatarBadge
                    status={selectedStatus}
                    activeMenu={selectedUser.activeMenu}
                    borderBg="#16181D"
                    size="lg"
                  />
                </div>

                <h3
                  className="mt-4 text-lg font-semibold tracking-tight text-[#F4F3EF]"
                  style={getUsernameStyle(selectedUser.usernameFont, selectedUser.usernameColor)}
                >
                  {selectedUser.username}
                </h3>
                {(() => {
                  const jam = jamStates[selectedUser.userId];
                  const canJoin =
                    selectedStatus.kind === 'vibing' && selectedUser.userId !== currentUserId;
                  const isBusy = jam?.status === 'requesting' || jam?.status === 'waiting';
                  return (
                    <div className="mt-1 flex flex-col items-center gap-1.5">
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <p
                          className="max-w-[230px] truncate text-xs font-medium"
                          style={{ color: selectedStatus.color }}
                        >
                          {selectedStatus.label}
                        </p>
                        {canJoin && (
                          <button
                            type="button"
                            disabled={isBusy || jam?.status === 'accepted'}
                            onClick={() => onRequestJam(selectedUser)}
                            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                              isBusy
                                ? 'border border-[#A855F7]/35 bg-[#A855F7]/15 text-[#D8B4FE]'
                                : 'bg-[#A855F7] text-[#F4F3EF] hover:bg-[#9333EA] active:scale-[0.97]'
                            } disabled:cursor-default`}
                          >
                            <Radio size={12} />
                            <span>
                              {jam?.status === 'requesting'
                                ? 'Sending...'
                                : jam?.status === 'waiting'
                                  ? 'Waiting...'
                                  : jam?.status === 'accepted'
                                    ? 'Joining...'
                                    : 'Join Jam'}
                            </span>
                          </button>
                        )}
                      </div>
                      {jam?.status === 'declined' && (
                        <p className="text-[11px] text-[#E5A93C]">
                          Host declined the Jam request.
                        </p>
                      )}
                      {jam?.status === 'error' && jam.error && (
                        <p className="text-[11px] text-[#E5A93C]">{jam.error}</p>
                      )}
                    </div>
                  );
                })()}

                <div className="mt-3 flex flex-wrap items-center justify-center gap-5">
                  <div className="flex items-center gap-1.5">
                    <Heart size={17} className="text-[#FF3B5C]" fill="#FF3B5C" />
                    <span className="font-mono-tabular text-xl font-semibold leading-none text-[#F4F3EF]">
                      {selectedUser.totalHearts}
                    </span>
                    <span className="text-xs text-[#A1A5B0]">
                      {selectedUser.totalHearts === 1 ? 'heart' : 'hearts'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Star size={17} className="text-[#FACC15]" fill="#FACC15" />
                    <span className="font-mono-tabular text-xl font-semibold leading-none text-[#F4F3EF]">
                      {selectedUser.totalStars ?? 0}
                    </span>
                    <span className="text-xs text-[#A1A5B0]">
                      {(selectedUser.totalStars ?? 0) === 1 ? 'star' : 'stars'}
                    </span>
                  </div>
                </div>

                {/* Recover this profile with PIN if it belongs to a returning user */}
                {selectedUser.hasPin && selectedUser.userId !== currentUserId && (
                  <div className="mt-4 w-full max-w-xs">
                    {!recoverOpen ? (
                      <button
                        type="button"
                        onClick={() => {
                          setRecoverError(null);
                          setRecoverOpen(true);
                        }}
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#0E0F12]/70 px-3.5 text-xs font-medium text-[#F4F3EF] transition-colors hover:bg-[#1E2128]"
                      >
                        <Lock size={13} className="text-[#A1A5B0]" />
                        <span>Is this you? Resume with PIN</span>
                      </button>
                    ) : (
                      <form
                        onSubmit={(e) => void handleRecoverSubmit(e)}
                        className="rounded-xl border border-white/[0.1] bg-[#0E0F12]/80 p-3 text-left"
                      >
                        <p className="text-[11px] text-[#A1A5B0]">
                          Enter your recovery PIN to resume this profile on this device.
                        </p>
                        <div className="mt-2 flex items-center gap-2">
                          <div className="relative flex-1">
                            <input
                              type={showRecoverPin ? 'text' : 'password'}
                              inputMode="numeric"
                              pattern="[0-9]*"
                              maxLength={12}
                              value={recoverPin}
                              onChange={(e) => setRecoverPin(e.target.value.replace(/\D/g, ''))}
                              placeholder="6–12 digit PIN"
                              aria-label="Recovery PIN"
                              className="font-mono-tabular h-9 w-full rounded-lg border border-white/[0.14] bg-[#16181D] pl-3 pr-9 text-sm text-[#F4F3EF] outline-none focus:border-[#E8553A]"
                            />
                            <button
                              type="button"
                              onClick={() => setShowRecoverPin((v) => !v)}
                              aria-label={showRecoverPin ? 'Hide PIN' : 'Show PIN'}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#6F7480] hover:text-[#F4F3EF]"
                            >
                              {showRecoverPin ? <EyeOff size={15} /> : <Eye size={15} />}
                            </button>
                          </div>
                          <button
                            type="submit"
                            disabled={recoverLoading}
                            className="h-9 shrink-0 rounded-lg bg-[#E8553A] px-3 text-xs font-semibold text-[#F4F3EF] hover:bg-[#d6482f] disabled:opacity-50"
                          >
                            {recoverLoading ? '...' : 'Resume'}
                          </button>
                        </div>
                        {recoverError && (
                          <p className="mt-2 text-xs text-[#E5A93C]">{recoverError}</p>
                        )}
                      </form>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-4">
                <div className="mb-2.5 flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[#6F7480]">
                    Hearted Songs
                  </h4>
                  {selectedUser.heartedSongs.length > 0 && (
                    <span className="font-mono-tabular text-xs text-[#6F7480]">
                      {selectedUser.heartedSongs.length}
                    </span>
                  )}
                </div>

                {selectedUser.heartedSongs.length === 0 ? (
                  <div className="rounded-xl border border-white/[0.06] bg-[#0E0F12]/60 px-4 py-7 text-center">
                    <p className="text-sm font-medium text-[#A1A5B0]">
                      No hearts earned yet
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-white/[0.06]">
                    {selectedUser.heartedSongs.map((entry) => {
                      const artKey = `${selectedUser.userId}:${entry.trackKey}`;
                      const showArt = Boolean(entry.artworkUrl) && !failedArtKeys[artKey];
                      return (
                        <li key={entry.trackKey} className="flex items-center gap-3 py-2.5">
                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-white/[0.08] bg-[#0E0F12]">
                            {showArt ? (
                              <img
                                src={entry.artworkUrl!}
                                alt={`${entry.title} art`}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setFailedArtKeys((prev) => ({ ...prev, [artKey]: true }))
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
      )}
      {/* Jam Invites Modal */}
      {invitesOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="jam-invites-title"
          onClick={() => setInvitesOpen(false)}
        >
          <div
            className="flex max-h-[80vh] w-full max-w-md flex-col rounded-t-3xl border border-white/[0.1] bg-[#16181D] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-white/[0.14] sm:hidden" />

            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] pb-4">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#A855F7]/20 text-[#C084FC]">
                  <Users size={15} />
                </span>
                <h2 id="jam-invites-title" className="text-base font-semibold text-[#F4F3EF]">
                  Jam Invites
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setInvitesOpen(false)}
                aria-label="Close invites"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#A1A5B0] transition-colors hover:bg-white/[0.06] hover:text-[#F4F3EF]"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 overflow-y-auto">
              {incomingJamRequests.length === 0 ? (
                <div className="rounded-xl border border-white/[0.06] bg-[#0E0F12]/60 px-4 py-8 text-center">
                  <p className="text-sm font-medium text-[#A1A5B0]">No pending Jam requests</p>
                </div>
              ) : (
                <ul className="divide-y divide-white/[0.06]">
                  {incomingJamRequests.map((req) => {
                    const busy = respondingJamId === req.requestId;
                    return (
                      <li
                        key={req.requestId}
                        className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="relative h-10 w-10 shrink-0">
                            <AvatarWithBorder
                              avatarDataUrl={req.requesterAvatarDataUrl}
                              username={req.requesterUsername}
                              size="sm"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[#F4F3EF]">
                              {req.requesterUsername}
                            </p>
                            <p className="flex items-center gap-1 text-xs text-[#C084FC]">
                              <Radio size={11} className="shrink-0" />
                              <span className="truncate">Wants to join your Jam</span>
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onRespondJamRequest(req, false)}
                            className="min-h-[38px] rounded-xl border border-white/[0.12] bg-[#1E2128] px-3 text-xs font-medium text-[#A1A5B0] transition-colors hover:bg-[#272B34] hover:text-[#F4F3EF] disabled:opacity-50"
                          >
                            Deny
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onRespondJamRequest(req, true)}
                            className="min-h-[38px] rounded-xl bg-[#3CB371] px-3.5 text-xs font-semibold text-[#0E0F12] transition-colors hover:bg-[#35a165] disabled:opacity-50"
                          >
                            {busy ? '...' : 'Accept'}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
