import { EQ_FREQUENCIES_10, EQ_FREQUENCIES_20 } from '../data/presets';
import { EqBandCount, EqSettings } from '../types/nox';

export const BASS_SHELF_HZ = 95;
export const TREBLE_SHELF_HZ = 10000;
export const AIR_SHELF_HZ = 13500;
export const AUTO_LOUDNESS_TARGET_DBFS = -14;

export interface BiquadCoefficients {
  b0: number;
  b1: number;
  b2: number;
  a0: number;
  a1: number;
  a2: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Exact Audio EQ Cookbook / Web Audio BiquadFilterNode coefficients.
 */
export function computeBiquadCoefficients(
  type: 'peaking' | 'lowshelf' | 'highshelf',
  centerFreqHz: number,
  sampleRate: number,
  gainDb: number,
  q = 1.4
): BiquadCoefficients {
  if (Math.abs(gainDb) < 1e-4 || sampleRate <= 0) {
    return { b0: 1, b1: 0, b2: 0, a0: 1, a1: 0, a2: 0 };
  }

  const nyquist = sampleRate * 0.5;
  const f0 = clamp(centerFreqHz, 10, nyquist * 0.96);
  const w0 = (2 * Math.PI * f0) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const A = Math.pow(10, gainDb / 40);

  if (type === 'peaking') {
    const alpha = sinW0 / (2 * Math.max(0.1, q));
    return {
      b0: 1 + alpha * A,
      b1: -2 * cosW0,
      b2: 1 - alpha * A,
      a0: 1 + alpha / A,
      a1: -2 * cosW0,
      a2: 1 - alpha / A,
    };
  }

  // Shelf slope S = 1 matches Web Audio lowshelf/highshelf specification
  const alphaShelf = (sinW0 / 2) * Math.sqrt(2);
  const twoSqrtAAlpha = 2 * Math.sqrt(A) * alphaShelf;

  if (type === 'lowshelf') {
    return {
      b0: A * (A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha),
      b1: 2 * A * (A - 1 - (A + 1) * cosW0),
      b2: A * (A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha),
      a0: A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha,
      a1: -2 * (A - 1 + (A + 1) * cosW0),
      a2: A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha,
    };
  }

  // highshelf
  return {
    b0: A * (A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha),
    b1: -2 * A * (A - 1 + (A + 1) * cosW0),
    b2: A * (A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha),
    a0: A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha,
    a1: 2 * (A - 1 - (A + 1) * cosW0),
    a2: A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha,
  };
}

export function evaluateBiquadMagnitudeDb(
  coeffs: BiquadCoefficients,
  evalFreqHz: number,
  sampleRate: number
): number {
  const w = (2 * Math.PI * clamp(evalFreqHz, 1, sampleRate * 0.499)) / sampleRate;
  const cosW = Math.cos(w);
  const sinW = Math.sin(w);
  const cos2W = Math.cos(2 * w);
  const sin2W = Math.sin(2 * w);

  const numRe = coeffs.b0 + coeffs.b1 * cosW + coeffs.b2 * cos2W;
  const numIm = -(coeffs.b1 * sinW + coeffs.b2 * sin2W);
  const denRe = coeffs.a0 + coeffs.a1 * cosW + coeffs.a2 * cos2W;
  const denIm = -(coeffs.a1 * sinW + coeffs.a2 * sin2W);

  const numMagSq = numRe * numRe + numIm * numIm;
  const denMagSq = Math.max(1e-18, denRe * denRe + denIm * denIm);
  const mag = Math.sqrt(numMagSq / denMagSq);
  return 20 * Math.log10(Math.max(1e-6, mag));
}

/**
 * Evaluates total magnitude response (in dB) of NOX's active Web Audio EQ bank
 * (Bass Shelf 95 Hz + Treble Shelf 10 kHz + 10/20 peaking bands + optional preamp).
 */
export function computeEqResponseDb(
  evalFreqHz: number,
  sampleRate: number,
  eq: Pick<EqSettings, 'enabled' | 'bandCount' | 'gains10' | 'gains20' | 'bassBoostDb' | 'trebleDb' | 'preampDb'>,
  includePreamp = false
): number {
  if (!eq.enabled) return 0;

  const freqs = eq.bandCount === 10 ? EQ_FREQUENCIES_10 : EQ_FREQUENCIES_20;
  const gains = eq.bandCount === 10 ? eq.gains10 : eq.gains20;
  const q = eq.bandCount === 10 ? 1.4 : 2.8;

  let totalDb = includePreamp ? eq.preampDb : 0;

  if (Math.abs(eq.bassBoostDb) > 1e-4) {
    totalDb += evaluateBiquadMagnitudeDb(
      computeBiquadCoefficients('lowshelf', BASS_SHELF_HZ, sampleRate, eq.bassBoostDb),
      evalFreqHz,
      sampleRate
    );
  }
  if (Math.abs(eq.trebleDb) > 1e-4) {
    totalDb += evaluateBiquadMagnitudeDb(
      computeBiquadCoefficients('highshelf', TREBLE_SHELF_HZ, sampleRate, eq.trebleDb),
      evalFreqHz,
      sampleRate
    );
  }

  for (let i = 0; i < freqs.length; i++) {
    const g = gains[i] ?? 0;
    if (Math.abs(g) < 1e-4) continue;
    totalDb += evaluateBiquadMagnitudeDb(
      computeBiquadCoefficients('peaking', freqs[i], sampleRate, g, q),
      evalFreqHz,
      sampleRate
    );
  }

  return totalDb;
}

/**
 * Evaluates full NOX 32-bit mastering magnitude response: active EQ bank + 13.5 kHz Air Shelf.
 */
export function computeMasteringResponseDb(
  evalFreqHz: number,
  sampleRate: number,
  eq: Pick<EqSettings, 'enabled' | 'bandCount' | 'gains10' | 'gains20' | 'bassBoostDb' | 'trebleDb' | 'preampDb'>,
  airShelfDb: number,
  airActive = true,
  includePreamp = false
): number {
  let totalDb = computeEqResponseDb(evalFreqHz, sampleRate, eq, includePreamp);
  if (airActive && Math.abs(airShelfDb) > 1e-4) {
    totalDb += evaluateBiquadMagnitudeDb(
      computeBiquadCoefficients('highshelf', AIR_SHELF_HZ, sampleRate, airShelfDb),
      evalFreqHz,
      sampleRate
    );
  }
  return totalDb;
}

export interface EqCurvePoint {
  freqHz: number;
  db: number;
  normX: number;
}

export function sampleEqResponseCurve(
  pointCount: number,
  minFreqHz: number,
  maxFreqHz: number,
  sampleRate: number,
  eq: Pick<EqSettings, 'enabled' | 'bandCount' | 'gains10' | 'gains20' | 'bassBoostDb' | 'trebleDb' | 'preampDb'>,
  includePreamp = false
): EqCurvePoint[] {
  const safeCount = Math.max(8, pointCount);
  const logMin = Math.log10(Math.max(10, minFreqHz));
  const logMax = Math.log10(Math.max(minFreqHz + 1, maxFreqHz));
  const pts: EqCurvePoint[] = [];

  for (let i = 0; i < safeCount; i++) {
    const normX = i / (safeCount - 1);
    const freqHz = Math.pow(10, logMin + normX * (logMax - logMin));
    pts.push({
      freqHz,
      db: computeEqResponseDb(freqHz, sampleRate, eq, includePreamp),
      normX,
    });
  }
  return pts;
}

export function sampleMasteringResponseCurve(
  pointCount: number,
  minFreqHz: number,
  maxFreqHz: number,
  sampleRate: number,
  eq: Pick<EqSettings, 'enabled' | 'bandCount' | 'gains10' | 'gains20' | 'bassBoostDb' | 'trebleDb' | 'preampDb'>,
  airShelfDb: number,
  airActive = true,
  includePreamp = false
): EqCurvePoint[] {
  const safeCount = Math.max(8, pointCount);
  const logMin = Math.log10(Math.max(10, minFreqHz));
  const logMax = Math.log10(Math.max(minFreqHz + 1, maxFreqHz));
  const pts: EqCurvePoint[] = [];

  for (let i = 0; i < safeCount; i++) {
    const normX = i / (safeCount - 1);
    const freqHz = Math.pow(10, logMin + normX * (logMax - logMin));
    pts.push({
      freqHz,
      db: computeMasteringResponseDb(freqHz, sampleRate, eq, airShelfDb, airActive, includePreamp),
      normX,
    });
  }
  return pts;
}

/**
 * Computes normalized 3-band spectral energy breakdown (<250 Hz Low, 250-4000 Hz Mid, >4 kHz Air/High).
 */
export function computeSpectralBandsPct(
  channels: ArrayLike<number>[],
  sampleRate: number
): { lowPct: number; midPct: number; highPct: number } {
  if (!channels || channels.length === 0 || (channels[0]?.length ?? 0) === 0 || sampleRate <= 0) {
    return { lowPct: 34, midPct: 33, highPct: 33 };
  }

  const dt = 1 / sampleRate;
  const rcLow = 1 / (2 * Math.PI * 250);
  const lpAlpha = dt / (rcLow + dt);
  const rcHigh = 1 / (2 * Math.PI * 4000);
  const hpAlpha = rcHigh / (rcHigh + dt);

  let lowE = 0;
  let midE = 0;
  let highE = 0;

  const chLimit = Math.min(2, channels.length);
  const length = channels[0].length;
  // Use up to 480k consecutive samples from channel(s) to preserve filter continuity cleanly
  const sampleLimit = Math.min(length, 480_000);

  for (let ch = 0; ch < chLimit; ch++) {
    const data = channels[ch];
    let lpState = 0;
    let hpState = 0;
    let prevX = 0;

    for (let i = 0; i < sampleLimit; i++) {
      const x = data[i];
      lpState = lpState + lpAlpha * (x - lpState);
      hpState = hpAlpha * (hpState + x - prevX);
      prevX = x;
      const mid = x - lpState - hpState;
      lowE += lpState * lpState;
      midE += mid * mid;
      highE += hpState * hpState;
    }
  }

  const total = lowE + midE + highE;
  if (total <= 1e-12) {
    return { lowPct: 34, midPct: 33, highPct: 33 };
  }

  const lowPct = Math.round((lowE / total) * 100);
  const highPct = Math.round((highE / total) * 100);
  const midPct = Math.max(0, 100 - lowPct - highPct);
  return { lowPct, midPct, highPct };
}

/**
 * Log-frequency interpolates EQ band gains cleanly between 10-band and 20-band topologies.
 */
export function interpolateBandGains(
  sourceGains: number[],
  fromCount: EqBandCount,
  toCount: EqBandCount
): number[] {
  const fromFreqs = fromCount === 10 ? EQ_FREQUENCIES_10 : EQ_FREQUENCIES_20;
  const toFreqs = toCount === 10 ? EQ_FREQUENCIES_10 : EQ_FREQUENCIES_20;

  if (fromCount === toCount) {
    return toFreqs.map((_, i) => clamp(Math.round((sourceGains[i] ?? 0) * 2) / 2, -12, 12) || 0);
  }

  const fromLog = fromFreqs.map((f) => Math.log10(f));

  return toFreqs.map((targetFreq) => {
    const targetLog = Math.log10(targetFreq);
    if (targetLog <= fromLog[0]) {
      return clamp(Math.round((sourceGains[0] ?? 0) * 2) / 2, -12, 12) || 0;
    }
    const lastIdx = fromLog.length - 1;
    if (targetLog >= fromLog[lastIdx]) {
      return clamp(Math.round((sourceGains[lastIdx] ?? 0) * 2) / 2, -12, 12) || 0;
    }

    let hi = 1;
    while (hi < fromLog.length && fromLog[hi] < targetLog) {
      hi++;
    }
    const lo = hi - 1;
    const span = Math.max(1e-6, fromLog[hi] - fromLog[lo]);
    const t = (targetLog - fromLog[lo]) / span;
    const gLo = sourceGains[lo] ?? 0;
    const gHi = sourceGains[hi] ?? 0;
    const interpolated = gLo + (gHi - gLo) * t;
    return clamp(Math.round(interpolated * 2) / 2, -12, 12) || 0;
  });
}

/**
 * Computes integrated RMS in dBFS across PCM channels (with strided sampling for very long buffers).
 */
export function computeChannelListRmsDb(channels: ArrayLike<number>[]): number {
  if (!channels || channels.length === 0) return -72;
  const length = channels[0]?.length ?? 0;
  if (length === 0) return -72;

  const stride = length > 1_000_000 ? Math.floor(length / 500_000) : 1;
  let sumSq = 0;
  let count = 0;

  for (let ch = 0; ch < channels.length; ch++) {
    const data = channels[ch];
    for (let i = 0; i < data.length; i += stride) {
      const s = data[i];
      sumSq += s * s;
      count++;
    }
  }

  if (count === 0) return -72;
  const rms = Math.sqrt(sumSq / count);
  return rms > 1e-4 ? Math.max(-72, 20 * Math.log10(rms)) : -72;
}

/**
 * Resolves the applied normalization trim in dB.
 * Explicit non-zero ReplayGain metadata takes precedence; otherwise auto-levels
 * decoded audio toward targetRmsDb (-14 dBFS) with safe clamping [-9, +6] dB.
 */
export function computeNormalizationDb(
  measuredRmsDb: number | null,
  explicitReplayGainDb = 0,
  targetRmsDb = AUTO_LOUDNESS_TARGET_DBFS
): number {
  if (Number.isFinite(explicitReplayGainDb) && Math.abs(explicitReplayGainDb) > 0.05) {
    return clamp(explicitReplayGainDb, -12, 12);
  }
  if (measuredRmsDb === null || !Number.isFinite(measuredRmsDb) || measuredRmsDb <= -60) {
    return 0;
  }
  return clamp(Number((targetRmsDb - measuredRmsDb).toFixed(2)), -9, 6);
}
