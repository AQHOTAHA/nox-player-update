import { describe, expect, it } from 'vitest';
import { BUILTIN_TRACKS, parseTrackMetadataFromFile } from '../../audio/studioTracks';
import { analyzeAudioBuffer } from '../../audio/wavExport';
import { DEFAULT_APP_SETTINGS, SIMULATED_APP_CONTEXTS } from '../../data/presets';
import {
  clampDarkBackgroundHex,
  getReadableAccentHex,
  sanitizeImportedThemeTokens,
  THEME_PRESETS,
} from '../../data/themes';
import { AdaptiveRule, SignalAnalysisMetrics, ThemeTokens } from '../../types/nox';
import {
  computeAdaptiveTargetGain,
  matchAdaptiveRule,
  resolveContextAutomation,
} from '../adaptiveMatcher';
import {
  computeChannelListRmsDb,
  computeEqResponseDb,
  computeMasteringResponseDb,
  computeNormalizationDb,
  computeSpectralBandsPct,
  interpolateBandGains,
  sampleEqResponseCurve,
  sampleMasteringResponseCurve,
} from '../dspMath';
import { formatLyricsToLrc, isDuplicateTrackCandidate, parseLrcText } from '../libraryEngine';
import { generateLocalMasteringBlueprint } from '../localMastering';
import { noxEvents } from '../noxEvents';
import {
  computeNextTrackId,
  computePrevTrackId,
  enqueueTrackLast,
  enqueueTrackNext,
  removeTrackFromQueue,
  reorderIds,
  resolveQueueTracks,
} from '../queueEngine';
import { sanitizeImportedAppSettings } from '../settingsPortability';

describe('adaptiveMatcher', () => {
  const sampleRules: AdaptiveRule[] = [
    {
      id: 'r-disabled',
      processPattern: 'valorant*',
      appLabel: 'Disabled Override',
      profileId: 'open_world',
      maxMusicVolume: 0.9,
      duckingFloor: 0.4,
      enabled: false,
    },
    {
      id: 'r-fps',
      processPattern: 'VALORANT-Win64-Shipping.exe;cs2.exe,apex*',
      appLabel: 'Competitive FPS',
      profileId: 'fps_competitive',
      maxMusicVolume: 0.58,
      duckingFloor: 0.14,
      enabled: true,
    },
    {
      id: 'r-ide',
      processPattern: 'Code.exe;idea64.exe',
      appLabel: 'IDE Deep Work',
      profileId: 'coding_focus',
      maxMusicVolume: 0.82,
      duckingFloor: 0.28,
      enabled: true,
    },
  ];

  it('skips disabled rules and matches semicolon/comma separated patterns case-insensitively', () => {
    const matched = matchAdaptiveRule('valorant-win64-shipping.exe', 'VALORANT', sampleRules);
    expect(matched?.id).toBe('r-fps');

    const commaWildcard = matchAdaptiveRule('ApexLegends_dx12.exe', '', sampleRules);
    expect(commaWildcard?.id).toBe('r-fps');
  });

  it('matches by window title when process name does not match', () => {
    const matched = matchAdaptiveRule('unknown.exe', 'Working in Code.exe workspace', sampleRules);
    expect(matched?.id).toBe('r-ide');
  });

  it('returns null when no active rule matches', () => {
    expect(matchAdaptiveRule('vlc.exe', 'Media Player', sampleRules)).toBeNull();
    expect(matchAdaptiveRule('', '', sampleRules)).toBeNull();
  });

  it('resolves simulated context automation with rule overrides or falls back cleanly', () => {
    const valorantCtx = SIMULATED_APP_CONTEXTS.find((c) => c.processName.includes('VALORANT'))!;
    const resolved = resolveContextAutomation(valorantCtx, sampleRules);
    expect(resolved.matchedRule?.id).toBe('r-fps');
    expect(resolved.profileId).toBe('fps_competitive');
    expect(resolved.maxVolumeOverride).toBe(0.58);
    expect(resolved.minFloorOverride).toBe(0.14);

    const fallbackCtx = SIMULATED_APP_CONTEXTS.find((c) => c.id === 'elden_exclusive')!;
    const fallback = resolveContextAutomation(fallbackCtx, sampleRules);
    expect(fallback.matchedRule).toBeNull();
    expect(fallback.profileId).toBe(fallbackCtx.recommendedProfile);
    expect(fallback.maxVolumeOverride).toBeNull();
    expect(fallback.minFloorOverride).toBeNull();
  });
});

