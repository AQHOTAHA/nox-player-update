import { useEffect, useRef } from 'react';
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

interface PaletteRgb {
  primary: string; // "r, g, b"
  secondary: string; // "r, g, b"
  bright: string; // "r, g, b"
  deep: string; // "r, g, b"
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
  const lastBassRef = useRef<number>(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const palette = resolvePalette(colorPreset, customColor, accentColor);
    const active = isPlaying && !paused;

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

    let rafId = 0;
    let frameCount = 0;
    let settleRemaining = active ? 0 : 24;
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

    const drawBackground = (bass: number) => {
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
      const frameSkip = quality === 'low' ? 2 : 1;

      if (frameCount % frameSkip === 0 || !active) {
        const analyser = noxEngine.getAnalyser();
        if (analyser && active) {
          analyser.getByteFrequencyData(freqData);
          analyser.getByteTimeDomainData(timeData);
        } else {
          freqData.fill(0);
          timeData.fill(128);
        }

        // Smooth spectral envelope so transitions feel organic and fluid
        const smoothRate = active ? Math.min(0.65, 0.28 * intensity + 0.12) : 0.22;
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

        drawBackground(bass);

        if (mode === 'bars') {
          // 01. Spectrum Bars
          const barCount = quality === 'ultra' ? 68 : quality === 'balanced' ? 48 : 30;
          const gap = w < 420 ? 2 : 3.5;
          const barW = Math.max(2, (w - gap * (barCount - 1)) / barCount);

          for (let i = 0; i < barCount; i++) {
            const bandIdx = Math.min(127, Math.floor((i / barCount) * 118));
            const val = smoothBandsRef.current[bandIdx];
            const barH = Math.max(3, val * (h * 0.86));
            const x = i * (barW + gap);
            const y = h - barH;

            peaksRef.current[i] = Math.max(barH, (peaksRef.current[i] || 0) - (active ? 1.15 : 2.6));

            const grad = ctx.createLinearGradient(x, y, x, h);
            grad.addColorStop(0, `rgba(${palette.secondary}, 0.96)`);
            grad.addColorStop(0.5, `rgba(${palette.primary}, 0.85)`);
            grad.addColorStop(1, `rgba(${palette.deep}, 0.42)`);
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.roundRect(x, y, barW, barH, [3, 3, 1, 1]);
            ctx.fill();

            if (peaksRef.current[i] > 5) {
              ctx.fillStyle = `rgba(${palette.bright}, 0.78)`;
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

          // Inner ambient pulse halo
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
            ctx.lineWidth = quality === 'ultra' ? 2.2 : 2;
            ctx.lineCap = 'round';
            ctx.stroke();
          }
        } else if (mode === 'waveform') {
          // 03. Waveform (Mirrored smooth time-domain envelope)
          ctx.beginPath();
          ctx.moveTo(0, h / 2);
          ctx.lineTo(w, h / 2);
          ctx.strokeStyle = `rgba(${palette.primary}, 0.22)`;
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.save();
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
          ctx.shadowColor = `rgba(${palette.primary}, ${0.55 * intensity})`;
          ctx.shadowBlur = quality === 'low' ? 0 : 10;
          ctx.stroke();

          // Soft mirror harmonic wave
          ctx.beginPath();
          for (let i = 0; i < timeData.length; i += step * 2) {
            const v = ((timeData[i] - 128) / 128) * sensitivity * intensity * -0.55;
            const clamped = Math.max(-1, Math.min(1, v));
            const x = i * slice;
            const y = h / 2 + clamped * (h * 0.36);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.shadowBlur = 0;
          ctx.strokeStyle = `rgba(${palette.primary}, 0.48)`;
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.restore();
        } else if (mode === 'neon_eq') {
          // 04. Neon Equalizer (Segmented LED illuminated blocks)
          const cols = quality === 'ultra' ? 40 : quality === 'balanced' ? 28 : 18;
          const gapX = w < 420 ? 3 : 5;
          const gapY = 3;
          const cellH = Math.max(4, Math.floor(h / 22));
          const rows = Math.max(6, Math.floor((h - 12) / (cellH + gapY)));
          const colW = Math.max(4, (w - gapX * (cols - 1)) / cols);

          ctx.save();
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
                  : `rgba(${palette.primary}, ${0.58 + ratio * 0.36})`;
                ctx.shadowColor = `rgba(${palette.secondary}, ${0.55 * intensity})`;
                ctx.shadowBlur = quality === 'low' ? 0 : 8;
              } else {
                ctx.fillStyle = `rgba(${palette.deep}, 0.32)`;
                ctx.shadowBlur = 0;
              }
              ctx.beginPath();
              ctx.roundRect(x, y, colW, cellH, 2);
              ctx.fill();
            }
          }
          ctx.restore();
        } else if (mode === 'particles') {
          // 05. Particle Universe (Starfield + constellation proximity lines)
          const boost = active ? 1 + (bass * 3.8 + high * 1.4) * intensity : 0.18;
          const pts = particlesRef.current;

          for (const p of pts) {
            if (!prefersReducedMotion && active) {
              p.x += p.vx * boost;
              p.y += p.vy * boost;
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
                const dx = ax - bx;
                const dy = ay - by;
                const dist = Math.hypot(dx, dy);
                if (dist < maxDist) {
                  const alpha = (1 - dist / maxDist) * (0.16 + mid * 0.34 * intensity);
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
            const alpha = Math.min(0.95, p.alpha * 0.72 + bass * 0.38);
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

          // Spawn shockwave on genuine bass transient rise
          if (active && bass - lastBassRef.current > 0.045 / Math.max(0.6, sensitivity)) {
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

          // Advance & draw active shockwaves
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

          // Draw 3 continuous frequency-modulated harmonic rings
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
            }, ${0.42 + bass * 0.45})`;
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

          // Find rising zero-crossing trigger for stable trace lock
          let trigger = 0;
          for (let i = 1; i < timeData.length / 2; i++) {
            if (timeData[i - 1] < 128 && timeData[i] >= 128) {
              trigger = i;
              break;
            }
          }

          const span = Math.min(512, timeData.length - trigger);
          ctx.save();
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
          ctx.shadowColor = `rgba(${palette.secondary}, ${0.85 * intensity})`;
          ctx.shadowBlur = quality === 'low' ? 0 : 12;
          ctx.stroke();
          ctx.restore();
        } else if (mode === 'liquid_wave') {
          // 08. Fluid Waves (Multi-layer acoustic wave interference)
          const layers = 3;
          const phase = active ? performance.now() * 0.0018 * intensity : 0;
          for (let l = 0; l < layers; l++) {
            ctx.beginPath();
            ctx.moveTo(0, h);
            const ampScale = (0.28 + bass * 0.58 * intensity) * (1 - l * 0.22);
            const stepX = quality === 'low' ? 10 : 6;
            for (let x = 0; x <= w; x += stepX) {
              const norm = x / w;
              const fIdx = Math.min(127, Math.floor(norm * 105));
              const spec = smoothBandsRef.current[fIdx];
              const wave =
                Math.sin(norm * 5.2 + phase * (1 + l * 0.35)) * 18 * ampScale +
                Math.cos(norm * 11.0 - phase * 1.4) * 10 * ampScale +
                spec * h * 0.36;
              const y = h * (0.58 + l * 0.09) - wave;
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
          // 10. Cinematic Visualizer (Symmetrical widescreen mirror spectrum + atmospheric core)
          const centerY = h / 2;
          const barCount = quality === 'ultra' ? 64 : quality === 'balanced' ? 44 : 28;
          const halfW = w / 2;
          const step = halfW / barCount;
          const barW = Math.max(1.5, step * 0.56);

          // Center horizon beam
          const horizonGrad = ctx.createLinearGradient(0, centerY, w, centerY);
          horizonGrad.addColorStop(0, 'rgba(0,0,0,0)');
          horizonGrad.addColorStop(0.5, `rgba(${palette.bright}, ${0.42 + bass * 0.45})`);
          horizonGrad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = horizonGrad;
          ctx.fillRect(0, centerY - 0.75, w, 1.5);

          // Radial beat aura
          const coreGlow = ctx.createRadialGradient(
            halfW,
            centerY,
            4,
            halfW,
            centerY,
            Math.min(w, h) * (0.28 + bass * 0.2 * intensity)
          );
          coreGlow.addColorStop(0, `rgba(${palette.secondary}, ${0.26 + bass * 0.34})`);
          coreGlow.addColorStop(0.5, `rgba(${palette.primary}, 0.1)`);
          coreGlow.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = coreGlow;
          ctx.fillRect(0, 0, w, h);

          for (let i = 0; i < barCount; i++) {
            const bandIdx = Math.min(127, Math.floor((i / barCount) * 105));
            const val = smoothBandsRef.current[bandIdx];
            const barH = Math.max(2, val * (h * 0.42) * intensity);

            const grad = ctx.createLinearGradient(0, centerY - barH, 0, centerY + barH);
            grad.addColorStop(0, `rgba(${palette.primary}, 0.2)`);
            grad.addColorStop(0.5, `rgba(${palette.secondary}, 0.92)`);
            grad.addColorStop(1, `rgba(${palette.primary}, 0.2)`);
            ctx.fillStyle = grad;

            const rightX = halfW + i * step;
            const leftX = halfW - (i + 1) * step;
            ctx.beginPath();
            ctx.roundRect(rightX, centerY - barH, barW, barH * 2, 2);
            ctx.roundRect(leftX, centerY - barH, barW, barH * 2, 2);
            ctx.fill();
          }
        }
      }

      if (prefersReducedMotion) return;

      if (active) {
        rafId = requestAnimationFrame(draw);
      } else if (settleRemaining > 0) {
        // Settle smoothly to rest, then halt RAF loop to consume 0 idle CPU/GPU when paused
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
