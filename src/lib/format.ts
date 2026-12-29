import type { ExtendPreset, FadeCurve } from '../types';

export function formatTime(seconds: number, showHundredths = false): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return showHundredths ? '0:00.00' : '0:00';
  }
  const totalSeconds = Math.floor(seconds);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  const base = `${mins}:${secs.toString().padStart(2, '0')}`;
  if (!showHundredths) {
    if (mins >= 60) {
      const hrs = Math.floor(mins / 60);
      const remMins = mins % 60;
      return `${hrs}:${remMins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return base;
  }
  const hundredths = Math.floor((seconds - totalSeconds) * 100);
  return `${base}.${hundredths.toString().padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

/**
 * Evaluates normalized fade-out gain (1.0 -> 0.0) for progress t in [0, 1].
 */
export function evaluateFadeOut(curve: FadeCurve, t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  switch (curve) {
    case 'linear':
      return 1 - clamped;
    case 'equal-power':
      return Math.cos(clamped * Math.PI * 0.5);
    case 'exponential':
      return Math.pow(1 - clamped, 2.6);
    case 's-curve':
      return 1 - clamped * clamped * (3 - 2 * clamped);
  }
}

export function buildFadeCurveArray(
  curve: FadeCurve,
  startGain: number,
  points = 128,
): Float32Array {
  const arr = new Float32Array(points);
  for (let i = 0; i < points; i++) {
    const t = i / (points - 1);
    arr[i] = Math.max(0.0001, startGain * evaluateFadeOut(curve, t));
  }
  arr[points - 1] = 0;
  return arr;
}

export function parseTrackFilename(filename: string): { title: string; artist: string } {
  const withoutExt = filename.replace(/\.[^/.]+$/, '').replace(/[_]+/g, ' ').trim();
  const dashSplit = withoutExt.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2) {
    return {
      artist: dashSplit[0].trim(),
      title: dashSplit.slice(1).join(' - ').trim(),
    };
  }
  return {
    title: withoutExt || 'Untitled Track',
    artist: 'Unknown Artist',
  };
}

export function normalizeExtendPreset(value: unknown): ExtendPreset {
  switch (value) {
    case 'once':
    case 'loops-2':
    case 'loops-4':
    case '15m':
    case '30m':
    case 'endless':
      return value;
    case '60m':
      return '30m';
    case 'loops-8':
      return 'loops-4';
    default:
      return 'once';
  }
}

export function getExtendTargetSeconds(
  preset: ExtendPreset,
  loopStart: number,
  loopEnd: number,
): number | null {
  const loopLen = Math.max(0.5, loopEnd - loopStart);
  switch (preset) {
    case 'once':
    case 'endless':
      return null;
    case '15m':
      return 15 * 60;
    case '30m':
      return 30 * 60;
    case 'loops-2':
      return loopStart + loopLen * 2;
    case 'loops-4':
      return loopStart + loopLen * 4;
  }
}

export const FADE_CURVE_OPTIONS: { value: FadeCurve; label: string; description: string }[] = [
  { value: 'equal-power', label: 'Equal Power', description: 'Natural cosine taper' },
  { value: 's-curve', label: 'S-Curve', description: 'Velvet start and end' },
  { value: 'exponential', label: 'Exponential', description: 'Fast drop, long tail' },
  { value: 'linear', label: 'Linear', description: 'Constant slope' },
];

export const EXTEND_PRESET_OPTIONS: {
  value: ExtendPreset;
  label: string;
  shortLabel: string;
}[] = [
  { value: 'once', label: 'Play Once', shortLabel: '1×' },
  { value: 'loops-2', label: '2 Loops', shortLabel: '2×' },
  { value: 'loops-4', label: '4 Loops', shortLabel: '4×' },
  { value: '15m', label: '15 mins', shortLabel: '15m' },
  { value: '30m', label: '30 mins', shortLabel: '30m' },
  { value: 'endless', label: 'Endless', shortLabel: '∞' },
];
