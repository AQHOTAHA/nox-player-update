import { DEFAULT_APP_SETTINGS, EQ_PRESETS, GAMING_PROFILES } from '../data/presets';
import { sanitizeImportedThemeTokens, THEME_PRESETS } from '../data/themes';
import {
  AdaptiveRule,
  AppSettings,
  EqPresetId,
  GamingProfileId,
  PerformancePresetId,
  RepeatMode,
  SpatialMode,
  ThemeId,
  VisualizerMode,
} from '../types/nox';

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val)
    ? Math.min(max, Math.max(min, val))
    : fallback;
}

function normalizeGainArray(arr: unknown, len: number, fallback: number[]): number[] {
  if (!Array.isArray(arr) || arr.length !== len) return [...fallback];
  return arr.map((v, idx) =>
    Number(clampNum(v, -12, 12, fallback[idx] ?? 0).toFixed(1))
  );
}

function sanitizeAdaptiveRules(raw: unknown, fallback: AdaptiveRule[]): AdaptiveRule[] {
  if (!Array.isArray(raw)) return fallback;
  const cleaned: AdaptiveRule[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<AdaptiveRule>;
    if (typeof r.id !== 'string' || typeof r.processPattern !== 'string' || typeof r.appLabel !== 'string') {
      continue;
    }
    const profileId: GamingProfileId =
      r.profileId && r.profileId in GAMING_PROFILES ? r.profileId : 'fps_competitive';
    cleaned.push({
      id: r.id.slice(0, 80),
      processPattern: r.processPattern.slice(0, 300),
      appLabel: r.appLabel.slice(0, 120),
      profileId,
      maxMusicVolume: clampNum(r.maxMusicVolume, 0.1, 1.0, 0.75),
      duckingFloor: clampNum(r.duckingFloor, 0.05, 0.9, 0.25),
      enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
    });
  }
  return cleaned;
}

const VALID_REPEAT: ReadonlySet<RepeatMode> = new Set(['off', 'all', 'one']);
const VALID_SPATIAL: ReadonlySet<SpatialMode> = new Set(['stereo_pure', 'spatial_3d', 'motion_8d']);
const VALID_VIS_MODE: ReadonlySet<VisualizerMode> = new Set([
  'bars',
  'circular',
  'waveform',
  'neon_eq',
  'particles',
  'audio_rings',
  'oscilloscope',
  'liquid_wave',
  'spectrum',
  'cinematic',
]);
const VALID_PERF: ReadonlySet<PerformancePresetId> = new Set([
  'quality',
  'balanced',
  'performance',
  'gaming',
]);

/**
 * Validates and sanitizes an imported JSON AppSettings configuration bundle so malformed or
 * out-of-range fields cannot corrupt audio DSP nodes, gain ceilings, or dark contrast rules.
 */
