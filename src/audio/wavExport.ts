import { computeNormalizationDb, computeSpectralBandsPct } from '../core/dspMath';
import { EQ_FREQUENCIES_10, EQ_FREQUENCIES_20 } from '../data/presets';
import { loadTrackBlob } from '../db/noxDb';
import { AppSettings, MasterExportFormat, SignalAnalysisMetrics, Track } from '../types/nox';
import { createHarmonicExciterCurve } from './NoxAudioEngine';
import { renderStudioTrackBuffer } from './studioTracks';

function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export function analyzeAudioBuffer(buffer: AudioBuffer): SignalAnalysisMetrics {
  const numChannels = buffer.numberOfChannels;
  const length = buffer.length;
  let peak = 0;
  let sumSq = 0;
  let clippedSamples = 0;
  const totalSamples = Math.max(1, numChannels * length);
  const channels: Float32Array[] = [];

  for (let ch = 0; ch < numChannels; ch++) {
    const data = buffer.getChannelData(ch);
    channels.push(data);
    for (let i = 0; i < length; i++) {
      const s = data[i];
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
      if (abs >= 0.999) clippedSamples++;
      sumSq += s * s;
    }
  }

  const rms = Math.sqrt(sumSq / totalSamples);
  const peakDb = peak > 1e-6 ? Number((20 * Math.log10(peak)).toFixed(2)) : -72;
  const rmsDb = rms > 1e-6 ? Number((20 * Math.log10(rms)).toFixed(2)) : -72;
  const crestDb = Number(Math.max(0, peakDb - rmsDb).toFixed(2));
  const spectral = computeSpectralBandsPct(channels, buffer.sampleRate);

  return {
    peakDb,
    rmsDb,
    crestDb,
    clippedSamples,
    sampleRate: buffer.sampleRate,
    duration: Number(buffer.duration.toFixed(2)),
    ...spectral,
  };
}

export async function analyzeTrackFromSource(track: Track): Promise<SignalAnalysisMetrics> {
  const sampleRate = track.sampleRate || 48000;
  let buffer: AudioBuffer | null = null;
  if (!track.isBuiltIn || track.hasMasteredOverride) {
    const raw = await loadTrackBlob(track.id);
    if (raw) {
      const decoderCtx = new OfflineAudioContext(2, 64, sampleRate);
      buffer = await decoderCtx.decodeAudioData(raw.slice(0));
    }
  }
  if (!buffer) {
    buffer = await renderStudioTrackBuffer(track.id, sampleRate);
  }
  return analyzeAudioBuffer(buffer);
}

function writeWavHeader(
  view: DataView,
  numChannels: number,
  sampleRate: number,
  numFrames: number,
  bitsPerSample: 16 | 24 | 32,
  isFloat32: boolean
) {
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, isFloat32 ? 3 : 1, true); // 3 = IEEE 32-bit Float, 1 = PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
}

export function encodeWavArrayBufferFromAudioBuffer(buffer: AudioBuffer): ArrayBuffer {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const dataSize = numFrames * numChannels * 2;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  writeWavHeader(view, numChannels, sampleRate, numFrames, 16, false);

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

  return arrayBuffer;
}

