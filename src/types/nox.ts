export type NavSection =
  | 'library'
  | 'audio-lab'
  | 'spatial-lab'
  | 'ai-master'
  | 'adaptive'
  | 'visualizers'
  | 'theme-studio'
  | 'settings'
  | 'windows-arch';

export type RepeatMode = 'off' | 'all' | 'one';

export interface LyricLine {
  time: number;
  text: string;
}

export interface SignalAnalysisMetrics {
  peakDb: number;
  rmsDb: number;
  crestDb: number;
  clippedSamples: number;
  sampleRate: number;
  duration: number;
  lowPct?: number;
  midPct?: number;
  highPct?: number;
}

export interface MasteredTrackInfo {
  masteredAt: number;
  exportFormat: MasterExportFormat;
  sampleRate: number;
  bitsPerSample: 16 | 24 | 32;
  targetGenre?: string;
  acousticProfile?: string;
  preAnalysis: SignalAnalysisMetrics;
  postAnalysis: SignalAnalysisMetrics;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  format: string;
  sampleRate: number;
  bitrateKbps?: number;
  artworkUrl: string;
  accentColor: string;
  isBuiltIn: boolean;
  isFavorite: boolean;
  addedAt: number;
  lastPlayedAt?: number;
  playCount?: number;
  totalListenSec?: number;
  replayGainDb?: number;
  lyrics?: LyricLine[];
  fileName?: string;
  fileSize?: number;
  hasBackup?: boolean;
  hasMasteredOverride?: boolean;
  masteredInfo?: MasteredTrackInfo;
  isMissingBlob?: boolean;
}

export interface TrackBackupRecord {
  trackId: string;
  originalTrackMeta: Track;
  createdAt: number;
}

export interface AiMasterHistoryEntry {
  id: string;
  trackId: string;
  trackTitle: string;
  trackArtist: string;
  timestamp: number;
  exportFormat: MasterExportFormat;
  sampleRate: number;
  bitsPerSample: 16 | 24 | 32;
  replacedInLibrary: boolean;
  replacedDiskFile: boolean;
  preAnalysis: SignalAnalysisMetrics;
  postAnalysis: SignalAnalysisMetrics;
  blueprint?: AiMasterBlueprint | null;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  trackIds: string[];
  createdAt: number;
}

export type EqBandCount = 10 | 20;

export type EqPresetId =
  | 'studio_neutral'
  | 'gaming_fps'
  | 'cinematic'
  | 'hip_hop'
  | 'rap'
  | 'electronic'
  | 'rock'
  | 'classical'
  | 'jazz'
  | 'vocal'
  | 'deep_bass'
  | 'custom';

export interface EqPreset {
  id: EqPresetId;
  name: string;
  summary: string;
  gains10: number[];
  gains20: number[];
  bassBoostDb: number;
  trebleDb: number;
  preampDb: number;
}

export interface EqSettings {
  enabled: boolean;
  bandCount: EqBandCount;
  activePreset: EqPresetId;
  gains10: number[];
  gains20: number[];
  preampDb: number;
  bassBoostDb: number;
  trebleDb: number;
  stereoBalance: number; // -1 to 1
  compressorEnabled: boolean;
  compressorThresholdDb: number;
  compressorRatio: number;
  limiterEnabled: boolean;
  loudnessNormalization: boolean;
  crossfadeSeconds: number;
  gaplessPlayback: boolean;
}

export type SpatialMode = 'stereo_pure' | 'spatial_3d' | 'motion_8d';
export type MotionPattern = 'orbit' | 'pendulum' | 'figure8';
export type MotionDirection = 'cw' | 'ccw';

export interface SpatialSettings {
  mode: SpatialMode;
  headphoneOptimized: boolean;
  stereoWidth: number; // 0 to 1.5
  virtualAzimuthDeg: number; // -180 to 180
  virtualElevationDeg: number; // -45 to 45
  virtualDistance: number; // 0.6 to 4.0 meters
  spatialDepth: number; // 0 to 1
  motionSpeedRpm: number; // 2 to 24 RPM
  motionDirection: MotionDirection;
  motionPattern: MotionPattern;
  spatialIntensity: number; // 0 to 1
}

