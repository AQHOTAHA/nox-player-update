import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  Cpu,
  Disc3,
  Download,
  Heart,
  Layers,
  LayoutGrid,
  Music,
  Palette,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Settings as SettingsIcon,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import { noxEngine, PlaybackSupersededError } from './audio/NoxAudioEngine';
import { BUILTIN_TRACKS, parseTrackMetadataFromFile } from './audio/studioTracks';
import { MasterRenderResult } from './audio/wavExport';
import { AdaptiveView } from './components/AdaptiveView';
import { AiMasterView } from './components/AiMasterView';
import { AudioLabView } from './components/AudioLabView';
import { BloodDripEdge, BloodParallaxBackdrop } from './components/BloodDripLayer';
import { FloatingGlassOverlay } from './components/FloatingGlassOverlay';
import { LibraryView } from './components/LibraryView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { SettingsView } from './components/SettingsView';
import { SpatialLabView } from './components/SpatialLabView';
import { ThemeStudioView } from './components/ThemeStudioView';
import { VisualizersView } from './components/VisualizersView';
import { WindowsArchView } from './components/WindowsArchView';
import {
  bindAndroidMediaSessionHandlers,
  updateAndroidMediaMetadata,
  updateAndroidMediaPosition,
} from './core/androidMedia';
import { matchAdaptiveRule, resolveContextAutomation } from './core/adaptiveMatcher';
import {
  deleteDesktopAdaptiveRule,
  getNativeForegroundContext,
  isTauriRuntime,
  loadDesktopAdaptiveRules,
  sampleNativeAudioSessions,
  saveDesktopAdaptiveRule,
} from './core/desktopBridge';
import { isDuplicateTrackCandidate } from './core/libraryEngine';
import { interpolateBandGains } from './core/dspMath';
import { noxEvents } from './core/noxEvents';
import {
  computeNextTrackId,
  computePrevTrackId,
  enqueueTrackLast,
  enqueueTrackNext,
  removeTrackFromQueue,
  reorderIds,
  resolveQueueTracks,
} from './core/queueEngine';
import { sanitizeImportedAppSettings } from './core/settingsPortability';
import {
  DEFAULT_APP_SETTINGS,
  EQ_PRESETS,
  GAMING_PROFILES,
  SIMULATED_APP_CONTEXTS,
} from './data/presets';
import { applyThemeTokensToDocument, THEME_PRESETS } from './data/themes';
import {
  clearMasterHistory,
  clearPlaybackHistoryTimestamps,
  deletePlaylist,
  deleteTrackBackup,
  deleteTrackRecord,
  loadMasterHistory,
  loadPersistedSettings,
  loadPersistedTracks,
  loadPlaylists,
  loadTrackBackup,
  removeOverriddenTrackBlob,
  saveMasterHistoryEntry,
  savePersistedSettings,
  savePlaylist,
  saveTrackBackup,
  saveTrackRecord,
  verifyLibraryBlobs,
} from './db/noxDb';
import {
  AdaptiveRule,
  AdaptiveSettings,
  AiMasterBlueprint,
  AiMasterHistoryEntry,
  AppSettings,
  AudioMetrics,
  CustomAdaptiveProfile,
  EqBandCount,
  EqPresetId,
  EqSettings,
  GamingProfileId,
  NavSection,
  PerformancePresetId,
  Playlist,
  SavedCustomTheme,
  SpatialMode,
  SpatialSettings,
  ThemeId,
  ThemeTokens,
  Track,
  VisualizerSettings,
} from './types/nox';

const INITIAL_METRICS: AudioMetrics = {
  rmsDb: -72,
  shortTermDb: -72,
  peakDb: -72,
  dynamicRangeDb: 0,
  bassEnergy: 0,
  midEnergy: 0,
  highEnergy: 0,
  transientDelta: 0,
  externalSignalDb: -58,
  adaptiveGain: 1,
  compressorReductionDb: 0,
  appliedNormalizationDb: 0,
  isClippingProtected: false,
};

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const VALID_NAV_SECTIONS: ReadonlySet<NavSection> = new Set([
  'library',
  'visualizers',
  'theme-studio',
  'audio-lab',
  'spatial-lab',
  'ai-master',
  'adaptive',
  'settings',
  'windows-arch',
]);

function getInitialNavSection(): NavSection {
  if (typeof window === 'undefined') return 'library';
  const param = new URLSearchParams(window.location.search).get('section') as NavSection | null;
  return param && VALID_NAV_SECTIONS.has(param) ? param : 'library';
}

