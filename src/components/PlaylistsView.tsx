import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Disc3,
  FolderHeart,
  Layers,
  Play,
  Plus,
  Repeat,
  Trash2,
  Waves,
  X,
} from 'lucide-react';
import type { CustomPlaylist, Track, TrackPlayStats } from '../types';
import type { ResolvedPlaylist, SmartPlaylistCategory } from '../lib/smartPlaylists';
import { formatTime } from '../lib/format';
import { Artwork } from './Artwork';

interface PlaylistsViewProps {
  allTracks: Track[];
  playlists: ResolvedPlaylist[];
  playStats: Record<string, TrackPlayStats>;
  customPlaylists: CustomPlaylist[];
  activeTrackId: string;
  initialSelectedPlaylistId?: string | null;
  onClearInitialSelected?: () => void;
  onSelectTrack: (track: Track, autoPlay: boolean) => void;
  onPlayPlaylist?: (track: Track) => void;
  onCreatePlaylist: (name: string) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onToggleTrackInPlaylist: (playlistId: string, trackId: string) => void;
}

const CATEGORY_TABS: { id: 'all' | SmartPlaylistCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'most-looped', label: 'Most Looped' },
  { id: 'instruments', label: 'Instruments' },
  { id: 'album-game', label: 'Albums & Games' },
  { id: 'custom', label: 'Custom' },
];

export function PlaylistCover({
  playlist,
  size = 'md',
}: {
  playlist: ResolvedPlaylist;
  size?: 'sm' | 'md' | 'lg';
}) {
  const dim =
    size === 'sm'
      ? 'h-12 w-12 rounded-lg'
      : size === 'lg'
        ? 'h-24 w-24 rounded-2xl md:h-40 md:w-40'
        : 'h-14 w-14 rounded-xl';

  const uniqueArtTracks = playlist.tracks.filter((t) => Boolean(t.artworkUrl)).slice(0, 4);

  if (uniqueArtTracks.length >= 4) {
    return (
      <div className={`grid shrink-0 grid-cols-2 grid-rows-2 overflow-hidden border border-white/[0.08] bg-[#1A1D24] ${dim}`}>
        {uniqueArtTracks.map((t) => (
          <Artwork key={t.id} track={t} size="sm" className="h-full w-full" />
        ))}
      </div>
    );
  }

  if (uniqueArtTracks.length >= 1) {
    return (
      <Artwork
        track={uniqueArtTracks[0]}
        size={size === 'lg' ? 'lg' : 'sm'}
        className={`shrink-0 border border-white/[0.08] ${dim}`}
      />
    );
  }

  const Icon =
    playlist.category === 'most-looped'
      ? Repeat
      : playlist.category === 'instruments'
        ? Waves
        : playlist.category === 'album-game'
          ? Disc3
          : FolderHeart;

  return (
    <div
      className={`flex shrink-0 items-center justify-center border border-white/[0.08] bg-[#1A1D24] ${dim}`}
      style={{
        backgroundImage: `radial-gradient(circle at 28% 24%, ${playlist.accentColor}38, transparent 66%)`,
      }}
    >
      <Icon
        size={size === 'lg' ? 32 : size === 'sm' ? 18 : 22}
        style={{ color: playlist.accentColor }}
      />
    </div>
  );
}