export function sanitizeImportedAppSettings(
  rawInput: unknown,
  baseSettings: AppSettings = DEFAULT_APP_SETTINGS
): AppSettings {
  if (!rawInput || typeof rawInput !== 'object') {
    throw new Error('Configuration file must contain a JSON object.');
  }

  const raw = rawInput as Partial<AppSettings>;
  if (!raw.eq && !raw.theme && !raw.adaptive && !raw.spatial) {
    throw new Error('JSON file does not match the NOX configuration format.');
  }

  const eqPreset: EqPresetId =
    raw.eq?.activePreset && raw.eq.activePreset in EQ_PRESETS
      ? raw.eq.activePreset
      : baseSettings.eq.activePreset;

  const activeThemeId: ThemeId =
    raw.theme?.activeThemeId && raw.theme.activeThemeId in THEME_PRESETS
      ? raw.theme.activeThemeId
      : baseSettings.theme.activeThemeId;

  const customTokens = raw.theme?.customTokens
    ? sanitizeImportedThemeTokens(raw.theme.customTokens)
    : baseSettings.theme.customTokens;

  const activeProfileId: GamingProfileId =
    raw.adaptive?.activeProfileId && raw.adaptive.activeProfileId in GAMING_PROFILES
      ? raw.adaptive.activeProfileId
      : baseSettings.adaptive.activeProfileId;

  const visMode: VisualizerMode =
    raw.visualizer?.mode && VALID_VIS_MODE.has(raw.visualizer.mode)
      ? raw.visualizer.mode
      : baseSettings.visualizer.mode;

  const perfPreset: PerformancePresetId =
    raw.performance?.presetMode && VALID_PERF.has(raw.performance.presetMode)
      ? raw.performance.presetMode
      : baseSettings.performance.presetMode;

  const minVol = clampNum(raw.adaptive?.minVolume, 0.05, 0.6, baseSettings.adaptive.minVolume);
  const maxVol = Math.max(
    minVol,
    clampNum(raw.adaptive?.maxVolume, 0.35, 1.0, baseSettings.adaptive.maxVolume)
  );

  return {
    ...baseSettings,
    volume: clampNum(raw.volume, 0, 1, baseSettings.volume),
    muted: typeof raw.muted === 'boolean' ? raw.muted : baseSettings.muted,
    playbackSpeed: clampNum(raw.playbackSpeed, 0.5, 2.0, baseSettings.playbackSpeed),
    repeatMode:
      raw.repeatMode && VALID_REPEAT.has(raw.repeatMode) ? raw.repeatMode : baseSettings.repeatMode,
    shuffle: typeof raw.shuffle === 'boolean' ? raw.shuffle : baseSettings.shuffle,
    outputDeviceId:
      typeof raw.outputDeviceId === 'string' && raw.outputDeviceId.trim()
        ? raw.outputDeviceId.trim().slice(0, 120)
        : baseSettings.outputDeviceId,
    eq: {
      ...baseSettings.eq,
      enabled: typeof raw.eq?.enabled === 'boolean' ? raw.eq.enabled : baseSettings.eq.enabled,
      bandCount: raw.eq?.bandCount === 20 ? 20 : 10,
      activePreset: eqPreset,
      preampDb: clampNum(raw.eq?.preampDb, -12, 12, baseSettings.eq.preampDb),
      bassBoostDb: clampNum(raw.eq?.bassBoostDb, -12, 12, baseSettings.eq.bassBoostDb),
      trebleDb: clampNum(raw.eq?.trebleDb, -12, 12, baseSettings.eq.trebleDb),
      gains10: normalizeGainArray(raw.eq?.gains10, 10, baseSettings.eq.gains10),
      gains20: normalizeGainArray(raw.eq?.gains20, 20, baseSettings.eq.gains20),
      compressorEnabled:
        typeof raw.eq?.compressorEnabled === 'boolean'
          ? raw.eq.compressorEnabled
          : baseSettings.eq.compressorEnabled,
      compressorThresholdDb: clampNum(
        raw.eq?.compressorThresholdDb,
        -40,
        0,
        baseSettings.eq.compressorThresholdDb
      ),
      compressorRatio: clampNum(
        raw.eq?.compressorRatio,
        1,
        12,
        baseSettings.eq.compressorRatio
      ),
      limiterEnabled:
        typeof raw.eq?.limiterEnabled === 'boolean'
          ? raw.eq.limiterEnabled
          : baseSettings.eq.limiterEnabled,
      loudnessNormalization:
        typeof raw.eq?.loudnessNormalization === 'boolean'
          ? raw.eq.loudnessNormalization
          : baseSettings.eq.loudnessNormalization,
      stereoBalance: clampNum(raw.eq?.stereoBalance, -1, 1, baseSettings.eq.stereoBalance),
      crossfadeSeconds: clampNum(
        raw.eq?.crossfadeSeconds,
        0,
        12,
        baseSettings.eq.crossfadeSeconds
      ),
      gaplessPlayback:
        typeof raw.eq?.gaplessPlayback === 'boolean'
          ? raw.eq.gaplessPlayback
          : baseSettings.eq.gaplessPlayback,
    },
    spatial: {
      ...baseSettings.spatial,
      mode:
        raw.spatial?.mode && VALID_SPATIAL.has(raw.spatial.mode)
          ? raw.spatial.mode
          : baseSettings.spatial.mode,
      stereoWidth: clampNum(raw.spatial?.stereoWidth, 0, 1.5, baseSettings.spatial.stereoWidth),
      spatialDepth: clampNum(raw.spatial?.spatialDepth, 0, 1, baseSettings.spatial.spatialDepth),
      virtualAzimuthDeg: clampNum(
        raw.spatial?.virtualAzimuthDeg,
        -180,
        180,
        baseSettings.spatial.virtualAzimuthDeg
      ),
      virtualElevationDeg: clampNum(
        raw.spatial?.virtualElevationDeg,
        -45,
        45,
        baseSettings.spatial.virtualElevationDeg
      ),
      virtualDistance: clampNum(
        raw.spatial?.virtualDistance,
        0.6,
        4.0,
        baseSettings.spatial.virtualDistance
      ),
      motionSpeedRpm: clampNum(
        raw.spatial?.motionSpeedRpm,
        2,
        24,
        baseSettings.spatial.motionSpeedRpm
      ),
      spatialIntensity: clampNum(
        raw.spatial?.spatialIntensity,
        0,
        1,
        baseSettings.spatial.spatialIntensity
      ),
      headphoneOptimized:
        typeof raw.spatial?.headphoneOptimized === 'boolean'
          ? raw.spatial.headphoneOptimized
          : baseSettings.spatial.headphoneOptimized,
    },
    adaptive: {
      ...baseSettings.adaptive,
      enabled:
        typeof raw.adaptive?.enabled === 'boolean'
          ? raw.adaptive.enabled
          : baseSettings.adaptive.enabled,
      manualOverride:
        typeof raw.adaptive?.manualOverride === 'boolean'
          ? raw.adaptive.manualOverride
          : baseSettings.adaptive.manualOverride,
      sensitivity: clampNum(raw.adaptive?.sensitivity, 0.1, 1.0, baseSettings.adaptive.sensitivity),
      responseSpeedMs: Math.round(
        clampNum(raw.adaptive?.responseSpeedMs, 80, 1200, baseSettings.adaptive.responseSpeedMs)
      ),
      minVolume: minVol,
      maxVolume: maxVol,
      activeProfileId,
      preserveEnvironmentalAudio:
        typeof raw.adaptive?.preserveEnvironmentalAudio === 'boolean'
          ? raw.adaptive.preserveEnvironmentalAudio
          : baseSettings.adaptive.preserveEnvironmentalAudio,
      avoidBassMasking:
        typeof raw.adaptive?.avoidBassMasking === 'boolean'
          ? raw.adaptive.avoidBassMasking
          : baseSettings.adaptive.avoidBassMasking,
      useLiveSidechainMic: false,
    },
    adaptiveRules: sanitizeAdaptiveRules(raw.adaptiveRules, baseSettings.adaptiveRules),
    overlay: {
      ...baseSettings.overlay,
      visible:
        typeof raw.overlay?.visible === 'boolean'
          ? raw.overlay.visible
          : baseSettings.overlay.visible,
      expanded:
        typeof raw.overlay?.expanded === 'boolean'
          ? raw.overlay.expanded
          : baseSettings.overlay.expanded,
      alwaysOnTop:
        typeof raw.overlay?.alwaysOnTop === 'boolean'
          ? raw.overlay.alwaysOnTop
          : baseSettings.overlay.alwaysOnTop,
      transparency: clampNum(
        raw.overlay?.transparency,
        0.45,
        0.96,
        baseSettings.overlay.transparency
      ),
      autoHideSeconds: Math.round(
        clampNum(raw.overlay?.autoHideSeconds, 0, 30, baseSettings.overlay.autoHideSeconds)
      ),
    },
    visualizerMode: visMode,
    visualizer: {
      ...baseSettings.visualizer,
      mode: visMode,
      sensitivity: clampNum(
        raw.visualizer?.sensitivity,
        0.4,
        2.4,
        baseSettings.visualizer.sensitivity
      ),
      intensity: clampNum(
        raw.visualizer?.intensity,
        0.3,
        1.8,
        baseSettings.visualizer.intensity
      ),
    },
    theme: {
      activeThemeId,
      customTokens,
      savedCustomThemes: Array.isArray(raw.theme?.savedCustomThemes)
        ? raw.theme.savedCustomThemes.slice(0, 24)
        : baseSettings.theme.savedCustomThemes,
    },
    performance: {
      ...baseSettings.performance,
      presetMode: perfPreset,
      lowResourceMode:
        typeof raw.performance?.lowResourceMode === 'boolean'
          ? raw.performance.lowResourceMode
          : baseSettings.performance.lowResourceMode,
      pauseVisualsWhenHidden:
        typeof raw.performance?.pauseVisualsWhenHidden === 'boolean'
          ? raw.performance.pauseVisualsWhenHidden
          : baseSettings.performance.pauseVisualsWhenHidden,
      ambientArtworkLighting:
        typeof raw.performance?.ambientArtworkLighting === 'boolean'
          ? raw.performance.ambientArtworkLighting
          : baseSettings.performance.ambientArtworkLighting,
    },
    privacy: {
      ...baseSettings.privacy,
      localProcessingOnly:
        typeof raw.privacy?.localProcessingOnly === 'boolean'
          ? raw.privacy.localProcessingOnly
          : baseSettings.privacy.localProcessingOnly,
      disableTelemetry:
        typeof raw.privacy?.disableTelemetry === 'boolean'
          ? raw.privacy.disableTelemetry
          : baseSettings.privacy.disableTelemetry,
      clearHistoryOnExit:
        typeof raw.privacy?.clearHistoryOnExit === 'boolean'
          ? raw.privacy.clearHistoryOnExit
          : baseSettings.privacy.clearHistoryOnExit,
    },
    startup: {
      ...baseSettings.startup,
      launchAtLogin:
        typeof raw.startup?.launchAtLogin === 'boolean'
          ? raw.startup.launchAtLogin
          : baseSettings.startup.launchAtLogin,
      startMinimizedToTray:
        typeof raw.startup?.startMinimizedToTray === 'boolean'
          ? raw.startup.startMinimizedToTray
          : baseSettings.startup.startMinimizedToTray,
      restoreLastSession:
        typeof raw.startup?.restoreLastSession === 'boolean'
          ? raw.startup.restoreLastSession
          : baseSettings.startup.restoreLastSession,
      desktopNotifications:
        typeof raw.startup?.desktopNotifications === 'boolean'
          ? raw.startup.desktopNotifications
          : baseSettings.startup.desktopNotifications,
    },
  };
}
