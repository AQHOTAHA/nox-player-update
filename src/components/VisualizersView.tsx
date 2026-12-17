import { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  PerformanceSettings,
  Track,
  VisualizerBackgroundStyle,
  VisualizerColorPreset,
  VisualizerMode,
  VisualizerQuality,
  VisualizerSettings,
} from '../types/nox';
import { requestScreenWakeLock } from '../core/androidMedia';
import { AudioVisualizerCanvas } from './AudioVisualizerCanvas';
import { BloodDripEdge } from './BloodDripLayer';

interface VisualizersViewProps {
  visualizer: VisualizerSettings;
  performance: PerformanceSettings;
  currentTrack: Track;
  isPlaying: boolean;
  bloodDripsEnabled?: boolean;
  onUpdateVisualizer: (patch: Partial<VisualizerSettings>) => void;
  onUpdatePerformance: (patch: Partial<PerformanceSettings>) => void;
  onTogglePlay?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
}

export const VISUALIZER_MODES: {
  id: VisualizerMode;
  title: string;
  tag: string;
  desc: string;
}[] = [
  { id: 'bars', title: 'Spectrum Bars', tag: 'FFT', desc: 'Logarithmic studio spectrum bars with peak-hold caps' },
  { id: 'circular', title: 'Circular Spectrum', tag: 'Radial', desc: '360-degree radial harmonic spokes driven by sub-bass' },
  { id: 'waveform', title: 'Waveform', tag: 'Time', desc: 'Smooth mirrored acoustic amplitude envelope ribbon' },
  { id: 'neon_eq', title: 'Neon Equalizer', tag: 'LED', desc: 'Segmented illuminated studio equalizer columns' },
  { id: 'particles', title: 'Particle Universe', tag: 'Spatial', desc: 'Transient-driven starfield with constellation links' },
  { id: 'audio_rings', title: 'Audio Rings', tag: 'Pulse', desc: 'Expanding shockwave rings triggered by beat transients' },
  { id: 'oscilloscope', title: 'Oscilloscope', tag: 'CRT', desc: 'Zero-crossing phase-locked reference oscilloscope' },
  { id: 'liquid_wave', title: 'Fluid Waves', tag: 'Organic', desc: 'Multi-layer harmonic fluid interference waves' },
  { id: 'spectrum', title: 'Minimal Spectrum', tag: 'Clean', desc: 'Minimal smooth logarithmic frequency contour' },
  { id: 'cinematic', title: 'Cinematic Visualizer', tag: 'Wide', desc: 'Symmetrical widescreen mirror analyzer with beat aura' },
  { id: 'frequency_tunnel', title: 'Frequency Tunnel', tag: '3D FFT', desc: 'Depth-projected acoustic spectrum rings rushing forward with bass' },
  { id: 'landscape_3d', title: '3D Audio Landscape', tag: 'Terrain', desc: 'Perspective multi-ridge frequency terrain scrolling across live audio' },
];

const COLOR_PRESETS: { id: VisualizerColorPreset; label: string; swatch: string }[] = [
  { id: 'theme', label: 'Active Theme', swatch: 'var(--nox-accent-secondary)' },
  { id: 'crimson', label: 'Crimson Red', swatch: '#9E0B14' },
  { id: 'blood', label: 'Blood Red', swatch: '#DC2626' },
  { id: 'ice', label: 'Ice Blue', swatch: '#38BDF8' },
  { id: 'purple', label: 'Purple', swatch: '#8B5CF6' },
  { id: 'emerald', label: 'Emerald', swatch: '#10B981' },
  { id: 'monochrome', label: 'Monochrome', swatch: '#E4E4E7' },
  { id: 'custom', label: 'Custom', swatch: '#FFFFFF' },
];

const BACKGROUND_STYLES: { id: VisualizerBackgroundStyle; label: string }[] = [
  { id: 'pure_black', label: 'Pure Black' },
  { id: 'obsidian_vignette', label: 'Obsidian Vignette' },
  { id: 'ambient_aura', label: 'Ambient Aura' },
];