describe('themes safety and sanitization', () => {
  it('clamps bright background colors into dark obsidian range', () => {
    expect(clampDarkBackgroundHex('#FFFFFF')).toBe('#181818');
    expect(clampDarkBackgroundHex('#000000')).toBe('#000000');
    expect(clampDarkBackgroundHex('#100408')).toBe('#100408');
    expect(clampDarkBackgroundHex('invalid')).toBe('#000000');
  });

  it('lifts dark accent colors for readable small labels while preserving already legible ones', () => {
    const lifted = getReadableAccentHex('#3D0008');
    expect(lifted).not.toBe('#3D0008');
    expect(getReadableAccentHex('#F87171')).toBe('#F87171');
  });

  it('sanitizes out-of-range imported theme tokens', () => {
    const base = THEME_PRESETS.nox_original.tokens;
    const raw = {
      primaryAccent: 'not-a-hex',
      secondaryAccent: '#EF4444',
      bgColor: '#FFAAEE',
      glassOpacity: 2.5,
      blurIntensity: -10,
      cornerRadius: 999,
      fontPreset: 'unknown_font' as unknown as ThemeTokens['fontPreset'],
      bloodDripsEnabled: false,
    };

    const sanitized = sanitizeImportedThemeTokens(raw);
    expect(sanitized.primaryAccent).toBe(base.primaryAccent);
    expect(sanitized.secondaryAccent).toBe('#EF4444');
    expect(sanitized.bgColor).toBe('#181818');
    expect(sanitized.glassOpacity).toBe(0.92);
    expect(sanitized.blurIntensity).toBe(8);
    expect(sanitized.cornerRadius).toBe(24);
    expect(sanitized.fontPreset).toBe(base.fontPreset);
    expect(sanitized.bloodDripsEnabled).toBe(false);
  });
});

describe('wavExport signal analysis', () => {
  function makeSyntheticAudioBuffer(channels: Float32Array[], sampleRate = 48000): AudioBuffer {
    const length = channels[0]?.length ?? 0;
    return {
      numberOfChannels: channels.length,
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: (ch: number) => channels[ch],
      copyFromChannel: () => {},
      copyToChannel: () => {},
    } as unknown as AudioBuffer;
  }

  it('calculates peak, RMS, crest factor, and clipped samples accurately', () => {
    const samples = new Float32Array([0.5, -0.5, 1.0, -0.25]);
    const buf = makeSyntheticAudioBuffer([samples], 48000);
    const metrics = analyzeAudioBuffer(buf);

    expect(metrics.sampleRate).toBe(48000);
    expect(metrics.peakDb).toBe(0);
    expect(metrics.clippedSamples).toBe(1);
    expect(metrics.rmsDb).toBeCloseTo(-4.08, 1);
    expect(metrics.crestDb).toBeCloseTo(4.08, 1);
  });

  it('returns -72 dBFS noise floor for silent buffers', () => {
    const silence = new Float32Array(1024);
    const buf = makeSyntheticAudioBuffer([silence, silence], 96000);
    const metrics = analyzeAudioBuffer(buf);

    expect(metrics.peakDb).toBe(-72);
    expect(metrics.rmsDb).toBe(-72);
    expect(metrics.crestDb).toBe(0);
    expect(metrics.clippedSamples).toBe(0);
    expect(metrics.sampleRate).toBe(96000);
  });
});

