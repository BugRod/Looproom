import { useCallback, useEffect, useRef, useState } from 'react';
import type { LoopSettings } from '../types';
import { evaluateFadeOut, formatTime } from '../lib/format';

interface WaveformEditorProps {
  peaks: Float32Array | null;
  duration: number;
  currentTime: number;
  isPlaying: boolean;
  isFadingOut: boolean;
  fadeProgress: number;
  settings: LoopSettings;
  zoom: number;
  isLoading: boolean;
  locked?: boolean;
  onSeek: (time: number) => void;
  onChangeLoop: (start: number, end: number) => void;
}

type DragTarget = 'start' | 'end' | 'seek' | null;

const HANDLE_HIT_PX = 24; // Generous finger-friendly hit area
const RULER_HEIGHT = 22;

export function WaveformEditor({
  peaks,
  duration,
  currentTime,
  isPlaying,
  isFadingOut,
  fadeProgress,
  settings,
  zoom,
  isLoading,
  locked = false,
  onSeek,
  onChangeLoop,
}: WaveformEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 340, height: 104 });
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [hoverTarget, setHoverTarget] = useState<DragTarget>(null);
  const [viewStart, setViewStart] = useState(0);

  const safeDuration = Math.max(0.5, duration);
  const viewSpan = safeDuration / Math.max(1, zoom);
  const maxViewStart = Math.max(0, safeDuration - viewSpan);
  const clampedViewStart = Math.max(0, Math.min(viewStart, maxViewStart));
  const viewEnd = clampedViewStart + viewSpan;

  useEffect(() => {
    if (zoom <= 1) {
      setViewStart(0);
      return;
    }
    setViewStart((prev) => {
      const maxStart = Math.max(0, safeDuration - safeDuration / zoom);
      if (currentTime < prev || currentTime > prev + safeDuration / zoom) {
        return Math.max(0, Math.min(currentTime - (safeDuration / zoom) * 0.35, maxStart));
      }
      return Math.max(0, Math.min(prev, maxStart));
    });
  }, [zoom, safeDuration]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0) {
        setSize({
          width: Math.floor(rect.width),
          height: rect.height > 0 ? Math.floor(rect.height) : 104,
        });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const timeToX = useCallback(
    (t: number, width: number) => ((t - clampedViewStart) / viewSpan) * width,
    [clampedViewStart, viewSpan],
  );

  const xToTime = useCallback(
    (x: number, width: number) => {
      const ratio = Math.max(0, Math.min(1, x / Math.max(1, width)));
      return clampedViewStart + ratio * viewSpan;
    },
    [clampedViewStart, viewSpan],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { width, height } = size;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const isCompact = width < 520;
    const waveTop = RULER_HEIGHT + 4;
    const waveBottom = height - 6;
    const waveHeight = waveBottom - waveTop;
    const midY = waveTop + waveHeight / 2;

    ctx.fillStyle = '#121419';
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = '#161920';
    ctx.fillRect(0, 0, width, RULER_HEIGHT);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, RULER_HEIGHT + 0.5);
    ctx.lineTo(width, RULER_HEIGHT + 0.5);
    ctx.stroke();

    const tickCandidates = [0.5, 1, 2, 5, 10, 15, 30, 60, 120];
    const targetTicks = Math.max(3, Math.floor(width / (isCompact ? 82 : 110)));
    const tickStep =
      tickCandidates.find((s) => viewSpan / s <= targetTicks) || 120;
    const firstTick = Math.ceil(clampedViewStart / tickStep) * tickStep;

    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#737885';
    ctx.textBaseline = 'middle';
    for (let t = firstTick; t <= viewEnd; t += tickStep) {
      const x = timeToX(t, width);
      if (x < 14 || x > width - 22) continue;
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.moveTo(x + 0.5, RULER_HEIGHT - 6);
      ctx.lineTo(x + 0.5, RULER_HEIGHT);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.03)';
      ctx.beginPath();
      ctx.moveTo(x + 0.5, waveTop);
      ctx.lineTo(x + 0.5, waveBottom);
      ctx.stroke();
      ctx.fillText(formatTime(t, tickStep < 1), x + 4, RULER_HEIGHT / 2);
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.beginPath();
    ctx.moveTo(0, midY + 0.5);
    ctx.lineTo(width, midY + 0.5);
    ctx.stroke();

    const loopStartX = timeToX(settings.loopStart, width);
    const loopEndX = timeToX(settings.loopEnd, width);

    if (settings.loopEnabled) {
      const rx = Math.max(0, loopStartX);
      const rw = Math.min(width, loopEndX) - rx;
      if (rw > 0) {
        ctx.fillStyle = 'rgba(60, 179, 113, 0.08)';
        ctx.fillRect(rx, waveTop - 4, rw, waveHeight + 8);
      }
    }

    if (peaks && peaks.length > 0) {
      const barWidth = isCompact ? 2 : 2;
      const barGap = isCompact ? 1.5 : 1.5;
      const stepPx = barWidth + barGap;
      const count = Math.floor(width / stepPx);

      for (let i = 0; i < count; i++) {
        const x = i * stepPx;
        const barTime = xToTime(x + barWidth / 2, width);
        const normIdx = (barTime / safeDuration) * (peaks.length - 1);
        const i0 = Math.max(0, Math.min(peaks.length - 1, Math.floor(normIdx)));
        const i1 = Math.min(peaks.length - 1, i0 + 1);
        const frac = normIdx - i0;
        const amp = peaks[i0] * (1 - frac) + peaks[i1] * frac;
        const halfH = Math.max(2, amp * (waveHeight * 0.44));

        const inLoop =
          settings.loopEnabled &&
          barTime >= settings.loopStart &&
          barTime <= settings.loopEnd;
        const beforePlayhead = barTime <= currentTime;

        if (isFadingOut && beforePlayhead && barTime >= settings.loopStart) {
          ctx.fillStyle = 'rgba(229, 169, 60, 0.72)';
        } else if (beforePlayhead) {
          ctx.fillStyle = inLoop ? '#F4F3EF' : '#C9CBD3';
        } else if (inLoop) {
          ctx.fillStyle = 'rgba(60, 179, 113, 0.56)';
        } else {
          ctx.fillStyle = 'rgba(154, 157, 166, 0.28)';
        }

        ctx.fillRect(x, midY - halfH, barWidth, halfH * 2);
      }
    } else if (!isLoading) {
      ctx.font = '500 12px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = '#6F7480';
      ctx.textAlign = 'center';
      ctx.fillText('Waveform loads when audio is ready', width / 2, midY);
      ctx.textAlign = 'start';
    }

    const fadeAnchorEnd = settings.loopEnabled ? settings.loopEnd : safeDuration;
    const fadeAnchorStart = Math.max(
      settings.loopEnabled ? settings.loopStart : 0,
      fadeAnchorEnd - Math.min(settings.fadeOutDuration, fadeAnchorEnd),
    );
    const fx0 = timeToX(fadeAnchorStart, width);
    const fx1 = timeToX(fadeAnchorEnd, width);
    if (fx1 > 0 && fx0 < width && fx1 - fx0 > 4) {
      ctx.save();
      ctx.beginPath();
      const samples = 64;
      for (let i = 0; i <= samples; i++) {
        const t = i / samples;
        const px = fx0 + t * (fx1 - fx0);
        const gain = evaluateFadeOut(settings.fadeCurve, t);
        const py = waveBottom - gain * (waveHeight * 0.92);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = 'rgba(229, 169, 60, 0.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      const samples2 = 40;
      ctx.moveTo(fx0, waveBottom);
      for (let i = 0; i <= samples2; i++) {
        const t = i / samples2;
        const px = fx0 + t * (fx1 - fx0);
        const gain = evaluateFadeOut(settings.fadeCurve, t);
        const py = waveBottom - gain * (waveHeight * 0.92);
        ctx.lineTo(px, py);
      }
      ctx.lineTo(fx1, waveBottom);
      ctx.closePath();
      ctx.fillStyle = 'rgba(229, 169, 60, 0.06)';
      ctx.fill();
      ctx.restore();
    }

    const flagW = isCompact ? 24 : 20;
    const flagH = isCompact ? 18 : 16;

    if (settings.loopEnabled) {
      if (loopStartX >= -2 && loopStartX <= width + 2) {
        const active = !locked && (dragTarget === 'start' || hoverTarget === 'start');
        ctx.strokeStyle = locked ? 'rgba(60, 179, 113, 0.6)' : '#3CB371';
        ctx.lineWidth = active ? 2.5 : 2;
        ctx.beginPath();
        ctx.moveTo(loopStartX + 0.5, waveTop - 3);
        ctx.lineTo(loopStartX + 0.5, waveBottom + 3);
        ctx.stroke();

        const clampedFlagX = Math.max(0, Math.min(width - flagW, loopStartX));
        ctx.fillStyle = locked ? 'rgba(60, 179, 113, 0.55)' : '#3CB371';
        ctx.beginPath();
        ctx.roundRect(clampedFlagX, 2, flagW, flagH, 4);
        ctx.fill();
        ctx.fillStyle = '#0B1A12';
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.fillText('A', clampedFlagX + (flagW / 2 - 3), 2 + flagH / 2);
      }

      if (loopEndX >= -2 && loopEndX <= width + 2) {
        const active = !locked && (dragTarget === 'end' || hoverTarget === 'end');
        ctx.strokeStyle = locked ? 'rgba(232, 85, 58, 0.6)' : '#E8553A';
        ctx.lineWidth = active ? 2.5 : 2;
        ctx.beginPath();
        ctx.moveTo(loopEndX + 0.5, waveTop - 3);
        ctx.lineTo(loopEndX + 0.5, waveBottom + 3);
        ctx.stroke();

        const clampedFlagX = Math.max(0, Math.min(width - flagW, loopEndX - flagW));
        ctx.fillStyle = locked ? 'rgba(232, 85, 58, 0.55)' : '#E8553A';
        ctx.beginPath();
        ctx.roundRect(clampedFlagX, 2, flagW, flagH, 4);
        ctx.fill();
        ctx.fillStyle = '#1C0906';
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.fillText('B', clampedFlagX + (flagW / 2 - 3), 2 + flagH / 2);
      }
    }

    const playX = timeToX(currentTime, width);
    if (playX >= -2 && playX <= width + 2) {
      ctx.strokeStyle = isFadingOut ? '#E5A93C' : '#F4F3EF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(playX + 0.5, RULER_HEIGHT - 2);
      ctx.lineTo(playX + 0.5, height);
      ctx.stroke();

      ctx.fillStyle = isFadingOut ? '#E5A93C' : '#F4F3EF';
      ctx.beginPath();
      ctx.moveTo(playX - 4.5, RULER_HEIGHT - 2);
      ctx.lineTo(playX + 5.5, RULER_HEIGHT - 2);
      ctx.lineTo(playX + 0.5, RULER_HEIGHT + 5);
      ctx.closePath();
      ctx.fill();
    }

    if (isFadingOut) {
      ctx.fillStyle = 'rgba(229, 169, 60, 0.16)';
      ctx.fillRect(0, height - 4, width * (1 - fadeProgress), 4);
    }
  }, [
    size,
    peaks,
    safeDuration,
    clampedViewStart,
    viewEnd,
    viewSpan,
    currentTime,
    settings,
    dragTarget,
    hoverTarget,
    isFadingOut,
    fadeProgress,
    isLoading,
    locked,
    isPlaying,
    timeToX,
    xToTime,
  ]);

  const detectTarget = (clientX: number, clientY: number): DragTarget => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return 'seek';
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (settings.loopEnabled && !locked) {
      const startX = timeToX(settings.loopStart, rect.width);
      const endX = timeToX(settings.loopEnd, rect.width);
      const distStart = Math.abs(x - startX);
      const distEnd = Math.abs(x - endX);
      // Allow slightly wider grab zone along the top ruler where A/B flags live
      const hitRadius = y <= RULER_HEIGHT + 12 ? HANDLE_HIT_PX + 6 : HANDLE_HIT_PX;
      if (distStart <= hitRadius && distStart <= distEnd) return 'start';
      if (distEnd <= hitRadius) return 'end';
    }
    return 'seek';
  };

  const applyPointerAt = (clientX: number, target: DragTarget) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = clientX - rect.left;
    const t = Math.max(0, Math.min(safeDuration, xToTime(x, rect.width)));
    if (target === 'start') {
      const maxStart = Math.max(0, settings.loopEnd - 0.5);
      onChangeLoop(Number(Math.min(t, maxStart).toFixed(2)), settings.loopEnd);
    } else if (target === 'end') {
      const minEnd = Math.min(safeDuration, settings.loopStart + 0.5);
      onChangeLoop(settings.loopStart, Number(Math.max(t, minEnd).toFixed(2)));
    } else if (target === 'seek') {
      onSeek(t);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const target = detectTarget(e.clientX, e.clientY);
    setDragTarget(target);
    e.currentTarget.setPointerCapture(e.pointerId);
    applyPointerAt(e.clientX, target);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragTarget) {
      applyPointerAt(e.clientX, dragTarget);
    } else {
      setHoverTarget(detectTarget(e.clientX, e.clientY));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragTarget) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      setDragTarget(null);
    }
  };

  const cursorClass =
    dragTarget === 'start' || dragTarget === 'end' || hoverTarget === 'start' || hoverTarget === 'end'
      ? 'cursor-ew-resize'
      : 'cursor-pointer';

  return (
    <div className="space-y-2.5">
      <div
        ref={containerRef}
        className="relative h-[104px] w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#121419] md:h-[124px]"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            if (!dragTarget) setHoverTarget(null);
          }}
          className={`block h-full w-full touch-none ${cursorClass}`}
          aria-label="Interactive audio waveform and loop point editor"
        />
        {isLoading && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#121419]/75">
            <span className="text-xs font-medium text-[#A1A5B0]">Decoding audio waveform...</span>
          </div>
        )}
      </div>

      {zoom > 1 && (
        <div className="flex items-center gap-3 px-0.5">
          <span className="font-mono-tabular text-[11px] text-[#6F7480]">
            {formatTime(clampedViewStart, true)}
          </span>
          <input
            type="range"
            min={0}
            max={maxViewStart}
            step={0.05}
            value={clampedViewStart}
            onChange={(e) => setViewStart(Number(e.target.value))}
            aria-label="Pan zoomed waveform"
            className="studio-slider flex-1 min-h-[32px]"
          />
          <span className="font-mono-tabular text-[11px] text-[#6F7480]">
            {formatTime(viewEnd, true)}
          </span>
        </div>
      )}
    </div>
  );
}
