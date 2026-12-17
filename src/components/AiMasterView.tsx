import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  CheckCircle2,
  Download,
  ExternalLink,
  Globe,
  HardDrive,
  History,
  Info,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { noxEngine } from '../audio/NoxAudioEngine';
import {
  analyzeTrackFromSource,
  MasterRenderResult,
  renderMasteredTrackResult,
} from '../audio/wavExport';
import { saveAudioToUserChosenDiskFile, supportsFileSystemPicker } from '../core/desktopBridge';
import { sampleMasteringResponseCurve } from '../core/dspMath';
import { generateLocalMasteringBlueprint } from '../core/localMastering';
import { hexToRgbTuple } from '../data/themes';
import {
  AiMasterBlueprint,
  AiMasterHistoryEntry,
  AppSettings,
  AudioMetrics,
  MasterExportFormat,
  SignalAnalysisMetrics,
  Track,
} from '../types/nox';
import { BloodDripEdge } from './BloodDripLayer';

interface AiMasterViewProps {
  track: Track;
  settings: AppSettings;
  metrics: AudioMetrics;
  isPlaying: boolean;
  history: AiMasterHistoryEntry[];
  onApplyBlueprint: (blueprint: AiMasterBlueprint) => void;
  onUpdateAiMaster: (patch: Partial<AppSettings['aiMaster']>) => void;
  onReplaceTrackWithMaster: (track: Track, result: MasterRenderResult, blueprint: AiMasterBlueprint | null, replacedDiskFile: boolean) => Promise<void>;
  onRestoreOriginalTrack: (trackId: string) => Promise<void>;
  onClearHistory: () => Promise<void>;
}

const GOAL_SUGGESTIONS = [
  'Balanced 32-bit float studio clarity, gentle upper air & tight sub-bass',
  'Warm analog harmonic sheen to tame harsh compressed transients',
  'Wide cinematic soundstage with controlled peak limiting',
  'Vocal-forward clarity & neutral reference dynamic range',
];