export type GamingProfileId =
  | 'fps_competitive'
  | 'immersive_gaming'
  | 'open_world'
  | 'racing'
  | 'coding_focus'
  | 'video_monitoring';

export interface GamingProfile {
  id: GamingProfileId;
  name: string;
  category: 'gaming' | 'productivity' | 'creative';
  description: string;
  eqPreset: EqPresetId;
  spatialMode: SpatialMode;
  targetMaxVolume: number; // 0 to 1
  bassPreserveCutDb: number;
  duckingSensitivity: number; // 0 to 1
}

export type AppCategory = 'game_borderless' | 'game_exclusive' | 'ide' | 'creative' | 'browser' | 'desktop';

export interface SimulatedAppContext {
  id: string;
  processName: string;
  displayName: string;
  category: AppCategory;
  displayMode: 'Windowed' | 'Borderless Fullscreen' | 'Exclusive Fullscreen' | 'Desktop';
  recommendedProfile: GamingProfileId;
  simulatedAppAudioDb: number; // Baseline ambient level for that app
}

export interface AdaptiveRule {
  id: string;
  processPattern: string;
  appLabel: string;
  profileId: GamingProfileId;
  maxMusicVolume: number;
  duckingFloor: number;
  enabled: boolean;
}

export type PerformancePresetId = 'quality' | 'balanced' | 'performance' | 'gaming';

export interface CustomAdaptiveProfile {
  id: string;
  name: string;
  category: 'gaming' | 'productivity' | 'creative' | 'custom';
  description: string;
  eqPreset: EqPresetId;
  spatialMode: SpatialMode;
  targetMaxVolume: number; // 0 to 1
  bassPreserveCutDb: number;
  duckingSensitivity: number; // 0 to 1
  performancePreset: PerformancePresetId;
  createdAt: number;
}

export interface AdaptiveSettings {
  enabled: boolean;
  manualOverride: boolean;
  sensitivity: number; // 0.1 to 1.0
  responseSpeedMs: number; // 80 to 1200
  minVolume: number; // 0.08 to 0.6
  maxVolume: number; // 0.4 to 1.0
  useLiveSidechainMic: boolean;
  activeAppId: string;
  activeProfileId: GamingProfileId;
  activeCustomProfileId?: string | null;
  customProfiles: CustomAdaptiveProfile[];
  preserveEnvironmentalAudio: boolean;
  avoidBassMasking: boolean;
}

export type VisualizerMode =
  | 'bars'
  | 'circular'
  | 'waveform'
  | 'neon_eq'
  | 'particles'
  | 'audio_rings'
  | 'oscilloscope'
  | 'liquid_wave'
  | 'spectrum'
  | 'cinematic'
  | 'frequency_tunnel'
  | 'landscape_3d';

export type VisualizerQuality = 'low' | 'balanced' | 'ultra';

export type VisualizerColorPreset =
  | 'crimson'
  | 'blood'
  | 'ice'
  | 'purple'
  | 'emerald'
  | 'monochrome'
  | 'theme'
  | 'custom';

export type VisualizerBackgroundStyle = 'pure_black' | 'obsidian_vignette' | 'ambient_aura';

export interface VisualizerSettings {
  mode: VisualizerMode;
  quality: VisualizerQuality;
  sensitivity: number; // 0.4 to 2.4
  intensity: number; // 0.3 to 1.8
  colorPreset: VisualizerColorPreset;
  customColor: string;
  backgroundStyle: VisualizerBackgroundStyle;
}

export type ThemeId =
  | 'nox_original'
  | 'obsidian'
  | 'bloodline'
  | 'midnight'
  | 'void'
  | 'nebula'
  | 'arctic'
  | 'emerald';

export type FontPresetId =
  | 'studio_sans'
  | 'cinema_condensed'
  | 'editorial_serif'
  | 'technical_mono';

export interface ThemeTokens {
  primaryAccent: string;
  secondaryAccent: string;
  bgColor: string;
  surfaceTint: string;
  glassOpacity: number; // 0.25 to 0.92
  blurIntensity: number; // 8 to 40 px
  borderIntensity: number; // 0.15 to 0.85
  glowIntensity: number; // 0 to 1
  cornerRadius: number; // 8 to 24 px
  animationIntensity: number; // 0 to 1
  fontPreset: FontPresetId;
  bloodDripsEnabled: boolean;
}

