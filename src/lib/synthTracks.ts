import type { Track } from '../types';

export const BUILT_IN_TRACKS: Track[] = [
  {
    id: 'demo-harbor',
    title: 'Harbor at Dusk',
    artist: 'K. Watanabe',
    album: 'Coastal Sketches OST',
    source: 'demo',
    duration: 32.73,
    artworkUrl: '/src/assets/images/album_harbor_dusk_1798498834108.jpg',
    accentColor: '#E8834A',
    bpm: 88,
    instruments: ['Electric Piano', 'Warm Bass', 'Soft Brush Pulse'],
    instrumentFamily: 'keys-warm',
    demoKey: 'harbor',
    defaultLoopStart: 10.91,
    defaultLoopEnd: 27.27,
    addedAt: '2026-11-12T08:00:00Z',
  },
  {
    id: 'demo-courtyard',
    title: 'Sunlit Courtyard',
    artist: 'M. Vermeer',
    album: 'Terracotta Notes',
    source: 'demo',
    duration: 32.31,
    artworkUrl: '/src/assets/images/album_sunlit_courtyard_1798498834513.jpg',
    accentColor: '#D6A354',
    bpm: 104,
    instruments: ['Marimba Pluck', 'Electric Piano', 'Shaker'],
    instrumentFamily: 'plucked-acoustic',
    demoKey: 'courtyard',
    defaultLoopStart: 9.23,
    defaultLoopEnd: 27.69,
    addedAt: '2026-11-14T08:00:00Z',
  },
  {
    id: 'demo-observatory',
    title: 'Midnight Observatory',
    artist: 'H. Sato',
    album: 'Still Horizons OST',
    source: 'demo',
    duration: 37.89,
    artworkUrl: '/src/assets/images/album_midnight_observatory_1798498835218.jpg',
    accentColor: '#6C92D9',
    bpm: 76,
    instruments: ['Analog Pad', 'Sine Bell', 'Deep Sub Bass'],
    instrumentFamily: 'pads-ambient',
    demoKey: 'observatory',
    defaultLoopStart: 12.63,
    defaultLoopEnd: 31.58,
    addedAt: '2026-11-18T08:00:00Z',
  },
  {
    id: 'demo-express',
    title: 'Coastal Express',
    artist: 'N. Lindholm',
    album: 'Coastal Sketches OST',
    source: 'demo',
    duration: 27.54,
    artworkUrl: '/src/assets/images/album_coastal_express_1798498834877.jpg',
    accentColor: '#43B3AE',
    bpm: 122,
    instruments: ['Synth Chords', 'Driving Bass', 'Hi-Hat Groove'],
    instrumentFamily: 'synth-rhythm',
    demoKey: 'express',
    defaultLoopStart: 7.87,
    defaultLoopEnd: 23.61,
    addedAt: '2026-11-22T08:00:00Z',
  },
];

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function addTone(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  freq: number,
  startTime: number,
  duration: number,
  gainPeak: number,
  type: OscillatorType,
  attack = 0.015,
  filterFreq = 2200,
) {
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const env = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(filterFreq, startTime);
  filter.Q.value = 0.8;

  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(gainPeak, startTime + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(filter);
  filter.connect(env);
  env.connect(dest);

  osc.start(startTime);
  osc.stop(startTime + duration + 0.04);
}

function addElectricPianoChord(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  notes: number[],
  startTime: number,
  duration: number,
  gainPeak: number,
) {
  notes.forEach((n, idx) => {
    const hz = midiToHz(n);
    const delay = idx * 0.018;
    addTone(ctx, dest, hz, startTime + delay, duration, gainPeak, 'sine', 0.02, 2400);
    addTone(ctx, dest, hz * 2, startTime + delay, duration * 0.38, gainPeak * 0.22, 'triangle', 0.008, 3000);
  });
}

function addSoftKick(ctx: OfflineAudioContext, dest: AudioNode, startTime: number, gainPeak: number) {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(115, startTime);
  osc.frequency.exponentialRampToValueAtTime(42, startTime + 0.14);
  env.gain.setValueAtTime(gainPeak, startTime);
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.22);
  osc.connect(env);
  env.connect(dest);
  osc.start(startTime);
  osc.stop(startTime + 0.24);
}

function addShakerNoise(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  startTime: number,
  duration: number,
  gainPeak: number,
  highpassHz: number,
) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = highpassHz;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(gainPeak, startTime + 0.008);
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
  src.connect(hp);
  hp.connect(env);
  env.connect(dest);
  src.start(startTime);
  src.stop(startTime + duration + 0.02);
}

