import { useMemo, useState } from 'react';
import { Pause, Pencil, Play, Repeat, Search, Trash2, Upload } from 'lucide-react';
import type { LoopSettings, Track, TrackSource } from '../types';
import { formatTime } from '../lib/format';
import { Artwork } from './Artwork';
import { EditTrackModal } from './EditTrackModal';

interface LibraryViewProps {
  tracks: Track[];
  activeTrackId: string;
  isPlaying: boolean;
  getLoopSettings: (track: Track) => LoopSettings;
  onSelectTrack: (track: Track, autoPlay: boolean) => void;
  onUpdateTrackInfo: (
    trackId: string,
    info: { title: string; artist: string; album: string; artworkUrl: string | null },
  ) => void;
  onDeleteLocalTrack: (trackId: string) => void;
  onUploadFiles: (files: FileList) => void;
}

const SOURCE_FILTERS: { id: 'all' | TrackSource; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'demo', label: 'Built-In' },
  { id: 'local', label: 'Local' },
  { id: 'pcloud', label: 'pCloud' },
];

export function LibraryView({
  tracks,
  activeTrackId,
  isPlaying,
  getLoopSettings,
  onSelectTrack,
  onUpdateTrackInfo,
  onDeleteLocalTrack,
  onUploadFiles,
}: LibraryViewProps) {
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | TrackSource>('all');
  const [isDragging, setIsDragging] = useState(false);
  const [editingTrack, setEditingTrack] = useState<Track | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tracks.filter((t) => {
      if (sourceFilter !== 'all' && t.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q)
      );
    });
  }, [tracks, query, sourceFilter]);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onUploadFiles(e.dataTransfer.files);
    }
  };

  return (
    <section
      className="mx-auto w-full max-w-[1200px] px-4 py-5 md:px-8 md:py-8"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      <div className="mb-5 flex flex-col gap-3 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#F4F3EF] md:text-3xl">
            Library
          </h1>
          <p className="mt-1 text-xs text-[#A1A5B0] md:text-sm">
            {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'} with saved loop points and fade timings.
          </p>
        </div>

        <label className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#1E2128] px-4 py-2.5 text-sm font-medium text-[#F4F3EF] border border-white/[0.1] transition-colors hover:bg-[#272B34] whitespace-nowrap shrink-0 sm:min-h-[40px] sm:rounded-lg">
          <Upload size={16} />
          <span>Import Audio Files</span>
          <input
            type="file"
            accept="audio/*"
            multiple
            className="sr-only"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onUploadFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
        </label>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="mb-4 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-[#16181D] p-1 border border-white/[0.06] sm:flex sm:rounded-lg">
          {SOURCE_FILTERS.map((f) => {
            const active = sourceFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setSourceFilter(f.id)}
                className={`min-h-[38px] px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap sm:min-h-[32px] sm:px-3 sm:rounded-md ${
                  active
                    ? 'bg-[#262A33] text-[#F4F3EF]'
                    : 'text-[#A1A5B0] hover:text-[#F4F3EF]'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            size={15}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6F7480]"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tracks or artists..."
            className="min-h-[44px] w-full rounded-xl border border-white/[0.08] bg-[#16181D] py-2 pl-10 pr-3 text-sm text-[#F4F3EF] placeholder:text-[#6F7480] focus:border-[#E8553A] focus:outline-none sm:min-h-[38px] sm:rounded-lg"
          />
        </div>
      </div>

      {isDragging && (
        <div className="mb-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-[#E8553A] bg-[#E8553A]/10 py-10 text-center">
          <Upload size={24} className="text-[#E8553A]" />
          <p className="mt-2 text-sm font-medium text-[#F4F3EF]">
            Drop audio files to add them to your library
          </p>
          <p className="mt-0.5 text-xs text-[#A1A5B0]">MP3, WAV, FLAC, OGG, M4A, AAC</p>
        </div>
      )}

      {/* Mobile Touch Card List */}
      <div className="space-y-2 sm:hidden">
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#16181D] px-5 py-12 text-center">
            <p className="text-sm font-medium text-[#F4F3EF]">No tracks match your filter</p>
            <p className="mt-1 text-xs text-[#A1A5B0]">
              Import local audio files or sync your pCloud music folder.
            </p>
          </div>
        ) : (
          filtered.map((track) => {
            const isActive = track.id === activeTrackId;
            const cfg = getLoopSettings(track);
            const sourceLabel =
              track.source === 'demo'
                ? 'Built-In'
                : track.source === 'pcloud'
                  ? 'pCloud'
                  : 'Local';
            return (
              <div
                key={track.id}
                onClick={() => onSelectTrack(track, true)}
                className={`flex min-h-[68px] cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors ${
                  isActive
                    ? 'border-[#E8553A]/45 bg-[#1C1F26]'
                    : 'border-white/[0.06] bg-[#16181D] active:bg-[#1E2128]'
                }`}
              >
                <div className="relative h-12 w-12 shrink-0">
                  <Artwork track={track} size="sm" className="h-12 w-12 rounded-lg" />
                  {isActive && (
                    <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/50">
                      {isPlaying ? (
                        <Pause size={16} className="text-[#F4F3EF]" fill="currentColor" />
                      ) : (
                        <Play size={16} className="translate-x-0.5 text-[#F4F3EF]" fill="currentColor" />
                      )}
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p
                    className={`truncate text-sm font-medium ${
                      isActive ? 'text-[#E8553A]' : 'text-[#F4F3EF]'
                    }`}
                  >
                    {track.title}
                  </p>
                  <p className="truncate text-xs text-[#A1A5B0]">
                    {track.artist ? `${track.artist} · ` : ''}
                    {sourceLabel}
                  </p>
                  <div className="font-mono-tabular mt-1 flex items-center gap-2 text-[11px] text-[#6F7480]">
                    {cfg.loopEnabled && cfg.extendPreset !== 'once' ? (
                      <span className="inline-flex items-center gap-1 text-[#3CB371]">
                        <Repeat size={10} />
                        {formatTime(cfg.loopStart)}–{formatTime(cfg.loopEnd)}
                      </span>
                    ) : (
                      <span>Play once</span>
                    )}
                  </div>
                </div>

                <div
                  className="flex shrink-0 flex-col items-end gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <span className="font-mono-tabular text-[11px] text-[#6F7480]">
                    {track.duration > 0 ? formatTime(track.duration) : '—'}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setEditingTrack(track)}
                      aria-label={`Edit info for ${track.title}`}
                      title="Edit song info"
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-[#A1A5B0] active:bg-white/[0.08] active:text-[#F4F3EF]"
                    >
                      <Pencil size={15} />
                    </button>
                    {track.source === 'local' && (
                      <button
                        type="button"
                        onClick={() => onDeleteLocalTrack(track.id)}
                        aria-label={`Remove ${track.title}`}
                        title="Delete track"
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-[#6F7480] active:bg-[#E8553A]/15 active:text-[#E8553A]"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop / Tablet Clean Data Table */}
      <div className="hidden overflow-x-auto rounded-xl border border-white/[0.08] bg-[#16181D] sm:block">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <p className="text-sm font-medium text-[#F4F3EF]">No tracks match your filter</p>
            <p className="mt-1 text-xs text-[#A1A5B0]">
              Import local audio files or sync your pCloud music folder to grow your library.
            </p>
          </div>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-white/[0.08] text-xs font-medium text-[#6F7480]">
                <th className="py-3 pl-4 pr-3 font-medium">Track</th>
                <th className="hidden py-3 px-3 font-medium md:table-cell">Source</th>
                <th className="py-3 px-3 font-medium">Loop Window</th>
                <th className="py-3 px-3 text-right font-medium">Length</th>
                <th className="py-3 pl-3 pr-4 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((track) => {
                const isActive = track.id === activeTrackId;
                const cfg = getLoopSettings(track);
                const sourceLabel =
                  track.source === 'demo'
                    ? 'Built-In'
                    : track.source === 'pcloud'
                      ? 'pCloud'
                      : 'Local';
                return (
                  <tr
                    key={track.id}
                    onClick={() => onSelectTrack(track, true)}
                    className={`group cursor-pointer border-b border-white/[0.05] last:border-b-0 transition-colors ${
                      isActive ? 'bg-white/[0.045]' : 'hover:bg-white/[0.025]'
                    }`}
                  >
                    <td className="py-3 pl-4 pr-3">
                      <div className="flex items-center gap-3 min-w-[200px]">
                        <div className="relative h-10 w-10 shrink-0">
                          <Artwork track={track} size="sm" className="h-10 w-10 rounded-md" />
                          <div
                            className={`absolute inset-0 flex items-center justify-center rounded-md bg-black/55 transition-opacity ${
                              isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                            }`}
                          >
                            {isActive && isPlaying ? (
                              <Pause size={15} className="text-[#F4F3EF]" fill="currentColor" />
                            ) : (
                              <Play size={15} className="translate-x-0.5 text-[#F4F3EF]" fill="currentColor" />
                            )}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <p
                            className={`truncate text-sm font-medium ${
                              isActive ? 'text-[#E8553A]' : 'text-[#F4F3EF]'
                            }`}
                          >
                            {track.title}
                          </p>
                          <p className="truncate text-xs text-[#A1A5B0]">
                            {track.artist || (track.album ? '' : 'Unknown Artist')}
                            {track.artist && track.album ? ' · ' : ''}
                            {track.album}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="hidden py-3 px-3 text-xs text-[#A1A5B0] md:table-cell whitespace-nowrap">
                      {sourceLabel}
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      {cfg.loopEnabled && cfg.extendPreset !== 'once' ? (
                        <span className="font-mono-tabular inline-flex items-center gap-1.5 text-xs text-[#A1A5B0]">
                          <Repeat size={12} className="text-[#3CB371]" />
                          {formatTime(cfg.loopStart, true)} – {formatTime(cfg.loopEnd, true)}
                        </span>
                      ) : (
                        <span className="text-xs text-[#6F7480]">Play Once</span>
                      )}
                    </td>

                    <td className="py-3 px-3 text-right font-mono-tabular text-xs text-[#A1A5B0] whitespace-nowrap">
                      {track.duration > 0 ? formatTime(track.duration) : '—'}
                    </td>

                    <td
                      className="py-3 pl-3 pr-4 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectTrack(track, false)}
                          className="rounded-md px-2.5 py-1.5 text-xs font-medium text-[#A1A5B0] transition-colors hover:bg-white/[0.06] hover:text-[#F4F3EF]"
                        >
                          Edit Loop
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTrack(track)}
                          aria-label={`Edit info for ${track.title}`}
                          title="Edit song info"
                          className="rounded-md p-1.5 text-[#A1A5B0] transition-colors hover:bg-white/[0.08] hover:text-[#F4F3EF]"
                        >
                          <Pencil size={14} />
                        </button>
                        {track.source === 'local' && (
                          <button
                            type="button"
                            onClick={() => onDeleteLocalTrack(track.id)}
                            aria-label={`Remove ${track.title}`}
                            title="Delete track"
                            className="rounded-md p-1.5 text-[#6F7480] transition-colors hover:bg-[#E8553A]/15 hover:text-[#E8553A]"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <EditTrackModal
        track={editingTrack}
        onClose={() => setEditingTrack(null)}
        onSave={onUpdateTrackInfo}
      />
    </section>
  );
}