describe('localMastering on-device DSP blueprint', () => {
  it('generates conservative headroom and zero external citations for hot/clipped 44.1kHz audio', () => {
    const hotPcm: SignalAnalysisMetrics = {
      peakDb: -0.2,
      rmsDb: -8.1,
      crestDb: 7.9,
      clippedSamples: 14,
      sampleRate: 44100,
      duration: 210,
    };

    const bp = generateLocalMasteringBlueprint(
      { id: 't1', title: 'Clipped Track', artist: 'Artist', sampleRate: 44100, format: 'MP3 320' },
      hotPcm,
      null,
      'Warm analog harmonic sheen'
    );

    expect(bp.sources).toEqual([]);
    expect(bp.gains10).toHaveLength(10);
    expect(bp.gains20).toHaveLength(20);
    expect(bp.preampDb).toBeLessThan(0);
    expect(bp.highFreqAirDb).toBeGreaterThanOrEqual(2.5);
    expect(bp.compressorRatio).toBeLessThanOrEqual(2.0);
    expect(bp.masteringNotes.some((n) => n.includes('14 clipped'))).toBe(true);
  });

  it('adapts curve and width for wide cinematic dynamic tracks', () => {
    const dynamicPcm: SignalAnalysisMetrics = {
      peakDb: -4.2,
      rmsDb: -18.5,
      crestDb: 14.3,
      clippedSamples: 0,
      sampleRate: 96000,
      duration: 300,
    };

    const bp = generateLocalMasteringBlueprint(
      { id: 't2', title: 'Orchestral Suite', artist: 'Composer', sampleRate: 96000, format: 'FLAC' },
      dynamicPcm,
      null,
      'Wide cinematic soundstage'
    );

    expect(bp.spatialWidth).toBeGreaterThan(1.15);
    expect(bp.highFreqAirDb).toBeLessThan(2.5);
  });
});

describe('settingsPortability config import validation', () => {
  it('clamps invalid values, repairs inverted adaptive volume ceilings, and rejects invalid payloads', () => {
    expect(() => sanitizeImportedAppSettings(null)).toThrow();
    expect(() => sanitizeImportedAppSettings({ unrelated: true })).toThrow();

    const imported = sanitizeImportedAppSettings(
      {
        volume: 5.2,
        playbackSpeed: 10,
        eq: {
          ...DEFAULT_APP_SETTINGS.eq,
          preampDb: 40,
          gains10: [99, -99, 0, 1, 2, 3, 4, 5, 6, 7],
        },
        adaptive: {
          ...DEFAULT_APP_SETTINGS.adaptive,
          minVolume: 0.5,
          maxVolume: 0.2, // inverted relative to minVolume
          useLiveSidechainMic: true, // should reset to false on import
        },
        theme: {
          ...DEFAULT_APP_SETTINGS.theme,
          customTokens: {
            ...THEME_PRESETS.nox_original.tokens,
            bgColor: '#FAFAFA',
          },
        },
      },
      DEFAULT_APP_SETTINGS
    );

    expect(imported.volume).toBe(1);
    expect(imported.playbackSpeed).toBe(2.0);
    expect(imported.eq.preampDb).toBe(12);
    expect(imported.eq.gains10[0]).toBe(12);
    expect(imported.eq.gains10[1]).toBe(-12);
    expect(imported.adaptive.maxVolume).toBeGreaterThanOrEqual(imported.adaptive.minVolume);
    expect(imported.adaptive.useLiveSidechainMic).toBe(false);
    expect(imported.theme.customTokens.bgColor).toBe('#181818');
  });
});

