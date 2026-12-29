import { useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';
import type { Track } from '../types';

interface ArtworkProps {
  track: Track;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function Artwork({ track, className = '', size = 'md' }: ArtworkProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [track.artworkUrl]);

  const iconSize = size === 'sm' ? 18 : size === 'lg' ? 40 : 28;
  const accent = track.accentColor || '#E8553A';

  if (track.artworkUrl && !failed) {
    return (
      <div
        className={`relative overflow-hidden bg-[#1E2128] ${className}`}
      >
        <img
          src={track.artworkUrl}
          alt={`${track.title} by ${track.artist}`}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden bg-[#1A1D24] ${className}`}
      style={{
        backgroundImage: `radial-gradient(circle at 28% 24%, ${accent}38, transparent 62%), radial-gradient(circle at 80% 85%, rgba(255,255,255,0.06), transparent 55%)`,
      }}
      aria-label={`${track.title} artwork`}
    >
      <Disc3 size={iconSize} className="text-[#F4F3EF]/65" strokeWidth={1.5} />
    </div>
  );
}
