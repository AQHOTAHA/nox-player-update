import { useEffect, useRef, useState } from 'react';
import { noxEngine } from '../audio/NoxAudioEngine';
import { hexToRgbTuple } from '../data/themes';
import {
  VisualizerBackgroundStyle,
  VisualizerColorPreset,
  VisualizerMode,
  VisualizerQuality,
} from '../types/nox';

interface AudioVisualizerCanvasProps {
  mode: VisualizerMode;
  quality: VisualizerQuality;
  accentColor?: string;
  isPlaying: boolean;
  paused?: boolean;
  pauseWhenHidden?: boolean;
  height?: number;
  className?: string;
  sensitivity?: number;
  intensity?: number;
  colorPreset?: VisualizerColorPreset;
  customColor?: string;
  backgroundStyle?: VisualizerBackgroundStyle;
  fillHeight?: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  hueMix: number;
}

interface ShockRing {
  radius: number;
  maxRadius: number;
  alpha: number;
  thickness: number;
  useSecondary: boolean;
}

interface TunnelRing {
  z: number; // 0.05 (far) to 1.0 (near)
  bands: number[];
  useSecondary: boolean;
}

interface PaletteRgb {
  primary: string; // "r, g, b"
  secondary: string; // "r, g, b"
  bright: string; // "r, g, b"
  deep: string; // "r, g, b"
}

function readThemePalette(fallbackAccent: string): PaletteRgb {
  if (typeof document === 'undefined') {
    const rgb = hexToRgbTuple(fallbackAccent, '158, 11, 20');
    return {
      primary: rgb,
      secondary: '220, 38, 38',
      bright: '252, 165, 165',
      deep: '74, 4, 8',
    };
  }
  const styles = getComputedStyle(document.documentElement);
  const primaryHex = styles.getPropertyValue('--nox-accent-primary').trim() || fallbackAccent;
  const secondaryHex =
    styles.getPropertyValue('--nox-accent-raw-secondary').trim() ||
    styles.getPropertyValue('--nox-accent-secondary').trim() ||
    '#DC2626';
  const tintTuple = styles.getPropertyValue('--nox-tint-rgb').trim() || '74, 4, 8';

  return {
    primary: hexToRgbTuple(primaryHex, '158, 11, 20'),
    secondary: hexToRgbTuple(secondaryHex, '220, 38, 38'),
    bright: '248, 250, 252',
    deep: tintTuple,
  };
}

function resolvePalette(
  preset: VisualizerColorPreset | undefined,
  customColor: string | undefined,
  fallbackAccent: string
): PaletteRgb {
  switch (preset) {
    case 'crimson':
      return {
        primary: '158, 11, 20',
        secondary: '220, 38, 38',
        bright: '252, 165, 165',
        deep: '64, 4, 9',
      };
    case 'blood':
      return {
        primary: '127, 6, 14',
        secondary: '239, 68, 68',
        bright: '254, 202, 202',
        deep: '48, 2, 6',
      };
    case 'ice':
      return {
        primary: '2, 132, 199',
        secondary: '125, 211, 252',
        bright: '224, 242, 254',
        deep: '12, 34, 56',
      };
    case 'purple':
      return {
        primary: '124, 58, 237',
        secondary: '192, 132, 252',
        bright: '237, 233, 254',
        deep: '38, 14, 72',
      };
    case 'emerald':
      return {
        primary: '5, 150, 105',
        secondary: '52, 211, 153',
        bright: '209, 250, 229',
        deep: '6, 46, 32',
      };
    case 'monochrome':
      return {
        primary: '161, 161, 170',
        secondary: '244, 244, 245',
        bright: '255, 255, 255',
        deep: '39, 39, 42',
      };
    case 'theme':
      return readThemePalette(fallbackAccent);
    case 'custom': {
      const rgb = hexToRgbTuple(customColor || fallbackAccent, '158, 11, 20');
      return {
        primary: rgb,
        secondary: rgb,
        bright: '244, 244, 245',
        deep: '24, 24, 27',
      };
    }
    default: {
      const rgb = hexToRgbTuple(fallbackAccent, '158, 11, 20');
      return {
        primary: rgb,
        secondary: '220, 38, 38',
        bright: '252, 165, 165',
        deep: '68, 4, 9',
      };
    }
  }
}