describe('queueEngine deterministic queue and playlist ordering', () => {
  const t1 = BUILTIN_TRACKS[0];
  const t2 = BUILTIN_TRACKS[1];
  const t3 = BUILTIN_TRACKS[2];
  const subset = [t3, t1];

  it('resolves ordered subset queues and falls back when scoped IDs are empty or invalid', () => {
    const resolved = resolveQueueTracks(BUILTIN_TRACKS, [t3.id, t1.id]);
    expect(resolved.map((t) => t.id)).toEqual([t3.id, t1.id]);

    expect(resolveQueueTracks(BUILTIN_TRACKS, null)).toEqual(BUILTIN_TRACKS);
    expect(resolveQueueTracks(BUILTIN_TRACKS, ['missing-id'])).toEqual(BUILTIN_TRACKS);
  });

  it('handles repeat off, all, one, shuffle, and previous wrapping cleanly', () => {
    expect(computeNextTrackId(subset, t3.id, false, 'off')).toBe(t1.id);
    expect(computeNextTrackId(subset, t1.id, false, 'off')).toBe('stop');
    expect(computeNextTrackId(subset, t1.id, false, 'all')).toBe(t3.id);
    expect(computeNextTrackId(subset, t3.id, false, 'one')).toBe(t3.id);
    expect(computeNextTrackId([t1, t2, t3], t2.id, true, 'all', () => 0.4)).not.toBe(t2.id);

    expect(computePrevTrackId(subset, t3.id)).toBe(t1.id);
    expect(computePrevTrackId(subset, t1.id)).toBe(t3.id);
  });

  it('reorders playlist track IDs immutably and ignores out-of-bounds moves', () => {
    const original = ['a', 'b', 'c'];
    expect(reorderIds(original, 0, 2)).toEqual(['b', 'c', 'a']);
    expect(original).toEqual(['a', 'b', 'c']);
    expect(reorderIds(original, -1, 1)).toBe(original);
    expect(reorderIds(original, 1, 1)).toBe(original);
  });
});

describe('Phase 4 visual experience presets and portability', () => {
  it('defines all 8 required theme presets with valid dark backgrounds and numeric bounds', () => {
    const requiredIds = [
      'nox_original',
      'obsidian',
      'bloodline',
      'midnight',
      'void',
      'nebula',
      'arctic',
      'emerald',
    ] as const;

    for (const id of requiredIds) {
      const preset = THEME_PRESETS[id];
      expect(preset).toBeDefined();
      expect(preset.tokens.primaryAccent).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(preset.tokens.secondaryAccent).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(preset.tokens.surfaceTint).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(clampDarkBackgroundHex(preset.tokens.bgColor)).toBe(
        preset.tokens.bgColor.toLowerCase()
      );
      expect(preset.tokens.glassOpacity).toBeGreaterThanOrEqual(0.25);
      expect(preset.tokens.glassOpacity).toBeLessThanOrEqual(0.92);
      expect(preset.tokens.cornerRadius).toBeGreaterThanOrEqual(8);
      expect(preset.tokens.cornerRadius).toBeLessThanOrEqual(24);
    }
  });

  it('preserves Phase 4 visualizer engines and theme colorPreset while clamping invalid values', () => {
    const valid = sanitizeImportedAppSettings(
      {
        visualizer: {
          mode: 'frequency_tunnel',
          quality: 'ultra',
          colorPreset: 'theme',
          customColor: '#38BDF8',
          backgroundStyle: 'ambient_aura',
          sensitivity: 1.6,
          intensity: 1.2,
        },
      },
      DEFAULT_APP_SETTINGS
    );

    expect(valid.visualizer.mode).toBe('frequency_tunnel');
    expect(valid.visualizer.quality).toBe('ultra');
    expect(valid.visualizer.colorPreset).toBe('theme');
    expect(valid.visualizer.customColor).toBe('#38BDF8');
    expect(valid.visualizer.backgroundStyle).toBe('ambient_aura');

    const terrain = sanitizeImportedAppSettings(
      {
        visualizer: {
          ...DEFAULT_APP_SETTINGS.visualizer,
          mode: 'landscape_3d',
          sensitivity: 99,
          intensity: -2,
        },
      },
      DEFAULT_APP_SETTINGS
    );

    expect(terrain.visualizer.mode).toBe('landscape_3d');
    expect(terrain.visualizer.sensitivity).toBe(2.4);
    expect(terrain.visualizer.intensity).toBe(0.3);

    const invalid = sanitizeImportedAppSettings(
      {
        visualizer: {
          mode: 'nonexistent_mode',
          quality: 'super',
          colorPreset: 'neon_pink',
          customColor: 'not-hex',
          backgroundStyle: 'rainbow',
          sensitivity: 1,
          intensity: 1,
        },
      },
      DEFAULT_APP_SETTINGS
    );

    expect(invalid.visualizer.mode).toBe(DEFAULT_APP_SETTINGS.visualizer.mode);
    expect(invalid.visualizer.quality).toBe(DEFAULT_APP_SETTINGS.visualizer.quality);
    expect(invalid.visualizer.colorPreset).toBe(DEFAULT_APP_SETTINGS.visualizer.colorPreset);
    expect(invalid.visualizer.customColor).toBe(DEFAULT_APP_SETTINGS.visualizer.customColor);
    expect(invalid.visualizer.backgroundStyle).toBe(DEFAULT_APP_SETTINGS.visualizer.backgroundStyle);
  });
});