export async function downloadTrackAudioFile(track: Track): Promise<void> {
  let blob: Blob;
  let fileName: string;

  if (!track.isBuiltIn || track.hasMasteredOverride) {
    const raw = await loadTrackBlob(track.id);
    if (!raw) throw new Error('Audio data not found.');
    blob = new Blob([raw], { type: track.hasMasteredOverride ? 'audio/wav' : undefined });
    fileName = track.hasMasteredOverride
      ? `${track.title.replace(/[^a-z0-9-_ ]/gi, '')} [NOX Mastered].wav`
      : track.fileName || `${track.title}.audio`;
  } else {
    const buffer = await renderStudioTrackBuffer(track.id, 48000);
    blob = new Blob([encodeWavArrayBufferFromAudioBuffer(buffer)], { type: 'audio/wav' });
    fileName = `${track.title.replace(/[^a-z0-9-_ ]/gi, '')}.wav`;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function createOfflineDspContext(channels: number, lengthAtRate: number, sampleRate: number): OfflineAudioContext {
  return new OfflineAudioContext(channels, lengthAtRate, sampleRate);
}

export interface MasterRenderResult {
  wavBuffer: ArrayBuffer;
  wavBlob: Blob;
  internalLibraryBuffer: ArrayBuffer;
  fileName: string;
  sampleRate: number;
  internalSampleRate: number;
  bitsPerSample: 16 | 24 | 32;
  preAnalysis: SignalAnalysisMetrics;
  postAnalysis: SignalAnalysisMetrics;
  originalRawBuffer: ArrayBuffer | null;
}

function encodeFloat32WavFromAudioBuffer(buffer: AudioBuffer): ArrayBuffer {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const dataSize = numFrames * numChannels * 4;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  writeWavHeader(view, numChannels, sampleRate, numFrames, 32, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-0.9999, Math.min(0.9999, channels[ch][i]));
      view.setFloat32(offset, sample, true);
      offset += 4;
    }
  }

  return arrayBuffer;
}

/**
 * Renders the complete NOX 32-bit float DSP chain + Lanczos-4 Windowed-Sinc resampling
 * and returns the encoded WAV buffer, Blob, filename, original raw bytes (for backup),
 * and measured pre/post PCM signal analysis metrics.
 */