export function AudioVisualizerCanvas({
  mode,
  quality,
  accentColor = '#9E0B14',
  isPlaying,
  paused = false,
  pauseWhenHidden = true,
  height = 240,
  className = '',
  sensitivity = 1.1,
  intensity = 1.0,
  colorPreset = 'crimson',
  customColor = '#9E0B14',
  backgroundStyle = 'pure_black',
  fillHeight = false,
}: AudioVisualizerCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const peaksRef = useRef<number[]>(new Array(96).fill(0));
  const smoothBandsRef = useRef<number[]>(new Array(128).fill(0));
  const ringsRef = useRef<ShockRing[]>([]);
  const tunnelRingsRef = useRef<TunnelRing[]>([]);
  const terrainHistoryRef = useRef<number[][]>([]);
  const lastBassRef = useRef<number>(0);
  const wavePhaseRef = useRef<number>(0);
  const modeTransitionRef = useRef<number>(1);
  const prevModeRef = useRef<VisualizerMode>(mode);
  const [docHidden, setDocHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
      : false
  );

  useEffect(() => {
    if (prevModeRef.current !== mode) {
      prevModeRef.current = mode;
      modeTransitionRef.current = 0.25;
    }
  }, [mode]);

  useEffect(() => {
    if (!pauseWhenHidden || typeof document === 'undefined') {
      setDocHidden(false);
      return;
    }
    const onVis = () => setDocHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [pauseWhenHidden]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mql.matches);
    setReducedMotion(mql.matches);
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const active = isPlaying && !paused && !(pauseWhenHidden && docHidden);

    // Seed spatial particle pool sized to quality
    const targetParticleCount = quality === 'ultra' ? 96 : quality === 'balanced' ? 56 : 28;
    if (particlesRef.current.length !== targetParticleCount) {
      particlesRef.current = Array.from({ length: targetParticleCount }, () => ({
        x: Math.random(),
        y: Math.random(),
        vx: (Math.random() - 0.5) * 0.0018,
        vy: (Math.random() - 0.5) * 0.0018,
        radius: 1.1 + Math.random() * 2.5,
        alpha: 0.25 + Math.random() * 0.6,
        hueMix: Math.random(),
      }));
    }

    // Seed Frequency Tunnel rings if empty
    const targetTunnelRings = quality === 'ultra' ? 14 : quality === 'balanced' ? 10 : 7;
    if (tunnelRingsRef.current.length !== targetTunnelRings) {
      tunnelRingsRef.current = Array.from({ length: targetTunnelRings }, (_, i) => ({
        z: 0.08 + (i / targetTunnelRings) * 0.92,
        bands: new Array(32).fill(0),
        useSecondary: i % 2 === 0,
      }));
    }

    // Seed 3D Audio Landscape history slices if empty or quality changed
    const targetTerrainRows = quality === 'ultra' ? 24 : quality === 'balanced' ? 18 : 12;
    const targetTerrainCols = quality === 'ultra' ? 40 : quality === 'balanced' ? 28 : 18;
    if (
      terrainHistoryRef.current.length !== targetTerrainRows ||
      terrainHistoryRef.current[0]?.length !== targetTerrainCols
    ) {
      terrainHistoryRef.current = Array.from({ length: targetTerrainRows }, () =>
        new Array(targetTerrainCols).fill(0)
      );
    }

    let rafId = 0;
    let frameCount = 0;
    let settleRemaining = active ? 0 : 28;
    let w = 400;
    let h = height;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      w = rect.width;
      h = rect.height;
      const dpr =
        quality === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, quality === 'ultra' ? 2 : 1.5);
      canvas.width = Math.max(160, Math.floor(w * dpr));
      canvas.height = Math.max(60, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const freqData = new Uint8Array(1024);
    const timeData = new Uint8Array(1024);

    const drawBackground = (bass: number, palette: PaletteRgb) => {
      ctx.clearRect(0, 0, w, h);

      if (backgroundStyle === 'pure_black') {
        return;
      }

      if (backgroundStyle === 'obsidian_vignette') {
        const vig = ctx.createRadialGradient(
          w / 2,
          h / 2,
          Math.min(w, h) * 0.1,
          w / 2,
          h / 2,
          Math.max(w, h) * 0.72
        );
        vig.addColorStop(0, `rgba(${palette.deep}, ${0.26 + bass * 0.16 * intensity})`);
        vig.addColorStop(0.6, `rgba(${palette.deep}, 0.08)`);
        vig.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, w, h);
        return;
      }

      // ambient_aura
      const aura = ctx.createRadialGradient(
        w * 0.5,
        h * 0.52,
        12,
        w * 0.5,
        h * 0.52,
        Math.max(w, h) * 0.65
      );
      aura.addColorStop(0, `rgba(${palette.primary}, ${0.22 + bass * 0.28 * intensity})`);
      aura.addColorStop(0.45, `rgba(${palette.deep}, ${0.18 + bass * 0.12})`);
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, w, h);
    };

    const sampleBand = (normIndex: number) => {
      const idx = Math.min(freqData.length - 1, Math.floor(Math.pow(normIndex, 1.7) * 340));
      const raw = (freqData[idx] / 255) * sensitivity;
      return Math.min(1, raw);
    };

    const draw = () => {
      frameCount++;
      // Throttle smoothly under low quality or prefers-reduced-motion (~15-20fps calm cadence)
      const frameSkip = reducedMotion ? 3 : quality === 'low' ? 2 : 1;

      if (frameCount % frameSkip === 0 || !active) {
        const palette = resolvePalette(colorPreset, customColor, accentColor);
        const analyser = noxEngine.getAnalyser();
        if (analyser && active) {
          analyser.getByteFrequencyData(freqData);
          analyser.getByteTimeDomainData(timeData);
        } else {
          freqData.fill(0);
          timeData.fill(128);
        }

        // Smooth spectral envelope so transitions feel organic and fluid
        const smoothRate = active
          ? reducedMotion
            ? 0.18
            : Math.min(0.65, 0.28 * intensity + 0.12)
          : 0.22;
        for (let i = 0; i < 128; i++) {
          const target = active ? sampleBand(i / 127) : 0;
          smoothBandsRef.current[i] += (target - smoothBandsRef.current[i]) * smoothRate;
        }

        // Compute low/mid/high energy directly from real audio signal
        let bass = 0;
        let mid = 0;
        let high = 0;
        for (let i = 0; i < 10; i++) bass += smoothBandsRef.current[i];
        for (let i = 16; i < 56; i++) mid += smoothBandsRef.current[i];
        for (let i = 64; i < 110; i++) high += smoothBandsRef.current[i];
        bass = Math.min(1, bass / 10);
        mid = Math.min(1, mid / 40);
        high = Math.min(1, high / 46);
        const totalEnergy = Math.min(1, bass * 0.5 + mid * 0.35 + high * 0.15);

        drawBackground(bass, palette);

        // Smooth alpha reveal when switching visualizer modes
        if (modeTransitionRef.current < 1) {
          modeTransitionRef.current = Math.min(1, modeTransitionRef.current + (reducedMotion ? 0.25 : 0.12));
        }

        ctx.save();
        ctx.globalAlpha = modeTransitionRef.current;

        if (mode === 'bars') {
          // 01. Spectrum Analyzer Bars (shared hoisted gradient for GPU efficiency)
          const barCount = quality === 'ultra' ? 68 : quality === 'balanced' ? 48 : 30;
          const gap = w < 420 ? 2 : 3.5;
          const barW = Math.max(2, (w - gap * (barCount - 1)) / barCount);

          const sharedGrad = ctx.createLinearGradient(0, h * 0.12, 0, h);
          sharedGrad.addColorStop(0, `rgba(${palette.secondary}, 0.96)`);
          sharedGrad.addColorStop(0.52, `rgba(${palette.primary}, 0.85)`);
          sharedGrad.addColorStop(1, `rgba(${palette.deep}, 0.42)`);

          for (let i = 0; i < barCount; i++) {
            const bandIdx = Math.min(127, Math.floor((i / barCount) * 118));
            const val = smoothBandsRef.current[bandIdx];
            const barH = Math.max(3, val * (h * 0.86));
            const x = i * (barW + gap);
            const y = h - barH;

            peaksRef.current[i] = Math.max(barH, (peaksRef.current[i] || 0) - (active ? 1.15 : 2.6));

            ctx.fillStyle = sharedGrad;
            ctx.beginPath();
            ctx.roundRect(x, y, barW, barH, [3, 3, 1, 1]);
            ctx.fill();

            if (peaksRef.current[i] > 5) {
              ctx.fillStyle = `rgba(${palette.bright}, 0.82)`;
              ctx.fillRect(x, Math.max(2, h - peaksRef.current[i] - 3), barW, 1.5);
            }
          }
        } else if (mode === 'circular') {
          // 02. Circular Spectrum
          const cx = w / 2;
          const cy = h / 2;
          const minDim = Math.min(w, h);
          const baseR = minDim * 0.24 + bass * 10 * intensity;
          const segments = quality === 'ultra' ? 96 : quality === 'balanced' ? 72 : 48;

          ctx.beginPath();
          ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${palette.primary}, 0.42)`;
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(cx, cy, baseR * 0.72 + mid * 6, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${palette.secondary}, 0.22)`;
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.lineWidth = quality === 'ultra' ? 2.2 : 2;
          ctx.lineCap = 'round';
          for (let i = 0; i < segments; i++) {
            const angle = (i / segments) * Math.PI * 2 - Math.PI / 2;
            const bandIdx = Math.floor(((i % (segments / 2)) / (segments / 2)) * 110);
            const amp = smoothBandsRef.current[bandIdx] * (minDim * 0.22) * intensity;
            const r1 = baseR + 3;
            const r2 = baseR + 5 + amp;

            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
            ctx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
            ctx.strokeStyle =
              i % 2 === 0
                ? `rgba(${palette.secondary}, 0.92)`
                : `rgba(${palette.primary}, 0.85)`;
            ctx.stroke();
          }
        } else if (mode === 'waveform') {
          // 03. Audio Waveform (Mirrored smooth time-domain envelope)
          ctx.beginPath();
          ctx.moveTo(0, h / 2);
          ctx.lineTo(w, h / 2);
          ctx.strokeStyle = `rgba(${palette.primary}, 0.22)`;
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.beginPath();
          const step = quality === 'ultra' ? 2 : 4;
          const slice = w / timeData.length;
          for (let i = 0; i < timeData.length; i += step) {
            const v = ((timeData[i] - 128) / 128) * sensitivity * intensity;
            const clamped = Math.max(-1, Math.min(1, v));
            const x = i * slice;
            const y = h / 2 + clamped * (h * 0.42);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = `rgba(${palette.secondary}, 0.95)`;
          ctx.lineWidth = 2;
          if (quality !== 'low' && !reducedMotion) {
            ctx.shadowColor = `rgba(${palette.primary}, ${0.5 * intensity})`;
            ctx.shadowBlur = 8;
          }
          ctx.stroke();

          // Soft mirror harmonic wave
          ctx.shadowBlur = 0;
          ctx.beginPath();
          for (let i = 0; i < timeData.length; i += step * 2) {
            const v = ((timeData[i] - 128) / 128) * sensitivity * intensity * -0.55;
            const clamped = Math.max(-1, Math.min(1, v));
            const x = i * slice;
            const y = h / 2 + clamped * (h * 0.36);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = `rgba(${palette.primary}, 0.48)`;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        } else if (mode === 'neon_eq') {
          // 04. Neon Equalizer (GPU-optimized LED blocks — no per-cell shadowBlur)
          const cols = quality === 'ultra' ? 40 : quality === 'balanced' ? 28 : 18;
          const gapX = w < 420 ? 3 : 5;
          const gapY = 3;
          const cellH = Math.max(4, Math.floor(h / 22));
          const rows = Math.max(6, Math.floor((h - 12) / (cellH + gapY)));
          const colW = Math.max(4, (w - gapX * (cols - 1)) / cols);

          for (let c = 0; c < cols; c++) {
            const bandIdx = Math.min(127, Math.floor((c / cols) * 116));
            const val = smoothBandsRef.current[bandIdx];
            const litRows = Math.round(val * rows);
            peaksRef.current[c] = Math.max(
              litRows,
              (peaksRef.current[c] || 0) - (active ? 0.16 : 0.4)
            );
            const peakRow = Math.min(rows - 1, Math.floor(peaksRef.current[c]));
            const x = c * (colW + gapX);

            if (quality !== 'low' && litRows > 0) {
              const colTopY = h - litRows * (cellH + gapY);
              ctx.fillStyle = `rgba(${palette.secondary}, ${(0.08 + val * 0.12).toFixed(3)})`;
              ctx.fillRect(x - 1, colTopY, colW + 2, h - colTopY);
            }

            for (let r = 0; r < rows; r++) {
              const y = h - (r + 1) * (cellH + gapY);
              const isLit = r < litRows;
              const isPeak = r === peakRow && peakRow > 0;
              const ratio = r / rows;

              if (isLit || isPeak) {
                ctx.fillStyle = isPeak
                  ? `rgba(${palette.bright}, 0.96)`
                  : ratio > 0.72
                  ? `rgba(${palette.secondary}, 0.94)`
                  : `rgba(${palette.primary}, ${(0.58 + ratio * 0.36).toFixed(2)})`;
              } else {
                ctx.fillStyle = `rgba(${palette.deep}, 0.32)`;
              }
              ctx.beginPath();
              ctx.roundRect(x, y, colW, cellH, 2);
              ctx.fill();
            }
          }
        } else if (mode === 'particles') {
          // 05. Particle Field (Velocity and radiance driven strictly by real audio energy)
          const motionScale = reducedMotion ? 0 : active && totalEnergy > 0.01 ? (bass * 3.6 + high * 1.4 + mid * 0.6) * intensity : 0;
          const pts = particlesRef.current;

          for (const p of pts) {
            if (motionScale > 0) {
              p.x += p.vx * motionScale;
              p.y += p.vy * motionScale;
              if (p.x < 0) p.x = 1;
              if (p.x > 1) p.x = 0;
              if (p.y < 0) p.y = 1;
              if (p.y > 1) p.y = 0;
            }
          }

          if (quality !== 'low') {
            const maxDist = Math.min(w, h) * 0.19;
            ctx.lineWidth = 0.8;
            for (let i = 0; i < pts.length; i++) {
              const ax = pts[i].x * w;
              const ay = pts[i].y * h;
              for (let j = i + 1; j < Math.min(pts.length, i + 10); j++) {
                const bx = pts[j].x * w;
                const by = pts[j].y * h;
                const dist = Math.hypot(ax - bx, ay - by);
                if (dist < maxDist) {
                  const alpha = (1 - dist / maxDist) * (0.06 + (mid * 0.38 + bass * 0.14) * intensity);
                  ctx.strokeStyle = `rgba(${palette.secondary}, ${alpha.toFixed(3)})`;
                  ctx.beginPath();
                  ctx.moveTo(ax, ay);
                  ctx.lineTo(bx, by);
                  ctx.stroke();
                }
              }
            }
          }

          for (const p of pts) {
            const px = p.x * w;
            const py = p.y * h;
            const r = p.radius * (1 + bass * 1.65 * intensity);
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            const alpha = Math.min(0.95, 0.18 + p.alpha * 0.35 + totalEnergy * 0.55);
            ctx.fillStyle =
              p.hueMix > 0.45
                ? `rgba(${palette.secondary}, ${alpha.toFixed(3)})`
                : `rgba(${palette.primary}, ${alpha.toFixed(3)})`;
            ctx.fill();
          }
        } else if (mode === 'audio_rings') {
          // 06. Audio Rings (Expanding transient shockwaves + frequency-modulated orbits)
          const cx = w / 2;
          const cy = h / 2;
          const maxR = Math.min(w, h) * 0.46;

          if (!reducedMotion && active && bass - lastBassRef.current > 0.045 / Math.max(0.6, sensitivity)) {
            ringsRef.current.push({
              radius: maxR * 0.16,
              maxRadius: maxR,
              alpha: Math.min(0.95, 0.55 + bass * 0.4),
              thickness: 1.5 + bass * 2.5,
              useSecondary: ringsRef.current.length % 2 === 0,
            });
            if (ringsRef.current.length > 14) ringsRef.current.shift();
          }
          lastBassRef.current = bass;

          for (let i = ringsRef.current.length - 1; i >= 0; i--) {
            const ring = ringsRef.current[i];
            ring.radius += (1.8 + bass * 3.5) * intensity;
            ring.alpha *= 0.968;
            if (ring.radius >= ring.maxRadius || ring.alpha < 0.03) {
              ringsRef.current.splice(i, 1);
              continue;
            }
            ctx.beginPath();
            ctx.arc(cx, cy, ring.radius, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(${
              ring.useSecondary ? palette.secondary : palette.primary
            }, ${ring.alpha.toFixed(3)})`;
            ctx.lineWidth = ring.thickness;
            ctx.stroke();
          }

          const ringRadii = [0.22, 0.33, 0.43];
          ringRadii.forEach((factor, idx) => {
            const base = maxR * factor;
            ctx.beginPath();
            const steps = quality === 'low' ? 48 : 84;
            for (let s = 0; s <= steps; s++) {
              const theta = (s / steps) * Math.PI * 2;
              const fIdx = (s + idx * 17) % 90;
              const mod = smoothBandsRef.current[fIdx] * 18 * intensity;
              const rad = base + mod;
              const x = cx + Math.cos(theta) * rad;
              const y = cy + Math.sin(theta) * rad;
              if (s === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.closePath();
            ctx.strokeStyle = `rgba(${
              idx === 1 ? palette.secondary : palette.primary
            }, ${(0.28 + bass * 0.55).toFixed(2)})`;
            ctx.lineWidth = idx === 1 ? 1.8 : 1.25;
            ctx.stroke();
          });
        } else if (mode === 'oscilloscope') {
          // 07. Oscilloscope (Zero-crossing stabilized CRT trace + graticule)
          const divisionsX = 10;
          const divisionsY = 6;
          ctx.strokeStyle = `rgba(${palette.primary}, 0.16)`;
          ctx.lineWidth = 1;
          for (let gx = 1; gx < divisionsX; gx++) {
            const x = (gx / divisionsX) * w;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
          }
          for (let gy = 1; gy < divisionsY; gy++) {
            const y = (gy / divisionsY) * h;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }

          let trigger = 0;
          for (let i = 1; i < timeData.length / 2; i++) {
            if (timeData[i - 1] < 128 && timeData[i] >= 128) {
              trigger = i;
              break;
            }
          }

          const span = Math.min(512, timeData.length - trigger);
          ctx.beginPath();
          for (let i = 0; i < span; i++) {
            const v = ((timeData[trigger + i] - 128) / 128) * sensitivity * intensity;
            const clamped = Math.max(-1, Math.min(1, v));
            const x = (i / Math.max(1, span - 1)) * w;
            const y = h / 2 + clamped * (h * 0.42);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = `rgba(${palette.bright}, 0.92)`;
          ctx.lineWidth = 2;
          if (quality !== 'low' && !reducedMotion) {
            ctx.shadowColor = `rgba(${palette.secondary}, ${0.75 * intensity})`;
            ctx.shadowBlur = 10;
          }
          ctx.stroke();
          ctx.shadowBlur = 0;
        } else if (mode === 'liquid_wave') {
          // 08. Liquid Wave (Purely audio-reactive multi-layer interference; settles flat when silent)
          const audioDrive = Math.min(1, bass * 1.15 + mid * 0.65);
          if (!reducedMotion && active && audioDrive > 0.01) {
            wavePhaseRef.current += (0.015 + audioDrive * 0.065) * intensity;
          }
          const phase = wavePhaseRef.current;
          const layers = 3;
          for (let l = 0; l < layers; l++) {
            ctx.beginPath();
            ctx.moveTo(0, h);
            const ampScale = audioDrive * intensity * (1 - l * 0.22);
            const stepX = quality === 'low' ? 10 : 6;
            for (let x = 0; x <= w; x += stepX) {
              const norm = x / w;
              const fIdx = Math.min(127, Math.floor(norm * 105));
              const spec = smoothBandsRef.current[fIdx];
              const harmonicWave =
                (Math.sin(norm * 5.2 + phase * (1 + l * 0.35)) * 18 +
                  Math.cos(norm * 11.0 - phase * 1.4) * 10) *
                ampScale;
              const y = h * (0.62 + l * 0.08) - (harmonicWave + spec * h * 0.38 * intensity);
              ctx.lineTo(x, y);
            }
            ctx.lineTo(w, h);
            ctx.closePath();
            ctx.fillStyle =
              l === 0
                ? `rgba(${palette.primary}, 0.32)`
                : l === 1
                ? `rgba(${palette.secondary}, 0.22)`
                : `rgba(${palette.deep}, 0.32)`;
            ctx.fill();
            ctx.strokeStyle =
              l === 1 ? `rgba(${palette.secondary}, 0.65)` : `rgba(${palette.primary}, 0.36)`;
            ctx.lineWidth = 1.25;
            ctx.stroke();
          }
        } else if (mode === 'spectrum') {
          // 09. Minimal Spectrum (Clean architectural FFT curve)
          const points = quality === 'ultra' ? 96 : quality === 'balanced' ? 64 : 36;
          ctx.beginPath();
          ctx.moveTo(0, h);
          let prevX = 0;
          let prevY = h - 4;
          for (let i = 0; i < points; i++) {
            const bandIdx = Math.min(127, Math.floor((i / (points - 1)) * 118));
            const val = smoothBandsRef.current[bandIdx];
            const x = (i / (points - 1)) * w;
            const y = h - Math.max(3, val * (h * 0.84));
            if (i === 0) {
              ctx.lineTo(x, y);
            } else {
              const cx = (prevX + x) / 2;
              ctx.quadraticCurveTo(prevX, prevY, cx, (prevY + y) / 2);
            }
            prevX = x;
            prevY = y;
          }
          ctx.lineTo(w, h);
          ctx.closePath();

          const grad = ctx.createLinearGradient(0, 0, 0, h);
          grad.addColorStop(0, `rgba(${palette.secondary}, 0.42)`);
          grad.addColorStop(0.55, `rgba(${palette.primary}, 0.24)`);
          grad.addColorStop(1, `rgba(${palette.deep}, 0.05)`);
          ctx.fillStyle = grad;
          ctx.fill();

          ctx.strokeStyle = `rgba(${palette.secondary}, 0.9)`;
          ctx.lineWidth = 1.75;
          ctx.stroke();
        } else if (mode === 'cinematic') {
          // 10. Cinematic Visualizer (Symmetrical widescreen mirror spectrum + shared gradient)
          const centerY = h / 2;
          const barCount = quality === 'ultra' ? 64 : quality === 'balanced' ? 44 : 28;
          const halfW = w / 2;
          const step = halfW / barCount;
          const barW = Math.max(1.5, step * 0.56);

          const horizonGrad = ctx.createLinearGradient(0, centerY, w, centerY);
          horizonGrad.addColorStop(0, 'rgba(0,0,0,0)');
          horizonGrad.addColorStop(0.5, `rgba(${palette.bright}, ${(0.35 + bass * 0.5).toFixed(2)})`);
          horizonGrad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = horizonGrad;
          ctx.fillRect(0, centerY - 0.75, w, 1.5);

          const coreGlow = ctx.createRadialGradient(
            halfW,
            centerY,
            4,
            halfW,
            centerY,
            Math.min(w, h) * (0.28 + bass * 0.2 * intensity)
          );
          coreGlow.addColorStop(0, `rgba(${palette.secondary}, ${(0.22 + bass * 0.34).toFixed(2)})`);
          coreGlow.addColorStop(0.5, `rgba(${palette.primary}, 0.1)`);
          coreGlow.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = coreGlow;
          ctx.fillRect(0, 0, w, h);

          const mirrorGrad = ctx.createLinearGradient(0, centerY - h * 0.42, 0, centerY + h * 0.42);
          mirrorGrad.addColorStop(0, `rgba(${palette.primary}, 0.24)`);
          mirrorGrad.addColorStop(0.5, `rgba(${palette.secondary}, 0.94)`);
          mirrorGrad.addColorStop(1, `rgba(${palette.primary}, 0.24)`);
          ctx.fillStyle = mirrorGrad;

          for (let i = 0; i < barCount; i++) {
            const bandIdx = Math.min(127, Math.floor((i / barCount) * 105));
            const val = smoothBandsRef.current[bandIdx];
            const barH = Math.max(2, val * (h * 0.42) * intensity);

            const rightX = halfW + i * step;
            const leftX = halfW - (i + 1) * step;
            ctx.beginPath();
            ctx.roundRect(rightX, centerY - barH, barW, barH * 2, 2);
            ctx.roundRect(leftX, centerY - barH, barW, barH * 2, 2);
            ctx.fill();
          }
        } else if (mode === 'frequency_tunnel') {
          // 11. Frequency Tunnel (Perspective concentric FFT polygon rings driven by real energy)
          const cx = w / 2;
          const cy = h / 2;
          const maxDim = Math.max(w, h) * 0.62;
          const vertices = 32;
          const speed = reducedMotion
            ? 0
            : active && totalEnergy > 0.01
            ? (0.004 + bass * 0.02 + mid * 0.008) * intensity
            : 0;

          const tunnel = tunnelRingsRef.current;
          for (let r = 0; r < tunnel.length; r++) {
            const ring = tunnel[r];
            if (speed > 0) {
              ring.z += speed;
              if (ring.z > 1.05) {
                ring.z = 0.06;
                for (let v = 0; v < vertices; v++) {
                  const bIdx = Math.min(127, Math.floor((v / vertices) * 112));
                  ring.bands[v] = smoothBandsRef.current[bIdx];
                }
              }
            }
          }

          // Sort far-to-near for proper depth occlusion
          const sorted = [...tunnel].sort((a, b) => a.z - b.z);
          for (const ring of sorted) {
            const perspective = Math.pow(ring.z, 1.55);
            const baseRadius = 10 + perspective * maxDim;
            const ringAlpha = Math.min(0.92, perspective * (0.28 + totalEnergy * 0.68));

            ctx.beginPath();
            for (let v = 0; v <= vertices; v++) {
              const idx = v % vertices;
              const angle = (idx / vertices) * Math.PI * 2;
              const liveVal = smoothBandsRef.current[Math.min(127, Math.floor((idx / vertices) * 112))];
              const blended = ring.bands[idx] * 0.55 + liveVal * 0.45;
              const mod = blended * baseRadius * 0.24 * intensity;
              const rad = baseRadius + mod;
              const x = cx + Math.cos(angle) * rad;
              const y = cy + Math.sin(angle) * rad;
              if (v === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.closePath();
            ctx.strokeStyle = `rgba(${
              ring.useSecondary ? palette.secondary : palette.primary
            }, ${ringAlpha.toFixed(3)})`;
            ctx.lineWidth = 0.8 + perspective * 1.8;
            ctx.stroke();
          }

          // Horizon focal core pulse
          const focal = ctx.createRadialGradient(cx, cy, 2, cx, cy, Math.min(w, h) * 0.16);
          focal.addColorStop(0, `rgba(${palette.bright}, ${(0.12 + bass * 0.5).toFixed(2)})`);
          focal.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = focal;
          ctx.fillRect(0, 0, w, h);
        } else if (mode === 'landscape_3d') {
          // 12. 3D Audio Landscape (Perspective wireframe terrain scrolling historical FFT slices)
          const history = terrainHistoryRef.current;
          const rows = history.length;
          const cols = history[0]?.length ?? 18;

          if (active && (!reducedMotion || frameCount % 6 === 0)) {
            const nextRow = new Array(cols);
            for (let c = 0; c < cols; c++) {
              const sym = Math.abs((c / Math.max(1, cols - 1)) * 2 - 1);
              const bandIdx = Math.min(127, Math.floor(sym * 108));
              nextRow[c] = smoothBandsRef.current[bandIdx];
            }
            history.pop();
            history.unshift(nextRow);
          } else if (!active) {
            for (let r = 0; r < rows; r++) {
              for (let c = 0; c < cols; c++) {
                history[r][c] *= 0.85;
              }
            }
          }

          const horizonY = h * 0.24;
          const bottomY = h * 0.94;
          const topSpan = w * 0.44;
          const bottomSpan = w * 0.96;

          for (let r = rows - 1; r >= 0; r--) {
            const depthNorm = r / Math.max(1, rows - 1); // 0 = nearest front, 1 = furthest horizon
            const persp = 1 - depthNorm * 0.72;
            const yBase = bottomY - depthNorm * (bottomY - horizonY);
            const rowSpan = topSpan + (bottomSpan - topSpan) * (1 - depthNorm);
            const startX = (w - rowSpan) / 2;
            const rowData = history[r];

            ctx.beginPath();
            for (let c = 0; c < cols; c++) {
              const colNorm = c / Math.max(1, cols - 1);
              const x = startX + colNorm * rowSpan;
              const elev = rowData[c] * (h * 0.34) * persp * intensity;
              const y = yBase - elev;
              if (c === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }

            // Fill dark silhouette below ridge for clean 3D depth occlusion
            ctx.save();
            ctx.lineTo(startX + rowSpan, h);
            ctx.lineTo(startX, h);
            ctx.closePath();
            ctx.fillStyle = `rgba(0, 0, 0, ${(0.78 - depthNorm * 0.25).toFixed(2)})`;
            ctx.fill();
            ctx.restore();

            const strokeAlpha = Math.max(0.14, 0.92 - depthNorm * 0.7);
            ctx.strokeStyle =
              r < 4
                ? `rgba(${palette.secondary}, ${strokeAlpha.toFixed(2)})`
                : `rgba(${palette.primary}, ${strokeAlpha.toFixed(2)})`;
            ctx.lineWidth = Math.max(0.8, 1.8 - depthNorm * 0.9);
            ctx.stroke();
          }
        }

        ctx.restore();
      }

      if (active) {
        rafId = requestAnimationFrame(draw);
      } else if (settleRemaining > 0) {
        // Settle smoothly to rest, then halt RAF loop to consume 0 idle CPU/GPU when paused/hidden
        settleRemaining--;
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [
    mode,
    quality,
    accentColor,
    isPlaying,
    paused,
    pauseWhenHidden,
    docHidden,
    reducedMotion,
    sensitivity,
    intensity,
    colorPreset,
    customColor,
    backgroundStyle,
    height,
  ]);

  return (
    <canvas
      ref={canvasRef}
      style={fillHeight ? undefined : { height: `${height}px` }}
      className={`w-full block ${fillHeight ? 'h-full' : ''} ${className}`}
      aria-label={`Real-time ${mode} audio visualizer`}
    />
  );
}