describe('Phase 5 smart music library, queue, and LRC helpers', () => {
  it('enqueues Play Next, Add to End, and removes tracks cleanly without mutating inputs', () => {
    const ids = BUILTIN_TRACKS.map((t) => t.id);
    const nextQueue = enqueueTrackNext(BUILTIN_TRACKS, null, ids[0], ids[3]);
    expect(nextQueue).toEqual([ids[0], ids[3], ids[1], ids[2]]);

    const lastQueue = enqueueTrackLast(BUILTIN_TRACKS, nextQueue, ids[0]);
    expect(lastQueue).toEqual([ids[3], ids[1], ids[2], ids[0]]);

    const removed = removeTrackFromQueue(lastQueue, ids[1]);
    expect(removed).toEqual([ids[3], ids[2], ids[0]]);
    expect(removeTrackFromQueue([ids[0]], ids[0])).toBeNull();
  });

  it('detects duplicates by file signature or normalized title/artist/duration tolerance', () => {
    expect(
      isDuplicateTrackCandidate(BUILTIN_TRACKS, {
        fileName: 'another.wav',
        fileSize: 999,
        title: '  obsidian horizon ',
        artist: 'VESPERA & KAEL',
        duration: BUILTIN_TRACKS[0].duration + 0.8,
      })
    ).toBe(true);

    expect(
      isDuplicateTrackCandidate(
        [{ fileName: 'song.flac', fileSize: 4096, title: 'A', artist: 'B', duration: 120 }],
        { fileName: 'song.flac', fileSize: 4096, title: 'Different', artist: 'Other', duration: 240 }
      )
    ).toBe(true);

    expect(
      isDuplicateTrackCandidate(BUILTIN_TRACKS, {
        fileName: 'brand-new.flac',
        fileSize: 8192,
        title: 'Brand New Signal',
        artist: 'Unknown Artist',
        duration: 185,
      })
    ).toBe(false);
  });

  it('extracts artist, title, and folder-based album names cleanly', () => {
    const meta = parseTrackMetadataFromFile({
      name: '02 - Vespera - Night_Drive.flac',
      webkitRelativePath: 'Music/Monolith_Sessions/02 - Vespera - Night_Drive.flac',
    });
    expect(meta.artist).toBe('Vespera');
    expect(meta.title).toBe('Night Drive');
    expect(meta.album).toBe('Monolith Sessions');
    expect(meta.format).toBe('FLAC');
  });

  it('parses LRC timestamps and round-trips plain and timed lyrics', () => {
    const parsed = parseLrcText('[00:12.50] Second line\n[00:02.00] First line\n[ar:NOX]');
    expect(parsed).toEqual([
      { time: 2, text: 'First line' },
      { time: 12.5, text: 'Second line' },
    ]);
    expect(formatLyricsToLrc(parsed)).toBe('[00:02.00] First line\n[00:12.50] Second line');

    const plain = parseLrcText('Line one\nLine two');
    expect(plain).toEqual([
      { time: 0, text: 'Line one' },
      { time: 4, text: 'Line two' },
    ]);
  });
});

