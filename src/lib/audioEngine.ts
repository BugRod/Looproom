import type { FadeCurve, LoopSettings } from '../types';
import { buildFadeCurveArray, getExtendTargetSeconds } from './format';

export interface PlaybackSnapshot {
  isPlaying: boolean;
  isFadingOut: boolean;
  fadeProgress: number; // 0 -> 1
  currentTime: number; // current buffer position (0..duration)
  elapsedTotalTime: number; // total elapsed time including repeated loops
  loopCount: number;
  extendRemainingSeconds: number | null;
  duration: number;
  currentGain: number;
}

/**
 * Finds the nearest zero-crossing sample index within +/- searchMs around targetTime
 * in a decoded AudioBuffer so loop points transition without clicks or pops.
 */
export function snapToZeroCrossing(
  buffer: AudioBuffer,
  targetTime: number,
  searchMs = 15,
): number {
  const sr = buffer.sampleRate;
  const center = Math.max(0, Math.min(buffer.length - 1, Math.floor(targetTime * sr)));
  const radius = Math.floor((searchMs / 1000) * sr);
  const start = Math.max(1, center - radius);
  const end = Math.min(buffer.length - 1, center + radius);
  const data = buffer.getChannelData(0);

  let bestIdx = center;
  let bestDist = Infinity;

  for (let i = start; i <= end; i++) {
    const prev = data[i - 1];
    const curr = data[i];
    if ((prev <= 0 && curr >= 0) || (prev >= 0 && curr <= 0)) {
      const dist = Math.abs(i - center);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
  }
  return bestIdx / sr;
}

/**
 * Computes normalized waveform peak buckets [min, max] from a decoded AudioBuffer.
 */
export function extractWaveformPeaks(buffer: AudioBuffer, buckets = 480): Float32Array {
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
  const peaks = new Float32Array(buckets);
  const step = ch0.length / buckets;

  let globalMax = 0.001;
  for (let i = 0; i < buckets; i++) {
    const s = Math.floor(i * step);
    const e = Math.min(ch0.length, Math.floor((i + 1) * step));
    let localPeak = 0;
    const stride = Math.max(1, Math.floor((e - s) / 64));
    for (let j = s; j < e; j += stride) {
      const amp = Math.max(Math.abs(ch0[j]), Math.abs(ch1[j]));
      if (amp > localPeak) localPeak = amp;
    }
    peaks[i] = localPeak;
    if (localPeak > globalMax) globalMax = localPeak;
  }
  for (let i = 0; i < buckets; i++) {
    peaks[i] = peaks[i] / globalMax;
  }
  return peaks;
}

/**
 * Sample-accurate gapless looping audio engine powered by Web Audio API.
 * Mirrors Nintendo Music's seamless intro + infinite repeat + smooth fade-out.
 */
export class LoopAudioEngine {
  private ctx: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private masterGain: GainNode | null = null;
  private fadeGain: GainNode | null = null;

  private buffer: AudioBuffer | null = null;
  private volume = 0.8;
  private settings: LoopSettings = {
    loopEnabled: true,
    loopStart: 0,
    loopEnd: 10,
    fadeOutDuration: 5,
    fadeCurve: 'equal-power',
    snapZeroCrossing: true,
    extendPreset: 'once',
  };

  private isPlaying = false;
  private playStartCtxTime = 0;
  private playStartOffset = 0;
  private elapsedBeforePlay = 0;

  private isFadingOut = false;
  private isSeamPreview = false;
  private fadeStartCtxTime = 0;
  private fadeDurationActive = 0;
  private autoFadeTriggered = false;
  private fadeStopTimer: number | null = null;
  private fadeCompleteCallback: (() => void) | null = null;

  private rafId: number | null = null;
  private onTick: ((snap: PlaybackSnapshot) => void) | null = null;
  private onEnded: (() => void) | null = null;
  private onPlayTime: ((deltaSeconds: number) => void) | null = null;
  private activePlayAnchorCtxTime: number | null = null;

  public setCallbacks(
    onTick: (snap: PlaybackSnapshot) => void,
    onEnded: () => void,
    onPlayTime?: (deltaSeconds: number) => void,
  ) {
    this.onTick = onTick;
    this.onEnded = onEnded;
    this.onPlayTime = onPlayTime ?? null;
  }

  public flushPlaybackTime(): void {
    if (!this.isPlaying || !this.ctx || this.activePlayAnchorCtxTime === null) return;
    const nowCtx = this.ctx.currentTime;
    const delta = nowCtx - this.activePlayAnchorCtxTime;
    this.activePlayAnchorCtxTime = nowCtx;
    if (delta > 0 && Number.isFinite(delta)) {
      this.onPlayTime?.(delta);
    }
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.fadeGain = this.ctx.createGain();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.fadeGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  public async decodeAudioData(arrayBuffer: ArrayBuffer): Promise<AudioBuffer> {
    const ctx = this.ensureContext();
    return ctx.decodeAudioData(arrayBuffer.slice(0));
  }

  public playSubtleDing(): void {
    try {
      const ctx = this.ensureContext();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime + 0.01;

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const chimeGain = ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(1174.66, now); // D6
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(1760, now + 0.045); // A6 gentle harmonic ding

      chimeGain.gain.setValueAtTime(0.0001, now);
      chimeGain.gain.linearRampToValueAtTime(0.06, now + 0.015);
      chimeGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);

      osc1.connect(chimeGain);
      osc2.connect(chimeGain);
      chimeGain.connect(ctx.destination);

      osc1.start(now);
      osc2.start(now + 0.045);
      osc1.stop(now + 0.5);
      osc2.stop(now + 0.5);

      osc2.onended = () => {
        osc1.disconnect();
        osc2.disconnect();
        chimeGain.disconnect();
      };
    } catch {
      // Ignore if AudioContext cannot start before user interaction
    }
  }

  public loadBuffer(buffer: AudioBuffer, settings: LoopSettings, autoPlay = false) {
    this.stopInternal(true);
    this.buffer = buffer;
    this.settings = this.normalizeSettings(settings, buffer.duration);
    this.playStartOffset = 0;
    this.elapsedBeforePlay = 0;
    this.autoFadeTriggered = false;
    this.emitSnapshot();
    if (autoPlay) {
      void this.play(0);
    }
  }

  private shouldLoop(): boolean {
    return this.isSeamPreview || (this.settings.loopEnabled && this.settings.extendPreset !== 'once');
  }

  public updateSettings(next: LoopSettings) {
    const dur = this.buffer?.duration ?? next.loopEnd;
    const prevPreset = this.settings.extendPreset;
    this.settings = this.normalizeSettings(next, dur);
    if (prevPreset !== this.settings.extendPreset) {
      this.autoFadeTriggered = false;
      this.isSeamPreview = false;
    }
    if (!this.settings.loopEnabled) {
      this.isSeamPreview = false;
    }
    if (this.source && this.buffer) {
      const { loopStart, loopEnd } = this.getEffectiveLoopBounds();
      this.source.loop = this.shouldLoop();
      this.source.loopStart = loopStart;
      this.source.loopEnd = loopEnd;
    }
    this.emitSnapshot();
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
    }
  }

  private normalizeSettings(s: LoopSettings, dur: number): LoopSettings {
    const safeDur = Math.max(0.5, dur);
    const loopStart = Math.max(0, Math.min(s.loopStart, safeDur - 0.25));
    const loopEnd = Math.max(loopStart + 0.25, Math.min(s.loopEnd, safeDur));
    return {
      ...s,
      loopStart,
      loopEnd,
      fadeOutDuration: Math.max(0.5, Math.min(30, s.fadeOutDuration)),
    };
  }

  private getEffectiveLoopBounds(): { loopStart: number; loopEnd: number } {
    if (!this.buffer) return { loopStart: 0, loopEnd: 1 };
    let { loopStart, loopEnd } = this.settings;
    if (this.settings.snapZeroCrossing) {
      loopStart = snapToZeroCrossing(this.buffer, loopStart, 14);
      loopEnd = snapToZeroCrossing(this.buffer, loopEnd, 14);
      if (loopEnd <= loopStart + 0.25) {
        loopEnd = Math.min(this.buffer.duration, loopStart + 0.25);
      }
    }
    return { loopStart, loopEnd };
  }

  public async play(fromOffset?: number) {
    if (!this.buffer) return;
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const offset =
      fromOffset !== undefined
        ? Math.max(0, Math.min(fromOffset, Math.max(0, this.buffer.duration - 0.05)))
        : Math.max(0, Math.min(this.playStartOffset, Math.max(0, this.buffer.duration - 0.05)));

    this.killSource();
    this.cancelFade();

    const source = ctx.createBufferSource();
    source.buffer = this.buffer;
    const { loopStart, loopEnd } = this.getEffectiveLoopBounds();
    const isLooping = this.shouldLoop();
    source.loop = isLooping;
    source.loopStart = loopStart;
    source.loopEnd = loopEnd;

    if (!this.fadeGain) {
      this.fadeGain = ctx.createGain();
      this.fadeGain.connect(this.masterGain!);
    }
    this.fadeGain.gain.cancelScheduledValues(ctx.currentTime);
    this.fadeGain.gain.setValueAtTime(1, ctx.currentTime);

    source.connect(this.fadeGain);
    source.onended = () => {
      if (this.source === source && !this.shouldLoop() && !this.isFadingOut) {
        this.isPlaying = false;
        this.playStartOffset = 0;
        this.elapsedBeforePlay = 0;
        this.autoFadeTriggered = false;
        this.stopRaf();
        this.emitSnapshot();
        this.onEnded?.();
      }
    };

    this.source = source;
    this.playStartCtxTime = ctx.currentTime;
    this.playStartOffset = offset;
    this.isPlaying = true;
    this.activePlayAnchorCtxTime = ctx.currentTime;
    this.autoFadeTriggered = false;
    if (fromOffset === 0) {
      this.elapsedBeforePlay = 0;
    }

    source.start(0, offset);
    this.startRaf();
    this.emitSnapshot();
  }

  public pause() {
    if (!this.isPlaying || !this.buffer) return;
    this.flushPlaybackTime();
    const snap = this.computeSnapshot();
    this.playStartOffset = snap.currentTime;
    this.elapsedBeforePlay = snap.elapsedTotalTime;
    this.stopInternal(false);
    this.emitSnapshot();
  }

  public seek(targetTime: number) {
    if (!this.buffer) return;
    const clamped = Math.max(0, Math.min(targetTime, Math.max(0, this.buffer.duration - 0.05)));
    this.elapsedBeforePlay = clamped;
    this.autoFadeTriggered = false;
    this.isSeamPreview = false;
    if (this.isPlaying) {
      void this.play(clamped);
    } else {
      this.playStartOffset = clamped;
      this.emitSnapshot();
    }
  }

  public previewLoopSeam() {
    if (!this.buffer) return;
    this.isSeamPreview = true;
    const { loopStart, loopEnd } = this.getEffectiveLoopBounds();
    const previewTime = Math.max(
      loopStart,
      loopEnd - Math.min(3.0, (loopEnd - loopStart) * 0.6),
    );
    void this.play(previewTime);
  }

  public triggerFadeOut(
    customDuration?: number,
    customCurve?: FadeCurve,
    onFadeComplete?: () => void,
  ) {
    if (!this.isPlaying || !this.ctx || !this.fadeGain) return;
    if (this.isFadingOut) return;

    const dur = Math.max(0.4, Math.min(30, customDuration ?? this.settings.fadeOutDuration));
    const curve = customCurve ?? this.settings.fadeCurve;
    const now = this.ctx.currentTime;
    const currentGain = Math.max(0.01, this.fadeGain.gain.value);

    const curveArray = buildFadeCurveArray(curve, currentGain, 128);
    this.fadeGain.gain.cancelScheduledValues(now);
    this.fadeGain.gain.setValueCurveAtTime(curveArray, now + 0.002, dur);

    this.isFadingOut = true;
    this.fadeStartCtxTime = now;
    this.fadeDurationActive = dur;
    this.fadeCompleteCallback = onFadeComplete ?? null;

    if (this.fadeStopTimer !== null) {
      window.clearTimeout(this.fadeStopTimer);
    }
    this.fadeStopTimer = window.setTimeout(() => {
      const cb = this.fadeCompleteCallback;
      this.fadeCompleteCallback = null;
      this.fadeStopTimer = null;
      this.stopInternal(true);
      this.playStartOffset = 0;
      this.elapsedBeforePlay = 0;
      this.autoFadeTriggered = false;
      this.emitSnapshot();
      if (cb) {
        cb();
      } else {
        this.onEnded?.();
      }
    }, dur * 1000 + 60);

    this.emitSnapshot();
  }

  public cancelFade() {
    if (this.fadeStopTimer !== null) {
      window.clearTimeout(this.fadeStopTimer);
      this.fadeStopTimer = null;
    }
    this.fadeCompleteCallback = null;
    if (this.fadeGain && this.ctx) {
      this.fadeGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.fadeGain.gain.setValueAtTime(1, this.ctx.currentTime);
    }
    this.isFadingOut = false;
    this.fadeDurationActive = 0;
  }

  private killSource() {
    if (this.source) {
      const old = this.source;
      this.source = null;
      old.onended = null;
      try {
        old.stop();
      } catch {
        // Already stopped
      }
      old.disconnect();
    }
  }

  private stopInternal(resetElapsed: boolean) {
    this.flushPlaybackTime();
    this.activePlayAnchorCtxTime = null;
    this.killSource();
    this.cancelFade();
    this.isPlaying = false;
    this.isSeamPreview = false;
    this.stopRaf();
    if (resetElapsed) {
      this.elapsedBeforePlay = 0;
      this.autoFadeTriggered = false;
    }
  }

  private computeSnapshot(): PlaybackSnapshot {
    const duration = this.buffer?.duration ?? 0;
    if (!this.buffer || !this.ctx) {
      return {
        isPlaying: false,
        isFadingOut: false,
        fadeProgress: 0,
        currentTime: this.playStartOffset,
        elapsedTotalTime: this.elapsedBeforePlay,
        loopCount: 0,
        extendRemainingSeconds: null,
        duration,
        currentGain: 1,
      };
    }

    const { loopStart, loopEnd } = this.getEffectiveLoopBounds();
    const loopLen = Math.max(0.25, loopEnd - loopStart);

    const delta = this.isPlaying ? Math.max(0, this.ctx.currentTime - this.playStartCtxTime) : 0;
    const elapsedTotalTime = this.elapsedBeforePlay + delta;

    const isLooping = this.shouldLoop();
    let currentTime = this.playStartOffset;
    let loopCount = 0;

    if (this.isPlaying) {
      const rawPos = this.playStartOffset + delta;
      if (isLooping && rawPos >= loopEnd) {
        const pastLoopStart = rawPos - loopStart;
        loopCount = Math.floor(pastLoopStart / loopLen);
        currentTime = loopStart + (pastLoopStart % loopLen);
      } else {
        currentTime = Math.min(rawPos, duration);
      }
    } else if (isLooping && this.elapsedBeforePlay > loopEnd) {
      loopCount = Math.floor((this.elapsedBeforePlay - loopStart) / loopLen);
    }

    const extendTarget = isLooping
      ? getExtendTargetSeconds(this.settings.extendPreset, loopStart, loopEnd)
      : null;
    const extendRemainingSeconds =
      extendTarget !== null ? Math.max(0, extendTarget - elapsedTotalTime) : null;

    let fadeProgress = 0;
    if (this.isFadingOut && this.fadeDurationActive > 0) {
      fadeProgress = Math.max(
        0,
        Math.min(1, (this.ctx.currentTime - this.fadeStartCtxTime) / this.fadeDurationActive),
      );
    }

    return {
      isPlaying: this.isPlaying,
      isFadingOut: this.isFadingOut,
      fadeProgress,
      currentTime,
      elapsedTotalTime,
      loopCount,
      extendRemainingSeconds,
      duration,
      currentGain: this.fadeGain ? this.fadeGain.gain.value : 1,
    };
  }

  private emitSnapshot() {
    this.flushPlaybackTime();
    const snap = this.computeSnapshot();
    // Auto-trigger smooth fade out when approaching extend duration timer end
    if (
      this.isPlaying &&
      !this.isFadingOut &&
      !this.autoFadeTriggered &&
      !this.isSeamPreview &&
      this.shouldLoop() &&
      snap.extendRemainingSeconds !== null &&
      snap.extendRemainingSeconds <= this.settings.fadeOutDuration &&
      snap.elapsedTotalTime > 0.2
    ) {
      this.autoFadeTriggered = true;
      this.triggerFadeOut(Math.max(0.5, snap.extendRemainingSeconds), this.settings.fadeCurve);
    }
    this.onTick?.(snap);
  }

  private startRaf() {
    this.stopRaf();
    const tick = () => {
      this.emitSnapshot();
      if (this.isPlaying) {
        this.rafId = requestAnimationFrame(tick);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopRaf() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public dispose() {
    this.stopInternal(true);
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