export default function App() {
  const [section, setSection] = useState<NavSection>(getInitialNavSection);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobilePlayerOpen, setMobilePlayerOpen] = useState(false);
  const [tracks, setTracks] = useState<Track[]>(BUILTIN_TRACKS);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [masterHistory, setMasterHistory] = useState<AiMasterHistoryEntry[]>([]);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [currentTrackId, setCurrentTrackId] = useState<string>(BUILTIN_TRACKS[0].id);
  const [activeQueueIds, setActiveQueueIds] = useState<string[] | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(BUILTIN_TRACKS[0].duration);
  const [metrics, setMetrics] = useState<AudioMetrics>(INITIAL_METRICS);
  const [hydrated, setHydrated] = useState(false);
  const [scrollY, setScrollY] = useState(0);
  const [transitionToast, setTransitionToast] = useState<{
    id: number;
    kind: 'track' | 'profile' | 'error';
    title: string;
    subtitle: string;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const scrollRafRef = useRef<number | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const notifyTransition = useCallback(
    (kind: 'track' | 'profile' | 'error', title: string, subtitle: string) => {
      if (kind !== 'error' && !settingsRef.current.startup.desktopNotifications) {
        return;
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      const id = Date.now();
      setTransitionToast({ id, kind, title, subtitle });
      toastTimerRef.current = window.setTimeout(() => {
        setTransitionToast((prev) => (prev?.id === id ? null : prev));
      }, 3200);

      if (
        typeof document !== 'undefined' &&
        document.hidden &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(title, { body: subtitle, silent: true });
        } catch {
          // Ignore notification sandbox restrictions
        }
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;

  const currentTrackIdRef = useRef(currentTrackId);
  currentTrackIdRef.current = currentTrackId;

  const activeQueueTracks = useMemo(
    () => resolveQueueTracks(tracks, activeQueueIds),
    [tracks, activeQueueIds]
  );

  const activeQueueTracksRef = useRef(activeQueueTracks);
  activeQueueTracksRef.current = activeQueueTracks;

  const currentTrack = useMemo(
    () => tracks.find((t) => t.id === currentTrackId) || tracks[0],
    [tracks, currentTrackId]
  );

  // Apply dynamic CSS theme variables immediately and whenever tokens change
  useEffect(() => {
    applyThemeTokensToDocument(settings.theme.customTokens);
  }, [settings.theme.customTokens]);

  // Hydrate persisted tracks, playlists, mastering history, and settings from IndexedDB
  useEffect(() => {
    let mounted = true;
    (async () => {
      const [savedTracks, savedPlaylists, savedSettings, savedHistory] = await Promise.all([
        loadPersistedTracks(),
        loadPlaylists(),
        loadPersistedSettings(),
        loadMasterHistory(),
      ]);
      if (!mounted) return;

      const savedMap = new Map(savedTracks.map((t) => [t.id, t]));
      const mergedBuiltIns = BUILTIN_TRACKS.map((b) => {
        const s = savedMap.get(b.id);
        return s
          ? {
              ...b,
              title: s.title || b.title,
              artist: s.artist || b.artist,
              album: s.album || b.album,
              replayGainDb: s.replayGainDb ?? b.replayGainDb,
              lyrics: s.lyrics ?? b.lyrics,
              isFavorite: s.isFavorite,
              lastPlayedAt: s.lastPlayedAt,
              playCount: s.playCount,
              totalListenSec: s.totalListenSec,
              hasBackup: s.hasBackup,
              hasMasteredOverride: s.hasMasteredOverride,
              masteredInfo: s.masteredInfo,
              format: s.hasMasteredOverride ? s.format : b.format,
              sampleRate: s.hasMasteredOverride ? s.sampleRate : b.sampleRate,
              duration: s.hasMasteredOverride ? s.duration : b.duration,
            }
          : b;
      });
      const userTracks = savedTracks.filter((t) => !t.isBuiltIn);
      const allTracks = [...mergedBuiltIns, ...userTracks];
      const missingIds = await verifyLibraryBlobs(allTracks);
      const checkedTracks = allTracks.map((t) =>
        missingIds.has(t.id) ? { ...t, isMissingBlob: true } : t
      );

      setTracks(checkedTracks);
      setPlaylists(savedPlaylists);
      setMasterHistory(savedHistory);

      if (savedSettings) {
        setSettings((prev) => {
          const mergedVisualizer: VisualizerSettings = {
            ...prev.visualizer,
            ...(savedSettings.visualizer || {}),
            mode: savedSettings.visualizer?.mode || savedSettings.visualizerMode || prev.visualizer.mode,
          };
          const activeThemeId: ThemeId = savedSettings.theme?.activeThemeId || prev.theme.activeThemeId;
          const presetFallback = THEME_PRESETS[activeThemeId]?.tokens || prev.theme.customTokens;
          const mergedThemeTokens: ThemeTokens = {
            ...presetFallback,
            ...(savedSettings.theme?.customTokens || {}),
          };

          return {
            ...prev,
            ...savedSettings,
            eq: { ...prev.eq, ...(savedSettings.eq || {}) },
            spatial: { ...prev.spatial, ...(savedSettings.spatial || {}) },
            aiMaster: { ...prev.aiMaster, ...(savedSettings.aiMaster || {}) },
            adaptive: {
              ...prev.adaptive,
              ...(savedSettings.adaptive || {}),
              customProfiles: savedSettings.adaptive?.customProfiles || [],
              useLiveSidechainMic: false,
            },
            overlay: { ...prev.overlay, ...(savedSettings.overlay || {}) },
            visualizerMode: mergedVisualizer.mode,
            visualizer: mergedVisualizer,
            theme: {
              activeThemeId,
              customTokens: mergedThemeTokens,
              savedCustomThemes: savedSettings.theme?.savedCustomThemes || [],
            },
            performance: { ...prev.performance, ...(savedSettings.performance || {}) },
            library: { ...prev.library, ...(savedSettings.library || {}) },
            startup: { ...prev.startup, ...(savedSettings.startup || {}) },
            privacy: { ...prev.privacy, ...(savedSettings.privacy || {}) },
          };
        });
      }
      setHydrated(true);
      const shouldRestore =
        savedSettings?.startup?.restoreLastSession ?? DEFAULT_APP_SETTINGS.startup.restoreLastSession;
      if (shouldRestore) {
        try {
          const lastId = localStorage.getItem('nox.lastTrackId');
          const restored = lastId ? checkedTracks.find((t) => t.id === lastId) : null;
          if (restored) {
            setCurrentTrackId(restored.id);
            setDuration(restored.duration);
          }
        } catch {
          // Ignore storage read error
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Persist last active track when startup.restoreLastSession is active
  useEffect(() => {
    if (!hydrated) return;
    try {
      if (settings.startup.restoreLastSession) {
        localStorage.setItem('nox.lastTrackId', currentTrackId);
      } else {
        localStorage.removeItem('nox.lastTrackId');
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [hydrated, currentTrackId, settings.startup.restoreLastSession]);

  // Enforce Privacy -> clearHistoryOnExit on window unload / hide
  useEffect(() => {
    if (!hydrated || !settings.privacy.clearHistoryOnExit) return;
    const handleClearOnExit = () => {
      try {
        localStorage.removeItem('nox.lastTrackId');
      } catch {
        // Ignore storage error
      }
      void clearPlaybackHistoryTimestamps();
    };
    window.addEventListener('pagehide', handleClearOnExit);
    window.addEventListener('beforeunload', handleClearOnExit);
    return () => {
      window.removeEventListener('pagehide', handleClearOnExit);
      window.removeEventListener('beforeunload', handleClearOnExit);
    };
  }, [hydrated, settings.privacy.clearHistoryOnExit]);

  // Persist settings on change after hydration
  useEffect(() => {
    if (!hydrated) return;
    savePersistedSettings(settings);
    noxEngine.applySettings(settings, currentTrack?.replayGainDb ?? 0);
  }, [settings, hydrated, currentTrack]);

  // Tauri Desktop Runtime: hydrate SQLite rules & poll Win32 foreground/WASAPI peaks
  const lastTauriRuleKeyRef = useRef<string>('');
  useEffect(() => {
    if (!hydrated || !isTauriRuntime()) return;
    let alive = true;

    (async () => {
      const sqliteRules = await loadDesktopAdaptiveRules();
      if (!alive || !sqliteRules) return;
      if (sqliteRules.length > 0) {
        setSettings((prev) => ({ ...prev, adaptiveRules: sqliteRules }));
      } else if (settingsRef.current.adaptiveRules.length > 0) {
        await Promise.all(
          settingsRef.current.adaptiveRules.map((rule) => saveDesktopAdaptiveRule(rule))
        );
      }
    })();

    const pollNative = async () => {
      const current = settingsRef.current;
      if (!current.adaptive.enabled || current.adaptive.manualOverride) {
        noxEngine.setExternalSessionPeak(null);
        return;
      }

      const [ctx, sessions] = await Promise.all([
        getNativeForegroundContext(),
        sampleNativeAudioSessions(),
      ]);
      if (!alive) return;

      if (sessions && sessions.length > 0) {
        const activePeaks = sessions.filter((s) => s.is_active).map((s) => s.peak_level);
        const maxPeak = activePeaks.length > 0 ? Math.max(...activePeaks) : 0;
        noxEngine.setExternalSessionPeak(maxPeak > 0 ? maxPeak : null);
      } else {
        noxEngine.setExternalSessionPeak(null);
      }

      if (ctx) {
        const matched = matchAdaptiveRule(
          ctx.process_name,
          ctx.window_title,
          settingsRef.current.adaptiveRules
        );
        if (matched) {
          const ruleKey = `${matched.id}:${matched.profileId}:${matched.maxMusicVolume}:${matched.duckingFloor}`;
          if (lastTauriRuleKeyRef.current !== ruleKey) {
            lastTauriRuleKeyRef.current = ruleKey;
            const profile = GAMING_PROFILES[matched.profileId];
            const preset = EQ_PRESETS[profile.eqPreset];
            setSettings((prev) => ({
              ...prev,
              adaptive: {
                ...prev.adaptive,
                activeProfileId: matched.profileId,
                activeCustomProfileId: null,
                maxVolume: matched.maxMusicVolume,
                minVolume: matched.duckingFloor,
                sensitivity: profile.duckingSensitivity,
              },
              eq: {
                ...prev.eq,
                activePreset: profile.eqPreset,
                gains10: [...preset.gains10],
                gains20: [...preset.gains20],
                bassBoostDb: preset.bassBoostDb + profile.bassPreserveCutDb,
                trebleDb: preset.trebleDb,
                preampDb: preset.preampDb,
              },
              spatial: {
                ...prev.spatial,
                mode: profile.spatialMode,
              },
            }));
          }
        } else {
          lastTauriRuleKeyRef.current = '';
        }
      }
    };

    pollNative();
    const timer = window.setInterval(pollNative, 2000);
    return () => {
      alive = false;
      window.clearInterval(timer);
      noxEngine.setExternalSessionPeak(null);
    };
  }, [hydrated]);

  // Accumulate listening duration statistics gently while playing
  useEffect(() => {
    if (!isPlaying || !hydrated) return;
    const id = window.setInterval(() => {
      const tid = currentTrackIdRef.current;
      const target = tracksRef.current.find((t) => t.id === tid);
      if (!target) return;
      const updated: Track = {
        ...target,
        totalListenSec: (target.totalListenSec || 0) + 5,
      };
      setTracks((prev) => prev.map((t) => (t.id === tid ? updated : t)));
      saveTrackRecord(updated).catch(() => {});
    }, 5000);
    return () => window.clearInterval(id);
  }, [isPlaying, hydrated]);

  const playRequestSeqRef = useRef(0);

  const playTrackById = useCallback(async (trackId: string) => {
    const target = tracksRef.current.find((t) => t.id === trackId);
    if (!target) return;

    const seq = ++playRequestSeqRef.current;
    setCurrentTrackId(target.id);
    setCurrentTime(0);

    try {
      const realDuration = await noxEngine.loadAndPlayTrack(
        target.id,
        target.isBuiltIn,
        settingsRef.current,
        target.replayGainDb ?? 0,
        0,
        Boolean(target.hasMasteredOverride)
      );
      if (seq !== playRequestSeqRef.current) return;

      setDuration(realDuration);
      setIsPlaying(true);

      noxEvents.emit({
        type: 'playback:track',
        trackId: target.id,
        title: target.title,
        artist: target.artist,
      });
      notifyTransition('track', target.title, `${target.artist} · ${target.format}`);

      const updated: Track = {
        ...target,
        duration: realDuration || target.duration,
        lastPlayedAt: Date.now(),
        playCount: (target.playCount || 0) + 1,
        isMissingBlob: false,
      };
      setTracks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      await saveTrackRecord(updated);
    } catch (err) {
      if (err instanceof PlaybackSupersededError || seq !== playRequestSeqRef.current) {
        return;
      }
      console.error('Playback error:', err);
      const msg = err instanceof Error ? err.message : 'Playback failed';
      noxEvents.emit({
        type: 'runtime:error',
        scope: 'playback',
        message: msg,
      });
      notifyTransition('error', 'Playback Error', msg);
      setIsPlaying(false);
    }
  }, [notifyTransition]);

  // Pre-decode next queued track ahead of completion when gaplessPlayback is enabled
  useEffect(() => {
    if (!hydrated || !isPlaying || !settings.eq.gaplessPlayback) return;
    if (settings.repeatMode === 'one' || settings.shuffle) return;
    const nextId = computeNextTrackId(
      activeQueueTracks,
      currentTrackId,
      false,
      settings.repeatMode
    );
    if (!nextId || nextId === 'stop' || nextId === currentTrackId) return;
    const nextTrack = tracks.find((t) => t.id === nextId);
    if (!nextTrack) return;
    noxEngine.preloadTrack(
      nextTrack.id,
      nextTrack.isBuiltIn,
      Boolean(nextTrack.hasMasteredOverride)
    );
  }, [
    hydrated,
    isPlaying,
    currentTrackId,
    activeQueueTracks,
    tracks,
    settings.eq.gaplessPlayback,
    settings.repeatMode,
    settings.shuffle,
  ]);

  const handleNext = useCallback(() => {
    const nextId = computeNextTrackId(
      activeQueueTracksRef.current,
      currentTrackIdRef.current,
      settingsRef.current.shuffle,
      settingsRef.current.repeatMode
    );
    if (!nextId) return;
    if (nextId === 'stop') {
      setIsPlaying(false);
      return;
    }
    playTrackById(nextId);
  }, [playTrackById]);

  const handlePrev = useCallback(() => {
    if (noxEngine.getCurrentTime() > 3) {
      noxEngine.seek(0);
      setCurrentTime(0);
      return;
    }
    const prevId = computePrevTrackId(
      activeQueueTracksRef.current,
      currentTrackIdRef.current
    );
    if (!prevId) return;
    playTrackById(prevId);
  }, [playTrackById]);

  // Wire engine callbacks
  useEffect(() => {
    noxEngine.setCallbacks({
      onTimeUpdate: (t, d) => {
        setCurrentTime(t);
        if (d > 0) setDuration(d);
      },
      onTrackEnded: () => {
        if (settingsRef.current.repeatMode === 'one') {
          playTrackById(currentTrackIdRef.current);
        } else {
          handleNext();
        }
      },
      onMetricsUpdate: (m) => setMetrics(m),
    });
  }, [handleNext, playTrackById]);

  const handleTogglePlay = useCallback(async () => {
    if (isPlaying) {
      await noxEngine.pause();
      setIsPlaying(false);
    } else {
      if (currentTime === 0 && tracksRef.current.length > 0) {
        await playTrackById(currentTrackIdRef.current);
      } else {
        await noxEngine.resume(settingsRef.current);
        setIsPlaying(true);
      }
    }
  }, [isPlaying, currentTime, playTrackById]);

  // Global keyboard shortcuts: Ctrl+Alt+Space (overlay) & Space (play/pause)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.altKey && e.code === 'Space') {
        e.preventDefault();
        setSettings((prev) => ({
          ...prev,
          overlay: { ...prev.overlay, visible: !prev.overlay.visible },
        }));
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');
      if (!isTyping && e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (!isTyping && !e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'KeyM') {
        e.preventDefault();
        setSettings((prev) => ({ ...prev, muted: !prev.muted }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay]);

  // Unlock Web Audio on first Android/mobile pointer tap & sync Android lockscreen Media Session
  useEffect(() => {
    const unlockOnce = () => {
      noxEngine.unlockAudioContext();
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    return () => window.removeEventListener('pointerdown', unlockOnce);
  }, []);

  useEffect(() => {
    updateAndroidMediaMetadata(currentTrack, isPlaying);
  }, [currentTrack, isPlaying]);

  useEffect(() => {
    updateAndroidMediaPosition(duration, currentTime, settings.playbackSpeed);
  }, [duration, currentTime, settings.playbackSpeed]);

  useEffect(() => {
    return bindAndroidMediaSessionHandlers({
      onPlay: () => {
        if (currentTime === 0 && tracksRef.current.length > 0) {
          playTrackById(currentTrackIdRef.current);
        } else {
          noxEngine.resume(settingsRef.current);
          setIsPlaying(true);
        }
      },
      onPause: () => {
        noxEngine.pause();
        setIsPlaying(false);
      },
      onPreviousTrack: handlePrev,
      onNextTrack: handleNext,
      onSeekTo: (t) => {
        noxEngine.seek(t);
        setCurrentTime(t);
      },
      onSeekBy: (delta) => {
        const nextPos = Math.max(0, Math.min(duration || 1, noxEngine.getCurrentTime() + delta));
        noxEngine.seek(nextPos);
        setCurrentTime(nextPos);
      },
    });
  }, [handlePrev, handleNext, playTrackById, currentTime, duration]);

  // Local audio file & folder importer with batch + library duplicate detection
  const handleImportFiles = async (
    fileList: FileList | File[],
    onProgress?: (done: number, total: number, fileName: string) => void
  ) => {
    const validExts = new Set(['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus']);
    const artworkPool = BUILTIN_TRACKS.map((b) => b.artworkUrl);
    const files = Array.from(fileList);
    const imported: Track[] = [];
    let skippedDuplicates = 0;
    let skippedUnsupported = 0;

    const existingList = [...tracksRef.current];
    const audioCtxForDecode = new AudioContext();
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        onProgress?.(i, files.length, file.name);
        const ext = file.name.split('.').pop()?.toLowerCase() || '';
        if (!validExts.has(ext) && !file.type.startsWith('audio/')) {
          skippedUnsupported++;
          continue;
        }

        const meta = parseTrackMetadataFromFile(file);
        const batchPool = [...existingList, ...imported];
        if (
          batchPool.some((t) => t.fileName === file.name && t.fileSize === file.size)
        ) {
          skippedDuplicates++;
          continue;
        }

        const arrayBuf = await file.arrayBuffer();
        let decodedDuration = 0;
        let sampleRate = 48000;
        try {
          const decoded = await audioCtxForDecode.decodeAudioData(arrayBuf.slice(0));
          decodedDuration = decoded.duration;
          sampleRate = decoded.sampleRate;
        } catch {
          skippedUnsupported++;
          continue;
        }

        if (
          isDuplicateTrackCandidate(batchPool, {
            fileName: file.name,
            fileSize: file.size,
            title: meta.title,
            artist: meta.artist,
            duration: decodedDuration,
          })
        ) {
          skippedDuplicates++;
          continue;
        }

        const track: Track = {
          id: `local-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
          title: meta.title,
          artist: meta.artist,
          album: meta.album,
          duration: decodedDuration,
          format: `${meta.format} · ${(sampleRate / 1000).toFixed(1)} kHz`,
          sampleRate,
          artworkUrl: artworkPool[(existingList.length + imported.length) % artworkPool.length],
          accentColor: i % 2 === 0 ? '#9E0B14' : '#B91C1C',
          isBuiltIn: false,
          isFavorite: false,
          addedAt: Date.now() + i,
          playCount: 0,
          totalListenSec: 0,
          replayGainDb: 0,
          fileName: file.name,
          fileSize: file.size,
        };

        await saveTrackRecord(track, arrayBuf);
        imported.push(track);
      }
      onProgress?.(files.length, files.length, '');
    } finally {
      await audioCtxForDecode.close().catch(() => {});
    }

    if (imported.length > 0) {
      setTracks((prev) => [...prev, ...imported]);
    }
    if (skippedDuplicates > 0) {
      noxEvents.emit({ type: 'library:duplicates', skippedCount: skippedDuplicates });
    }

    const parts: string[] = [];
    if (imported.length > 0) {
      parts.push(`Imported ${imported.length} track${imported.length === 1 ? '' : 's'} into IndexedDB`);
    }
    if (skippedDuplicates > 0) {
      parts.push(`skipped ${skippedDuplicates} duplicate${skippedDuplicates === 1 ? '' : 's'}`);
    }
    if (skippedUnsupported > 0) {
      parts.push(`ignored ${skippedUnsupported} unsupported/unreadable file${skippedUnsupported === 1 ? '' : 's'}`);
    }
    if (parts.length > 0) {
      setImportNotice(`${parts.join('; ')}.`);
    }
  };

  const handleToggleFavorite = async (trackId: string) => {
    const target = tracks.find((t) => t.id === trackId);
    if (!target) return;
    const updated = { ...target, isFavorite: !target.isFavorite };
    setTracks((prev) => prev.map((t) => (t.id === trackId ? updated : t)));
    await saveTrackRecord(updated);
  };

  const handleUpdateTrackMetadata = async (
    trackId: string,
    patch: Partial<Pick<Track, 'title' | 'artist' | 'album' | 'replayGainDb' | 'lyrics'>>
  ) => {
    const target = tracksRef.current.find((t) => t.id === trackId);
    if (!target) return;
    const updated: Track = {
      ...target,
      ...patch,
      title: patch.title !== undefined ? patch.title.trim() || target.title : target.title,
      artist: patch.artist !== undefined ? patch.artist.trim() || target.artist : target.artist,
      album: patch.album !== undefined ? patch.album.trim() || target.album : target.album,
    };
    setTracks((prev) => prev.map((t) => (t.id === trackId ? updated : t)));
    await saveTrackRecord(updated);
    if (trackId === currentTrackIdRef.current) {
      noxEngine.applySettings(settingsRef.current, updated.replayGainDb ?? 0);
    }
  };

  const handleDeleteTrack = async (trackId: string) => {
    await deleteTrackRecord(trackId);
    noxEngine.invalidateTrackCache(trackId);

    const remaining = tracksRef.current.filter((t) => t.id !== trackId);
    setTracks(remaining);
    setActiveQueueIds((prev) => removeTrackFromQueue(prev, trackId));

    // Clean removed trackId out of all persisted playlists
    const affectedPlaylists = playlists.filter((pl) => pl.trackIds.includes(trackId));
    if (affectedPlaylists.length > 0) {
      const cleaned = playlists.map((pl) =>
        pl.trackIds.includes(trackId)
          ? { ...pl, trackIds: pl.trackIds.filter((id) => id !== trackId) }
          : pl
      );
      setPlaylists(cleaned);
      await Promise.all(
        affectedPlaylists.map((pl) =>
          savePlaylist({ ...pl, trackIds: pl.trackIds.filter((id) => id !== trackId) })
        )
      );
    }

    if (currentTrackIdRef.current === trackId && remaining.length > 0) {
      if (isPlaying) {
        await playTrackById(remaining[0].id);
      } else {
        setCurrentTrackId(remaining[0].id);
        setCurrentTime(0);
        setDuration(remaining[0].duration);
      }
    }
  };

  const handleCreatePlaylist = async (name: string, description: string) => {
    const pl: Playlist = {
      id: `pl-${Date.now()}`,
      name,
      description,
      trackIds: [],
      createdAt: Date.now(),
    };
    await savePlaylist(pl);
    setPlaylists((prev) => [...prev, pl]);
  };

  const handleRenamePlaylist = async (playlistId: string, name: string, description?: string) => {
    const pl = playlists.find((p) => p.id === playlistId);
    const trimmed = name.trim();
    if (!pl || !trimmed) return;
    const updated: Playlist = {
      ...pl,
      name: trimmed,
      description: description !== undefined ? description.trim() : pl.description,
    };
    await savePlaylist(updated);
    setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)));
  };

  const handleAddTrackToPlaylist = async (playlistId: string, trackId: string) => {
    const pl = playlists.find((p) => p.id === playlistId);
    if (!pl || pl.trackIds.includes(trackId)) return;
    const updated = { ...pl, trackIds: [...pl.trackIds, trackId] };
    await savePlaylist(updated);
    setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)));
  };

  const handleRemoveTrackFromPlaylist = async (playlistId: string, trackId: string) => {
    const pl = playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const updated = { ...pl, trackIds: pl.trackIds.filter((id) => id !== trackId) };
    await savePlaylist(updated);
    setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)));
  };

  const handleDeletePlaylist = async (playlistId: string) => {
    await deletePlaylist(playlistId);
    setPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
  };

  const handleReorderPlaylistTrack = async (
    playlistId: string,
    fromIndex: number,
    toIndex: number
  ) => {
    const pl = playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const nextIds = reorderIds(pl.trackIds, fromIndex, toIndex);
    if (nextIds === pl.trackIds) return;
    const updated = { ...pl, trackIds: nextIds };
    await savePlaylist(updated);
    setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)));
  };

  const handlePlayNextInQueue = (trackId: string) => {
    setActiveQueueIds((prev) =>
      enqueueTrackNext(tracksRef.current, prev, currentTrackIdRef.current, trackId)
    );
  };

  const handleAddToQueue = (trackId: string) => {
    setActiveQueueIds((prev) => enqueueTrackLast(tracksRef.current, prev, trackId));
  };

  const handleRemoveFromQueue = (trackId: string) => {
    setActiveQueueIds((prev) => {
      if (prev) return removeTrackFromQueue(prev, trackId);
      const base = tracksRef.current.map((t) => t.id).filter((id) => id !== trackId);
      return base.length > 0 ? base : null;
    });
  };

  const handleReorderQueue = (fromIndex: number, toIndex: number) => {
    setActiveQueueIds((prev) => {
      const base = prev && prev.length > 0 ? prev : tracksRef.current.map((t) => t.id);
      return reorderIds(base, fromIndex, toIndex);
    });
  };

  const handleSelectEqPreset = (presetId: EqPresetId) => {
    const preset = EQ_PRESETS[presetId];
    setSettings((prev) => ({
      ...prev,
      eq: {
        ...prev.eq,
        activePreset: presetId,
        gains10: [...preset.gains10],
        gains20: [...preset.gains20],
        bassBoostDb: preset.bassBoostDb,
        trebleDb: preset.trebleDb,
        preampDb: preset.preampDb,
      },
    }));
  };

  const handleSetBandGain = (index: number, db: number) => {
    setSettings((prev) => {
      if (prev.eq.bandCount === 10) {
        const next10 = [...prev.eq.gains10];
        next10[index] = db;
        return {
          ...prev,
          eq: { ...prev.eq, activePreset: 'custom', gains10: next10 },
        };
      }
      const next20 = [...prev.eq.gains20];
      next20[index] = db;
      return {
        ...prev,
        eq: { ...prev.eq, activePreset: 'custom', gains20: next20 },
      };
    });
  };

  const handleSelectGamingProfile = (profileId: GamingProfileId) => {
    const profile = GAMING_PROFILES[profileId];
    const preset = EQ_PRESETS[profile.eqPreset];
    setSettings((prev) => ({
      ...prev,
      adaptive: {
        ...prev.adaptive,
        activeProfileId: profileId,
        activeCustomProfileId: null,
        maxVolume: profile.targetMaxVolume,
        sensitivity: profile.duckingSensitivity,
      },
      eq: {
        ...prev.eq,
        activePreset: profile.eqPreset,
        gains10: [...preset.gains10],
        gains20: [...preset.gains20],
        bassBoostDb: preset.bassBoostDb + profile.bassPreserveCutDb,
        trebleDb: preset.trebleDb,
        preampDb: preset.preampDb,
      },
      spatial: {
        ...prev.spatial,
        mode: profile.spatialMode,
      },
    }));
    noxEvents.emit({ type: 'adaptive:profile', profileName: profile.name });
    notifyTransition(
      'profile',
      `Profile: ${profile.name}`,
      `${EQ_PRESETS[profile.eqPreset].name} · ${profile.spatialMode.replace('_', ' ')}`
    );
  };

  const handleSelectPerformancePreset = (presetMode: PerformancePresetId) => {
    setSettings((prev) => {
      const lowResourceMode = presetMode === 'performance' || presetMode === 'gaming';
      const visualizerQuality =
        presetMode === 'quality'
          ? 'ultra'
          : presetMode === 'balanced'
            ? 'balanced'
            : 'low';
      return {
        ...prev,
        visualizer: {
          ...prev.visualizer,
          quality: visualizerQuality,
        },
        performance: {
          ...prev.performance,
          presetMode,
          lowResourceMode,
          visualizerQuality,
          ambientArtworkLighting: !lowResourceMode,
          pauseVisualsWhenHidden: true,
        },
      };
    });
  };

  const handleSaveCustomProfile = (profile: CustomAdaptiveProfile) => {
    setSettings((prev) => ({
      ...prev,
      adaptive: {
        ...prev.adaptive,
        customProfiles: [profile, ...(prev.adaptive.customProfiles || [])],
      },
    }));
  };

  const handleSelectCustomProfile = (profile: CustomAdaptiveProfile) => {
    const eqPreset = EQ_PRESETS[profile.eqPreset];
    setSettings((prev) => {
      const lowResourceMode =
        profile.performancePreset === 'performance' || profile.performancePreset === 'gaming';
      const visualizerQuality =
        profile.performancePreset === 'quality'
          ? 'ultra'
          : profile.performancePreset === 'balanced'
            ? 'balanced'
            : 'low';
      return {
        ...prev,
        adaptive: {
          ...prev.adaptive,
          activeCustomProfileId: profile.id,
          maxVolume: profile.targetMaxVolume,
          sensitivity: profile.duckingSensitivity,
        },
        eq: {
          ...prev.eq,
          activePreset: profile.eqPreset,
          gains10: [...eqPreset.gains10],
          gains20: [...eqPreset.gains20],
          bassBoostDb: eqPreset.bassBoostDb + profile.bassPreserveCutDb,
          trebleDb: eqPreset.trebleDb,
          preampDb: eqPreset.preampDb,
        },
        spatial: {
          ...prev.spatial,
          mode: profile.spatialMode,
        },
        visualizer: {
          ...prev.visualizer,
          quality: visualizerQuality,
        },
        performance: {
          ...prev.performance,
          presetMode: profile.performancePreset,
          lowResourceMode,
          visualizerQuality,
          ambientArtworkLighting: !lowResourceMode,
        },
      };
    });
    noxEvents.emit({ type: 'adaptive:profile', profileName: profile.name });
    notifyTransition(
      'profile',
      `Custom Profile: ${profile.name}`,
      `${eqPreset.name} · ${profile.spatialMode.replace('_', ' ')}`
    );
  };

  const handleDeleteCustomProfile = (profileId: string) => {
    setSettings((prev) => ({
      ...prev,
      adaptive: {
        ...prev.adaptive,
        activeCustomProfileId:
          prev.adaptive.activeCustomProfileId === profileId ? null : prev.adaptive.activeCustomProfileId,
        customProfiles: (prev.adaptive.customProfiles || []).filter((p) => p.id !== profileId),
      },
    }));
  };

  const handleSelectAppContext = (appId: string) => {
    const app = SIMULATED_APP_CONTEXTS.find((a) => a.id === appId);
    if (!app) return;
    const resolution = resolveContextAutomation(app, settingsRef.current.adaptiveRules);
    const profile = GAMING_PROFILES[resolution.profileId];
    const preset = EQ_PRESETS[profile.eqPreset];

    setSettings((prev) => ({
      ...prev,
      adaptive: {
        ...prev.adaptive,
        activeAppId: appId,
        activeProfileId: resolution.profileId,
        activeCustomProfileId: null,
        maxVolume: resolution.maxVolumeOverride ?? profile.targetMaxVolume,
        minVolume: resolution.minFloorOverride ?? prev.adaptive.minVolume,
        sensitivity: profile.duckingSensitivity,
      },
      eq: {
        ...prev.eq,
        activePreset: profile.eqPreset,
        gains10: [...preset.gains10],
        gains20: [...preset.gains20],
        bassBoostDb: preset.bassBoostDb + profile.bassPreserveCutDb,
        trebleDb: preset.trebleDb,
        preampDb: preset.preampDb,
      },
      spatial: {
        ...prev.spatial,
        mode: profile.spatialMode,
      },
    }));
    noxEvents.emit({ type: 'adaptive:profile', profileName: profile.name });
    notifyTransition(
      'profile',
      `${app.displayName} → ${profile.name}`,
      resolution.matchedRule
        ? `Matched rule "${resolution.matchedRule.appLabel}"`
        : `${profile.spatialMode.replace('_', ' ')} adaptive context`
    );
  };

  const handleToggleSidechainMic = async (): Promise<boolean> => {
    const next = !settings.adaptive.useLiveSidechainMic;
    const active = await noxEngine.toggleLiveSidechainMic(next);
    setSettings((prev) => ({
      ...prev,
      adaptive: { ...prev.adaptive, useLiveSidechainMic: active },
    }));
    return active;
  };

  const handleApplyAiBlueprint = (blueprint: AiMasterBlueprint) => {
    setSettings((prev) => ({
      ...prev,
      eq: {
        ...prev.eq,
        enabled: true,
        activePreset: 'custom',
        gains10: [...blueprint.gains10],
        gains20: [...blueprint.gains20],
        preampDb: blueprint.preampDb,
        bassBoostDb: blueprint.bassShelfDb,
        trebleDb: blueprint.trebleShelfDb,
        compressorEnabled: true,
        compressorThresholdDb: blueprint.compressorThresholdDb,
        compressorRatio: blueprint.compressorRatio,
      },
      spatial: {
        ...prev.spatial,
        stereoWidth: blueprint.spatialWidth,
      },
      aiMaster: {
        ...prev.aiMaster,
        enabled: true,
        abBypass: false,
        highFreqAirDb: blueprint.highFreqAirDb,
        harmonicExciterDrive: blueprint.harmonicExciterDrive,
        lastBlueprint: blueprint,
      },
    }));
  };

  const handleReplaceTrackWithMaster = async (
    targetTrack: Track,
    result: MasterRenderResult,
    blueprint: AiMasterBlueprint | null,
    replacedDiskFile: boolean
  ) => {
    // 1. Preserve original unmastered backup if not already backed up
    const existingBackup = await loadTrackBackup(targetTrack.id);
    if (!existingBackup) {
      await saveTrackBackup(targetTrack.id, { ...targetTrack }, result.originalRawBuffer);
    }

    // 2. Persist mastered WAV audio inside IndexedDB under the SAME trackId
    const updatedTrack: Track = {
      ...targetTrack,
      format: `WAV ${result.bitsPerSample}-bit · ${(result.sampleRate / 1000).toFixed(0)} kHz`,
      sampleRate: result.sampleRate,
      duration: result.postAnalysis.duration || targetTrack.duration,
      hasBackup: true,
      hasMasteredOverride: true,
      isMissingBlob: false,
      masteredInfo: {
        masteredAt: Date.now(),
        exportFormat: settingsRef.current.aiMaster.exportFormat,
        sampleRate: result.sampleRate,
        bitsPerSample: result.bitsPerSample,
        targetGenre: blueprint?.targetGenre,
        acousticProfile: blueprint?.acousticProfile,
        preAnalysis: result.preAnalysis,
        postAnalysis: result.postAnalysis,
      },
    };

    await saveTrackRecord(updatedTrack, result.internalLibraryBuffer);
    noxEngine.invalidateTrackCache(targetTrack.id);

    setTracks((prev) => prev.map((t) => (t.id === updatedTrack.id ? updatedTrack : t)));

    // 3. Reload audio buffer cleanly if currently selected & playing
    if (currentTrackIdRef.current === updatedTrack.id && noxEngine.getIsPlaying()) {
      const resumePos = noxEngine.getCurrentTime();
      await noxEngine.loadAndPlayTrack(
        updatedTrack.id,
        updatedTrack.isBuiltIn,
        settingsRef.current,
        updatedTrack.replayGainDb ?? 0,
        resumePos,
        true
      );
    }

    // 4. Record in AI Mastering history
    const historyEntry: AiMasterHistoryEntry = {
      id: `mh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      trackId: updatedTrack.id,
      trackTitle: updatedTrack.title,
      trackArtist: updatedTrack.artist,
      timestamp: Date.now(),
      exportFormat: settingsRef.current.aiMaster.exportFormat,
      sampleRate: result.sampleRate,
      bitsPerSample: result.bitsPerSample,
      replacedInLibrary: true,
      replacedDiskFile,
      preAnalysis: result.preAnalysis,
      postAnalysis: result.postAnalysis,
      blueprint,
    };
    await saveMasterHistoryEntry(historyEntry);
    setMasterHistory((prev) => [historyEntry, ...prev]);

    noxEvents.emit({
      type: 'track:replaced',
      trackId: updatedTrack.id,
      sampleRate: result.sampleRate,
      bitsPerSample: result.bitsPerSample,
    });
  };

  const handleRestoreOriginalTrack = async (trackId: string) => {
    const backup = await loadTrackBackup(trackId);
    if (!backup) {
      throw new Error('No recoverable original backup found for this track.');
    }

    const current = tracksRef.current.find((t) => t.id === trackId);
    const orig = backup.meta.originalTrackMeta;
    const restoredTrack: Track = {
      ...orig,
      isFavorite: current?.isFavorite ?? orig.isFavorite,
      lastPlayedAt: current?.lastPlayedAt ?? orig.lastPlayedAt,
      playCount: current?.playCount ?? orig.playCount,
      totalListenSec: current?.totalListenSec ?? orig.totalListenSec,
      hasBackup: false,
      hasMasteredOverride: false,
      masteredInfo: undefined,
      isMissingBlob: false,
    };

    if (orig.isBuiltIn) {
      await removeOverriddenTrackBlob(trackId);
      await saveTrackRecord(restoredTrack);
    } else {
      await saveTrackRecord(restoredTrack, backup.blob || undefined);
    }
    await deleteTrackBackup(trackId);
    noxEngine.invalidateTrackCache(trackId);

    setTracks((prev) => prev.map((t) => (t.id === trackId ? restoredTrack : t)));

    if (currentTrackIdRef.current === trackId && noxEngine.getIsPlaying()) {
      const resumePos = noxEngine.getCurrentTime();
      await noxEngine.loadAndPlayTrack(
        restoredTrack.id,
        restoredTrack.isBuiltIn,
        settingsRef.current,
        restoredTrack.replayGainDb ?? 0,
        resumePos,
        false
      );
    }

    noxEvents.emit({ type: 'track:restored', trackId });
  };

  const handleVerifyLibraryIntegrity = async (): Promise<number> => {
    const missingIds = await verifyLibraryBlobs(tracksRef.current);
    setTracks((prev) =>
      prev.map((t) => ({
        ...t,
        isMissingBlob: missingIds.has(t.id),
      }))
    );
    noxEvents.emit({
      type: 'library:integrity',
      missingCount: missingIds.size,
      checkedAt: Date.now(),
    });
    return missingIds.size;
  };

  const handleSelectThemePreset = (themeId: ThemeId) => {
    const preset = THEME_PRESETS[themeId];
    if (!preset) return;
    setSettings((prev) => ({
      ...prev,
      theme: {
        ...prev.theme,
        activeThemeId: themeId,
        customTokens: { ...preset.tokens },
      },
    }));
  };

  const handleUpdateThemeTokens = (patch: Partial<ThemeTokens>) => {
    setSettings((prev) => ({
      ...prev,
      theme: {
        ...prev.theme,
        customTokens: { ...prev.theme.customTokens, ...patch },
      },
    }));
  };

  const handleSaveCustomTheme = (name: string) => {
    setSettings((prev) => {
      const entry: SavedCustomTheme = {
        id: `theme-${Date.now()}`,
        name,
        baseThemeId: prev.theme.activeThemeId,
        tokens: { ...prev.theme.customTokens },
        savedAt: Date.now(),
      };
      return {
        ...prev,
        theme: {
          ...prev.theme,
          savedCustomThemes: [entry, ...prev.theme.savedCustomThemes],
        },
      };
    });
  };

  const handleApplySavedTheme = (saved: SavedCustomTheme) => {
    setSettings((prev) => ({
      ...prev,
      theme: {
        ...prev.theme,
        activeThemeId: saved.baseThemeId,
        customTokens: { ...saved.tokens },
      },
    }));
  };

  const handleImportThemeTokens = (tokens: ThemeTokens, themeName?: string) => {
    setSettings((prev) => {
      const nextSaved = themeName
        ? [
            {
              id: `theme-${Date.now()}`,
              name: themeName,
              baseThemeId: prev.theme.activeThemeId,
              tokens,
              savedAt: Date.now(),
            },
            ...prev.theme.savedCustomThemes,
          ]
        : prev.theme.savedCustomThemes;
      return {
        ...prev,
        theme: {
          ...prev.theme,
          customTokens: tokens,
          savedCustomThemes: nextSaved,
        },
      };
    });
  };

  const handleDeleteSavedTheme = (id: string) => {
    setSettings((prev) => ({
      ...prev,
      theme: {
        ...prev.theme,
        savedCustomThemes: prev.theme.savedCustomThemes.filter((t) => t.id !== id),
      },
    }));
  };

  const handleResetDefaultTheme = () => {
    handleSelectThemePreset('nox_original');
  };

  const handleImportAppConfig = (rawJson: unknown): AppSettings => {
    const sanitized = sanitizeImportedAppSettings(rawJson, settingsRef.current);
    setSettings(sanitized);
    if (isTauriRuntime()) {
      Promise.all(sanitized.adaptiveRules.map((rule) => saveDesktopAdaptiveRule(rule))).catch(
        () => {}
      );
    }
    return sanitized;
  };

  const handleClearPlaybackHistoryNow = async () => {
    await clearPlaybackHistoryTimestamps();
    try {
      localStorage.removeItem('nox.lastTrackId');
    } catch {
      // Ignore storage error
    }
    setTracks((prev) =>
      prev.map((t) => {
        if (t.lastPlayedAt === undefined) return t;
        const cleaned = { ...t };
        delete cleaned.lastPlayedAt;
        return cleaned;
      })
    );
  };

  const bloodDripsActive =
    settings.theme.customTokens.bloodDripsEnabled &&
    !settings.performance.lowResourceMode &&
    settings.theme.customTokens.animationIntensity >= 0.08;

  const navItems: { id: NavSection; label: string; icon: typeof Music }[] = [
    { id: 'library', label: 'Music Library', icon: Music },
    { id: 'visualizers', label: 'Visualizer Studio', icon: Activity },
    { id: 'theme-studio', label: 'Theme Studio', icon: Palette },
    { id: 'audio-lab', label: 'Audio Lab', icon: Sliders },
    { id: 'spatial-lab', label: 'Spatial Lab', icon: Disc3 },
    { id: 'ai-master', label: 'AI 32-bit Master', icon: Wand2 },
    { id: 'adaptive', label: 'Adaptive Engine', icon: Sparkles },
    { id: 'settings', label: 'Settings', icon: SettingsIcon },
    { id: 'windows-arch', label: 'Download & Build', icon: Cpu },
  ];

  const sectionTitle = navItems.find((n) => n.id === section)?.label || 'Music Library';

  return (
    <div
      className="relative h-[100dvh] w-screen overflow-hidden text-[#EDE5E5] flex flex-col transition-colors duration-300"
      style={{ backgroundColor: 'var(--nox-bg-primary)' }}
    >
      {/* Main Desktop Shell: Left Rail + Workspace */}
      <div className="relative z-10 flex flex-1 min-h-0">
        {/* Left Navigation Sidebar */}
        <aside
          className="hidden md:flex w-60 shrink-0 flex-col justify-between p-4 border-r transition-colors duration-300"
          style={{
            backgroundColor: 'rgba(var(--nox-bg-rgb), 0.98)',
            borderColor: 'rgba(var(--nox-accent-rgb), 0.34)',
          }}
        >
          <div className="space-y-6">
            <div className="flex items-center justify-between px-2 pt-1">
              <div className="flex items-center gap-3">
                <img
                  src="/src/assets/images/nox_app_icon_1797132602189.jpg"
                  alt="NOX mark"
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-lg object-cover border shrink-0"
                  style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.52)' }}
                />
                <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
                  NOX
                </span>
              </div>
              <span
                className="text-[10px] font-mono px-1.5 py-0.5 rounded border"
                style={{
                  color: 'var(--nox-accent-secondary)',
                  borderColor: 'rgba(var(--nox-accent-rgb), 0.35)',
                  backgroundColor: 'rgba(var(--nox-accent-rgb), 0.12)',
                }}
              >
                {THEME_PRESETS[settings.theme.activeThemeId]?.number || '01'}
              </span>
            </div>

            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setSection(item.id);
                      setScrollY(0);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition-all duration-200 whitespace-nowrap shrink-0 border ${
                      active
                        ? 'nox-active-surface text-white'
                        : 'border-transparent text-zinc-400 hover:text-white hover:bg-white/5 hover:translate-x-0.5'
                    }`}
                  >
                    <Icon
                      className="w-4 h-4 shrink-0 transition-colors"
                      style={{
                        color: active
                          ? 'var(--nox-accent-secondary)'
                          : 'rgba(var(--nox-accent-rgb), 0.85)',
                      }}
                    />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div
            className="pt-4 border-t space-y-3 px-2"
            style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.28)' }}
          >
            <div className="space-y-1">
              <p className="text-[11px] text-zinc-400">Active Audio Profile</p>
              <p className="text-xs font-medium text-white truncate">
                {(settings.adaptive.activeCustomProfileId &&
                  settings.adaptive.customProfiles?.find(
                    (c) => c.id === settings.adaptive.activeCustomProfileId
                  )?.name) ||
                  GAMING_PROFILES[settings.adaptive.activeProfileId].name}
              </p>
              <p
                className="text-[11px] font-mono"
                style={{ color: 'var(--nox-accent-secondary)' }}
              >
                Spatial: {settings.spatial.mode.replace('_', ' ')}
              </p>
            </div>

            <div
              className="space-y-2 pt-2 border-t"
              style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.22)' }}
            >
              <PWAInstallButton compact />
              <a
                href="/api/download/nox-source.zip"
                download="NOX-Windows-Source-1.0.0.zip"
                className="w-full px-3 py-2 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-100 flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                <Download
                  className="w-3.5 h-3.5"
                  style={{ color: 'var(--nox-accent-secondary)' }}
                />
                <span>Download Source (.zip)</span>
              </a>
            </div>
          </div>
        </aside>

        {/* Right Main Viewport */}
        <div
          className="relative flex-1 flex flex-col min-w-0 min-h-0 transition-colors duration-300"
          style={{ backgroundColor: 'var(--nox-bg-primary)' }}
        >
          {/* Top Header Bar (Compact 48px on Android mobile, 64px on desktop) */}
          <header
            className="relative z-30 h-12 md:h-16 px-3 sm:px-6 nox-safe-top border-b backdrop-blur-xl flex items-center justify-between gap-3 shrink-0 transition-colors duration-300"
            style={{
              backgroundColor: 'rgba(var(--nox-bg-rgb), 0.94)',
              borderColor: 'rgba(var(--nox-accent-rgb), 0.42)',
            }}
          >
            {/* Mobile Section Switcher Trigger (Thumb-friendly 40px+ hitbox, clean single row) */}
            <button
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open NOX studio sections"
              className="flex md:hidden items-center gap-2 min-h-[40px] px-2 -ml-1 rounded-xl text-left hover:bg-white/5 transition-colors min-w-0"
            >
              <img
                src="/src/assets/images/nox_app_icon_1797132602189.jpg"
                alt="NOX mark"
                referrerPolicy="no-referrer"
                className="w-6 h-6 rounded-md object-cover border shrink-0"
                style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.5)' }}
              />
              <span className="font-display font-bold text-sm text-white shrink-0">NOX</span>
              <span className="text-xs" style={{ color: 'var(--nox-accent-secondary)' }}>/</span>
              <span className="text-xs font-medium text-zinc-200 truncate">{sectionTitle}</span>
              <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            </button>

            <div className="hidden md:flex items-center gap-3 min-w-0 shrink-0">
              <span className="text-xs text-zinc-500">NOX Studio</span>
              <span
                className="text-xs"
                style={{ color: 'var(--nox-accent-secondary)' }}
              >
                /
              </span>
              <span className="text-sm font-medium text-white truncate">
                {sectionTitle}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => setMobileNavOpen(true)}
                aria-label="All studio sections"
                className="md:hidden min-h-[40px] min-w-[40px] px-2.5 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-100 flex items-center justify-center gap-1.5"
              >
                <LayoutGrid className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
              </button>

              <button
                onClick={() =>
                  setSettings((prev) => ({
                    ...prev,
                    overlay: { ...prev.overlay, visible: !prev.overlay.visible },
                  }))
                }
                className="min-h-[40px] px-3 sm:px-4 py-1.5 md:py-2 rounded-xl nox-accent-btn text-xs font-medium text-white flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Layers className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {settings.overlay.visible ? 'Hide Overlay' : 'Floating Overlay'} ({settings.shortcutOverlay})
                </span>
                <span className="sm:hidden">Overlay</span>
              </button>
            </div>

            <BloodDripEdge variant="header" disabled={!bloodDripsActive} />
          </header>

          {/* Scrollable Studio Content with Multi-Depth Parallax */}
          <main
            onScroll={(e) => {
              const nextTop = e.currentTarget.scrollTop;
              if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
              scrollRafRef.current = requestAnimationFrame(() => setScrollY(nextTop));
            }}
            className="relative flex-1 overflow-y-auto px-4 sm:px-6 py-8"
            style={{ backgroundColor: 'var(--nox-bg-primary)' }}
          >
            <BloodParallaxBackdrop
              scrollY={scrollY}
              disabled={
                settings.performance.lowResourceMode ||
                settings.theme.customTokens.animationIntensity < 0.08
              }
              showBloodDrips={settings.theme.customTokens.bloodDripsEnabled}
            />
            <div
              className="relative z-10 max-w-6xl mx-auto pb-10 transition-transform duration-150 ease-out"
              style={
                settings.performance.lowResourceMode
                  ? undefined
                  : { transform: `translate3d(0, ${Math.min(18, scrollY * 0.04).toFixed(1)}px, 0)` }
              }
            >
              <div key={section} className="nox-view-enter">
                {section === 'library' && (
                  <LibraryView
                    tracks={tracks}
                    playlists={playlists}
                    queueTracks={activeQueueTracks}
                    hasCustomQueue={Boolean(activeQueueIds && activeQueueIds.length > 0)}
                    currentTrackId={currentTrack.id}
                    isPlaying={isPlaying}
                    currentTime={currentTime}
                    importNotice={importNotice}
                    onDismissImportNotice={() => setImportNotice(null)}
                    onPlayTrack={(id, queueIds) => {
                      if (queueIds && queueIds.length > 0) {
                        setActiveQueueIds(queueIds);
                      } else if (queueIds === null) {
                        setActiveQueueIds(null);
                      }
                      if (id === currentTrack.id && !queueIds) {
                        void handleTogglePlay();
                      } else {
                        void playTrackById(id);
                      }
                    }}
                    onToggleFavorite={handleToggleFavorite}
                    onImportFiles={handleImportFiles}
                    onDeleteTrack={handleDeleteTrack}
                    onUpdateTrackMetadata={handleUpdateTrackMetadata}
                    onRestoreOriginalTrack={handleRestoreOriginalTrack}
                    onVerifyIntegrity={handleVerifyLibraryIntegrity}
                    onCreatePlaylist={handleCreatePlaylist}
                    onRenamePlaylist={handleRenamePlaylist}
                    onAddTrackToPlaylist={handleAddTrackToPlaylist}
                    onRemoveTrackFromPlaylist={handleRemoveTrackFromPlaylist}
                    onReorderPlaylistTrack={handleReorderPlaylistTrack}
                    onDeletePlaylist={handleDeletePlaylist}
                    onPlayNextInQueue={handlePlayNextInQueue}
                    onAddToQueue={handleAddToQueue}
                    onRemoveFromQueue={handleRemoveFromQueue}
                    onReorderQueue={handleReorderQueue}
                    onClearQueue={() => setActiveQueueIds(null)}
                    lowResourceMode={!bloodDripsActive}
                  />
                )}

                {section === 'visualizers' && (
                  <VisualizersView
                    visualizer={settings.visualizer}
                    performance={settings.performance}
                    currentTrack={currentTrack}
                    isPlaying={isPlaying}
                    bloodDripsEnabled={settings.theme.customTokens.bloodDripsEnabled}
                    onUpdateVisualizer={(patch) =>
                      setSettings((prev) => ({
                        ...prev,
                        visualizerMode: patch.mode ?? prev.visualizerMode,
                        visualizer: { ...prev.visualizer, ...patch },
                      }))
                    }
                    onUpdatePerformance={(patch) =>
                      setSettings((prev) => ({
                        ...prev,
                        performance: { ...prev.performance, ...patch },
                      }))
                    }
                    onTogglePlay={handleTogglePlay}
                    onPrev={handlePrev}
                    onNext={handleNext}
                  />
                )}

                {section === 'theme-studio' && (
                  <ThemeStudioView
                    theme={settings.theme}
                    onSelectPreset={handleSelectThemePreset}
                    onUpdateTokens={handleUpdateThemeTokens}
                    onSaveCustomTheme={handleSaveCustomTheme}
                    onApplySavedTheme={handleApplySavedTheme}
                    onDeleteSavedTheme={handleDeleteSavedTheme}
                    onResetDefaultTheme={handleResetDefaultTheme}
                    onImportThemeTokens={handleImportThemeTokens}
                  />
                )}

                {section === 'audio-lab' && (
                  <AudioLabView
                    eq={settings.eq}
                    metrics={metrics}
                    themeTokens={settings.theme.customTokens}
                    onUpdateEq={(patch: Partial<EqSettings>) =>
                      setSettings((prev) => ({ ...prev, eq: { ...prev.eq, ...patch } }))
                    }
                    onSelectPreset={handleSelectEqPreset}
                    onSetBandGain={handleSetBandGain}
                    onSwitchBandCount={(count: EqBandCount) =>
                      setSettings((prev) => {
                        if (prev.eq.bandCount === count) return prev;
                        if (prev.eq.activePreset !== 'custom') {
                          return { ...prev, eq: { ...prev.eq, bandCount: count } };
                        }
                        return count === 20
                          ? {
                              ...prev,
                              eq: {
                                ...prev.eq,
                                bandCount: 20,
                                gains20: interpolateBandGains(prev.eq.gains10, 10, 20),
                              },
                            }
                          : {
                              ...prev,
                              eq: {
                                ...prev.eq,
                                bandCount: 10,
                                gains10: interpolateBandGains(prev.eq.gains20, 20, 10),
                              },
                            };
                      })
                    }
                  />
                )}

                {section === 'spatial-lab' && (
                  <SpatialLabView
                    spatial={settings.spatial}
                    isPlaying={isPlaying}
                    themeTokens={settings.theme.customTokens}
                    onUpdateSpatial={(patch: Partial<SpatialSettings>) =>
                      setSettings((prev) => ({ ...prev, spatial: { ...prev.spatial, ...patch } }))
                    }
                  />
                )}

                {section === 'ai-master' && (
                  <AiMasterView
                    track={currentTrack}
                    settings={settings}
                    metrics={metrics}
                    isPlaying={isPlaying}
                    history={masterHistory}
                    onApplyBlueprint={handleApplyAiBlueprint}
                    onUpdateAiMaster={(patch) =>
                      setSettings((prev) => ({
                        ...prev,
                        aiMaster: { ...prev.aiMaster, ...patch },
                      }))
                    }
                    onReplaceTrackWithMaster={handleReplaceTrackWithMaster}
                    onRestoreOriginalTrack={handleRestoreOriginalTrack}
                    onClearHistory={async () => {
                      await clearMasterHistory();
                      setMasterHistory([]);
                    }}
                  />
                )}

                {section === 'adaptive' && (
                  <AdaptiveView
                    adaptive={settings.adaptive}
                    rules={settings.adaptiveRules}
                    metrics={metrics}
                    performancePreset={settings.performance.presetMode || 'balanced'}
                    onUpdateAdaptive={(patch: Partial<AdaptiveSettings>) =>
                      setSettings((prev) => ({
                        ...prev,
                        adaptive: { ...prev.adaptive, ...patch },
                      }))
                    }
                    onSelectAppContext={handleSelectAppContext}
                    onSelectProfile={handleSelectGamingProfile}
                    onSelectCustomProfile={handleSelectCustomProfile}
                    onSaveCustomProfile={handleSaveCustomProfile}
                    onDeleteCustomProfile={handleDeleteCustomProfile}
                    onSelectPerformancePreset={handleSelectPerformancePreset}
                    onToggleSidechainMic={handleToggleSidechainMic}
                    onAddRule={(rule: AdaptiveRule) => {
                      setSettings((prev) => ({
                        ...prev,
                        adaptiveRules: [...prev.adaptiveRules, rule],
                      }));
                      if (isTauriRuntime()) {
                        saveDesktopAdaptiveRule(rule).catch(() => {});
                      }
                    }}
                    onToggleRule={(ruleId: string) => {
                      setSettings((prev) => {
                        const nextRules = prev.adaptiveRules.map((r) =>
                          r.id === ruleId ? { ...r, enabled: !r.enabled } : r
                        );
                        if (isTauriRuntime()) {
                          const updated = nextRules.find((r) => r.id === ruleId);
                          if (updated) saveDesktopAdaptiveRule(updated).catch(() => {});
                        }
                        return { ...prev, adaptiveRules: nextRules };
                      });
                    }}
                    onDeleteRule={(ruleId: string) => {
                      setSettings((prev) => ({
                        ...prev,
                        adaptiveRules: prev.adaptiveRules.filter((r) => r.id !== ruleId),
                      }));
                      if (isTauriRuntime()) {
                        deleteDesktopAdaptiveRule(ruleId).catch(() => {});
                      }
                    }}
                  />
                )}

                {section === 'settings' && (
                  <SettingsView
                    settings={settings}
                    onUpdateSettings={(updater) => setSettings(updater)}
                    onNavigate={setSection}
                    onSelectTheme={handleSelectThemePreset}
                    onSelectProfile={handleSelectGamingProfile}
                    onImportSettings={handleImportAppConfig}
                    onClearPlaybackHistory={handleClearPlaybackHistoryNow}
                    onClearMasterHistory={async () => {
                      await clearMasterHistory();
                      setMasterHistory([]);
                    }}
                    onResetDefaults={() => setSettings(DEFAULT_APP_SETTINGS)}
                  />
                )}

                {section === 'windows-arch' && (
                  <WindowsArchView
                    settings={settings}
                    onImportSettings={handleImportAppConfig}
                  />
                )}
              </div>
            </div>
          </main>
          <OfflineIndicator />
        </div>
      </div>

      {/* Persistent Bottom Transport Dock (64px compact mini-player on Android mobile + full dock on desktop) */}
      <footer
        className="relative z-20 h-16 md:h-20 px-3 sm:px-5 nox-safe-bottom border-t backdrop-blur-2xl flex items-center justify-between gap-3 sm:gap-6 shrink-0 transition-colors duration-300"
        style={{
          backgroundColor: 'rgba(var(--nox-bg-rgb), 0.96)',
          borderColor: 'rgba(var(--nox-accent-rgb), 0.38)',
          boxShadow:
            '0 -12px 36px -10px rgba(var(--nox-accent-rgb), calc(var(--nox-glow-intensity) * 0.48))',
        }}
      >
        {/* Top slim progress indicator on Android/mobile */}
        <div
          className="md:hidden absolute top-0 left-0 right-0 h-[2px] bg-white/10 pointer-events-none"
        >
          <div
            className="h-full transition-all duration-150"
            style={{
              width: `${Math.min(100, Math.max(0, (currentTime / Math.max(1, duration)) * 100))}%`,
              backgroundColor: 'var(--nox-accent-secondary)',
            }}
          />
        </div>

        {/* Mobile Compact Mini-Player (< md) */}
        <div className="flex md:hidden items-center justify-between gap-2 w-full">
          <button
            onClick={() => setMobilePlayerOpen(true)}
            aria-label="Open full player controls"
            className="flex items-center gap-2.5 min-w-0 flex-1 min-h-[44px] text-left"
          >
            <div
              className="relative w-10 h-10 rounded-lg overflow-hidden shrink-0 border"
              style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.45)' }}
            >
              <img
                key={currentTrack.id}
                src={currentTrack.artworkUrl}
                alt={currentTrack.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-white truncate">{currentTrack.title}</p>
              <p className="text-[11px] text-zinc-400 truncate">
                {currentTrack.artist} · {formatTime(currentTime)}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={handlePrev}
              aria-label="Previous"
              className="w-11 h-11 rounded-xl text-zinc-300 active:bg-white/10 flex items-center justify-center"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              onClick={handleTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-11 h-11 rounded-xl nox-accent-btn text-white flex items-center justify-center"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <button
              onClick={handleNext}
              aria-label="Next"
              className="w-11 h-11 rounded-xl text-zinc-300 active:bg-white/10 flex items-center justify-center"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Desktop Track Identity (md+) */}
        <div className="hidden md:flex items-center gap-3 min-w-0 w-56 lg:w-64">
          <div className="relative w-11 h-11 rounded-xl overflow-hidden shrink-0 border" style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.45)' }}>
            <img
              key={currentTrack.id}
              src={currentTrack.artworkUrl}
              alt={currentTrack.title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover nox-artwork-fade"
            />
            {isPlaying && (
              <div className="absolute bottom-1 right-1 flex items-end gap-[2px] px-1 py-0.5 rounded bg-black/75 backdrop-blur-xs">
                <span
                  className="w-[2px] h-2.5 rounded-full nox-eq-bar"
                  style={{ backgroundColor: 'var(--nox-accent-secondary)', animationDelay: '0s' }}
                />
                <span
                  className="w-[2px] h-3 rounded-full nox-eq-bar"
                  style={{ backgroundColor: 'var(--nox-accent-secondary)', animationDelay: '0.22s' }}
                />
                <span
                  className="w-[2px] h-2 rounded-full nox-eq-bar"
                  style={{ backgroundColor: 'var(--nox-accent-secondary)', animationDelay: '0.45s' }}
                />
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white truncate">{currentTrack.title}</p>
            <p className="text-[11px] text-zinc-400 truncate">{currentTrack.artist}</p>
          </div>
          <button
            onClick={() => handleToggleFavorite(currentTrack.id)}
            aria-label="Favorite active track"
            className="p-1.5 rounded-lg hover:bg-white/5 shrink-0 transition-colors"
          >
            <Heart
              className="w-4 h-4 transition-colors"
              style={
                currentTrack.isFavorite
                  ? { fill: 'var(--nox-accent-primary)', color: 'var(--nox-accent-secondary)' }
                  : { color: '#A1A1AA' }
              }
            />
          </button>
        </div>

        {/* Desktop Center Transport & Progress (md+) */}
        <div className="hidden md:flex flex-1 max-w-xl flex-col items-center gap-1.5">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSettings((p) => ({ ...p, shuffle: !p.shuffle }))}
              aria-label="Toggle shuffle"
              className="p-1.5 rounded-lg transition-colors"
              style={{ color: settings.shuffle ? 'var(--nox-accent-secondary)' : '#A1A1AA' }}
            >
              <Shuffle className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={handlePrev}
              aria-label="Previous"
              className="p-1.5 rounded-lg text-zinc-300 hover:text-white transition-colors"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            <button
              onClick={handleTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-9 h-9 rounded-xl nox-accent-btn text-white flex items-center justify-center"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>

            <button
              onClick={handleNext}
              aria-label="Next"
              className="p-1.5 rounded-lg text-zinc-300 hover:text-white transition-colors"
            >
              <SkipForward className="w-4 h-4" />
            </button>

            <button
              onClick={() =>
                setSettings((p) => ({
                  ...p,
                  repeatMode: p.repeatMode === 'off' ? 'all' : p.repeatMode === 'all' ? 'one' : 'off',
                }))
              }
              aria-label="Cycle repeat mode"
              className="p-1.5 rounded-lg transition-colors"
              style={{
                color: settings.repeatMode !== 'off' ? 'var(--nox-accent-secondary)' : '#A1A1AA',
              }}
            >
              {settings.repeatMode === 'one' ? (
                <Repeat1 className="w-3.5 h-3.5" />
              ) : (
                <Repeat className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          <div className="w-full flex items-center gap-3">
            <span className="text-[11px] font-mono text-zinc-400 w-10 text-right">
              {formatTime(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(1, duration)}
              step={0.1}
              value={Math.min(currentTime, duration || 1)}
              onChange={(e) => {
                const t = Number(e.target.value);
                noxEngine.seek(t);
                setCurrentTime(t);
              }}
              aria-label="Seek track"
              className="flex-1 nox-slider"
            />
            <span className="text-[11px] font-mono text-zinc-400 w-10">
              {formatTime(duration)}
            </span>
          </div>
        </div>

        {/* Desktop Right Speed & Volume (md+) */}
        <div className="hidden md:flex items-center gap-3 w-56 lg:w-64 justify-end">
          <select
            value={settings.playbackSpeed}
            onChange={(e) =>
              setSettings((p) => ({ ...p, playbackSpeed: Number(e.target.value) }))
            }
            aria-label="Playback speed"
            className="px-2 py-1 rounded-lg bg-black/75 border text-[11px] font-mono text-zinc-200"
            style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.38)' }}
          >
            <option value={0.75} className="bg-black">0.75x</option>
            <option value={1.0} className="bg-black">1.0x</option>
            <option value={1.25} className="bg-black">1.25x</option>
            <option value={1.5} className="bg-black">1.5x</option>
          </select>

          <button
            onClick={() =>
              setSettings((p) => ({ ...p, muted: !p.muted }))
            }
            aria-label={settings.muted ? 'Unmute' : 'Mute'}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white"
          >
            {settings.muted || settings.volume === 0 ? (
              <VolumeX className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>

          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={settings.muted ? 0 : settings.volume}
            onChange={(e) =>
              setSettings((p) => ({ ...p, volume: Number(e.target.value), muted: false }))
            }
            aria-label="Volume"
            className="w-24 nox-slider"
          />
        </div>
      </footer>

      {/* Android / Mobile Thumb-Zone Navigation Sheet */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden flex items-end bg-black/80 backdrop-blur-sm"
          onClick={() => setMobileNavOpen(false)}
        >
          <div
            className="w-full nox-glass-elevated rounded-t-3xl rounded-b-none p-5 nox-safe-bottom space-y-4 max-h-[85dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-white/25 mx-auto" />
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-white">NOX Modules</h2>
                <p className="text-xs text-zinc-400">Tap any audio studio tool</p>
              </div>
              <button
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close menu"
                className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center text-zinc-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setSection(item.id);
                      setScrollY(0);
                      setMobileNavOpen(false);
                    }}
                    className={`min-h-[48px] px-3.5 py-3 rounded-xl border text-left flex items-center gap-2.5 transition-colors ${
                      active
                        ? 'nox-active-surface text-white'
                        : 'bg-black/65 border-white/10 text-zinc-300 active:bg-white/10'
                    }`}
                  >
                    <Icon
                      className="w-4 h-4 shrink-0"
                      style={{ color: active ? 'var(--nox-accent-secondary)' : 'rgba(var(--nox-accent-rgb), 0.85)' }}
                    />
                    <span className="text-xs font-medium truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-white/10 grid grid-cols-1 gap-2">
              <PWAInstallButton />
              <a
                href="/api/download/nox-source.zip"
                download="NOX-Windows-Source-1.0.0.zip"
                className="min-h-[44px] px-4 py-2.5 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-100 flex items-center justify-center gap-2"
              >
                <Download className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
                <span>Download Source (.zip)</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Android / Mobile Full Now-Playing Sheet (Seek, Volume, Speed, Shuffle, Repeat) */}
      {mobilePlayerOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden flex items-end bg-black/85 backdrop-blur-sm"
          onClick={() => setMobilePlayerOpen(false)}
        >
          <div
            className="w-full nox-glass-elevated rounded-t-3xl rounded-b-none p-5 nox-safe-bottom space-y-5 max-h-[90dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-white/25 mx-auto" />
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono text-zinc-400">NOW PLAYING</span>
              <button
                onClick={() => setMobilePlayerOpen(false)}
                aria-label="Close player sheet"
                className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center text-zinc-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-3.5">
              <img
                src={currentTrack.artworkUrl}
                alt={currentTrack.title}
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-2xl object-cover border shrink-0"
                style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.45)' }}
              />
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-base font-semibold text-white truncate">
                  {currentTrack.title}
                </h3>
                <p className="text-xs text-zinc-400 truncate mt-0.5">{currentTrack.artist}</p>
                <p className="text-[11px] font-mono mt-1" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {currentTrack.format}
                </p>
              </div>
              <button
                onClick={() => handleToggleFavorite(currentTrack.id)}
                aria-label="Favorite active track"
                className="w-11 h-11 rounded-xl bg-white/5 flex items-center justify-center shrink-0"
              >
                <Heart
                  className="w-5 h-5"
                  style={
                    currentTrack.isFavorite
                      ? { fill: 'var(--nox-accent-primary)', color: 'var(--nox-accent-secondary)' }
                      : { color: '#A1A1AA' }
                  }
                />
              </button>
            </div>

            {currentTrack.lyrics && currentTrack.lyrics.length > 0 && (() => {
              const sorted = [...currentTrack.lyrics].sort((a, b) => a.time - b.time);
              let activeIdx = 0;
              for (let i = 0; i < sorted.length; i++) {
                if (sorted[i].time <= currentTime + 0.15) activeIdx = i;
              }
              const activeLine = sorted[activeIdx];
              const nextLine = sorted[activeIdx + 1];
              return (
                <div className="nox-glass-subtle px-3.5 py-2.5 space-y-1 text-center">
                  <p className="text-xs font-medium text-white leading-snug">
                    {activeLine?.text}
                  </p>
                  {nextLine && (
                    <p className="text-[11px] text-zinc-400 truncate">
                      {nextLine.text}
                    </p>
                  )}
                </div>
              );
            })()}

            <div className="space-y-2">
              <input
                type="range"
                min={0}
                max={Math.max(1, duration)}
                step={0.1}
                value={Math.min(currentTime, duration || 1)}
                onChange={(e) => {
                  const t = Number(e.target.value);
                  noxEngine.seek(t);
                  setCurrentTime(t);
                }}
                aria-label="Seek track"
                className="w-full nox-slider"
              />
              <div className="flex justify-between text-xs font-mono text-zinc-400">
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(duration)}</span>
              </div>
            </div>

            <div className="flex items-center justify-between px-2">
              <button
                onClick={() => setSettings((p) => ({ ...p, shuffle: !p.shuffle }))}
                aria-label="Toggle shuffle"
                className="w-11 h-11 rounded-xl flex items-center justify-center"
                style={{ color: settings.shuffle ? 'var(--nox-accent-secondary)' : '#A1A1AA' }}
              >
                <Shuffle className="w-4 h-4" />
              </button>
              <button
                onClick={handlePrev}
                aria-label="Previous"
                className="w-12 h-12 rounded-xl text-zinc-200 active:bg-white/10 flex items-center justify-center"
              >
                <SkipBack className="w-5 h-5" />
              </button>
              <button
                onClick={handleTogglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-14 h-14 rounded-2xl nox-accent-btn text-white flex items-center justify-center"
              >
                {isPlaying ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6 ml-0.5" />}
              </button>
              <button
                onClick={handleNext}
                aria-label="Next"
                className="w-12 h-12 rounded-xl text-zinc-200 active:bg-white/10 flex items-center justify-center"
              >
                <SkipForward className="w-5 h-5" />
              </button>
              <button
                onClick={() =>
                  setSettings((p) => ({
                    ...p,
                    repeatMode: p.repeatMode === 'off' ? 'all' : p.repeatMode === 'all' ? 'one' : 'off',
                  }))
                }
                aria-label="Cycle repeat mode"
                className="w-11 h-11 rounded-xl flex items-center justify-center"
                style={{
                  color: settings.repeatMode !== 'off' ? 'var(--nox-accent-secondary)' : '#A1A1AA',
                }}
              >
                {settings.repeatMode === 'one' ? (
                  <Repeat1 className="w-4 h-4" />
                ) : (
                  <Repeat className="w-4 h-4" />
                )}
              </button>
            </div>

            <div className="flex items-center gap-3 pt-1">
              <button
                onClick={() => setSettings((p) => ({ ...p, muted: !p.muted }))}
                aria-label={settings.muted ? 'Unmute' : 'Mute'}
                className="w-11 h-11 rounded-xl bg-white/5 flex items-center justify-center text-zinc-300 shrink-0"
              >
                {settings.muted || settings.volume === 0 ? (
                  <VolumeX className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={settings.muted ? 0 : settings.volume}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, volume: Number(e.target.value), muted: false }))
                }
                aria-label="Volume"
                className="flex-1 nox-slider"
              />
              <select
                value={settings.playbackSpeed}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, playbackSpeed: Number(e.target.value) }))
                }
                aria-label="Playback speed"
                className="min-h-[42px] px-2.5 rounded-xl bg-black/75 border text-xs font-mono text-zinc-200"
                style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.38)' }}
              >
                <option value={0.75} className="bg-black">0.75x</option>
                <option value={1.0} className="bg-black">1.0x</option>
                <option value={1.25} className="bg-black">1.25x</option>
                <option value={1.5} className="bg-black">1.5x</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Floating Liquid Glass Overlay (Ctrl + Alt + Space) */}
      <FloatingGlassOverlay
        settings={settings}
        currentTrack={currentTrack}
        queue={activeQueueTracks}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration}
        metrics={metrics}
        onToggleVisible={() =>
          setSettings((p) => ({ ...p, overlay: { ...p.overlay, visible: !p.overlay.visible } }))
        }
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrev}
        onNext={handleNext}
        onSeek={(t) => {
          noxEngine.seek(t);
          setCurrentTime(t);
        }}
        onVolumeChange={(vol) => setSettings((p) => ({ ...p, volume: vol, muted: false }))}
        onToggleMute={() => setSettings((p) => ({ ...p, muted: !p.muted }))}
        onSelectTrack={(id) => playTrackById(id)}
        onChangeProfile={handleSelectGamingProfile}
        onChangeCustomProfile={handleSelectCustomProfile}
        onChangeSpatialMode={(mode: SpatialMode) =>
          setSettings((p) => ({ ...p, spatial: { ...p.spatial, mode } }))
        }
        onToggleExpanded={() =>
          setSettings((p) => ({ ...p, overlay: { ...p.overlay, expanded: !p.overlay.expanded } }))
        }
        onUpdatePosition={(pos) =>
          setSettings((p) => ({ ...p, overlay: { ...p.overlay, position: pos } }))
        }
        onUpdateTransparency={(transparency) =>
          setSettings((p) => ({ ...p, overlay: { ...p.overlay, transparency } }))
        }
        onToggleAlwaysOnTop={() =>
          setSettings((p) => ({
            ...p,
            overlay: { ...p.overlay, alwaysOnTop: !p.overlay.alwaysOnTop },
          }))
        }
        onToggleManualOverride={() =>
          setSettings((p) => ({
            ...p,
            adaptive: { ...p.adaptive, manualOverride: !p.adaptive.manualOverride },
          }))
        }
        onOpenEqualizer={() => {
          setSection('audio-lab');
          setSettings((p) => ({ ...p, overlay: { ...p.overlay, visible: false } }));
        }}
        onChangeBackdropPreview={(backdropPreview) =>
          setSettings((p) => ({ ...p, overlay: { ...p.overlay, backdropPreview } }))
        }
      />

      {/* Desktop / Transition Notification Toast */}
      {transitionToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-16 right-4 z-40 max-w-xs w-[calc(100vw-2rem)] sm:w-80 nox-glass-elevated px-3.5 py-2.5 flex items-center gap-3 shadow-2xl nox-view-enter"
        >
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border"
            style={{
              backgroundColor: 'rgba(var(--nox-accent-rgb), 0.16)',
              borderColor: 'rgba(var(--nox-accent-rgb), 0.4)',
            }}
          >
            {transitionToast.kind === 'track' ? (
              <Music className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
            ) : (
              <Sparkles className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white truncate">{transitionToast.title}</p>
            <p className="text-[11px] text-zinc-400 truncate">{transitionToast.subtitle}</p>
          </div>
          <button
            onClick={() => setTransitionToast(null)}
            aria-label="Dismiss notification"
            className="p-1 rounded-lg text-zinc-400 hover:text-white shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