describe('Phase 6 DSP biquad math, band interpolation, and loudness normalization', () => {
  it('computes flat 0 dB response when neutral or bypassed and accurate peaking/shelf boosts', () => {
    const neutral = { ...DEFAULT_APP_SETTINGS.eq, enabled: true };
    expect(computeEqResponseDb(1000, 48000, neutral)).toBeCloseTo(0, 4);

    const boosted = {
      ...neutral,
      gains10: [0, 0, 0, 0, 0, 6, 0, 0, 0, 0], // 1 kHz +6 dB
      bassBoostDb: 4,
      trebleDb: -3,
    };
    expect(computeEqResponseDb(1000, 48000, boosted)).toBeGreaterThan(5.5);
    expect(computeEqResponseDb(40, 48000, boosted)).toBeGreaterThan(3.0);
    expect(computeEqResponseDb(16000, 48000, boosted)).toBeLessThan(-2.0);

    const bypassed = { ...boosted, enabled: false };
    expect(computeEqResponseDb(1000, 48000, bypassed, true)).toBe(0);

    const pts = sampleEqResponseCurve(64, 25, 18000, 48000, boosted);
    expect(pts).toHaveLength(64);
    expect(pts[0].normX).toBe(0);
    expect(pts[63].normX).toBe(1);
  });

  it('interpolates 10-band and 20-band gains cleanly within [-12, 12] dB half-dB steps', () => {
    const src10 = [6, 5, 3, 0, -2, -2, 0, 2, 4, 5];
    const up20 = interpolateBandGains(src10, 10, 20);
    expect(up20).toHaveLength(20);
    expect(up20[0]).toBe(6);
    expect(up20[19]).toBe(5);
    for (const g of up20) {
      expect(g).toBeGreaterThanOrEqual(-12);
      expect(g).toBeLessThanOrEqual(12);
      expect(Math.abs((g * 2) % 1)).toBe(0);
    }

    const down10 = interpolateBandGains(up20, 20, 10);
    expect(down10).toHaveLength(10);
    expect(down10[0]).toBe(6);
  });

  it('computes integrated PCM RMS and resolves explicit ReplayGain vs auto -14 dBFS trim', () => {
    // Full-scale square wave has 0 dBFS RMS; 0.25 amplitude has ~ -12.04 dBFS RMS
    const ch = new Float32Array(2048).fill(0.25);
    const rmsDb = computeChannelListRmsDb([ch, ch]);
    expect(rmsDb).toBeCloseTo(-12.04, 1);

    // Explicit ReplayGain overrides automatic RMS leveling
    expect(computeNormalizationDb(rmsDb, -4.5)).toBe(-4.5);
    // Automatic leveling targets -14 dBFS -> -14 - (-12.04) ≈ -1.96 dB
    expect(computeNormalizationDb(rmsDb, 0)).toBeCloseTo(-1.96, 1);
    // Quiet track (-30 dBFS) is clamped safely to +6 dB max boost
    expect(computeNormalizationDb(-30, 0)).toBe(6);
    // Noise floor silence gets 0 dB trim
    expect(computeNormalizationDb(-72, 0)).toBe(0);
  });
});

