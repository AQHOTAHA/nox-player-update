import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  GripHorizontal,
  ListMusic,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { GAMING_PROFILES, SIMULATED_APP_CONTEXTS } from '../data/presets';
import {
  AppSettings,
  AudioMetrics,
  CustomAdaptiveProfile,
  GamingProfileId,
  SpatialMode,
  Track,
} from '../types/nox';
import { AudioVisualizerCanvas } from './AudioVisualizerCanvas';
import { BloodDripEdge } from './BloodDripLayer';

interface FloatingGlassOverlayProps {
  settings: AppSettings;
  currentTrack: Track;
  queue: Track[];
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  metrics: AudioMetrics;
  onToggleVisible: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onSelectTrack: (trackId: string) => void;
  onChangeProfile: (profileId: GamingProfileId) => void;
  onChangeCustomProfile?: (profile: CustomAdaptiveProfile) => void;
  onChangeSpatialMode: (mode: SpatialMode) => void;
  onToggleExpanded: () => void;
  onUpdatePosition: (pos: { x: number; y: number }) => void;
  onUpdateTransparency: (val: number) => void;
  onToggleAlwaysOnTop: () => void;
  onToggleManualOverride: () => void;
  onOpenEqualizer: () => void;
  onChangeBackdropPreview: (
    backdrop: AppSettings['overlay']['backdropPreview']
  ) => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function FloatingGlassOverlay({
  settings,
  currentTrack,
  queue,
  isPlaying,
  currentTime,
  duration,
  metrics,
  onToggleVisible,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onSelectTrack,
  onChangeProfile,
  onChangeCustomProfile,
  onChangeSpatialMode,
  onToggleExpanded,
  onUpdatePosition,
  onUpdateTransparency,
  onToggleAlwaysOnTop,
  onToggleManualOverride,
  onOpenEqualizer,
  onChangeBackdropPreview,
}: FloatingGlassOverlayProps) {
  const [queueOpen, setQueueOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [pointerInside, setPointerInside] = useState(false);
  const dragOffset = useRef({ x: 0, y: 0 });
  const idleTimer = useRef<number | null>(null);
  const [autoHiddenIdle, setAutoHiddenIdle] = useState(false);

  const { overlay, adaptive, spatial, visualizer } = settings;

  useEffect(() => {
    if (!overlay.visible || overlay.autoHideSeconds <= 0) {
      setAutoHiddenIdle(false);
      return;
    }
    const resetIdle = () => {
      setAutoHiddenIdle(false);
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
      idleTimer.current = window.setTimeout(() => {
        setAutoHiddenIdle(true);
      }, overlay.autoHideSeconds * 1000);
    };
    resetIdle();
    window.addEventListener('pointermove', resetIdle);
    window.addEventListener('pointerdown', resetIdle);
    window.addEventListener('keydown', resetIdle);
    return () => {
      window.removeEventListener('pointermove', resetIdle);
      window.removeEventListener('pointerdown', resetIdle);
      window.removeEventListener('keydown', resetIdle);
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
    };
  }, [overlay.visible, overlay.autoHideSeconds]);

  useEffect(() => {
    if (!dragging) return;
    const handleMove = (e: PointerEvent) => {
      const panelWidth = Math.min(
        window.innerWidth - 24,
        overlay.expanded ? 540 : 380
      );
      const nextX = Math.max(
        12,
        Math.min(window.innerWidth - panelWidth - 12, e.clientX - dragOffset.current.x)
      );
      const nextY = Math.max(
        12,
        Math.min(window.innerHeight - 140, e.clientY - dragOffset.current.y)
      );
      onUpdatePosition({ x: nextX, y: nextY });
    };
    const handleUp = () => setDragging(false);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [dragging, overlay.expanded, onUpdatePosition]);

  if (!overlay.visible) return null;

  const activeApp =
    SIMULATED_APP_CONTEXTS.find((a) => a.id === adaptive.activeAppId) ||
    SIMULATED_APP_CONTEXTS[0];

  const isExclusiveFullscreenWarning =
    overlay.backdropPreview === 'exclusive_game' ||
    activeApp.category === 'game_exclusive';

  const startDrag = (e: React.PointerEvent) => {
    const clampedLeft = Math.max(12, Math.min(window.innerWidth - 320, overlay.position.x));
    const clampedTop = Math.max(12, Math.min(window.innerHeight - 160, overlay.position.y));
    setDragging(true);
    dragOffset.current = {
      x: e.clientX - clampedLeft,
      y: e.clientY - clampedTop,
    };
  };

  const backdropMap: Record<AppSettings['overlay']['backdropPreview'], { label: string; bg: string; note: string }> = {
    nox_workspace: {
      label: 'NOX Workspace',
      bg: '',
      note: 'Overlay floating over main NOX desktop window',
    },
    vscode: {
      label: 'VS Code',
      bg: 'bg-black/92',
      note: 'Desktop IDE window remains interactive behind overlay',
    },
    after_effects: {
      label: 'After Effects',
      bg: 'bg-black/94',
      note: 'Timeline monitoring mode engaged with minimal acoustic coloring',
    },
    borderless_game: {
      label: 'Borderless Game',
      bg: 'bg-black/95',
      note: 'Supported Borderless Fullscreen — zero game injection or anti-cheat hooks',
    },
    exclusive_game: {
      label: 'Exclusive Fullscreen',
      bg: 'bg-black/96',
      note: 'Exclusive Fullscreen blocks DWM desktop overlays — Borderless Fullscreen recommended',
    },
  };

  const customProfiles = adaptive.customProfiles || [];
  const activeCustomProfile = adaptive.activeCustomProfileId
    ? customProfiles.find((c) => c.id === adaptive.activeCustomProfileId) || null
    : null;
  const activeProfileLabel =
    activeCustomProfile?.name || GAMING_PROFILES[adaptive.activeProfileId].name;

  const activeBackdrop = backdropMap[overlay.backdropPreview];
  const bloodDripsActive =
    settings.theme.customTokens.bloodDripsEnabled &&
    !settings.performance.lowResourceMode &&
    settings.theme.customTokens.animationIntensity >= 0.08;

  return (
    <div
      className={`fixed inset-0 ${overlay.alwaysOnTop ? 'z-50' : 'z-30'} pointer-events-none`}
      aria-live="polite"
    >
      {overlay.backdropPreview !== 'nox_workspace' && (
        <div
          className={`absolute inset-0 pointer-events-auto transition-opacity duration-200 ${activeBackdrop.bg} backdrop-blur-sm`}
          onClick={() => onChangeBackdropPreview('nox_workspace')}
        >
          <div className="max-w-3xl mx-auto pt-10 px-8 text-xs text-zinc-400 flex items-center justify-between">
            <span>
              Simulated Surface: <strong className="text-white font-medium">{activeBackdrop.label}</strong> · {activeBackdrop.note}
            </span>
            <button
              onClick={() => onChangeBackdropPreview('nox_workspace')}
              className="px-3 py-1.5 rounded-md border text-zinc-100 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
              style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.45)' }}
            >
              Return to NOX Workspace
            </button>
          </div>
        </div>
      )}

      {/* Floating Theme-Adaptive Liquid Glass Control Panel */}
      <div
        onPointerEnter={() => setPointerInside(true)}
        onPointerLeave={() => setPointerInside(false)}
        style={{
          left: `${Math.max(12, Math.min(typeof window !== 'undefined' ? window.innerWidth - 310 : 800, overlay.position.x))}px`,
          top: `${Math.max(12, Math.min(typeof window !== 'undefined' ? window.innerHeight - 160 : 600, overlay.position.y))}px`,
          opacity: autoHiddenIdle && !pointerInside && !dragging ? 0.14 : Math.max(0.55, overlay.transparency + 0.14),
          backgroundColor: `rgba(var(--nox-bg-rgb), ${Math.min(0.96, overlay.transparency * 0.92)})`,
        }}
        className={`pointer-events-auto fixed nox-glass-elevated transition-[opacity,width] duration-200 ${
          overlay.expanded ? 'w-[540px] max-w-[calc(100vw-24px)]' : 'w-[380px] max-w-[calc(100vw-24px)]'
        }`}
      >
        {/* Drag Handle & Window Bar (Touch & Pointer friendly) */}
        <div
          onPointerDown={startDrag}
          onDoubleClick={onToggleExpanded}
          className="flex items-center justify-between px-4 py-2.5 border-b cursor-grab active:cursor-grabbing select-none touch-none"
          style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
        >
          <div className="flex items-center gap-2.5 text-xs text-zinc-400">
            <GripHorizontal
              className="w-4 h-4"
              style={{ color: 'var(--nox-accent-secondary)' }}
            />
            <span className="font-display font-semibold tracking-wide text-zinc-100">NOX Overlay</span>
            <span className="text-zinc-600">·</span>
            <span
              className="font-mono text-[11px]"
              style={{ color: 'var(--nox-accent-secondary)' }}
            >
              {settings.shortcutOverlay}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={onToggleExpanded}
              title={overlay.expanded ? 'Compact Mode' : 'Expanded Mode'}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              {overlay.expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={onToggleVisible}
              title="Hide Overlay (Ctrl + Alt + Space)"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {isExclusiveFullscreenWarning && (
          <div
            className="mx-4 mt-3 px-3 py-2 rounded-xl border flex items-start gap-2.5 text-xs text-zinc-100"
            style={{
              backgroundColor: 'rgba(var(--nox-tint-rgb), 0.55)',
              borderColor: 'rgba(var(--nox-secondary-rgb), 0.45)',
            }}
          >
            <AlertTriangle
              className="w-4 h-4 shrink-0 mt-0.5"
              style={{ color: 'var(--nox-accent-secondary)' }}
            />
            <div>
              <p className="font-medium text-white">Exclusive Fullscreen Detected</p>
              <p className="text-zinc-300 mt-0.5 leading-relaxed">
                Windows DWM overlays cannot draw over exclusive fullscreen without risky DLL injection. Switch the game to Borderless Fullscreen for reliable NOX overlay visibility.
              </p>
            </div>
          </div>
        )}

        <div className="p-4 space-y-4">
          <div className="flex items-center gap-3.5">
            <div
              className="relative w-16 h-16 rounded-xl overflow-hidden shrink-0 border"
              style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.45)' }}
            >
              <img
                key={currentTrack.id}
                src={currentTrack.artworkUrl}
                alt={`${currentTrack.title} cover art`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover nox-artwork-fade"
              />
              {settings.performance.ambientArtworkLighting && (
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    boxShadow: 'inset 0 0 18px rgba(var(--nox-accent-rgb), 0.5)',
                  }}
                />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <h4 className="font-display font-semibold text-base text-white truncate">
                {currentTrack.title}
              </h4>
              <p className="text-xs text-zinc-400 truncate mt-0.5">
                {currentTrack.artist} · {currentTrack.album}
              </p>
              <p
                className="text-[11px] font-mono mt-1"
                style={{ color: 'var(--nox-accent-secondary)' }}
              >
                {currentTrack.format} · {activeProfileLabel}
              </p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={onPrev}
                aria-label="Previous track"
                className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-10 h-10 rounded-xl nox-accent-btn text-white flex items-center justify-center"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
              </button>
              <button
                onClick={onNext}
                aria-label="Next track"
                className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <input
              type="range"
              min={0}
              max={Math.max(1, duration)}
              step={0.1}
              value={Math.min(currentTime, duration || 1)}
              onChange={(e) => onSeek(Number(e.target.value))}
              className="w-full nox-slider"
              aria-label="Playback position"
            />
            <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={onToggleMute}
              aria-label={settings.muted ? 'Unmute' : 'Mute'}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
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
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              className="flex-1 nox-slider"
              aria-label="Master Volume"
            />
            <span className="w-10 text-right text-xs font-mono text-zinc-200">
              {Math.round((settings.muted ? 0 : settings.volume) * 100)}%
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
            <select
              value={activeCustomProfile ? `custom:${activeCustomProfile.id}` : adaptive.activeProfileId}
              onChange={(e) => {
                const val = e.target.value;
                if (val.startsWith('custom:') && onChangeCustomProfile) {
                  const id = val.slice(7);
                  const found = customProfiles.find((c) => c.id === id);
                  if (found) onChangeCustomProfile(found);
                } else {
                  onChangeProfile(val as GamingProfileId);
                }
              }}
              aria-label="Audio profile"
              className="px-2.5 py-2 rounded-lg bg-black/75 border text-xs text-zinc-100 focus:outline-none"
              style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.38)' }}
            >
              {Object.values(GAMING_PROFILES).map((p) => (
                <option key={p.id} value={p.id} className="bg-black text-zinc-100">
                  {p.name}
                </option>
              ))}
              {customProfiles.map((c) => (
                <option key={c.id} value={`custom:${c.id}`} className="bg-black text-zinc-100">
                  ★ {c.name}
                </option>
              ))}
            </select>

            <select
              value={spatial.mode}
              onChange={(e) => onChangeSpatialMode(e.target.value as SpatialMode)}
              aria-label="Spatial audio mode"
              className="px-2.5 py-2 rounded-lg bg-black/75 border text-xs text-zinc-100 focus:outline-none"
              style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.38)' }}
            >
              <option value="stereo_pure" className="bg-black">Stereo Pure</option>
              <option value="spatial_3d" className="bg-black">Spatial 3D</option>
              <option value="motion_8d" className="bg-black">8D Motion</option>
            </select>

            <button
              onClick={onOpenEqualizer}
              className="px-2.5 py-2 rounded-lg nox-glass-subtle text-xs text-zinc-100 flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Sliders className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
              <span>Equalizer</span>
            </button>

            <button
              onClick={() => setQueueOpen((q) => !q)}
              className={`px-2.5 py-2 rounded-lg border text-xs flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                queueOpen ? 'nox-active-surface text-white' : 'nox-glass-subtle text-zinc-100'
              }`}
            >
              <ListMusic className="w-3.5 h-3.5" />
              <span>Queue</span>
              {queueOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          </div>

          <div
            className="flex items-center justify-between px-3 py-2 rounded-xl bg-black/60 border text-xs gap-2"
            style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.3)' }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: 'var(--nox-accent-secondary)' }}
              />
              <span className="text-zinc-200 truncate">
                Adaptive: {adaptive.enabled ? (adaptive.manualOverride ? 'Manual Override' : `${activeApp.displayName} (${Math.round(metrics.adaptiveGain * 100)}%)`) : 'Disabled'}
              </span>
            </div>
            <span className="hidden sm:inline font-mono text-[10px] text-zinc-400 shrink-0">
              {metrics.rmsDb.toFixed(0)} dBFS{metrics.compressorReductionDb < -0.2 ? ` · GR ${metrics.compressorReductionDb.toFixed(1)}` : ''}
            </span>
            <button
              onClick={onToggleManualOverride}
              className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 border ${
                adaptive.manualOverride
                  ? 'nox-active-surface text-white'
                  : 'border-transparent text-zinc-400 hover:text-white hover:bg-white/10'
              }`}
            >
              {adaptive.manualOverride ? 'Override Active' : 'Manual Override'}
            </button>
          </div>

          {overlay.expanded && (
            <div
              className="space-y-3 pt-1 border-t"
              style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.3)' }}
            >
              <div
                className="rounded-xl bg-black border p-2.5 overflow-hidden"
                style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.32)' }}
              >
                <AudioVisualizerCanvas
                  mode={visualizer.mode}
                  quality={visualizer.quality}
                  accentColor={settings.theme.customTokens.primaryAccent}
                  sensitivity={visualizer.sensitivity}
                  intensity={visualizer.intensity}
                  colorPreset={visualizer.colorPreset}
                  customColor={visualizer.customColor}
                  backgroundStyle={visualizer.backgroundStyle}
                  isPlaying={isPlaying}
                  paused={settings.performance.pauseVisualsWhenHidden && !overlay.visible}
                  pauseWhenHidden={settings.performance.pauseVisualsWhenHidden}
                  height={76}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                <div className="flex items-center gap-2">
                  <span>Overlay Opacity</span>
                  <input
                    type="range"
                    min={0.45}
                    max={0.96}
                    step={0.02}
                    value={overlay.transparency}
                    onChange={(e) => onUpdateTransparency(Number(e.target.value))}
                    className="w-20 nox-slider"
                    aria-label="Overlay transparency"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={onToggleAlwaysOnTop}
                    className={`px-2 py-1 rounded border text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                      overlay.alwaysOnTop
                        ? 'nox-active-surface text-white'
                        : 'border-white/15 text-zinc-400'
                    }`}
                  >
                    Always on Top: {overlay.alwaysOnTop ? 'On' : 'Off'}
                  </button>

                  <select
                    value={overlay.backdropPreview}
                    onChange={(e) =>
                      onChangeBackdropPreview(
                        e.target.value as AppSettings['overlay']['backdropPreview']
                      )
                    }
                    aria-label="Preview overlay over application"
                    className="px-2 py-1 rounded bg-black/75 border text-[11px] text-zinc-100"
                    style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
                  >
                    <option value="nox_workspace" className="bg-black">Preview: Workspace</option>
                    <option value="vscode" className="bg-black">Preview: VS Code</option>
                    <option value="after_effects" className="bg-black">Preview: After Effects</option>
                    <option value="borderless_game" className="bg-black">Preview: Borderless Game</option>
                    <option value="exclusive_game" className="bg-black">Preview: Exclusive Fullscreen</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {queueOpen && (
            <div
              className="max-h-40 overflow-y-auto border-t pt-2 space-y-1"
              style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.3)' }}
            >
              {queue.map((t) => {
                const active = t.id === currentTrack.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => onSelectTrack(t.id)}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors ${
                      active ? 'nox-active-surface text-white' : 'hover:bg-white/5 text-zinc-300'
                    }`}
                  >
                    <span className="truncate pr-3">
                      {t.title} · <span className="text-zinc-400">{t.artist}</span>
                    </span>
                    <span className="font-mono text-[11px] text-zinc-400 shrink-0">
                      {formatTime(t.duration)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <BloodDripEdge variant="overlay" disabled={!bloodDripsActive} />
      </div>
    </div>
  );
}
