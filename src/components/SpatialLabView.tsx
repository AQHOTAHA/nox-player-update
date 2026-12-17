import { useEffect, useRef } from 'react';
import { Headphones, Info } from 'lucide-react';
import { noxEngine } from '../audio/NoxAudioEngine';
import { hexToRgbTuple } from '../data/themes';
import {
  MotionDirection,
  MotionPattern,
  SpatialMode,
  SpatialSettings,
  ThemeTokens,
} from '../types/nox';

interface SpatialLabViewProps {
  spatial: SpatialSettings;
  isPlaying: boolean;
  themeTokens?: ThemeTokens;
  onUpdateSpatial: (patch: Partial<SpatialSettings>) => void;
}

export function SpatialLabView({
  spatial,
  isPlaying,
  themeTokens,
  onUpdateSpatial,
}: SpatialLabViewProps) {
  const radarCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = radarCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const accentRgb = hexToRgbTuple(themeTokens?.primaryAccent || '#9E0B14');
    const secRgb = hexToRgbTuple(themeTokens?.secondaryAccent || '#DC2626');
    const tintRgb = hexToRgbTuple(themeTokens?.surfaceTint || '#4A0408');

    let rafId = 0;

    const drawRadar = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(220, Math.floor(rect.width * dpr));
      canvas.height = Math.max(220, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const w = rect.width;
      const h = rect.height;
      const cx = w / 2;
      const cy = h / 2;
      const maxR = Math.min(w, h) * 0.42;

      ctx.clearRect(0, 0, w, h);

      // Concentric distance rings
      [0.33, 0.66, 1.0].forEach((scale, idx) => {
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * scale, 0, Math.PI * 2);
        ctx.strokeStyle = idx === 2 ? `rgba(${secRgb}, 0.4)` : `rgba(${accentRgb}, 0.24)`;
        ctx.lineWidth = 1;
        ctx.stroke();
      });

      // Crosshairs
      ctx.strokeStyle = `rgba(${accentRgb}, 0.22)`;
      ctx.beginPath();
      ctx.moveTo(cx - maxR, cy);
      ctx.lineTo(cx + maxR, cy);
      ctx.moveTo(cx, cy - maxR);
      ctx.lineTo(cx, cy + maxR);
      ctx.stroke();

      // Listener head marker
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#EDE5E5';
      ctx.fill();

      // Nose orientation indicator
      ctx.beginPath();
      ctx.moveTo(cx, cy - 13);
      ctx.lineTo(cx - 5, cy - 6);
      ctx.lineTo(cx + 5, cy - 6);
      ctx.closePath();
      ctx.fillStyle = `rgb(${secRgb})`;
      ctx.fill();

      // Compute active sound source coordinates
      const distNorm = Math.min(1, spatial.virtualDistance / 4.0);
      const r = Math.max(20, distNorm * maxR);

      if (spatial.mode === 'stereo_pure') {
        [-0.48, 0.48].forEach((offset) => {
          ctx.beginPath();
          ctx.arc(cx + offset * maxR, cy - 16, 7, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${secRgb}, 0.85)`;
          ctx.fill();
        });
      } else {
        let azDeg = spatial.virtualAzimuthDeg;
        if (spatial.mode === 'motion_8d') {
          const rawAngle = noxEngine.getMotionAngleDeg();
          const rad = (rawAngle * Math.PI) / 180;
          if (spatial.motionPattern === 'pendulum') {
            azDeg = Math.sin(rad) * 115;
          } else if (spatial.motionPattern === 'figure8') {
            azDeg = Math.sin(rad) * 140;
          } else {
            azDeg = rawAngle;
          }
        }

        const azRad = ((azDeg - 90) * Math.PI) / 180;
        const sx = cx + Math.cos(azRad) * r;
        const sy = cy + Math.sin(azRad) * r;

        // Orbit trail ring
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${accentRgb}, 0.55)`;
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Sound source beacon
        const glow = ctx.createRadialGradient(sx, sy, 2, sx, sy, 24);
        glow.addColorStop(0, `rgba(${secRgb}, 0.9)`);
        glow.addColorStop(0.5, `rgba(${accentRgb}, 0.48)`);
        glow.addColorStop(1, `rgba(${tintRgb}, 0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(sx, sy, 24, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
      }

      if (spatial.mode === 'motion_8d' && isPlaying) {
        rafId = requestAnimationFrame(drawRadar);
      }
    };

    drawRadar();
    return () => cancelAnimationFrame(rafId);
  }, [spatial, isPlaying, themeTokens]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">Spatial Audio Lab</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Real-time Web Audio HRTF binaural positioning, stereo widening, and configurable 8D orbital motion
          </p>
        </div>

        <button
          onClick={() => onUpdateSpatial({ headphoneOptimized: !spatial.headphoneOptimized })}
          className={`px-4 py-2 rounded-xl text-xs font-medium border flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            spatial.headphoneOptimized
              ? 'nox-active-surface text-white'
              : 'bg-black/60 border-white/15 text-zinc-400'
          }`}
        >
          <Headphones className="w-4 h-4" />
          <span>Headphone HRTF: {spatial.headphoneOptimized ? 'Optimized' : 'Standard'}</span>
        </button>
      </div>

      {/* Mode Selection */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(
          [
            {
              id: 'stereo_pure',
              title: 'Stereo Pure',
              desc: 'Bit-clean unprocessed stereo playback with spatial nodes bypassed.',
            },
            {
              id: 'spatial_3d',
              title: 'Spatial 3D',
              desc: 'HRTF binaural rendering with customizable virtual azimuth, depth, and width.',
            },
            {
              id: 'motion_8d',
              title: '8D Motion',
              desc: 'Smooth orbital binaural trajectory around the listener head with safety limiting.',
            },
          ] as { id: SpatialMode; title: string; desc: string }[]
        ).map((m) => {
          const active = spatial.mode === m.id;
          return (
            <button
              key={m.id}
              onClick={() => onUpdateSpatial({ mode: m.id })}
              className={`text-left p-5 transition-all hover:-translate-y-0.5 ${
                active ? 'nox-glass-elevated nox-active-surface' : 'nox-glass'
              }`}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-white">{m.title}</h3>
                <span
                  className="text-xs font-mono"
                  style={{ color: active ? 'var(--nox-accent-secondary)' : '#71717A' }}
                >
                  {active ? 'Active' : 'Select'}
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-2 leading-relaxed">{m.desc}</p>
            </button>
          );
        })}
      </div>

      {/* Acoustic Radar & Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-6">
        <div className="nox-glass p-5 flex flex-col items-center justify-between space-y-4">
          <div className="w-full flex items-center justify-between text-xs text-zinc-300">
            <span>Binaural Soundstage Radar</span>
            <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
              {spatial.virtualDistance.toFixed(1)} m
            </span>
          </div>
          <div
            className="w-full rounded-xl bg-black border p-2"
            style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.32)' }}
          >
            <canvas ref={radarCanvasRef} className="w-full h-64 block" />
          </div>
          <p className="text-[11px] text-zinc-400 text-center leading-relaxed">
            Top-down acoustic field centered on the listener. Binaural cues simulate 3D space over stereo headphones.
          </p>
        </div>

        <div className="nox-glass p-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-zinc-300">
                  Virtual Azimuth {spatial.mode === 'motion_8d' ? '(8D Auto)' : ''}
                </span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {spatial.mode === 'motion_8d' ? 'Orbiting' : `${spatial.virtualAzimuthDeg}°`}
                </span>
              </div>
              <input
                type="range"
                min={-180}
                max={180}
                step={5}
                value={spatial.virtualAzimuthDeg}
                disabled={spatial.mode === 'stereo_pure' || spatial.mode === 'motion_8d'}
                onChange={(e) => onUpdateSpatial({ virtualAzimuthDeg: Number(e.target.value) })}
                className="w-full nox-slider disabled:opacity-45"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-zinc-300">Virtual Elevation</span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {spatial.virtualElevationDeg}°
                </span>
              </div>
              <input
                type="range"
                min={-45}
                max={45}
                step={1}
                value={spatial.virtualElevationDeg}
                disabled={spatial.mode === 'stereo_pure'}
                onChange={(e) => onUpdateSpatial({ virtualElevationDeg: Number(e.target.value) })}
                className="w-full nox-slider"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-zinc-300">Virtual Distance</span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {spatial.virtualDistance.toFixed(1)} m
                </span>
              </div>
              <input
                type="range"
                min={0.6}
                max={4.0}
                step={0.1}
                value={spatial.virtualDistance}
                disabled={spatial.mode === 'stereo_pure'}
                onChange={(e) => onUpdateSpatial({ virtualDistance: Number(e.target.value) })}
                className="w-full nox-slider"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-zinc-300">Stereo Widening</span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {Math.round(spatial.stereoWidth * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.5}
                step={0.05}
                value={spatial.stereoWidth}
                disabled={spatial.mode === 'stereo_pure'}
                onChange={(e) => onUpdateSpatial({ stereoWidth: Number(e.target.value) })}
                className="w-full nox-slider"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-zinc-300">Spatial Depth / Wet Mix</span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {Math.round(spatial.spatialDepth * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.0}
                step={0.05}
                value={spatial.spatialDepth}
                disabled={spatial.mode === 'stereo_pure'}
                onChange={(e) => onUpdateSpatial({ spatialDepth: Number(e.target.value) })}
                className="w-full nox-slider"
              />
            </div>
          </div>

          {/* 8D Motion Specific Controls */}
          <div className="pt-5 border-t border-white/10 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display text-sm font-semibold text-white">8D Motion Trajectory</h3>
              <div className="flex items-center gap-2">
                {(['orbit', 'pendulum', 'figure8'] as MotionPattern[]).map((pat) => (
                  <button
                    key={pat}
                    onClick={() => onUpdateSpatial({ motionPattern: pat, mode: 'motion_8d' })}
                    className={`px-3 py-1 rounded-lg text-xs capitalize border transition-colors ${
                      spatial.motionPattern === pat
                        ? 'nox-active-surface text-white'
                        : 'bg-black/60 border-white/10 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {pat === 'figure8' ? 'Figure-8' : pat}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-zinc-300">Rotation Speed</span>
                  <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                    {spatial.motionSpeedRpm} RPM
                  </span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={24}
                  step={1}
                  value={spatial.motionSpeedRpm}
                  onChange={(e) => onUpdateSpatial({ motionSpeedRpm: Number(e.target.value) })}
                  className="w-full nox-slider"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-zinc-300">Spatial Intensity</span>
                  <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                    {Math.round(spatial.spatialIntensity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1.0}
                  step={0.05}
                  value={spatial.spatialIntensity}
                  onChange={(e) => onUpdateSpatial({ spatialIntensity: Number(e.target.value) })}
                  className="w-full nox-slider"
                />
              </div>

              <div className="space-y-1.5">
                <span className="text-xs text-zinc-300 block">Movement Direction</span>
                <div className="grid grid-cols-2 gap-2">
                  {(['cw', 'ccw'] as MotionDirection[]).map((dir) => (
                    <button
                      key={dir}
                      onClick={() => onUpdateSpatial({ motionDirection: dir })}
                      className={`py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        spatial.motionDirection === dir
                          ? 'nox-active-surface text-white'
                          : 'border-white/15 text-zinc-400'
                      }`}
                    >
                      {dir === 'cw' ? 'Clockwise' : 'Counter-CW'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Honest Technical Disclosure */}
          <div className="rounded-xl bg-black/55 border border-white/10 p-3.5 flex items-start gap-3 text-xs text-zinc-400">
            <Info className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--nox-accent-secondary)' }} />
            <p className="leading-relaxed">
              <strong className="text-white font-medium">Acoustic Accuracy Note:</strong> Spatial 3D and 8D Motion use Head-Related Transfer Function (HRTF) binaural synthesis optimized for stereo headphones. This is psychoacoustic stereo binauralization rather than discrete 7.1/8-channel hardware surround speaker output.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