describe('Phase 7 32-bit mastering curve, spectral balance, and local parity', () => {
  function makeSineChannel(freqHz: number, sampleRate = 48000, frames = 4800): Float32Array {
    const out = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      out[i] = 0.5 * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
    }
    return out;
  }

  it('classifies low, mid, and high spectral energy percentages across synthetic tones', () => {
    const bass = computeSpectralBandsPct([makeSineChannel(60)], 48000);
    expect(bass.lowPct).toBeGreaterThan(75);
    expect(bass.lowPct + bass.midPct + bass.highPct).toBe(100);

    const mid = computeSpectralBandsPct([makeSineChannel(1000)], 48000);
    expect(mid.midPct).toBeGreaterThan(70);
    expect(mid.lowPct + mid.midPct + mid.highPct).toBe(100);

    const air = computeSpectralBandsPct([makeSineChannel(9000)], 48000);
    expect(air.highPct).toBeGreaterThan(70);
    expect(air.lowPct + air.midPct + air.highPct).toBe(100);
  });

  it('computes 13.5 kHz air shelf response on top of EQ and respects air bypass', () => {
    const flatEq = { ...DEFAULT_APP_SETTINGS.eq, enabled: true };
    const withAir = computeMasteringResponseDb(16000, 48000, flatEq, 4.0, true);
    const bypassedAir = computeMasteringResponseDb(16000, 48000, flatEq, 4.0, false);

    expect(withAir).toBeGreaterThan(2.5);
    expect(bypassedAir).toBeCloseTo(0, 4);

    const curve = sampleMasteringResponseCurve(48, 25, 20000, 48000, flatEq, 4.0, true);
    expect(curve).toHaveLength(48);
    expect(curve[curve.length - 1].db).toBeGreaterThan(curve[0].db);
  });

  it('keeps localMastering 20-band output synchronized with log-frequency interpolation', () => {
    const bp = generateLocalMasteringBlueprint(
      { id: 't-local', title: 'Test', artist: 'Artist', sampleRate: 48000, format: 'FLAC' },
      null,
      null,
      'Balanced clarity'
    );
    expect(bp.gains20).toEqual(interpolateBandGains(bp.gains10, 10, 20));
  });
});

describe('Phase 8 adaptive ducking target gain and environmental preservation', () => {
  const baseAdaptive = {
    enabled: true,
    manualOverride: false,
    sensitivity: 0.85,
    minVolume: 0.25,
    maxVolume: 0.9,
    preserveEnvironmentalAudio: false,
  };

  it('returns 1.0 when adaptive mode is disabled or manualOverride is active', () => {
    expect(computeAdaptiveTargetGain(-10, { ...baseAdaptive, enabled: false })).toBe(1.0);
    expect(computeAdaptiveTargetGain(-10, { ...baseAdaptive, manualOverride: true })).toBe(1.0);
  });

  it('ducks earlier at -44 dBFS when preserveEnvironmentalAudio is enabled', () => {
    const standardGain = computeAdaptiveTargetGain(-44, {
      ...baseAdaptive,
      preserveEnvironmentalAudio: false,
    });
    const envGain = computeAdaptiveTargetGain(-44, {
      ...baseAdaptive,
      preserveEnvironmentalAudio: true,
    });

    expect(standardGain).toBe(0.9);
    expect(envGain).toBeLessThan(standardGain);
    expect(envGain).toBeGreaterThanOrEqual(baseAdaptive.minVolume);
  });

  it('clamps inverted minVolume/maxVolume bounds and caps very loud signals at the floor', () => {
    const inverted = computeAdaptiveTargetGain(-20, {
      ...baseAdaptive,
      minVolume: 0.6,
      maxVolume: 0.3,
    });
    expect(inverted).toBeGreaterThanOrEqual(0.3);
    expect(inverted).toBeLessThanOrEqual(0.6);

    const loudFloor = computeAdaptiveTargetGain(0, {
      ...baseAdaptive,
      sensitivity: 1.5,
      preserveEnvironmentalAudio: true,
    });
    expect(loudFloor).toBe(baseAdaptive.minVolume);
  });
});

