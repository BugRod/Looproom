import { useEffect, useRef, useState } from 'react';
import { Disc3, ImagePlus, Trash2, X } from 'lucide-react';
import type { Track } from '../types';

interface EditTrackModalProps {
  track: Track | null;
  onClose: () => void;
  onSave: (
    trackId: string,
    info: {
      title: string;
      artist: string;
      album: string;
      artworkUrl: string | null;
    },
  ) => void;
}

const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

async function cropAlbumArtToDataUrl(file: File): Promise<string | null> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) return null;
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = objectUrl;
    });

    const size = 320;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const srcSide = Math.min(img.naturalWidth || size, img.naturalHeight || size);
    const sx = Math.max(0, ((img.naturalWidth || srcSide) - srcSide) / 2);
    const sy = Math.max(0, ((img.naturalHeight || srcSide) - srcSide) / 2);
    ctx.drawImage(img, sx, sy, srcSide, srcSide, 0, 0, size, size);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    if (!dataUrl.startsWith('data:image/jpeg;base64,')) return null;
    return dataUrl;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function EditTrackModal({ track, onClose, onSave }: EditTrackModalProps) {
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [artworkUrl, setArtworkUrl] = useState<string | null>(null);
  const [artError, setArtError] = useState<string | null>(null);
  const [artFailed, setArtFailed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!track) return;
    setTitle(track.title);
    setArtist(
      track.artist === 'Personal Library' || track.artist === 'Local Audio'
        ? ''
        : track.artist,
    );
    setAlbum(
      track.album === 'Local Audio' || track.album === 'Personal Library'
        ? ''
        : track.album,
    );
    setArtworkUrl(track.artworkUrl ?? null);
    setArtError(null);
    setArtFailed(false);
  }, [track]);

  useEffect(() => {
    if (!track) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [track, onClose]);

  if (!track) return null;

  const handleArtFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setArtError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setArtError('Choose a PNG, JPG, WebP, or GIF image.');
      return;
    }
    const dataUrl = await cropAlbumArtToDataUrl(file);
    if (!dataUrl) {
      setArtError('Could not process that image.');
      return;
    }
    setArtFailed(false);
    setArtworkUrl(dataUrl);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedTitle = title.trim().slice(0, 120) || track.title || 'Untitled Track';
    const cleanedArtist = artist.trim().slice(0, 100);
    const cleanedAlbum = album.trim().slice(0, 100);
    onSave(track.id, {
      title: cleanedTitle,
      artist: cleanedArtist,
      album: cleanedAlbum,
      artworkUrl,
    });
    onClose();
  };

  const accent = track.accentColor || '#E8553A';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-track-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-md flex-col rounded-t-3xl border border-white/[0.1] bg-[#16181D] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-white/[0.14] sm:hidden" />

        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] pb-4">
          <h2 id="edit-track-title" className="text-lg font-semibold text-[#F4F3EF]">
            Edit Song Info
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close song info editor"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[#A1A5B0] transition-colors hover:bg-white/[0.06] hover:text-[#F4F3EF]"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto pt-5 space-y-4">
          {/* Album Art Picker */}
          <div className="flex items-center gap-4">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(e) => void handleArtFile(e)}
              className="hidden"
            />
            <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-white/[0.1] bg-[#1A1D24]">
              {artworkUrl && !artFailed ? (
                <img
                  src={artworkUrl}
                  alt={`${title || track.title} album art`}
                  referrerPolicy="no-referrer"
                  onError={() => setArtFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div
                  className="flex h-full w-full items-center justify-center"
                  style={{
                    backgroundImage: `radial-gradient(circle at 28% 24%, ${accent}38, transparent 62%), radial-gradient(circle at 80% 85%, rgba(255,255,255,0.06), transparent 55%)`,
                  }}
                >
                  <Disc3 size={28} className="text-[#F4F3EF]/65" strokeWidth={1.5} />
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-xs font-medium text-[#A1A5B0]">Album Art</p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#1E2128] px-3 text-xs font-medium text-[#F4F3EF] transition-colors hover:bg-[#272B34]"
                >
                  <ImagePlus size={14} />
                  <span>{artworkUrl ? 'Change Art' : 'Upload Art'}</span>
                </button>
                {artworkUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setArtworkUrl(null);
                      setArtFailed(false);
                      setArtError(null);
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-white/[0.08] bg-transparent px-2.5 text-xs font-medium text-[#A1A5B0] transition-colors hover:border-[#E8553A]/35 hover:text-[#E8553A]"
                  >
                    <Trash2 size={13} />
                    <span>Remove</span>
                  </button>
                )}
              </div>
              {artError && <p className="text-xs text-[#E5A93C]">{artError}</p>}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="edit-track-name" className="block text-xs font-medium text-[#A1A5B0]">
              Song Name
            </label>
            <input
              id="edit-track-name"
              type="text"
              value={title}
              maxLength={120}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Song name"
              className="min-h-[44px] w-full rounded-xl border border-white/[0.12] bg-[#0E0F12] px-3.5 text-sm text-[#F4F3EF] placeholder:text-[#6F7480] focus:border-[#E8553A] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="edit-track-artist" className="block text-xs font-medium text-[#A1A5B0]">
              Artist
            </label>
            <input
              id="edit-track-artist"
              type="text"
              value={artist}
              maxLength={100}
              onChange={(e) => setArtist(e.target.value)}
              placeholder="Artist name"
              className="min-h-[44px] w-full rounded-xl border border-white/[0.12] bg-[#0E0F12] px-3.5 text-sm text-[#F4F3EF] placeholder:text-[#6F7480] focus:border-[#E8553A] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="edit-track-album" className="block text-xs font-medium text-[#A1A5B0]">
              Album
            </label>
            <input
              id="edit-track-album"
              type="text"
              value={album}
              maxLength={100}
              onChange={(e) => setAlbum(e.target.value)}
              placeholder="Album or game soundtrack"
              className="min-h-[44px] w-full rounded-xl border border-white/[0.12] bg-[#0E0F12] px-3.5 text-sm text-[#F4F3EF] placeholder:text-[#6F7480] focus:border-[#E8553A] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-white/[0.1] bg-[#1E2128] px-4 text-xs font-medium text-[#A1A5B0] transition-colors hover:text-[#F4F3EF]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-[#E8553A] px-5 text-xs font-semibold text-[#F4F3EF] transition-colors hover:bg-[#d6482f]"
            >
              Save Info
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
