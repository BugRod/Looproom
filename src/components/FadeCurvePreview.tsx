import type { FadeCurve } from '../types';
import { evaluateFadeOut } from '../lib/format';

interface FadeCurvePreviewProps {
  curve: FadeCurve;
  progress?: number; // 0..1 when fading out
  active?: boolean;
}

export function FadeCurvePreview({
  curve,
  progress = 0,
  active = false,
}: FadeCurvePreviewProps) {
  const width = 140;
  const height = 44;
  const padX = 4;
  const padY = 5;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const points: string[] = [];
  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    const x = padX + t * innerW;
    const y = padY + (1 - evaluateFadeOut(curve, t)) * innerH;
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }

  const areaPoints = [
    `${padX},${height - padY}`,
    ...points,
    `${width - padX},${height - padY}`,
  ].join(' ');

  const markerX = padX + Math.max(0, Math.min(1, progress)) * innerW;
  const markerY = padY + (1 - evaluateFadeOut(curve, progress)) * innerH;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-11 w-[140px] shrink-0 overflow-visible"
      aria-label={`${curve} fade-out curve preview`}
    >
      <line
        x1={padX}
        y1={height - padY}
        x2={width - padX}
        y2={height - padY}
        stroke="rgba(255,255,255,0.08)"
        strokeWidth="1"
      />
      <polygon points={areaPoints} fill="rgba(229, 169, 60, 0.12)" />
      <polyline
        points={points.join(' ')}
        fill="none"
        stroke="#E5A93C"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {active && (
        <circle cx={markerX} cy={markerY} r="3.5" fill="#F4F3EF" stroke="#E5A93C" strokeWidth="1.5" />
      )}
    </svg>
  );
}
