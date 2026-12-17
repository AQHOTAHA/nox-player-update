import {
  AiMasterBlueprint,
  AudioMetrics,
  SignalAnalysisMetrics,
  Track,
} from '../types/nox';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function interpolate10to20(g10: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < 20; i++) {
    const pos = (i / 19) * 9;
    const lo = Math.floor(pos);
    const hi = Math.min(9, lo + 1);
    const t = pos - lo;
    out.push(Number((g10[lo] * (1 - t) + g10[hi] * t).toFixed(1)));
  }
  return out;
}

/**
 * Deterministic 100% on-device DSP mastering calculation when Privacy -> Local Processing Only
 * is enabled (or when working offline without external Gemini / Google Search calls).
 * Derives EQ curves, headroom-safe preamp, air restoration, and dynamics directly from
 * measured PCM peak/RMS/crest telemetry and sample rate.
 */
export function generateLocalMasteringBlueprint(
  track: Pick<Track, 'id' | 'title' | 'artist' | 'sampleRate' | 'format'>,
  sourceAnalysis: SignalAnalysisMetrics | null,
  liveMetrics: AudioMetrics | null,
  focusGoal: string
): AiMasterBlueprint {
  const crestDb = sourceAnalysis?.crestDb ?? liveMetrics?.dynamicRangeDb ?? 10.5;
  const peakDb = sourceAnalysis?.peakDb ?? liveMetrics?.peakDb ?? -1.8;
  const rmsDb = sourceAnalysis?.rmsDb ?? liveMetrics?.rmsDb ?? -16.0;
  const clippedSamples = sourceAnalysis?.clippedSamples ?? 0;
  const sr = sourceAnalysis?.sampleRate ?? track.sampleRate ?? 48000;
  const goalLower = focusGoal.toLowerCase();

  // Detect over-compressed / hot sources vs dynamic hi-res recordings
  const isHotOrCompressed = crestDb < 8.5 || rmsDb > -11.5 || clippedSamples > 0;
  const isLossyOrStandardRate = sr <= 48000;

  // Base 10-band curve [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
  const gains10 = [1.2, 1.4, 0.4, -0.8, -0.4, 0.3, 0.9, 1.3, 1.8, 2.2];

  if (goalLower.includes('warm') || goalLower.includes('analog')) {
    gains10[0] += 0.8;
    gains10[1] += 1.0;
    gains10[4] += 0.6;
    gains10[7] -= 0.7;
    gains10[8] -= 0.4;
  } else if (goalLower.includes('vocal') || goalLower.includes('neutral')) {
    gains10[1] -= 0.6;
    gains10[3] -= 0.8;
    gains10[5] += 0.9;
    gains10[6] += 1.3;
    gains10[7] += 0.8;
  } else if (goalLower.includes('wide') || goalLower.includes('cinematic')) {
    gains10[0] += 1.1;
    gains10[1] += 0.7;
    gains10[8] += 0.7;
    gains10[9] += 0.9;
  }

  if (isHotOrCompressed) {
    // Tame boxy upper-mids and add negative preamp headroom before harmonic excitation
    gains10[2] -= 0.6;
    gains10[3] -= 0.8;
    gains10[6] -= 0.5;
  }

  const normalized10 = gains10.map((v) => Number(clamp(v, -10, 10).toFixed(1)));
  const gains20 = interpolate10to20(normalized10);

  const maxPositiveBand = Math.max(0, ...normalized10);
  const headroomPenalty = peakDb > -1.0 ? -1.8 : peakDb > -2.5 ? -1.0 : 0;
  const preampDb = Number(
    clamp(-(maxPositiveBand * 0.65) + headroomPenalty - (clippedSamples > 0 ? 1.2 : 0), -8, 2).toFixed(1)
  );

  const bassShelfDb = Number(
    clamp(goalLower.includes('warm') ? 2.2 : isHotOrCompressed ? 0.6 : 1.4, -4, 5).toFixed(1)
  );
  const trebleShelfDb = Number(
    clamp(isLossyOrStandardRate ? 1.8 : 1.0, -4, 5).toFixed(1)
  );
  const highFreqAirDb = Number(
    clamp(isLossyOrStandardRate ? 2.8 : 1.6, 0, 5.5).toFixed(1)
  );
  const harmonicExciterDrive = Number(
    clamp(goalLower.includes('warm') ? 0.38 : isHotOrCompressed ? 0.16 : 0.28, 0, 0.85).toFixed(2)
  );
  const compressorThresholdDb = Math.round(clamp(isHotOrCompressed ? -11 : -17, -28, -8));
  const compressorRatio = Number(clamp(isHotOrCompressed ? 1.8 : 2.5, 1.2, 5.0).toFixed(1));
  const spatialWidth = Number(
    clamp(goalLower.includes('wide') || goalLower.includes('cinematic') ? 1.22 : 1.08, 0.85, 1.35).toFixed(2)
  );

  const notes: string[] = [
    `On-device PCM telemetry: Peak ${peakDb.toFixed(1)} dBFS, RMS ${rmsDb.toFixed(1)} dBFS, Crest ${crestDb.toFixed(1)} dB (${Math.round(sr / 1000)} kHz source).`,
    `Conservative ${preampDb} dB preamp headroom trim guards 32-bit float bus peaks against inter-sample clipping.`,
    isLossyOrStandardRate
      ? `Applied +${highFreqAirDb} dB 13.5 kHz air restoration and ${harmonicExciterDrive}x harmonic enrichment prior to 384 kHz Lanczos-4 oversampling.`
      : `Preserved native high-sample-rate transient extension with subtle +${highFreqAirDb} dB upper-air polish.`,
  ];

  if (clippedSamples > 0) {
    notes.push(
      `Detected ${clippedSamples} clipped source samples; backed off preamp and set gentle ${compressorRatio}:1 peak control.`
    );
  }

  return {
    trackId: track.id,
    trackTitle: track.title,
    trackArtist: track.artist,
    acousticProfile: `Local DSP Acoustic Analysis (${isHotOrCompressed ? 'Dense/Compressed Master Recovery' : 'Dynamic Hi-Res Polish'}) — computed 100% on-device with zero external network calls.`,
    targetGenre: isHotOrCompressed ? 'Local DSP · Dynamic Recovery' : 'Local DSP · Hi-Res Reference',
    targetLufs: isHotOrCompressed ? -13.5 : -12.0,
    preampDb,
    bassShelfDb,
    trebleShelfDb,
    highFreqAirDb,
    harmonicExciterDrive,
    compressorThresholdDb,
    compressorRatio,
    spatialWidth,
    gains10: normalized10,
    gains20,
    masteringNotes: notes,
    sources: [],
    generatedAt: Date.now(),
  };
}