export function PlaylistsView({
  allTracks,
  playlists,
  playStats,
  customPlaylists,
  activeTrackId,
  initialSelectedPlaylistId,
  onClearInitialSelected,
  onSelectTrack,
  onPlayPlaylist,
  onCreatePlaylist,
  onDeletePlaylist,
  onToggleTrackInPlaylist,
}: PlaylistsViewProps) {
  const [category, setCategory] = useState<'all' | SmartPlaylistCategory>('all');
  const [selectedId, setSelectedId] = useState<string | null>(
    initialSelectedPlaylistId || null,
  );
  useEffect(() => {
    setSelectedId(initialSelectedPlaylistId || null);
  }, [initialSelectedPlaylistId]);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [showAddTracks, setShowAddTracks] = useState(false);

  const selectedPlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedId) || null,
    [playlists, selectedId],
  );

  const visiblePlaylists = useMemo(() => {
    if (category === 'all') return playlists;
    return playlists.filter((p) => p.category === category);
  }, [playlists, category]);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreatePlaylist(trimmed);
    setNewName('');
    setShowCreate(false);
    setCategory('custom');
  };

  // Detail View for a selected playlist
  if (selectedPlaylist) {
    const categoryLabel =
      selectedPlaylist.category === 'most-looped'
        ? 'Smart Playlist · Most Looped'
        : selectedPlaylist.category === 'instruments'
          ? 'Smart Playlist · Similar Instruments'
          : selectedPlaylist.category === 'album-game'
            ? 'Smart Playlist · Album / Game'
            : 'Custom Playlist';

    const customObj = selectedPlaylist.customId
      ? customPlaylists.find((c) => c.id === selectedPlaylist.customId)
      : undefined;

    return (
      <section className="mx-auto w-full max-w-[1000px] px-4 py-5 md:px-8 md:py-8 space-y-6">
        <button
          type="button"
          onClick={() => {
            setSelectedId(null);
            setShowAddTracks(false);
            onClearInitialSelected?.();
          }}
          className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-[#A1A5B0] transition-colors hover:text-[#F4F3EF]"
        >
          <ArrowLeft size={16} />
          <span>All Playlists</span>
        </button>

        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:gap-7">
          <PlaylistCover playlist={selectedPlaylist} size="lg" />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-xs font-medium text-[#A1A5B0]">{categoryLabel}</p>
            <h1 className="text-2xl font-semibold tracking-tight text-[#F4F3EF] md:text-3xl">
              {selectedPlaylist.name}
            </h1>
            <p className="text-sm text-[#A1A5B0]">
              {selectedPlaylist.subtitle} · {selectedPlaylist.tracks.length}{' '}
              {selectedPlaylist.tracks.length === 1 ? 'track' : 'tracks'}
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="button"
                disabled={selectedPlaylist.tracks.length === 0}
                onClick={() => {
                  const first = selectedPlaylist.tracks[0];
                  if (onPlayPlaylist) {
                    onPlayPlaylist(first);
                  } else {
                    onSelectTrack(first, true);
                  }
                }}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#E8553A] px-5 text-sm font-medium text-[#F4F3EF] transition-colors hover:bg-[#d6482f] disabled:opacity-40 whitespace-nowrap sm:min-h-[40px] sm:rounded-lg"
              >
                <Play size={15} fill="currentColor" />
                <span>Play Playlist</span>
              </button>

              {selectedPlaylist.isCustom && customObj && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowAddTracks((v) => !v)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#1E2128] px-4 text-sm font-medium text-[#F4F3EF] hover:bg-[#272B34] whitespace-nowrap sm:min-h-[40px] sm:rounded-lg"
                  >
                    <Plus size={15} />
                    <span>{showAddTracks ? 'Done Adding' : 'Add Tracks'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeletePlaylist(customObj.id);
                      setSelectedId(null);
                    }}
                    aria-label="Delete playlist"
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#1E2128] px-3.5 text-sm font-medium text-[#A1A5B0] hover:border-[#E8553A]/40 hover:text-[#E8553A] sm:min-h-[40px] sm:rounded-lg"
                  >
                    <Trash2 size={15} />
                    <span className="hidden sm:inline">Delete</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Inline Track Picker for Custom Playlists */}
        {showAddTracks && customObj && (
          <div className="rounded-xl border border-white/[0.08] bg-[#16181D] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[#F4F3EF]">
                Choose tracks for “{customObj.name}”
              </h2>
              <button
                type="button"
                onClick={() => setShowAddTracks(false)}
                className="p-1 text-[#A1A5B0] hover:text-[#F4F3EF]"
                aria-label="Close track picker"
              >
                <X size={16} />
              </button>
            </div>
            <div className="divide-y divide-white/[0.05]">
              {allTracks.filter((t) => t.source !== 'demo').length === 0 ? (
                <p className="py-4 text-center text-xs text-[#A1A5B0]">
                  Import local audio or sync pCloud songs to add them to playlists.
                </p>
              ) : (
                allTracks
                  .filter((t) => t.source !== 'demo')
                  .map((t) => {
                    const included = customObj.trackIds.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onToggleTrackInPlaylist(customObj.id, t.id)}
                        className="flex min-h-[52px] w-full items-center justify-between gap-3 py-2 text-left"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <Artwork track={t} size="sm" className="h-9 w-9 shrink-0 rounded-md" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-[#F4F3EF]">{t.title}</p>
                            <p className="truncate text-xs text-[#A1A5B0]">{t.artist}</p>
                          </div>
                        </div>
                        <span
                          className={`text-xs font-medium whitespace-nowrap ${
                            included ? 'text-[#3CB371]' : 'text-[#A1A5B0]'
                          }`}
                        >
                          {included ? 'Added' : 'Add'}
                        </span>
                      </button>
                    );
                  })
              )}
            </div>
          </div>
        )}

        {/* Track List */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#16181D] divide-y divide-white/[0.05] overflow-hidden md:rounded-xl">
          {selectedPlaylist.tracks.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-[#F4F3EF]">No tracks in this playlist yet</p>
              <p className="mt-1 text-xs text-[#A1A5B0]">
                Tap “Add Tracks” above to include songs from your library.
              </p>
            </div>
          ) : (
            selectedPlaylist.tracks.map((track, idx) => {
              const isActive = track.id === activeTrackId;
              const stats = playStats[track.id];
              const loopCount = stats?.loopCompletions || 0;
              return (
                <div
                  key={track.id}
                  onClick={() => onSelectTrack(track, true)}
                  className={`flex min-h-[64px] cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors ${
                    isActive ? 'bg-white/[0.05]' : 'hover:bg-white/[0.025] active:bg-white/[0.04]'
                  }`}
                >
                  <span className="font-mono-tabular w-5 shrink-0 text-center text-xs text-[#6F7480]">
                    {idx + 1}
                  </span>
                  <Artwork track={track} size="sm" className="h-11 w-11 shrink-0 rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate text-sm font-medium ${
                        isActive ? 'text-[#E8553A]' : 'text-[#F4F3EF]'
                      }`}
                    >
                      {track.title}
                    </p>
                    <p className="truncate text-xs text-[#A1A5B0]">
                      {track.artist}
                      {selectedPlaylist.category === 'most-looped'
                        ? ` · ${loopCount} ${loopCount === 1 ? 'loop' : 'loops'}`
                        : selectedPlaylist.category === 'instruments' && track.instruments?.length
                          ? ` · ${track.instruments.slice(0, 2).join(', ')}`
                          : track.album
                            ? ` · ${track.album}`
                            : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono-tabular text-xs text-[#6F7480]">
                      {track.duration > 0 ? formatTime(track.duration) : '—'}
                    </span>
                    {selectedPlaylist.isCustom && customObj && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleTrackInPlaylist(customObj.id, track.id);
                        }}
                        aria-label={`Remove ${track.title} from playlist`}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-[#6F7480] hover:text-[#E8553A]"
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto w-full max-w-[1200px] px-4 py-5 md:px-8 md:py-8 space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#F4F3EF] md:text-3xl">
            Playlists
          </h1>
          <p className="mt-1 text-xs text-[#A1A5B0] md:text-sm">
            Automatic smart collections grouped by loop count, instruments, and shared album or game.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#1E2128] px-4 py-2 text-sm font-medium text-[#F4F3EF] border border-white/[0.1] hover:bg-[#272B34] whitespace-nowrap shrink-0 sm:min-h-[40px] sm:rounded-lg"
        >
          <Plus size={16} />
          <span>New Playlist</span>
        </button>
      </div>

      {/* Inline New Playlist Creator */}
      {showCreate && (
        <form
          onSubmit={handleCreateSubmit}
          className="flex flex-col gap-2.5 rounded-xl border border-white/[0.1] bg-[#16181D] p-4 sm:flex-row"
        >
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Playlist name (e.g., Late Night Focus)"
            maxLength={60}
            autoFocus
            className="min-h-[44px] flex-1 rounded-lg border border-white/[0.1] bg-[#121419] px-3.5 text-sm text-[#F4F3EF] placeholder:text-[#6F7480] focus:border-[#E8553A] focus:outline-none sm:min-h-[40px]"
          />
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <button
              type="submit"
              className="min-h-[44px] rounded-lg bg-[#E8553A] px-4 text-sm font-medium text-[#F4F3EF] hover:bg-[#d6482f] sm:min-h-[40px]"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => {
                setShowCreate(false);
                setNewName('');
              }}
              className="min-h-[44px] rounded-lg border border-white/[0.08] bg-[#1E2128] px-4 text-sm font-medium text-[#A1A5B0] hover:text-[#F4F3EF] sm:min-h-[40px]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Filter Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto rounded-xl border border-white/[0.06] bg-[#16181D] p-1">
        {CATEGORY_TABS.map((tab) => {
          const active = category === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id)}
              className={`min-h-[38px] shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap sm:min-h-[32px] sm:rounded-md ${
                active ? 'bg-[#262A33] text-[#F4F3EF]' : 'text-[#A1A5B0] hover:text-[#F4F3EF]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Playlists Grid */}
      {visiblePlaylists.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.08] bg-[#16181D] px-6 py-12 text-center">
          <Layers size={24} className="mx-auto text-[#6F7480]" />
          <p className="mt-2.5 text-sm font-medium text-[#F4F3EF]">No playlists yet</p>
          <p className="mt-1 text-xs leading-relaxed text-[#A1A5B0]">
            {category === 'custom'
              ? 'Tap “New Playlist” above to organize your favorite loop tracks.'
              : 'Smart playlists only include your own music. Import local audio files or sync your pCloud library to populate Most Looped, Similar Instruments, and Album / Game groups.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visiblePlaylists.map((playlist) => {
            const typeText =
              playlist.category === 'most-looped'
                ? 'Most Looped'
                : playlist.category === 'instruments'
                  ? 'Similar Instruments'
                  : playlist.category === 'album-game'
                    ? 'Album / Game'
                    : 'Custom';
            return (
              <button
                key={playlist.id}
                type="button"
                onClick={() => setSelectedId(playlist.id)}
                className="group flex min-h-[84px] items-center gap-3.5 rounded-2xl border border-white/[0.07] bg-[#16181D] p-3.5 text-left transition-colors hover:border-white/[0.14] hover:bg-[#1B1E25] active:bg-[#1F232B]"
              >
                <PlaylistCover playlist={playlist} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-medium" style={{ color: playlist.accentColor }}>
                    {typeText}
                  </p>
                  <p className="mt-0.5 truncate text-sm font-semibold text-[#F4F3EF]">
                    {playlist.name}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-[#A1A5B0]">
                    {playlist.detailText}
                  </p>
                </div>
                <ChevronRight
                  size={17}
                  className="shrink-0 text-[#6F7480] transition-transform group-hover:translate-x-0.5 group-hover:text-[#F4F3EF]"
                />
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