function createNoiseBuffer(ctx: OfflineAudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 0.25);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 1337;
  for (let i = 0; i < length; i++) {
    seed = (seed * 16807) % 2147483647;
    data[i] = (seed / 2147483647) * 2 - 1;
  }
  return buffer;
}

/**
 * Synthesizes an original stereo composition directly into an AudioBuffer
 * with an intro, a musically continuous loop section, and a natural outro tail.
 */
export async function renderDemoTrackBuffer(
  key: NonNullable<Track['demoKey']>,
): Promise<{ buffer: AudioBuffer; loopStart: number; loopEnd: number }> {
  const sampleRate = 44100;
  const config = {
    harbor: {
      bpm: 88,
      introBars: 4,
      loopBars: 6,
      outroBars: 2,
      chords: [
        [53, 57, 60, 64], // Fmaj7
        [52, 55, 59, 62], // Em7
        [50, 53, 57, 60], // Dm7
        [48, 52, 55, 59], // Cmaj7
      ],
      bass: [41, 40, 38, 36],
      melody: [72, 74, 76, 74, 71, 67, 69, 72, 74, 76, 79, 76, 72, 71, 67, 64],
    },
    courtyard: {
      bpm: 104,
      introBars: 4,
      loopBars: 8,
      outroBars: 2,
      chords: [
        [55, 59, 62, 66], // Gmaj7
        [52, 55, 59, 62], // Em7
        [48, 52, 55, 59], // Cmaj7
        [50, 54, 57, 62], // Dadd9
      ],
      bass: [43, 40, 36, 38],
      melody: [74, 78, 79, 83, 79, 78, 74, 71, 72, 76, 79, 76, 74, 78, 74, 69],
    },
    observatory: {
      bpm: 76,
      introBars: 4,
      loopBars: 6,
      outroBars: 2,
      chords: [
        [50, 53, 57, 62], // Dm9
        [46, 50, 53, 57], // Bbmaj7
        [48, 52, 55, 58], // C7sus
        [45, 48, 52, 57], // Am7
      ],
      bass: [38, 34, 36, 33],
      melody: [69, 74, 77, 76, 74, 69, 65, 67, 72, 76, 74, 72, 69, 67, 65, 64],
    },
    express: {
      bpm: 122,
      introBars: 4,
      loopBars: 8,
      outroBars: 2,
      chords: [
        [57, 61, 64, 68], // Amaj7
        [54, 57, 61, 64], // F#m7
        [50, 54, 57, 61], // Dmaj7
        [52, 56, 59, 64], // E
      ],
      bass: [45, 42, 38, 40],
      melody: [76, 78, 81, 80, 76, 73, 78, 81, 83, 81, 78, 76, 73, 71, 73, 76],
    },
  }[key];

  const beatDur = 60 / config.bpm;
  const barDur = beatDur * 4;
  const totalBars = config.introBars + config.loopBars + config.outroBars;
  const totalDuration = totalBars * barDur;
  const loopStart = config.introBars * barDur;
  const loopEnd = (config.introBars + config.loopBars) * barDur;

  const ctx = new OfflineAudioContext(2, Math.ceil(totalDuration * sampleRate), sampleRate);
  const master = ctx.createGain();
  master.gain.value = 0.72;

  // Warm master compressor + stereo echo
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 3;

  const delayL = ctx.createDelay(1.0);
  delayL.delayTime.value = beatDur * 0.75;
  const delayGain = ctx.createGain();
  delayGain.gain.value = key === 'observatory' ? 0.28 : 0.16;
  const delayFilter = ctx.createBiquadFilter();
  delayFilter.type = 'lowpass';
  delayFilter.frequency.value = 1800;

  master.connect(comp);
  master.connect(delayL);
  delayL.connect(delayFilter);
  delayFilter.connect(delayGain);
  delayGain.connect(comp);
  comp.connect(ctx.destination);

  const noise = createNoiseBuffer(ctx);

  for (let bar = 0; bar < totalBars; bar++) {
    const barTime = bar * barDur;
    const isIntro = bar < config.introBars;
    const isOutro = bar >= config.introBars + config.loopBars;
    const localBar = isIntro ? bar : bar - config.introBars;
    const chordIdx = localBar % config.chords.length;
    const chord = config.chords[chordIdx];
    const bassNote = config.bass[chordIdx];

    // Electric piano / pad chord
    if (key === 'observatory') {
      chord.forEach((note) => {
        addTone(ctx, master, midiToHz(note), barTime, barDur * 1.05, 0.085, 'triangle', 0.35, 1100);
        addTone(ctx, master, midiToHz(note + 12), barTime, barDur * 1.0, 0.028, 'sine', 0.45, 1600);
      });
    } else if (key === 'express') {
      for (let b = 0; b < 4; b++) {
        if (b === 0 || b === 2 || !isIntro) {
          addElectricPianoChord(ctx, master, chord, barTime + b * beatDur, beatDur * 0.85, 0.055);
        }
      }
    } else {
      addElectricPianoChord(ctx, master, chord, barTime, barDur * 0.96, 0.075);
      if (key === 'harbor') {
        addElectricPianoChord(ctx, master, chord, barTime + beatDur * 2.5, beatDur * 1.3, 0.036);
      }
    }

    // Bass groove (enters smoothly in last bar of intro and stays solid during loop)
    if (!isIntro || bar >= config.introBars - 2) {
      const bassGain = isOutro ? 0.14 : 0.2;
      addTone(ctx, master, midiToHz(bassNote), barTime, beatDur * 1.85, bassGain, 'triangle', 0.02, 420);
      addTone(ctx, master, midiToHz(bassNote), barTime + beatDur * 2, beatDur * 1.15, bassGain * 0.85, 'triangle', 0.02, 380);
      if (key === 'express' || key === 'courtyard') {
        addTone(ctx, master, midiToHz(bassNote + 7), barTime + beatDur * 3.5, beatDur * 0.45, bassGain * 0.6, 'sine', 0.015, 520);
      }
    }

    // Melodic motif (distinctly clear in the loop section so looping feels seamless!)
    if (!isIntro && !isOutro) {
      for (let step = 0; step < 4; step++) {
        const idx = (localBar * 4 + step) % config.melody.length;
        const note = config.melody[idx];
        const t = barTime + step * beatDur + (step % 2 === 1 && key === 'harbor' ? beatDur * 0.12 : 0);
        if (key === 'courtyard') {
          addTone(ctx, master, midiToHz(note), t, beatDur * 0.65, 0.11, 'sine', 0.008, 3600);
          addTone(ctx, master, midiToHz(note + 12), t, beatDur * 0.22, 0.035, 'triangle', 0.004, 4200);
        } else if (key === 'observatory') {
          if (step === 0 || step === 2) {
            addTone(ctx, master, midiToHz(note), t, beatDur * 1.9, 0.09, 'sine', 0.03, 2200);
          }
        } else if (key === 'express') {
          addTone(ctx, master, midiToHz(note), t, beatDur * 0.55, 0.095, 'triangle', 0.01, 2800);
          addTone(ctx, master, midiToHz(note - 12), t + beatDur * 0.5, beatDur * 0.4, 0.045, 'sine', 0.01, 2000);
        } else {
          if (step !== 3 || localBar % 2 === 1) {
            addTone(ctx, master, midiToHz(note), t, beatDur * 1.15, 0.085, 'sine', 0.018, 2200);
          }
        }
      }
    }

    // Gentle intro arpeggio cue so the listener feels the track lifting into the loop
    if (isIntro && bar >= 1) {
      chord.forEach((n, idx) => {
        const t = barTime + idx * beatDur * 0.5;
        addTone(ctx, master, midiToHz(n + 12), t, beatDur * 0.8, 0.045, 'sine', 0.012, 2400);
      });
    }

    // Soft rhythmic pulse
    if (!isOutro && (!isIntro || bar >= config.introBars - 1)) {
      const kickVol = key === 'observatory' ? 0.11 : key === 'express' ? 0.22 : 0.16;
      addSoftKick(ctx, master, barTime, kickVol);
      if (key === 'express' || key === 'courtyard') {
        addSoftKick(ctx, master, barTime + beatDur * 2, kickVol * 0.88);
      } else {
        addSoftKick(ctx, master, barTime + beatDur * 2.5, kickVol * 0.72);
      }
      for (let e = 0; e < 8; e++) {
        const t = barTime + e * (beatDur / 2);
        const accented = e % 2 === 0;
        if (key !== 'observatory' || e % 2 === 0) {
          addShakerNoise(
            ctx,
            master,
            noise,
            t,
            accented ? 0.048 : 0.032,
            accented ? 0.042 : 0.022,
            5200,
          );
        }
      }
    }
  }

  const buffer = await ctx.startRendering();
  return { buffer, loopStart, loopEnd };
}
