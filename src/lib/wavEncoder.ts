/**
 * Encodes a Web Audio AudioBuffer into a 16-bit PCM WAV Blob so built-in
 * synthesized tracks can be streamed to live Cast listeners.
 */
export function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataByteLength = numFrames * blockAlign;
  const wavBuffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(wavBuffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([wavBuffer], { type: 'audio/wav' });
}

/**
 * Downsamples an already-decoded AudioBuffer offline (mono + reduced sample rate,
 * falling back to 8-bit PCM for extra-long mixes) so large tracks can still stream
 * to Cast listeners under maxBytes without interrupting or muting host playback.
 */
export async function audioBufferToCompactWavBlob(
  buffer: AudioBuffer,
  maxBytes = 22 * 1024 * 1024,
): Promise<Blob> {
  const duration = Math.max(0.1, buffer.duration);
  const candidate16BitRates = [22050, 16000, 12000, 11025, 8000];
  let targetRate: number | null = null;
  let bitsPerSample: 8 | 16 = 16;

  for (const sr of candidate16BitRates) {
    if (44 + Math.ceil(duration * sr) * 2 <= maxBytes) {
      targetRate = sr;
      break;
    }
  }

  if (targetRate === null) {
    bitsPerSample = 8;
    const candidate8BitRates = [11025, 8000, 6000];
    for (const sr of candidate8BitRates) {
      if (44 + Math.ceil(duration * sr) <= maxBytes) {
        targetRate = sr;
        break;
      }
    }
    if (targetRate === null) {
      targetRate = Math.max(4000, Math.floor((maxBytes - 4096) / duration));
    }
  }

  const targetFrames = Math.max(1, Math.min(Math.ceil(duration * targetRate), maxBytes - 44));
  const offline = new OfflineAudioContext(1, targetFrames, targetRate);
  const src = offline.createBufferSource();
  src.buffer = buffer;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();

  const samples = rendered.getChannelData(0);
  const numFrames = samples.length;
  const bytesPerSample = bitsPerSample === 8 ? 1 : 2;
  const blockAlign = bytesPerSample;
  const dataByteLength = numFrames * blockAlign;
  const wavBuffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(wavBuffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  if (bitsPerSample === 16) {
    for (let i = 0; i < numFrames; i++) {
      const sample = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  } else {
    for (let i = 0; i < numFrames; i++) {
      const sample = Math.max(-1, Math.min(1, samples[i]));
      view.setUint8(offset, Math.round((sample + 1) * 127.5));
      offset += 1;
    }
  }

  return new Blob([wavBuffer], { type: 'audio/wav' });
}

