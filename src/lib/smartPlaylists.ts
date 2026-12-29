import type {
  AudioInstrumentProfile,
  CustomPlaylist,
  InstrumentFamily,
  Track,
  TrackPlayStats,
} from '../types';

export type SmartPlaylistCategory = 'most-looped' | 'instruments' | 'album-game' | 'custom';

export interface ResolvedPlaylist {
  id: string;
  name: string;
  subtitle: string;
  category: SmartPlaylistCategory;
  tracks: Track[];
  accentColor: string;
  detailText: string;
  isCustom?: boolean;
  customId?: string;
}

export const INSTRUMENT_FAMILY_META: Record<
  InstrumentFamily,
  { label: string; subtitle: string; accent: string }
> = {
  'keys-warm': {
    label: 'Warm Keys & Bass',
    subtitle: 'Electric piano, mellow chords, brushed groove',
    accent: '#E8834A',
  },
  'plucked-acoustic': {
    label: 'Plucked & Acoustic',
    subtitle: 'Marimba, kalimba, airy percussive lines',
    accent: '#D6A354',
  },
  'pads-ambient': {
    label: 'Pads & Bells',
    subtitle: 'Sustained synths, delicate chimes, calm pulse',
    accent: '#6C92D9',
  },
  'synth-rhythm': {
    label: 'Upbeat Synth & Drums',
    subtitle: 'Bright chords, crisp rhythm, driving bass',
    accent: '#43B3AE',
  },
};

/**
 * Analyzes a decoded AudioBuffer's spectral & envelope characteristics
 * to classify local / pCloud tracks into similar instrument families automatically.
 */
export function analyzeAudioInstrumentProfile(
  buffer: AudioBuffer,
): AudioInstrumentProfile {
  const sr = buffer.sampleRate;
  const data = buffer.getChannelData(0);
  // Sample up to 6 seconds from the middle of the song for representative instrumentation
  const maxSamples = Math.min(data.length, sr * 6);
  const start = Math.max(0, Math.floor((data.length - maxSamples) / 2));

  let zeroCrossings = 0;
  let energySum = 0;
  let peakAbs = 0.001;
  let lowEnergy = 0;
  let lpPrev = 0;
  const alpha = 0.05; // Simple single-pole low-pass (~350Hz cutoff at 44.1kHz)

  for (let i = 1; i < maxSamples; i++) {
    const s = data[start + i];
    const prev = data[start + i - 1];
    if ((prev <= 0 && s >= 0) || (prev >= 0 && s <= 0)) {
      zeroCrossings++;
    }
    const abs = Math.abs(s);
    if (abs > peakAbs) peakAbs = abs;
    energySum += s * s;

    lpPrev += alpha * (s - lpPrev);
    lowEnergy += lpPrev * lpPrev;
  }

  const zcr = zeroCrossings / Math.max(1, maxSamples); // ~0.005 (bass/pad) to ~0.08 (bright/drums)
  const rms = Math.sqrt(energySum / Math.max(1, maxSamples));
  const crestFactor = peakAbs / Math.max(0.0001, rms); // Higher crest -> more plucked/transient
  const bassRatio = Math.min(1, lowEnergy / Math.max(0.00001, energySum));

  const brightness = Math.max(0, Math.min(1, zcr / 0.065));
  const percussiveness = Math.max(0, Math.min(1, (crestFactor - 2.5) / 5.5));
  const bassWeight = Math.max(0, Math.min(1, bassRatio));

  let family: InstrumentFamily;
  if (percussiveness > 0.52 && brightness >= 0.38) {
    family = 'synth-rhythm';
  } else if (percussiveness > 0.48 && brightness < 0.55) {
    family = 'plucked-acoustic';
  } else if (bassWeight > 0.58 || (brightness < 0.32 && percussiveness < 0.4)) {
    family = 'pads-ambient';
  } else {
    family = 'keys-warm';
  }

  return {
    family,
    label: INSTRUMENT_FAMILY_META[family].label,
    brightness: Number(brightness.toFixed(2)),
    bassWeight: Number(bassWeight.toFixed(2)),
    percussiveness: Number(percussiveness.toFixed(2)),
  };
}

/**
 * Extracts a likely Album or Game Soundtrack name from metadata, folder path, or filename patterns.
 * Examples:
 *  - "Hollow Knight - Greenpath.mp3" -> "Hollow Knight"
 *  - "04. Mario Kart: Coconut Mall.mp3" -> "Mario Kart"
 *  - pCloud folder "/Music/Celeste OST/" -> "Celeste OST"
 */