export interface ThemePreset {
  id: ThemeId;
  number: string;
  name: string;
  subtitle: string;
  description: string;
  tokens: ThemeTokens;
}

export interface SavedCustomTheme {
  id: string;
  name: string;
  baseThemeId: ThemeId;
  tokens: ThemeTokens;
  savedAt: number;
}

export interface ThemeSettings {
  activeThemeId: ThemeId;
  customTokens: ThemeTokens;
  savedCustomThemes: SavedCustomTheme[];
}

export interface OverlaySettings {
  visible: boolean;
  expanded: boolean;
  alwaysOnTop: boolean;
  transparency: number; // 0.45 to 0.96
  autoHideSeconds: number; // 0 = off
  position: { x: number; y: number };
  backdropPreview: 'nox_workspace' | 'vscode' | 'after_effects' | 'borderless_game' | 'exclusive_game';
}

export interface PerformanceSettings {
  presetMode: PerformancePresetId;
  lowResourceMode: boolean;
  visualizerQuality: VisualizerQuality;
  pauseVisualsWhenHidden: boolean;
  ambientArtworkLighting: boolean;
  hardwareTargetLabel: string;
}

export interface LibrarySettings {
  watchedFolders: string[];
  autoScanOnStart: boolean;
  preserveOriginalFiles: boolean;
}

export interface StartupSettings {
  launchAtLogin: boolean;
  startMinimizedToTray: boolean;
  restoreLastSession: boolean;
  desktopNotifications: boolean;
}

export interface PrivacySettings {
  localProcessingOnly: boolean;
  disableTelemetry: boolean;
  clearHistoryOnExit: boolean;
}

export interface AudioMetrics {
  rmsDb: number;
  shortTermDb: number;
  peakDb: number;
  dynamicRangeDb: number;
  bassEnergy: number; // 0 to 1
  midEnergy: number; // 0 to 1
  highEnergy: number; // 0 to 1
  transientDelta: number;
  externalSignalDb: number;
  adaptiveGain: number; // 0 to 1
  compressorReductionDb: number; // dB of gain reduction (<= 0)
  appliedNormalizationDb: number; // active normalization trim in dB
  isClippingProtected: boolean;
}

export type MasterExportFormat = 'wav_32f_384k' | 'wav_24_192k' | 'wav_16_48k';

export interface AiMasterSource {
  url: string;
  title?: string;
}

export interface AiMasterBlueprint {
  trackId: string;
  trackTitle: string;
  trackArtist: string;
  acousticProfile: string;
  targetGenre: string;
  targetLufs: number;
  preampDb: number;
  bassShelfDb: number;
  trebleShelfDb: number;
  highFreqAirDb: number;
  harmonicExciterDrive: number;
  compressorThresholdDb: number;
  compressorRatio: number;
  spatialWidth: number;
  gains10: number[];
  gains20: number[];
  masteringNotes: string[];
  sources: AiMasterSource[];
  generatedAt: number;
}

export interface AiMasterSettings {
  enabled: boolean;
  abBypass: boolean;
  highFreqAirDb: number;
  harmonicExciterDrive: number;
  upsampleTargetHz: 384000;
  bitDepthLabel: string;
  exportFormat: MasterExportFormat;
  lastBlueprint: AiMasterBlueprint | null;
}

export interface AppSettings {
  volume: number;
  muted: boolean;
  playbackSpeed: number;
  repeatMode: RepeatMode;
  shuffle: boolean;
  outputDeviceId: string;
  eq: EqSettings;
  spatial: SpatialSettings;
  aiMaster: AiMasterSettings;
  adaptive: AdaptiveSettings;
  adaptiveRules: AdaptiveRule[];
  overlay: OverlaySettings;
  visualizerMode: VisualizerMode;
  visualizer: VisualizerSettings;
  theme: ThemeSettings;
  performance: PerformanceSettings;
  library: LibrarySettings;
  startup: StartupSettings;
  privacy: PrivacySettings;
  shortcutOverlay: string;
}