describe('Phase 9 extended settings portability validation', () => {
  it('sanitizes library watchedFolders, protection flags, aiMaster bounds, customProfiles, and overlay backdrop', () => {
    const sanitized = sanitizeImportedAppSettings(
      {
        eq: DEFAULT_APP_SETTINGS.eq,
        library: {
          watchedFolders: ['  E:\\FLAC  ', '', 'E:\\FLAC', 123 as unknown as string, 'D:\\OST'],
          autoScanOnStart: false,
          preserveOriginalFiles: false,
        },
        aiMaster: {
          ...DEFAULT_APP_SETTINGS.aiMaster,
          highFreqAirDb: 99,
          harmonicExciterDrive: -5,
          exportFormat: 'invalid_codec' as unknown as typeof DEFAULT_APP_SETTINGS.aiMaster.exportFormat,
        },
        adaptive: {
          ...DEFAULT_APP_SETTINGS.adaptive,
          activeCustomProfileId: '  custom-1  ',
          customProfiles: [
            {
              id: 'custom-1',
              name: 'Late Night Coding',
              category: 'productivity',
              description: 'Subtle clarity',
              eqPreset: 'vocal',
              spatialMode: 'spatial_3d',
              targetMaxVolume: 2.5,
              bassPreserveCutDb: -30,
              duckingSensitivity: 0.65,
              performancePreset: 'balanced',
              createdAt: 1700000000,
            },
            { id: 'bad', name: '   ' }, // missing non-empty name -> skipped
          ],
        },
        overlay: {
          ...DEFAULT_APP_SETTINGS.overlay,
          backdropPreview: 'bad_scene' as unknown as typeof DEFAULT_APP_SETTINGS.overlay.backdropPreview,
        },
        shortcutOverlay: '  Ctrl + Shift + N  ',
      },
      DEFAULT_APP_SETTINGS
    );

    expect(sanitized.library.watchedFolders).toEqual(['E:\\FLAC', 'D:\\OST']);
    expect(sanitized.library.autoScanOnStart).toBe(false);
    expect(sanitized.library.preserveOriginalFiles).toBe(false);
    expect(sanitized.aiMaster.highFreqAirDb).toBe(6);
    expect(sanitized.aiMaster.harmonicExciterDrive).toBe(0);
    expect(sanitized.aiMaster.exportFormat).toBe(DEFAULT_APP_SETTINGS.aiMaster.exportFormat);
    expect(sanitized.adaptive.activeCustomProfileId).toBe('custom-1');
    expect(sanitized.adaptive.customProfiles).toHaveLength(1);
    expect(sanitized.adaptive.customProfiles[0].targetMaxVolume).toBe(1);
    expect(sanitized.adaptive.customProfiles[0].bassPreserveCutDb).toBe(-12);
    expect(sanitized.overlay.backdropPreview).toBe(DEFAULT_APP_SETTINGS.overlay.backdropPreview);
    expect(sanitized.shortcutOverlay).toBe('Ctrl + Shift + N');
  });
});

describe('Phase 10 noxEvents typed transition & error bus', () => {
  it('delivers typed track/profile events, isolates throwing listeners, and bounds history to 40', () => {
    const received: string[] = [];
    const unsubGood = noxEvents.subscribe((evt) => {
      if (evt.type === 'playback:track') received.push(`track:${evt.title}`);
      if (evt.type === 'adaptive:profile') received.push(`profile:${evt.profileName}`);
    });
    const unsubThrow = noxEvents.subscribe(() => {
      throw new Error('subscriber failure should be isolated');
    });

    noxEvents.emit({
      type: 'playback:track',
      trackId: 't1',
      title: 'Obsidian Horizon',
      artist: 'Vespera',
    });
    noxEvents.emit({ type: 'adaptive:profile', profileName: 'Competitive FPS' });

    unsubGood();
    unsubThrow();

    noxEvents.emit({ type: 'adaptive:profile', profileName: 'Ignored After Unsubscribe' });
    expect(received).toEqual(['track:Obsidian Horizon', 'profile:Competitive FPS']);

    for (let i = 0; i < 45; i++) {
      noxEvents.emit({ type: 'library:duplicates', skippedCount: i });
    }
    expect(noxEvents.getRecentEvents().length).toBeLessThanOrEqual(40);
  });
});