export function VisualizersView({
  visualizer,
  performance,
  currentTrack,
  isPlaying,
  bloodDripsEnabled = true,
  onUpdateVisualizer,
  onUpdatePerformance,
  onTogglePlay,
  onPrev,
  onNext,
}: VisualizersViewProps) {
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mql.matches);
    onChange();
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === stageContainerRef.current);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    let active = true;
    let sentinel: { release: () => Promise<void> } | null = null;
    requestScreenWakeLock().then((s) => {
      if (active) sentinel = s;
      else s?.release().catch(() => {});
    });
    return () => {
      active = false;
      sentinel?.release().catch(() => {});
    };
  }, [isFullscreen]);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (stageContainerRef.current) {
        await stageContainerRef.current.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial in restricted iframes
    }
  };

  const activeMeta = VISUALIZER_MODES.find((m) => m.id === visualizer.mode) || VISUALIZER_MODES[0];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl font-semibold text-white">Visualizer Studio</h1>
            <span
              className="px-2 py-0.5 rounded-md text-[10px] font-mono uppercase tracking-wider border"
              style={{
                color: 'var(--nox-accent-secondary)',
                borderColor: 'rgba(var(--nox-accent-rgb), 0.45)',
                backgroundColor: 'rgba(var(--nox-accent-rgb), 0.14)',
              }}
            >
              {VISUALIZER_MODES.length} Engines · Real FFT
            </span>
          </div>
          <p className="text-sm text-zinc-400 mt-1">
            Live Web Audio frequency and time-domain synthesis driven directly by active playback
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="flex items-center p-1 rounded-xl border"
            style={{
              backgroundColor: 'rgba(var(--nox-bg-rgb), 0.9)',
              borderColor: 'rgba(var(--nox-accent-rgb), 0.35)',
            }}
          >
            {(['low', 'balanced', 'ultra'] as VisualizerQuality[]).map((q) => {
              const active = visualizer.quality === q;
              return (
                <button
                  key={q}
                  onClick={() => {
                    onUpdateVisualizer({ quality: q });
                    onUpdatePerformance({ visualizerQuality: q });
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'nox-active-surface text-white border' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {q === 'low' ? 'Low / Eco' : q}
                </button>
              );
            })}
          </div>

          <button
            onClick={() =>
              onUpdatePerformance({
                ambientArtworkLighting: !performance.ambientArtworkLighting,
              })
            }
            className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
              performance.ambientArtworkLighting
                ? 'nox-active-surface text-white'
                : 'border-white/10 text-zinc-400 hover:text-white'
            }`}
          >
            Rim Aura: {performance.ambientArtworkLighting ? 'On' : 'Off'}
          </button>

          <button
            onClick={() =>
              onUpdatePerformance({
                pauseVisualsWhenHidden: !performance.pauseVisualsWhenHidden,
              })
            }
            className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
              performance.pauseVisualsWhenHidden
                ? 'nox-active-surface text-white'
                : 'border-white/10 text-zinc-400 hover:text-white'
            }`}
            title="Pause canvas rendering when tab or window is hidden"
          >
            Hide-Tab Eco: {performance.pauseVisualsWhenHidden ? 'On' : 'Off'}
          </button>

          <button
            onClick={toggleFullscreen}
            className="px-3.5 py-2 rounded-xl nox-accent-btn text-xs font-medium text-white flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Full-Screen</span>
          </button>
        </div>
      </div>

      {/* Main High-DPI Stage + Fullscreen Host */}
      <div
        ref={stageContainerRef}
        className={`relative nox-glass-elevated overflow-visible ${
          isFullscreen
            ? 'fixed inset-0 z-50 rounded-none p-6 bg-black flex flex-col justify-between'
            : 'p-6'
        }`}
      >
        {performance.ambientArtworkLighting && !isFullscreen && (
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none transition-opacity duration-500"
            style={{
              borderRadius: 'var(--nox-radius)',
              boxShadow: 'inset 0 0 64px -18px rgba(var(--nox-accent-rgb), 0.5)',
            }}
          />
        )}

        {/* Stage Top Telemetry Bar */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <img
              key={currentTrack.id}
              src={currentTrack.artworkUrl}
              alt={currentTrack.title}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-lg object-cover border nox-artwork-fade"
              style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.5)' }}
            />
            <div>
              <p className="text-sm font-medium text-white">{currentTrack.title}</p>
              <p className="text-xs text-zinc-400">
                {currentTrack.artist} · {activeMeta.title}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className="text-xs font-mono flex items-center gap-2"
              style={{ color: isPlaying ? 'var(--nox-accent-secondary)' : '#A1A1AA' }}
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{
                  backgroundColor: isPlaying ? 'var(--nox-accent-secondary)' : '#52525B',
                  boxShadow: isPlaying ? '0 0 8px rgba(var(--nox-secondary-rgb), 0.9)' : 'none',
                }}
              />
              {isPlaying ? 'Live Audio Signal' : 'Paused · Idle Zero-CPU'} · {visualizer.quality.toUpperCase()}
              {reducedMotion ? ' · Reduced Motion' : ''}
            </span>

            {isFullscreen && (
              <button
                onClick={toggleFullscreen}
                className="px-3 py-1.5 rounded-lg nox-glass-subtle text-xs text-white flex items-center gap-1.5"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Exit</span>
              </button>
            )}
          </div>
        </div>

        {/* Canvas Viewport */}
        <div
          className={`relative z-10 rounded-xl bg-black border overflow-hidden ${
            isFullscreen ? 'flex-1 min-h-[360px] p-4' : 'p-4'
          }`}
          style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.36)' }}
        >
          <AudioVisualizerCanvas
            mode={visualizer.mode}
            quality={visualizer.quality}
            accentColor={currentTrack.accentColor}
            isPlaying={isPlaying}
            pauseWhenHidden={performance.pauseVisualsWhenHidden}
            sensitivity={visualizer.sensitivity}
            intensity={visualizer.intensity}
            colorPreset={visualizer.colorPreset}
            customColor={visualizer.customColor}
            backgroundStyle={visualizer.backgroundStyle}
            height={isFullscreen ? 540 : 340}
            fillHeight={isFullscreen}
          />
        </div>

        {/* Fullscreen Floating Transport & Mode Switcher */}
        {isFullscreen && (
          <div className="relative z-10 mt-4 flex flex-wrap items-center justify-between gap-4 nox-glass px-4 py-3">
            <div className="flex items-center gap-2">
              {onPrev && (
                <button
                  onClick={onPrev}
                  className="p-2 rounded-lg text-zinc-300 hover:text-white hover:bg-white/5"
                  aria-label="Previous track"
                >
                  <SkipBack className="w-4 h-4" />
                </button>
              )}
              {onTogglePlay && (
                <button
                  onClick={onTogglePlay}
                  className="w-9 h-9 rounded-xl nox-accent-btn text-white flex items-center justify-center"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                </button>
              )}
              {onNext && (
                <button
                  onClick={onNext}
                  className="p-2 rounded-lg text-zinc-300 hover:text-white hover:bg-white/5"
                  aria-label="Next track"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto max-w-full">
              {VISUALIZER_MODES.map((m) => (
                <button
                  key={m.id}
                  onClick={() => onUpdateVisualizer({ mode: m.id })}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    visualizer.mode === m.id
                      ? 'nox-active-surface text-white border'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {m.title}
                </button>
              ))}
            </div>
          </div>
        )}

        {!isFullscreen && (
          <BloodDripEdge
            variant="card"
            disabled={!bloodDripsEnabled || performance.lowResourceMode}
          />
        )}
      </div>

      {/* Engine Tuning Controls */}
      <div className="nox-glass p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Sensitivity & Intensity */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center gap-2">
            <SlidersHorizontal
              className="w-4 h-4"
              style={{ color: 'var(--nox-accent-secondary)' }}
            />
            <h2 className="font-display text-sm font-semibold text-white">
              Signal Dynamics & Motion
            </h2>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-zinc-300">Audio Sensitivity</span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {Math.round(visualizer.sensitivity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.4}
                max={2.4}
                step={0.05}
                value={visualizer.sensitivity}
                onChange={(e) => onUpdateVisualizer({ sensitivity: Number(e.target.value) })}
                className="w-full nox-slider"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-zinc-300">Animation Intensity</span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {Math.round(visualizer.intensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.3}
                max={1.8}
                step={0.05}
                value={visualizer.intensity}
                onChange={(e) => onUpdateVisualizer({ intensity: Number(e.target.value) })}
                className="w-full nox-slider"
              />
            </div>
          </div>
        </div>

        {/* Color Presets & Background Style */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles
                className="w-4 h-4"
                style={{ color: 'var(--nox-accent-secondary)' }}
              />
              <h2 className="font-display text-sm font-semibold text-white">
                Visualizer Palette & Stage Backdrop
              </h2>
            </div>
            {visualizer.colorPreset === 'custom' && (
              <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <span>Custom Hex</span>
                <input
                  type="color"
                  value={visualizer.customColor}
                  onChange={(e) => onUpdateVisualizer({ customColor: e.target.value })}
                  className="w-7 h-7 rounded cursor-pointer bg-transparent border border-white/20"
                />
              </label>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {COLOR_PRESETS.map((preset) => {
              const selected = visualizer.colorPreset === preset.id;
              const dotStyle =
                preset.id === 'theme'
                  ? {
                      background:
                        'linear-gradient(135deg, var(--nox-accent-primary), var(--nox-accent-secondary))',
                    }
                  : {
                      backgroundColor:
                        preset.id === 'custom' ? visualizer.customColor : preset.swatch,
                    };
              return (
                <button
                  key={preset.id}
                  onClick={() => onUpdateVisualizer({ colorPreset: preset.id })}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-2 transition-all ${
                    selected
                      ? 'nox-active-surface text-white'
                      : 'border-white/10 bg-black/60 text-zinc-300 hover:text-white'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/20"
                    style={dotStyle}
                  />
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 mr-1">
              Backdrop:
            </span>
            {BACKGROUND_STYLES.map((bg) => {
              const active = visualizer.backgroundStyle === bg.id;
              return (
                <button
                  key={bg.id}
                  onClick={() => onUpdateVisualizer({ backgroundStyle: bg.id })}
                  className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                    active
                      ? 'nox-active-surface text-white'
                      : 'border-white/10 text-zinc-400 hover:text-white'
                  }`}
                >
                  {bg.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 12 Visualization Styles Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-1">
        {VISUALIZER_MODES.map((item) => {
          const active = item.id === visualizer.mode;
          return (
            <button
              key={item.id}
              onClick={() => onUpdateVisualizer({ mode: item.id })}
              className={`text-left p-4 transition-all hover:-translate-y-0.5 ${
                active ? 'nox-glass-elevated nox-active-surface' : 'nox-glass'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border"
                  style={{
                    color: active ? 'var(--nox-accent-secondary)' : '#A1A1AA',
                    borderColor: active
                      ? 'rgba(var(--nox-secondary-rgb), 0.45)'
                      : 'rgba(255,255,255,0.1)',
                    backgroundColor: active
                      ? 'rgba(var(--nox-accent-rgb), 0.18)'
                      : 'rgba(255,255,255,0.03)',
                  }}
                >
                  {item.tag}
                </span>
                <span
                  className="text-[10px] font-mono"
                  style={{ color: active ? 'var(--nox-accent-secondary)' : '#71717A' }}
                >
                  {active ? 'Active' : 'Select'}
                </span>
              </div>
              <h3 className="font-display text-sm font-semibold text-white mt-2.5">{item.title}</h3>
              <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">{item.desc}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
