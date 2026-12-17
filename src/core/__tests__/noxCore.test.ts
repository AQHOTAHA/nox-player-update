import { describe, expect, it } from 'vitest';
import { BUILTIN_TRACKS } from '../../audio/studioTracks';
import { analyzeAudioBuffer } from '../../audio/wavExport';
import { DEFAULT_APP_SETTINGS, SIMULATED_APP_CONTEXTS } from '../../data/presets';
import {
  clampDarkBackgroundHex,
  getReadableAccentHex,
  sanitizeImportedThemeTokens,
  THEME_PRESETS,
} from '../../data/themes';
import { AdaptiveRule, SignalAnalysisMetrics, ThemeTokens } from '../../types/nox';
import { matchAdaptiveRule, resolveContextAutomation } from '../adaptiveMatcher';
import { generateLocalMasteringBlueprint } from '../localMastering';
import {
  computeNextTrackId,
  computePrevTrackId,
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