export async function renderMasteredTrackResult(
  track: Track,
  settings: AppSettings,
  format: MasterExportFormat,
  onProgress?: (percent: number, stageLabel: string) => void
): Promise<MasterRenderResult> {
  const targetRate = format === 'wav_32f_384k' ? 384000 : format === 'wav_24_192k' ? 192000 : 48000;
  const bitsPerSample: 16 | 24 | 32 = format === 'wav_32f_384k' ? 32 : format === 'wav_24_192k' ? 24 : 16;
  const isFloat32 = format === 'wav_32f_384k';

  onProgress?.(6, 'Decoding source audio buffer...');

  const candidateRates = targetRate >= 192000 ? [192000, 96000, 48000] : [48000];
  let dspRate = 48000;
  for (const r of candidateRates) {
    try {
      const probe = new OfflineAudioContext(2, 64, r);
      dspRate = probe.sampleRate;
      break;
    } catch {
      // try lower candidate
    }
  }

  let sourceBuffer: AudioBuffer;
  let originalRawBuffer: ArrayBuffer | null = null;
  if (!track.isBuiltIn || track.hasMasteredOverride) {
    const raw = await loadTrackBlob(track.id);
    if (!raw && !track.isBuiltIn) {
      throw new Error('Local audio buffer not found.');
    }
    if (raw) {
      originalRawBuffer = raw;
      const decoderCtx = new OfflineAudioContext(2, 64, dspRate);
      sourceBuffer = await decoderCtx.decodeAudioData(raw.slice(0));
    } else {
      sourceBuffer = await renderStudioTrackBuffer(track.id, dspRate);
      originalRawBuffer = encodeWavArrayBufferFromAudioBuffer(sourceBuffer);
    }
  } else {
    sourceBuffer = await renderStudioTrackBuffer(track.id, dspRate);
    originalRawBuffer = encodeWavArrayBufferFromAudioBuffer(sourceBuffer);
  }

  const preAnalysis = analyzeAudioBuffer(sourceBuffer);

  onProgress?.(24, `Processing 32-bit float DSP @ ${(dspRate / 1000).toFixed(0)} kHz...`);

  const numChannels = Math.min(2, Math.max(1, sourceBuffer.numberOfChannels));
  const dspFrames = Math.ceil(sourceBuffer.duration * dspRate);
  const offline = createOfflineDspContext(numChannels, dspFrames, dspRate);

  const src = offline.createBufferSource();
  src.buffer = sourceBuffer;

  const preamp = offline.createGain();
  preamp.gain.value = settings.eq.enabled ? dbToGain(settings.eq.preampDb) : 1;

  const bassShelf = offline.createBiquadFilter();
  bassShelf.type = 'lowshelf';
  bassShelf.frequency.value = 95;
  bassShelf.gain.value = settings.eq.enabled ? settings.eq.bassBoostDb : 0;

  const trebleShelf = offline.createBiquadFilter();
  trebleShelf.type = 'highshelf';
  trebleShelf.frequency.value = 10000;
  trebleShelf.gain.value = settings.eq.enabled ? settings.eq.trebleDb : 0;

  const freqs = settings.eq.bandCount === 10 ? EQ_FREQUENCIES_10 : EQ_FREQUENCIES_20;
  const gains = settings.eq.bandCount === 10 ? settings.eq.gains10 : settings.eq.gains20;
  const q = settings.eq.bandCount === 10 ? 1.4 : 2.8;

  src.connect(preamp);
  preamp.connect(bassShelf);
  bassShelf.connect(trebleShelf);

  let tail: AudioNode = trebleShelf;
  for (let i = 0; i < freqs.length; i++) {
    const f = offline.createBiquadFilter();
    f.type = 'peaking';
    f.frequency.value = freqs[i];
    f.Q.value = q;
    f.gain.value = settings.eq.enabled ? (gains[i] ?? 0) : 0;
    tail.connect(f);
    tail = f;
  }

  const airShelf = offline.createBiquadFilter();
  airShelf.type = 'highshelf';
  airShelf.frequency.value = 13500;
  airShelf.gain.value = settings.aiMaster.highFreqAirDb;

  const exciterDry = offline.createGain();
  exciterDry.gain.value = 1.0;

  const exciterWet = offline.createGain();
  exciterWet.gain.value = Math.max(0, Math.min(0.28, settings.aiMaster.harmonicExciterDrive * 0.28));

  const exciterHp = offline.createBiquadFilter();
  exciterHp.type = 'highpass';
  exciterHp.frequency.value = 3400;
  exciterHp.Q.value = 0.7;

  const exciterShaper = offline.createWaveShaper();
  exciterShaper.curve = createHarmonicExciterCurve();
  exciterShaper.oversample = '4x';

  const compressor = offline.createDynamicsCompressor();
  compressor.knee.value = 14;
  compressor.attack.value = 0.008;
  compressor.release.value = 0.18;
  compressor.threshold.value = settings.eq.compressorEnabled ? settings.eq.compressorThresholdDb : 0;
  compressor.ratio.value = settings.eq.compressorEnabled ? settings.eq.compressorRatio : 1;

  const limiter = offline.createDynamicsCompressor();
  limiter.threshold.value = settings.eq.limiterEnabled ? -0.4 : 0;
  limiter.knee.value = 0;
  limiter.ratio.value = settings.eq.limiterEnabled ? 20 : 1;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.05;

  const normGain = offline.createGain();
  const normDb = settings.eq.loudnessNormalization
    ? computeNormalizationDb(preAnalysis.rmsDb, track.replayGainDb ?? 0)
    : 0;
  normGain.gain.value = dbToGain(normDb);

  tail.connect(airShelf);
  airShelf.connect(exciterDry);
  exciterDry.connect(compressor);

  airShelf.connect(exciterHp);
  exciterHp.connect(exciterShaper);
  exciterShaper.connect(exciterWet);
  exciterWet.connect(compressor);

  compressor.connect(limiter);
  limiter.connect(normGain);
  normGain.connect(offline.destination);

  src.start(0);
  const rendered = await offline.startRendering();
  const postAnalysis = analyzeAudioBuffer(rendered);

  onProgress?.(55, `Windowed-Sinc resampling to ${(targetRate / 1000).toFixed(0)} kHz (${bitsPerSample}-bit)...`);

  const inFrames = rendered.length;
  const ratio = targetRate / rendered.sampleRate;
  const outFrames = Math.max(1, Math.round(inFrames * ratio));

  const bytesPerSample = bitsPerSample / 8;
  const dataSize = outFrames * numChannels * bytesPerSample;
  const wavBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wavBuffer);
  writeWavHeader(view, numChannels, targetRate, outFrames, bitsPerSample, isFloat32);

  const inChannels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    inChannels.push(rendered.getChannelData(ch));
  }

  // Lanczos-4 Windowed-Sinc interpolation (8-tap kernel)
  const A = 4;
  const chunkFrames = 65536;
  let offset = 44;

  for (let start = 0; start < outFrames; start += chunkFrames) {
    const end = Math.min(outFrames, start + chunkFrames);
    for (let i = start; i < end; i++) {
      const srcPos = i / ratio;
      const base = Math.floor(srcPos);

      for (let ch = 0; ch < numChannels; ch++) {
        const data = inChannels[ch];
        let acc = 0;

        if (Math.abs(ratio - 1) < 1e-6 && base < inFrames) {
          acc = data[base];
        } else {
          for (let tap = base - A + 1; tap <= base + A; tap++) {
            const idx = tap < 0 ? 0 : tap >= inFrames ? inFrames - 1 : tap;
            const d = srcPos - tap;
            let w: number;
            if (Math.abs(d) < 1e-7) {
              w = 1;
            } else if (Math.abs(d) >= A) {
              w = 0;
            } else {
              const piD = Math.PI * d;
              w = (Math.sin(piD) / piD) * (Math.sin(piD / A) / (piD / A));
            }
            acc += data[idx] * w;
          }
        }

        const clamped = Math.max(-0.9999, Math.min(0.9999, acc));
        if (isFloat32) {
          view.setFloat32(offset, clamped, true);
          offset += 4;
        } else if (bitsPerSample === 24) {
          const int24 = Math.round(clamped * 0x7fffff);
          view.setUint8(offset, int24 & 0xff);
          view.setUint8(offset + 1, (int24 >> 8) & 0xff);
          view.setUint8(offset + 2, (int24 >> 16) & 0xff);
          offset += 3;
        } else {
          view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
          offset += 2;
        }
      }
    }

    const pct = 55 + Math.round((end / outFrames) * 42);
    onProgress?.(pct, `Encoding ${bitsPerSample}-bit ${(targetRate / 1000).toFixed(0)} kHz WAV...`);
    await new Promise((r) => setTimeout(r, 0));
  }

  onProgress?.(100, 'Master ready');

  const wavBlob = new Blob([wavBuffer], { type: 'audio/wav' });
  const internalLibraryBuffer =
    targetRate <= 192000 && bitsPerSample !== 24
      ? wavBuffer
      : encodeFloat32WavFromAudioBuffer(rendered);
  const rateLabel = `${Math.round(targetRate / 1000)}kHz`;
  const bitLabel = isFloat32 ? '32bit-Float' : `${bitsPerSample}bit`;
  const cleanTitle = track.title.replace(/[^a-z0-9-_ ]/gi, '') || 'NOX-Track';
  const fileName = `${cleanTitle} [NOX AI Master ${bitLabel} ${rateLabel}].wav`;

  return {
    wavBuffer,
    wavBlob,
    internalLibraryBuffer,
    fileName,
    sampleRate: targetRate,
    internalSampleRate: targetRate <= 192000 && bitsPerSample !== 24 ? targetRate : rendered.sampleRate,
    bitsPerSample,
    preAnalysis,
    postAnalysis,
    originalRawBuffer,
  };
}

export async function exportMasteredTrackFile(
  track: Track,
  settings: AppSettings,
  format: MasterExportFormat,
  onProgress?: (percent: number, stageLabel: string) => void
): Promise<MasterRenderResult> {
  const result = await renderMasteredTrackResult(track, settings, format, onProgress);
  const url = URL.createObjectURL(result.wavBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = result.fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2500);
  return result;
}