export function inferAlbumOrGameGroup(track: Track): string {
  const genericAlbums = new Set(['local audio', 'pcloud root', 'personal library', '']);
  if (track.album && !genericAlbums.has(track.album.trim().toLowerCase())) {
    return track.album.trim();
  }

  if (track.folderPath && track.folderPath !== '/') {
    const seg = track.folderPath.split('/').filter(Boolean).pop();
    if (seg && !['music', 'audio', 'downloads', 'songs'].includes(seg.toLowerCase())) {
      return seg.replace(/[_]+/g, ' ').trim();
    }
  }

  if (track.fileName) {
    const clean = track.fileName
      .replace(/\.[^/.]+$/, '')
      .replace(/^\d+[\s._-]+/, '')
      .replace(/[_]+/g, ' ')
      .trim();

    const colonMatch = clean.match(/^([^:]{3,36}):\s+.+/);
    if (colonMatch) return colonMatch[1].trim();

    const dashParts = clean.split(/\s+[-–—]\s+/);
    if (dashParts.length >= 2 && dashParts[0].trim().length >= 3) {
      return dashParts[0].trim();
    }
  }

  if (
    track.artist &&
    track.artist !== 'Personal Library' &&
    track.artist !== 'Unknown Artist'
  ) {
    return `${track.artist} Collection`;
  }

  return 'Singles & Uploads';
}

export function resolveAllPlaylists(
  tracks: Track[],
  playStats: Record<string, TrackPlayStats>,
  profiles: Record<string, AudioInstrumentProfile>,
  customPlaylists: CustomPlaylist[],
): ResolvedPlaylist[] {
  // Never include built-in demo songs in playlists
  const personalTracks = tracks.filter((t) => t.source !== 'demo');
  const results: ResolvedPlaylist[] = [];

  // 1. Most Looped (ordered by real loop completions, then play starts)
  const sortedByLoops = [...personalTracks].sort((a, b) => {
    const sa = playStats[a.id];
    const sb = playStats[b.id];
    const loopDiff = (sb?.loopCompletions || 0) - (sa?.loopCompletions || 0);
    if (loopDiff !== 0) return loopDiff;
    const playDiff = (sb?.playStarts || 0) - (sa?.playStarts || 0);
    if (playDiff !== 0) return playDiff;
    return a.title.localeCompare(b.title);
  });

  const totalLoops = personalTracks.reduce(
    (sum, t) => sum + (playStats[t.id]?.loopCompletions || 0),
    0,
  );
  const loopedTracks = sortedByLoops.filter((t) => (playStats[t.id]?.loopCompletions || 0) > 0);
  if (personalTracks.length > 0) {
    results.push({
      id: 'smart-most-looped',
      name: 'Most Looped',
      subtitle: 'Ranked by completed loops',
      category: 'most-looped',
      tracks: loopedTracks.length > 0 ? loopedTracks : sortedByLoops.slice(0, 8),
      accentColor: '#E8553A',
      detailText:
        totalLoops > 0
          ? `${totalLoops} total ${totalLoops === 1 ? 'loop' : 'loops'} recorded`
          : 'Ready to track your favorite loops',
    });
  }

  // 2. Similar Instruments groups
  const familyBuckets = new Map<InstrumentFamily, Track[]>();
  for (const track of personalTracks) {
    const fam = track.instrumentFamily || profiles[track.id]?.family;
    if (!fam) continue;
    const list = familyBuckets.get(fam) || [];
    list.push(track);
    familyBuckets.set(fam, list);
  }

  const sortedFamilies = Array.from(familyBuckets.entries()).sort(
    (a, b) => b[1].length - a[1].length,
  );
  for (const [family, groupTracks] of sortedFamilies) {
    const meta = INSTRUMENT_FAMILY_META[family];
    results.push({
      id: `smart-inst-${family}`,
      name: meta.label,
      subtitle: meta.subtitle,
      category: 'instruments',
      tracks: groupTracks,
      accentColor: meta.accent,
      detailText: `${groupTracks.length} matching ${groupTracks.length === 1 ? 'track' : 'tracks'}`,
    });
  }

  // 3. Same Album or Game groups
  const albumBuckets = new Map<string, Track[]>();
  for (const track of personalTracks) {
    const key = inferAlbumOrGameGroup(track);
    const list = albumBuckets.get(key) || [];
    list.push(track);
    albumBuckets.set(key, list);
  }

  const sortedAlbums = Array.from(albumBuckets.entries()).sort((a, b) => {
    if (b[1].length !== a[1].length) return b[1].length - a[1].length;
    return a[0].localeCompare(b[0]);
  });

  for (const [groupName, groupTracks] of sortedAlbums) {
    const firstAccent = groupTracks[0]?.accentColor || '#E5A93C';
    const isMulti = groupTracks.length > 1;
    results.push({
      id: `smart-album-${groupName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name: groupName,
      subtitle: isMulti ? 'Grouped album / game soundtrack' : 'Detected album / game source',
      category: 'album-game',
      tracks: groupTracks,
      accentColor: firstAccent,
      detailText: `${groupTracks.length} ${groupTracks.length === 1 ? 'track' : 'tracks'}`,
    });
  }

  // 4. Custom user playlists (personal tracks only)
  for (const cp of customPlaylists) {
    const cpTracks = cp.trackIds
      .map((id) => personalTracks.find((t) => t.id === id))
      .filter((t): t is Track => Boolean(t));
    results.push({
      id: cp.id,
      name: cp.name,
      subtitle: 'Custom playlist',
      category: 'custom',
      tracks: cpTracks,
      accentColor: '#3CB371',
      detailText: `${cpTracks.length} ${cpTracks.length === 1 ? 'track' : 'tracks'}`,
      isCustom: true,
      customId: cp.id,
    });
  }

  return results;
}
