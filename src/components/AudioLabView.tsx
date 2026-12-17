import { useEffect, useRef, useState } from 'react';
import { RotateCcw, ShieldCheck } from 'lucide-react';
import { EQ_FREQUENCIES_10, EQ_FREQUENCIES_20, EQ_PRESETS } from '../data/presets';
import { hexToRgbTuple } from '../data/themes';
import { AudioMetrics, EqBandCount, EqPresetId, EqSettings, ThemeTokens } from '../types/nox';

interface AudioLabViewProps {
  eq: EqSettings;
  metrics: AudioMetrics;
  themeTokens?: ThemeTokens;
  onUpdateEq: (patch: Partial<EqSettings>) => void;
  onSelectPreset: (presetId: EqPresetId) => void;
  onSetBandGain: (index: number, db: number) => void;
  onSwitchBandCount: (count: EqBandCount) => void;
}

function formatFreq(hz: number): string {
  return hz >= 1000 ? `${(hz / 1000).toFixed(hz % 1000 === 0 ? 0 : 1)}k` : `${hz}`;
}

export function AudioLabView({
  eq,
  metrics,
  themeTokens,
  onUpdateEq,
  onSelectPreset,
  onSetBandGain,
  onSwitchBandCount,
}: AudioLabViewProps) {
  const curveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [touchSliders, setTouchSliders] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const freqs = eq.bandCount === 10 ? EQ_FREQUENCIES_10 : EQ_FREQUENCIES_20;
  const gains = eq.bandCount === 10 ? eq.gains10 : eq.gains20;

  // Draw live interpolated EQ frequency response curve matched to active theme
  useEffect(() => {
    const canvas = curveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const accentRgb = hexToRgbTuple(themeTokens?.primaryAccent || '#9E0B14');
    const secRgb = hexToRgbTuple(themeTokens?.secondaryAccent || '#DC2626');
    const tintRgb = hexToRgbTuple(themeTokens?.surfaceTint || '#4A0408');

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(300, Math.floor(rect.width * dpr));
    canvas.height = Math.max(120, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle dB reference gridlines
    ctx.strokeStyle = `rgba(${accentRgb}, 0.2)`;
    ctx.lineWidth = 1;
    [-12, -6, 0, 6, 12].forEach((db) => {
      const y = h / 2 - (db / 14) * (h / 2);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    });

    // Compute smooth curve through bands + bass/treble shelves
    const pts = freqs.map((hz, i) => {
      const logX = (Math.log10(hz) - Math.log10(25)) / (Math.log10(18000) - Math.log10(25));
      const shelfAdd =
        (hz <= 125 ? eq.bassBoostDb * (1 - hz / 180) : 0) +
        (hz >= 8000 ? eq.trebleDb * ((hz - 6000) / 10000) : 0);
      const totalDb = eq.enabled ? Math.max(-13, Math.min(13, gains[i] + shelfAdd)) : 0;
      return {
        x: logX * w,
        y: h / 2 - (totalDb / 14) * (h / 2),
      };
    });

    ctx.beginPath();
    ctx.moveTo(0, pts[0].y);
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) ctx.lineTo(pts[0].x, pts[0].y);
      else {
        const prev = pts[i - 1];
        const curr = pts[i];
        const cx = (prev.x + curr.x) / 2;
        ctx.bezierCurveTo(cx, prev.y, cx, curr.y, curr.x, curr.y);
      }
    }
    ctx.lineTo(w, pts[pts.length - 1].y);

    const strokeGrad = ctx.createLinearGradient(0, 0, w, 0);
    strokeGrad.addColorStop(0, `rgb(${accentRgb})`);
    strokeGrad.addColorStop(0.5, `rgb(${secRgb})`);
    strokeGrad.addColorStop(1, `rgb(${accentRgb})`);
    ctx.strokeStyle = eq.enabled ? strokeGrad : 'rgba(161,161,170,0.35)';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Fill area under curve to 0 dB axis
    ctx.lineTo(w, h / 2);
    ctx.lineTo(0, h / 2);
    ctx.closePath();
    const fillGrad = ctx.createLinearGradient(0, 0, 0, h);
    fillGrad.addColorStop(0, `rgba(${secRgb}, 0.34)`);
    fillGrad.addColorStop(0.5, `rgba(${accentRgb}, 0.16)`);
    fillGrad.addColorStop(1, `rgba(${tintRgb}, 0.24)`);
    ctx.fillStyle = eq.enabled ? fillGrad : `rgba(${accentRgb}, 0.05)`;
    ctx.fill();

    // Band nodes
    pts.forEach((p) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = eq.enabled ? `rgb(${secRgb})` : 'rgba(161,161,170,0.35)';
      ctx.fill();
    });
  }, [eq, freqs, gains, themeTokens]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">Professional Audio Lab</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Real-time Web Audio biquad equalizer, dynamics compression, and brickwall anti-clipping stage
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div
            className="flex items-center p-1 rounded-xl border"
            style={{
              backgroundColor: 'rgba(var(--nox-bg-rgb), 0.85)',
              borderColor: 'rgba(var(--nox-accent-rgb), 0.35)',
            }}
          >
            <button
              onClick={() => onSwitchBandCount(10)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                eq.bandCount === 10
                  ? 'nox-active-surface text-white'
                  : 'border-transparent text-zinc-400 hover:text-white'
              }`}
            >
              10-Band EQ
            </button>
            <button
              onClick={() => onSwitchBandCount(20)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                eq.bandCount === 20
                  ? 'nox-active-surface text-white'
                  : 'border-transparent text-zinc-400 hover:text-white'
              }`}
            >
              20-Band Precision
            </button>
          </div>

          <button
            onClick={() => onUpdateEq({ enabled: !eq.enabled })}
            className={`px-4 py-2 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
              eq.enabled
                ? 'nox-active-surface text-white'
                : 'bg-black/60 border-white/10 text-zinc-400'
            }`}
          >
            DSP {eq.enabled ? 'Active' : 'Bypassed'}
          </button>

          <button
            onClick={() => onSelectPreset('studio_neutral')}
            className="px-3.5 py-2 rounded-xl nox-glass-subtle text-xs text-zinc-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
            <span>Flatten</span>
          </button>
        </div>
      </div>

      {/* Presets Selector Strip */}
      <div className="nox-glass p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-zinc-200">Acoustic Presets</span>
          <span className="text-xs text-zinc-400">
            {EQ_PRESETS[eq.activePreset].summary}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {Object.values(EQ_PRESETS).map((preset) => (
            <button
              key={preset.id}
              onClick={() => onSelectPreset(preset.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                eq.activePreset === preset.id
                  ? 'nox-accent-btn text-white'
                  : 'bg-black/60 border border-white/10 text-zinc-300 hover:text-white hover:bg-white/5'
              }`}
            >
              {preset.name}
            </button>
          ))}
        </div>
      </div>

      {/* Frequency Response Curve + EQ Faders */}
      <div className="nox-glass p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
          <span>Frequency Response Curve (+12 dB / -12 dB)</span>
          <div className="flex flex-wrap items-center gap-3 font-mono">
            <span>RMS: {metrics.rmsDb.toFixed(1)} dBFS</span>
            <span>Peak: {metrics.peakDb.toFixed(1)} dBFS</span>
            <span className="flex items-center gap-1" style={{ color: 'var(--nox-accent-secondary)' }}>
              <ShieldCheck className="w-3.5 h-3.5" />
              {eq.limiterEnabled ? 'Limiter -0.4 dBFS' : 'Limiter Off'}
            </span>
            <button
              onClick={() => setTouchSliders((s) => !s)}
              className="font-sans px-2.5 py-1 rounded-lg border border-white/15 text-[11px] text-zinc-200 hover:bg-white/10 transition-colors"
            >
              {touchSliders ? 'Vertical Faders' : 'Touch Horizontal'}
            </button>
          </div>
        </div>

        <div
          className="rounded-xl bg-black border p-3"
          style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
        >
          <canvas ref={curveCanvasRef} className="w-full h-32 block" />
        </div>

        {touchSliders ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
            {freqs.map((hz, idx) => {
              const val = gains[idx] ?? 0;
              return (
                <div
                  key={hz}
                  className="flex items-center gap-3 px-3.5 py-2.5 min-h-[46px] rounded-xl bg-black/65 border border-white/10"
                >
                  <span className="w-11 text-xs font-mono text-zinc-300 shrink-0">
                    {formatFreq(hz)}
                  </span>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={val}
                    onChange={(e) => onSetBandGain(idx, Number(e.target.value))}
                    aria-label={`${formatFreq(hz)} Hz gain`}
                    className="flex-1 nox-slider"
                  />
                  <span
                    className="w-12 text-right text-xs font-mono shrink-0"
                    style={{ color: 'var(--nox-accent-secondary)' }}
                  >
                    {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div
            className={`grid gap-2 pt-2 ${
              eq.bandCount === 10 ? 'grid-cols-5 sm:grid-cols-10' : 'grid-cols-5 sm:grid-cols-10 xl:grid-cols-20'
            }`}
          >
            {freqs.map((hz, idx) => {
              const val = gains[idx] ?? 0;
              return (
                <div
                  key={hz}
                  className="flex flex-col items-center gap-2 py-2 rounded-xl bg-black/65 border border-white/10 hover:border-white/25 transition-colors"
                >
                  <span className="text-[10px] font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                    {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}
                  </span>
                  <div className="h-32 flex items-center justify-center touch-none">
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={0.5}
                      value={val}
                      onChange={(e) => onSetBandGain(idx, Number(e.target.value))}
                      aria-label={`${formatFreq(hz)} Hz gain`}
                      style={{
                        writingMode: 'vertical-lr',
                        direction: 'rtl',
                        accentColor: 'var(--nox-accent-primary)',
                      }}
                      className="h-28 w-7 cursor-pointer touch-none"
                    />
                  </div>
                  <span className="text-[10px] font-mono text-zinc-400">
                    {formatFreq(hz)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Dynamics, Shelves, Preamp, Crossfade & Normalization */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="nox-glass p-5 space-y-4">
          <h3 className="font-display text-sm font-semibold text-white">Tone & Gain Stage</h3>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300">Preamp Headroom</span>
              <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                {eq.preampDb.toFixed(1)} dB
              </span>
            </div>
            <input
              type="range"
              min={-12}
              max={12}
              step={0.5}
              value={eq.preampDb}
              onChange={(e) => onUpdateEq({ preampDb: Number(e.target.value) })}
              className="w-full nox-slider"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300">Bass Shelf (95 Hz)</span>
              <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                {eq.bassBoostDb.toFixed(1)} dB
              </span>
            </div>
            <input
              type="range"
              min={-6}
              max={9}
              step={0.5}
              value={eq.bassBoostDb}
              onChange={(e) => onUpdateEq({ bassBoostDb: Number(e.target.value) })}
              className="w-full nox-slider"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300">Treble Shelf (10 kHz)</span>
              <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                {eq.trebleDb.toFixed(1)} dB
              </span>
            </div>
            <input
              type="range"
              min={-6}
              max={9}
              step={0.5}
              value={eq.trebleDb}
              onChange={(e) => onUpdateEq({ trebleDb: Number(e.target.value) })}
              className="w-full nox-slider"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300">Stereo Balance</span>
              <span className="font-mono text-zinc-100">
                {eq.stereoBalance === 0
                  ? 'Center'
                  : eq.stereoBalance < 0
                  ? `L ${Math.abs(Math.round(eq.stereoBalance * 100))}%`
                  : `R ${Math.round(eq.stereoBalance * 100)}%`}
              </span>
            </div>
            <input
              type="range"
              min={-1}
              max={1}
              step={0.05}
              value={eq.stereoBalance}
              onChange={(e) => onUpdateEq({ stereoBalance: Number(e.target.value) })}
              className="w-full nox-slider"
            />
          </div>
        </div>

        <div className="nox-glass p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-white">Dynamics & Protection</h3>
            <button
              onClick={() => onUpdateEq({ compressorEnabled: !eq.compressorEnabled })}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                eq.compressorEnabled
                  ? 'nox-active-surface text-white'
                  : 'border-white/15 text-zinc-400'
              }`}
            >
              Compressor {eq.compressorEnabled ? 'On' : 'Off'}
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300">Compressor Threshold</span>
              <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                {eq.compressorThresholdDb} dBFS
              </span>
            </div>
            <input
              type="range"
              min={-36}
              max={0}
              step={1}
              value={eq.compressorThresholdDb}
              onChange={(e) => onUpdateEq({ compressorThresholdDb: Number(e.target.value) })}
              className="w-full nox-slider"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300">Compression Ratio</span>
              <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                {eq.compressorRatio.toFixed(1)}:1
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={12}
              step={0.2}
              value={eq.compressorRatio}
              onChange={(e) => onUpdateEq({ compressorRatio: Number(e.target.value) })}
              className="w-full nox-slider"
            />
          </div>

          <div className="pt-2 border-t border-white/10 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-white">Safety Brickwall Limiter</p>
              <p className="text-[11px] text-zinc-400">Prevents digital clipping above -0.4 dBFS</p>
            </div>
            <button
              onClick={() => onUpdateEq({ limiterEnabled: !eq.limiterEnabled })}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                eq.limiterEnabled
                  ? 'nox-active-surface text-white'
                  : 'border-white/15 text-zinc-400'
              }`}
            >
              {eq.limiterEnabled ? 'Enabled' : 'Disabled'}
            </button>
          </div>
        </div>

        <div className="nox-glass p-5 space-y-4">
          <h3 className="font-display text-sm font-semibold text-white">Playback Continuity</h3>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300">Dual-Deck Crossfade</span>
              <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                {eq.crossfadeSeconds.toFixed(1)} s
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={10}
              step={0.5}
              value={eq.crossfadeSeconds}
              onChange={(e) => onUpdateEq({ crossfadeSeconds: Number(e.target.value) })}
              className="w-full nox-slider"
            />
          </div>

          <div className="flex items-center justify-between py-2 border-t border-white/10">
            <div>
              <p className="text-xs font-medium text-white">Loudness Normalization</p>
              <p className="text-[11px] text-zinc-400">Applies ReplayGain tag trim when present</p>
            </div>
            <button
              onClick={() => onUpdateEq({ loudnessNormalization: !eq.loudnessNormalization })}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                eq.loudnessNormalization
                  ? 'nox-active-surface text-white'
                  : 'border-white/15 text-zinc-400'
              }`}
            >
              {eq.loudnessNormalization ? 'On' : 'Off'}
            </button>
          </div>

          <div className="flex items-center justify-between py-2 border-t border-white/10">
            <div>
              <p className="text-xs font-medium text-white">Gapless Playback</p>
              <p className="text-[11px] text-zinc-400">Eliminates silence between sequential buffers</p>
            </div>
            <button
              onClick={() => onUpdateEq({ gaplessPlayback: !eq.gaplessPlayback })}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                eq.gaplessPlayback
                  ? 'nox-active-surface text-white'
                  : 'border-white/15 text-zinc-400'
              }`}
            >
              {eq.gaplessPlayback ? 'On' : 'Off'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