export function AiMasterView({
  track,
  settings,
  metrics,
  isPlaying,
  history,
  onApplyBlueprint,
  onUpdateAiMaster,
  onReplaceTrackWithMaster,
  onRestoreOriginalTrack,
  onClearHistory,
}: AiMasterViewProps) {
  const [focusGoal, setFocusGoal] = useState(GOAL_SUGGESTIONS[0]);
  const [analyzing, setAnalyzing] = useState(false);
  const [sourceAnalysis, setSourceAnalysis] = useState<SignalAnalysisMetrics | null>(null);
  const [analyzingSource, setAnalyzingSource] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderStage, setRenderStage] = useState('');
  const [autoReplaceLibrary, setAutoReplaceLibrary] = useState(true);
  const [alsoDownloadWav, setAlsoDownloadWav] = useState(false);
  const [replaceDiskPending, setReplaceDiskPending] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const masterCurveCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const { aiMaster } = settings;
  const blueprint = aiMaster.lastBlueprint;
  const dacRateKhz = (noxEngine.getContextSampleRate() / 1000).toFixed(1);
  const sourceRateKhz = ((track.sampleRate || 48000) / 1000).toFixed(1);
  const fsPickerSupported = supportsFileSystemPicker();
  const bloodDripsActive =
    settings.theme.customTokens.bloodDripsEnabled &&
    !settings.performance.lowResourceMode &&
    settings.theme.customTokens.animationIntensity >= 0.08;

  const isMasterActive = aiMaster.enabled && !aiMaster.abBypass;

  // Draw live 32-bit mastering frequency transfer curve (EQ + 13.5 kHz Air Shelf)
  useEffect(() => {
    const canvas = masterCurveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const accentRgb = hexToRgbTuple(settings.theme.customTokens.primaryAccent || '#9E0B14');
    const secRgb = hexToRgbTuple(settings.theme.customTokens.secondaryAccent || '#DC2626');
    const tintRgb = hexToRgbTuple(settings.theme.customTokens.surfaceTint || '#4A0408');

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(260, Math.floor(rect.width * dpr));
    canvas.height = Math.max(96, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = `rgba(${accentRgb}, 0.2)`;
    ctx.lineWidth = 1;
    [-6, 0, 6].forEach((db) => {
      const y = h / 2 - (db / 14) * (h / 2);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    });

    const pts = sampleMasteringResponseCurve(
      140,
      25,
      20000,
      noxEngine.getContextSampleRate(),
      settings.eq,
      aiMaster.highFreqAirDb,
      isMasterActive,
      false
    );

    const mapDbToY = (db: number) => h / 2 - (Math.max(-13, Math.min(13, db)) / 14) * (h / 2);
    ctx.beginPath();
    pts.forEach((pt, idx) => {
      const x = pt.normX * w;
      const y = mapDbToY(pt.db);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });

    const strokeGrad = ctx.createLinearGradient(0, 0, w, 0);
    strokeGrad.addColorStop(0, `rgb(${accentRgb})`);
    strokeGrad.addColorStop(0.65, `rgb(${secRgb})`);
    strokeGrad.addColorStop(1, '#FFFFFF');
    ctx.strokeStyle = isMasterActive || settings.eq.enabled ? strokeGrad : 'rgba(161,161,170,0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.lineTo(w, h / 2);
    ctx.lineTo(0, h / 2);
    ctx.closePath();
    const fillGrad = ctx.createLinearGradient(0, 0, 0, h);
    fillGrad.addColorStop(0, `rgba(${secRgb}, 0.3)`);
    fillGrad.addColorStop(1, `rgba(${tintRgb}, 0.08)`);
    ctx.fillStyle = isMasterActive || settings.eq.enabled ? fillGrad : 'rgba(161,161,170,0.06)';
    ctx.fill();
  }, [settings.eq, aiMaster.highFreqAirDb, isMasterActive, settings.theme.customTokens]);

  // Analyze current track's true PCM peak/RMS/crest telemetry when track switches
  useEffect(() => {
    let active = true;
    setAnalyzingSource(true);
    setSourceAnalysis(null);
    setStatusMsg(null);
    analyzeTrackFromSource(track)
      .then((res) => {
        if (active) setSourceAnalysis(res);
      })
      .catch(() => {
        if (active) setSourceAnalysis(null);
      })
      .finally(() => {
        if (active) setAnalyzingSource(false);
      });
    return () => {
      active = false;
    };
  }, [track.id, track.hasMasteredOverride, track.format]);

  const handleAnalyzeAndEnhance = async () => {
    setAnalyzing(true);
    setErrorMsg(null);
    setStatusMsg(null);

    if (settings.privacy.localProcessingOnly || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      const localBlueprint = generateLocalMasteringBlueprint(
        track,
        sourceAnalysis,
        isPlaying ? metrics : null,
        focusGoal
      );
      onApplyBlueprint(localBlueprint);
      setStatusMsg(
        settings.privacy.localProcessingOnly
          ? 'Privacy Local Processing Only is enforced: generated 32-bit float blueprint strictly on-device with zero external network requests.'
          : 'Offline mode detected: generated 32-bit float blueprint locally from PCM signal telemetry.'
      );
      setAnalyzing(false);
      return;
    }

    try {
      const response = await fetch('/api/ai/master-track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          track: {
            id: track.id,
            title: track.title,
            artist: track.artist,
            album: track.album,
            format: track.format,
            sampleRate: track.sampleRate,
            duration: track.duration,
          },
          metrics: isPlaying ? metrics : null,
          sourceAnalysis,
          focusGoal,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || `Server returned HTTP ${response.status}`);
      }
      if (!data?.blueprint) {
        throw new Error('Invalid mastering blueprint returned by server.');
      }

      onApplyBlueprint(data.blueprint as AiMasterBlueprint);
      setStatusMsg('AI acoustic blueprint applied live in 32-bit float DSP. Click Render & Replace to commit to your library.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to contact Gemini AI mastering service.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const executeRenderMaster = async (withDiskOverwrite: boolean) => {
    setRendering(true);
    setRenderProgress(2);
    setRenderStage('Preparing audio graph...');
    setErrorMsg(null);
    setStatusMsg(null);
    setReplaceDiskPending(false);

    try {
      const result = await renderMasteredTrackResult(
        track,
        settings,
        aiMaster.exportFormat,
        (pct, label) => {
          setRenderProgress(pct);
          setRenderStage(label);
        }
      );

      let replacedDiskFile = false;
      if (withDiskOverwrite) {
        const backupBlob = result.originalRawBuffer
          ? new Blob([result.originalRawBuffer], { type: 'audio/wav' })
          : null;
        const backupName = `${track.title.replace(/[^a-z0-9-_ ]/gi, '') || 'track'}.backup.wav`;
        const outcome = await saveAudioToUserChosenDiskFile(
          result.wavBlob,
          result.fileName,
          backupBlob,
          backupName
        );
        if (outcome === 'saved') {
          replacedDiskFile = true;
        } else if (outcome === 'unsupported') {
          // Clean fallback to standard WAV download
          const url = URL.createObjectURL(result.wavBlob);
          const a = document.createElement('a');
          a.href = url;
          a.download = result.fileName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 2500);
        }
      } else if (alsoDownloadWav || !autoReplaceLibrary) {
        const url = URL.createObjectURL(result.wavBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = result.fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 2500);
      }

      if (autoReplaceLibrary) {
        await onReplaceTrackWithMaster(track, result, blueprint, replacedDiskFile);
        setStatusMsg(
          replacedDiskFile
            ? `Replaced "${track.title}" inside your NOX library (original backed up) and saved disk WAV + backup.`
            : `Replaced "${track.title}" inside your NOX IndexedDB library with recoverable original backup.`
        );
      } else {
        setStatusMsg(
          replacedDiskFile
            ? `Saved mastered WAV (${(result.sampleRate / 1000).toFixed(0)} kHz / ${result.bitsPerSample}-bit) to disk with backup.`
            : `Exported "${result.fileName}" (${(result.sampleRate / 1000).toFixed(0)} kHz / ${result.bitsPerSample}-bit).`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to render high-res master WAV.');
    } finally {
      setRendering(false);
    }
  };

  const handleRestoreOriginal = async () => {
    setRestoring(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await onRestoreOriginalTrack(track.id);
      setStatusMsg(`Restored original unmastered audio and metadata for "${track.title}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to restore original track backup.');
    } finally {
      setRestoring(false);
    }
  };

  const activePostAnalysis = track.masteredInfo?.postAnalysis || null;
  const activePreAnalysis = track.masteredInfo?.preAnalysis || sourceAnalysis;

  return (
    <div className="space-y-6">
      {/* Header & Real-time A/B Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">
            AI 32-Bit Mastering &amp; Track Studio
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Internet-grounded Gemini acoustic calibration, 32-bit float DSP, automatic library track replacement with original backup recovery, and hi-res WAV rendering
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {track.hasBackup && (
            <button
              onClick={handleRestoreOriginal}
              disabled={restoring || rendering}
              className="px-3.5 py-2 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-100 flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {restoring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />}
              <span>Restore Original</span>
            </button>
          )}

          <button
            onClick={() => onUpdateAiMaster({ abBypass: !aiMaster.abBypass })}
            disabled={!aiMaster.enabled}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium border flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
              aiMaster.enabled && aiMaster.abBypass
                ? 'nox-active-surface text-white'
                : 'nox-glass-subtle text-zinc-100 disabled:opacity-45'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
            <span>{aiMaster.abBypass ? 'A/B: Original Bypassed' : 'A/B: AI Master Live'}</span>
          </button>

          <button
            onClick={() => onUpdateAiMaster({ enabled: !aiMaster.enabled, abBypass: false })}
            className={`px-4 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              isMasterActive
                ? 'nox-accent-btn text-white'
                : 'bg-black/60 border border-white/15 text-zinc-400'
            }`}
          >
            32-Bit DSP {isMasterActive ? 'Active' : 'Off'}
          </button>
        </div>
      </div>

      {/* Active Track & Internet Grounded Mastering Trigger */}
      <div className="nox-glass-elevated p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <img
              key={track.id}
              src={track.artworkUrl}
              alt={track.title}
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-xl object-cover border shrink-0 nox-artwork-fade"
              style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.5)' }}
            />
            <div className="min-w-0">
              <p
                className="text-xs font-mono"
                style={{ color: 'var(--nox-accent-secondary)' }}
              >
                ACTIVE TARGET · {track.format} {track.hasMasteredOverride ? '· AI MASTERED IN LIBRARY' : ''}
              </p>
              <h2 className="font-display text-lg font-semibold text-white truncate">
                {track.title}
              </h2>
              <p className="text-xs text-zinc-400 truncate">
                {track.artist} · {track.album}
              </p>
            </div>
          </div>

          <button
            onClick={handleAnalyzeAndEnhance}
            disabled={analyzing}
            className="px-5 py-3 rounded-xl nox-accent-btn text-xs font-semibold text-white flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {analyzing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Searching Web &amp; Calibrating...</span>
              </>
            ) : settings.privacy.localProcessingOnly ? (
              <>
                <ShieldCheck className="w-4 h-4" />
                <Wand2 className="w-4 h-4" />
                <span>Local DSP Calibrate (Offline)</span>
              </>
            ) : (
              <>
                <Globe className="w-4 h-4" />
                <Wand2 className="w-4 h-4" />
                <span>Analyze &amp; Calibrate via AI</span>
              </>
            )}
          </button>
        </div>

        {/* Mastering Goal Input & Quick Chips */}
        <div className="space-y-2.5 pt-2 border-t border-white/10">
          <label className="text-xs text-zinc-400 block">
            Mastering Direction (researched alongside track acoustic profile via Google Search)
          </label>
          <input
            type="text"
            value={focusGoal}
            onChange={(e) => setFocusGoal(e.target.value)}
            placeholder="Describe desired mastering signature..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-black/80 border text-xs text-white placeholder:text-zinc-500 focus:outline-none"
            style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.38)' }}
          />
          <div className="flex flex-wrap gap-1.5">
            {GOAL_SUGGESTIONS.map((goal) => (
              <button
                key={goal}
                onClick={() => setFocusGoal(goal)}
                className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors ${
                  focusGoal === goal
                    ? 'nox-active-surface text-white'
                    : 'bg-black/60 border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                {goal}
              </button>
            ))}
          </div>
        </div>

        {errorMsg && (
          <div
            className="rounded-xl p-3.5 border flex items-start gap-2.5 text-xs text-zinc-100"
            style={{
              backgroundColor: 'rgba(var(--nox-tint-rgb), 0.5)',
              borderColor: 'rgba(var(--nox-secondary-rgb), 0.55)',
            }}
          >
            <AlertCircle
              className="w-4 h-4 shrink-0 mt-0.5"
              style={{ color: 'var(--nox-accent-secondary)' }}
            />
            <p className="leading-relaxed">{errorMsg}</p>
          </div>
        )}

        {statusMsg && (
          <div
            className="rounded-xl p-3.5 border flex items-start gap-2.5 text-xs text-zinc-100"
            style={{
              backgroundColor: 'rgba(var(--nox-accent-rgb), 0.14)',
              borderColor: 'rgba(var(--nox-secondary-rgb), 0.45)',
            }}
          >
            <CheckCircle2
              className="w-4 h-4 shrink-0 mt-0.5"
              style={{ color: 'var(--nox-accent-secondary)' }}
            />
            <p className="leading-relaxed">{statusMsg}</p>
          </div>
        )}
      </div>

      {/* Live & Offline PCM Signal Analysis Telemetry Strip */}
      <div className="nox-glass p-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="space-y-1">
          <p className="text-[11px] text-zinc-400">Source Sample Rate</p>
          <p className="text-base font-mono text-white">{sourceRateKhz} kHz</p>
        </div>
        <div className="space-y-1">
          <p className="text-[11px] text-zinc-400">Live DSP / DAC</p>
          <p className="text-base font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
            32f / {dacRateKhz} kHz
          </p>
        </div>
        <div className="space-y-1">
          <p className="text-[11px] text-zinc-400">
            {activePostAnalysis ? 'Original Peak' : 'Source Peak'}
          </p>
          <p className="text-base font-mono text-white">
            {analyzingSource
              ? 'Scanning...'
              : activePreAnalysis
                ? `${activePreAnalysis.peakDb.toFixed(1)} dBFS`
                : '--'}
          </p>
        </div>
        <div className="space-y-1">
          <p className="text-[11px] text-zinc-400">
            {activePostAnalysis ? 'Original RMS' : 'Source RMS'}
          </p>
          <p className="text-base font-mono text-zinc-100">
            {activePreAnalysis ? `${activePreAnalysis.rmsDb.toFixed(1)} dBFS` : '--'}
          </p>
        </div>
        <div className="space-y-1">
          <p className="text-[11px] text-zinc-400">
            {activePostAnalysis ? 'Mastered Peak / RMS' : 'Clipped Samples'}
          </p>
          <p className="text-base font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
            {activePostAnalysis
              ? `${activePostAnalysis.peakDb.toFixed(1)} / ${activePostAnalysis.rmsDb.toFixed(1)}`
              : activePreAnalysis
                ? String(activePreAnalysis.clippedSamples)
                : '--'}
          </p>
        </div>
        <div className="space-y-1">
          <p className="text-[11px] text-zinc-400">Crest / Dynamic Range</p>
          <p className="text-base font-mono text-white">
            {activePostAnalysis
              ? `${activePostAnalysis.crestDb.toFixed(1)} dB`
              : activePreAnalysis
                ? `${activePreAnalysis.crestDb.toFixed(1)} dB`
                : `${metrics.dynamicRangeDb.toFixed(1)} dB`}
          </p>
        </div>

        {(activePreAnalysis?.lowPct !== undefined || activePostAnalysis?.lowPct !== undefined) && (
          <div className="col-span-2 sm:col-span-3 lg:col-span-6 pt-3 border-t border-white/10 grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
            {activePreAnalysis?.lowPct !== undefined && (
              <div className="space-y-1">
                <div className="flex justify-between text-zinc-400">
                  <span>{activePostAnalysis ? 'Original Spectral Balance' : 'Source Spectral Balance'}</span>
                  <span className="font-mono text-zinc-200">
                    Low {activePreAnalysis.lowPct}% · Mid {activePreAnalysis.midPct}% · Air {activePreAnalysis.highPct}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-black/70 overflow-hidden flex border border-white/10">
                  <div style={{ width: `${activePreAnalysis.lowPct}%`, backgroundColor: 'var(--nox-accent-primary)' }} />
                  <div style={{ width: `${activePreAnalysis.midPct}%`, backgroundColor: 'rgba(255,255,255,0.45)' }} />
                  <div style={{ width: `${activePreAnalysis.highPct}%`, backgroundColor: 'var(--nox-accent-secondary)' }} />
                </div>
              </div>
            )}
            {activePostAnalysis?.lowPct !== undefined && (
              <div className="space-y-1">
                <div className="flex justify-between text-zinc-400">
                  <span>Mastered Spectral Balance</span>
                  <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                    Low {activePostAnalysis.lowPct}% · Mid {activePostAnalysis.midPct}% · Air {activePostAnalysis.highPct}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-black/70 overflow-hidden flex border border-white/10">
                  <div style={{ width: `${activePostAnalysis.lowPct}%`, backgroundColor: 'var(--nox-accent-primary)' }} />
                  <div style={{ width: `${activePostAnalysis.midPct}%`, backgroundColor: 'rgba(255,255,255,0.55)' }} />
                  <div style={{ width: `${activePostAnalysis.highPct}%`, backgroundColor: 'var(--nox-accent-secondary)' }} />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Two-Column Studio Controls + Automatic Track Replacement / Exporter */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_1fr] gap-6">
        <div className="nox-glass p-5 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-white">
              Harmonic Shaping &amp; Internet Calibration
            </h3>
            {blueprint && (
              <span
                className="text-[11px] font-mono"
                style={{ color: 'var(--nox-accent-secondary)' }}
              >
                {blueprint.targetGenre} · {blueprint.targetLufs.toFixed(1)} LUFS
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-zinc-300">High-Freq Air (13.5 kHz)</span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  +{aiMaster.highFreqAirDb.toFixed(1)} dB
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={6}
                step={0.1}
                value={aiMaster.highFreqAirDb}
                onChange={(e) =>
                  onUpdateAiMaster({ highFreqAirDb: Number(e.target.value), enabled: true })
                }
                className="w-full nox-slider"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-zinc-300">4x Harmonic Exciter</span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {Math.round(aiMaster.harmonicExciterDrive * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={0.9}
                step={0.05}
                value={aiMaster.harmonicExciterDrive}
                onChange={(e) =>
                  onUpdateAiMaster({ harmonicExciterDrive: Number(e.target.value), enabled: true })
                }
                className="w-full nox-slider"
              />
            </div>
          </div>

          <div
            className="rounded-xl bg-black border p-2.5 space-y-1.5"
            style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.3)' }}
          >
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>32-Bit Mastering Transfer Curve (EQ + 13.5 kHz Air)</span>
              <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                {aiMaster.abBypass ? 'Bypassed (Dry Ref)' : isMasterActive ? 'Live' : 'EQ Only'}
              </span>
            </div>
            <canvas ref={masterCurveCanvasRef} className="w-full h-24 block" />
          </div>

          {blueprint ? (
            <div className="space-y-4 pt-3 border-t border-white/10">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-white flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
                  <span>AI Acoustic Analysis ({blueprint.trackTitle})</span>
                </p>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  {blueprint.acousticProfile}
                </p>
              </div>

              {blueprint.masteringNotes.length > 0 && (
                <ul className="space-y-1.5 text-xs text-zinc-400">
                  {blueprint.masteringNotes.map((note, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span style={{ color: 'var(--nox-accent-secondary)' }} className="mt-0.5">
                        •
                      </span>
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              )}

              {blueprint.sources.length > 0 && (
                <div className="pt-2 border-t border-white/10 space-y-2">
                  <p className="text-[11px] font-medium text-zinc-400">
                    Live Internet Reference Citations (Google Search)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {blueprint.sources.map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1.5 rounded-lg bg-black/60 border border-white/15 hover:border-white/30 text-[11px] text-zinc-200 flex items-center gap-1.5 transition-colors max-w-full"
                      >
                        <ExternalLink
                          className="w-3 h-3 shrink-0"
                          style={{ color: 'var(--nox-accent-secondary)' }}
                        />
                        <span className="truncate max-w-[210px]">
                          {src.title || new URL(src.url).hostname}
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-black/55 border border-white/10 p-4 text-xs text-zinc-400 leading-relaxed">
              Click <strong className="text-white">Analyze &amp; Calibrate via AI</strong> to research acoustic balance for <strong className="text-white">{track.title}</strong>, or render immediately using your current Audio Lab / Harmonic settings.
            </div>
          )}
        </div>

        {/* Right: Automatic Track Replacement + 32-Bit Float / 384 kHz Export */}
        <div className="relative nox-glass p-5 flex flex-col justify-between space-y-5 overflow-visible">
          <div className="space-y-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Master Render &amp; Track Replacement
              </h3>
              <p className="text-xs text-zinc-400 mt-1">
                Commit the mastered audio directly inside your NOX library (preserving track ID, playlists, and an instant original backup) and optionally export or overwrite disk files.
              </p>
            </div>

            <div className="space-y-2">
              {(
                [
                  {
                    id: 'wav_32f_384k',
                    title: '32-Bit IEEE Float · 384 kHz WAV',
                    desc: 'Full floating-point export + 8-tap Lanczos-4 sinc upsampling',
                  },
                  {
                    id: 'wav_24_192k',
                    title: '24-Bit PCM · 192 kHz WAV',
                    desc: 'Hi-res studio master format for DAC playback',
                  },
                  {
                    id: 'wav_16_48k',
                    title: '16-Bit PCM · 48 kHz WAV',
                    desc: 'Standard compact lossless WAV compatible everywhere',
                  },
                ] as { id: MasterExportFormat; title: string; desc: string }[]
              ).map((fmt) => {
                const selected = aiMaster.exportFormat === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    onClick={() => onUpdateAiMaster({ exportFormat: fmt.id })}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-colors ${
                      selected
                        ? 'nox-active-surface text-white'
                        : 'bg-black/60 border-white/10 text-zinc-300 hover:bg-white/5'
                    }`}
                  >
                    <p className="text-xs font-medium">{fmt.title}</p>
                    <p className="text-[11px] text-zinc-400 mt-0.5">{fmt.desc}</p>
                  </button>
                );
              })}
            </div>

            {/* Replacement & Backup Options */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAutoReplaceLibrary((v) => !v)}
                className={`px-3 py-2 rounded-xl border text-left text-xs transition-colors ${
                  autoReplaceLibrary
                    ? 'nox-active-surface text-white'
                    : 'bg-black/50 border-white/10 text-zinc-400'
                }`}
              >
                <span className="font-medium flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
                  Auto-Replace in Library
                </span>
                <span className="text-[11px] text-zinc-400 block mt-0.5">
                  {autoReplaceLibrary ? 'Replaces active track + saves backup' : 'Export only (library unchanged)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAlsoDownloadWav((v) => !v)}
                className={`px-3 py-2 rounded-xl border text-left text-xs transition-colors ${
                  alsoDownloadWav || !autoReplaceLibrary
                    ? 'nox-active-surface text-white'
                    : 'bg-black/50 border-white/10 text-zinc-400'
                }`}
              >
                <span className="font-medium flex items-center gap-1.5">
                  <Download className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
                  Also Download WAV
                </span>
                <span className="text-[11px] text-zinc-400 block mt-0.5">
                  {alsoDownloadWav || !autoReplaceLibrary ? 'Downloads file alongside commit' : 'Internal library replacement only'}
                </span>
              </button>
            </div>

            {rendering && (
              <div className="space-y-1.5 pt-1">
                <div
                  className="flex justify-between text-[11px] font-mono"
                  style={{ color: 'var(--nox-accent-secondary)' }}
                >
                  <span>{renderStage}</span>
                  <span>{renderProgress}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-black/75 overflow-hidden border border-white/15">
                  <div
                    className="h-full transition-[width] duration-150"
                    style={{
                      width: `${renderProgress}%`,
                      background:
                        'linear-gradient(90deg, var(--nox-accent-primary), var(--nox-accent-secondary))',
                    }}
                  />
                </div>
              </div>
            )}

            <div className="space-y-2">
              <button
                onClick={() => executeRenderMaster(false)}
                disabled={rendering}
                className="w-full px-4 py-2.5 rounded-xl nox-accent-btn text-xs font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {rendering ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Rendering Master ({renderProgress}%)...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>
                      {autoReplaceLibrary
                        ? 'Render Master & Replace in NOX Library'
                        : 'Render & Download Master WAV'}
                    </span>
                  </>
                )}
              </button>

              {!replaceDiskPending ? (
                <button
                  onClick={() => setReplaceDiskPending(true)}
                  disabled={rendering}
                  className="w-full px-4 py-2 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-200 flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <HardDrive className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
                  <span>
                    {fsPickerSupported
                      ? 'Optional: Save / Replace Computer File on Disk...'
                      : 'Optional: Export Disk WAV with Backup'}
                  </span>
                </button>
              ) : (
                <div
                  className="rounded-xl p-3.5 border space-y-2.5 text-xs"
                  style={{
                    backgroundColor: 'rgba(var(--nox-tint-rgb), 0.48)',
                    borderColor: 'rgba(var(--nox-secondary-rgb), 0.5)',
                  }}
                >
                  <p className="font-medium text-white">Confirm Computer File Save / Overwrite</p>
                  <p className="text-[11px] text-zinc-300 leading-relaxed">
                    {fsPickerSupported
                      ? 'Browser will open a native file picker so you can explicitly choose which file on disk to save or overwrite. NOX will automatically download a .backup.wav of your original audio first.'
                      : 'This browser does not allow overwriting files in-place via File System Access API. Confirming will download both the mastered WAV and original backup safely.'}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => executeRenderMaster(true)}
                      disabled={rendering}
                      className="px-3.5 py-1.5 rounded-lg nox-accent-btn text-xs font-medium text-white"
                    >
                      Confirm &amp; Choose File
                    </button>
                    <button
                      onClick={() => setReplaceDiskPending(false)}
                      className="px-3 py-1.5 rounded-lg bg-black/60 border border-white/15 text-xs text-zinc-300"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-black/55 border border-white/10 p-3 flex items-start gap-2.5 text-[11px] text-zinc-400">
            <Info className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--nox-accent-secondary)' }} />
            <p className="leading-relaxed">
              <strong className="text-white">Honest DSP Precision Note:</strong> 32-bit float processing prevents internal clipping and Lanczos-4 resampling smoothly suppresses imaging artifacts for 384 kHz WAV export. Upsampling cannot invent lost studio frequencies missing from low-bitrate MP3/AAC files.
            </p>
          </div>

          <BloodDripEdge variant="card" disabled={!bloodDripsActive} />
        </div>
      </div>

      {/* Persisted AI Mastering History */}
      <div className="nox-glass p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
            <h3 className="font-display text-sm font-semibold text-white">
              AI Mastering Processing History ({history.length})
            </h3>
          </div>
          {history.length > 0 && (
            <button
              onClick={onClearHistory}
              className="px-3 py-1.5 rounded-lg nox-glass-subtle text-xs text-zinc-300 flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear History</span>
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <p className="text-xs text-zinc-400">
            No offline masters rendered yet. Render and replace a track above to inspect before/after RMS, peak, and crest metrics over time.
          </p>
        ) : (
          <div className="divide-y divide-white/10">
            {history.slice(0, 10).map((item) => (
              <div
                key={item.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-white truncate">
                    {item.trackTitle} · <span className="text-zinc-400">{item.trackArtist}</span>
                  </p>
                  <p className="text-[11px] font-mono text-zinc-400 mt-0.5">
                    {new Date(item.timestamp).toLocaleString()} · {item.bitsPerSample}-bit /{' '}
                    {(item.sampleRate / 1000).toFixed(0)} kHz
                    {item.replacedInLibrary ? ' · Replaced in Library' : ''}
                    {item.replacedDiskFile ? ' · Saved to Disk' : ''}
                  </p>
                </div>

                <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums shrink-0">
                  <span className="text-zinc-400">
                    Pre: {item.preAnalysis.rmsDb.toFixed(1)} RMS / {item.preAnalysis.peakDb.toFixed(1)} Pk
                  </span>
                  <span style={{ color: 'var(--nox-accent-secondary)' }}>
                    Post: {item.postAnalysis.rmsDb.toFixed(1)} RMS / {item.postAnalysis.peakDb.toFixed(1)} Pk
                  </span>
                  {item.blueprint && (
                    <button
                      onClick={() => {
                        if (item.blueprint) {
                          onApplyBlueprint(item.blueprint);
                          setStatusMsg(`Loaded mastering blueprint from "${item.trackTitle}" history into live 32-bit DSP.`);
                        }
                      }}
                      className="font-sans px-2.5 py-1 rounded-lg border border-white/15 text-[11px] text-zinc-200 hover:bg-white/10 transition-colors"
                    >
                      Recall Blueprint
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
