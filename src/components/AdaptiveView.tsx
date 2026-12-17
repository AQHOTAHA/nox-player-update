import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Cpu,
  Mic,
  MicOff,
  Monitor,
  Plus,
  ShieldAlert,
  Sliders,
  Trash2,
} from 'lucide-react';
import { matchAdaptiveRule } from '../core/adaptiveMatcher';
import {
  getNativeForegroundContext,
  isTauriRuntime,
  NativeForegroundContext,
  sampleNativeAudioSessions,
} from '../core/desktopBridge';
import { EQ_PRESETS, GAMING_PROFILES, SIMULATED_APP_CONTEXTS } from '../data/presets';
import {
  AdaptiveRule,
  AdaptiveSettings,
  AudioMetrics,
  CustomAdaptiveProfile,
  EqPresetId,
  GamingProfileId,
  PerformancePresetId,
  SpatialMode,
} from '../types/nox';

interface AdaptiveViewProps {
  adaptive: AdaptiveSettings;
  rules: AdaptiveRule[];
  metrics: AudioMetrics;
  performancePreset: PerformancePresetId;
  onUpdateAdaptive: (patch: Partial<AdaptiveSettings>) => void;
  onSelectAppContext: (appId: string) => void;
  onSelectProfile: (profileId: GamingProfileId) => void;
  onSelectCustomProfile: (profile: CustomAdaptiveProfile) => void;
  onSaveCustomProfile: (profile: CustomAdaptiveProfile) => void;
  onDeleteCustomProfile: (profileId: string) => void;
  onSelectPerformancePreset: (preset: PerformancePresetId) => void;
  onToggleSidechainMic: () => Promise<boolean>;
  onAddRule: (rule: AdaptiveRule) => void;
  onToggleRule: (ruleId: string) => void;
  onDeleteRule: (ruleId: string) => void;
}

const PERFORMANCE_MODES: { id: PerformancePresetId; label: string; desc: string }[] = [
  { id: 'quality', label: 'Quality', desc: 'Ultra FFT + full Liquid Glass depth' },
  { id: 'balanced', label: 'Balanced', desc: '60fps standard DSP & visuals' },
  { id: 'performance', label: 'Performance', desc: 'Low CPU/GPU, pauses canvas drips' },
  { id: 'gaming', label: 'Gaming', desc: 'Minimal overhead + FPS headroom' },
];

export function AdaptiveView({
  adaptive,
  rules,
  metrics,
  performancePreset,
  onUpdateAdaptive,
  onSelectAppContext,
  onSelectProfile,
  onSelectCustomProfile,
  onSaveCustomProfile,
  onDeleteCustomProfile,
  onSelectPerformancePreset,
  onToggleSidechainMic,
  onAddRule,
  onToggleRule,
  onDeleteRule,
}: AdaptiveViewProps) {
  const [newPattern, setNewPattern] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newProfile, setNewProfile] = useState<GamingProfileId>('fps_competitive');
  const [nativeContext, setNativeContext] = useState<NativeForegroundContext | null>(null);
  const [activeWasapiCount, setActiveWasapiCount] = useState(0);
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const tauriActive = isTauriRuntime();

  // Custom Profile Builder state
  const [customName, setCustomName] = useState('');
  const [customEq, setCustomEq] = useState<EqPresetId>('studio_neutral');
  const [customSpatial, setCustomSpatial] = useState<SpatialMode>('stereo_pure');
  const [customMaxVol, setCustomMaxVol] = useState(0.75);
  const [customSensitivity, setCustomSensitivity] = useState(0.6);
  const [customPerf, setCustomPerf] = useState<PerformancePresetId>('balanced');

  useEffect(() => {
    if (!tauriActive) return;
    let alive = true;
    const poll = async () => {
      const [ctx, sessions] = await Promise.all([
        getNativeForegroundContext(),
        sampleNativeAudioSessions(),
      ]);
      if (!alive) return;
      if (ctx) setNativeContext(ctx);
      if (sessions) setActiveWasapiCount(sessions.filter((s) => s.is_active).length);
    };
    poll();
    const id = window.setInterval(poll, 2500);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [tauriActive]);

  const activeApp =
    SIMULATED_APP_CONTEXTS.find((a) => a.id === adaptive.activeAppId) ||
    SIMULATED_APP_CONTEXTS[0];

  const activeMatchedRule =
    tauriActive && nativeContext
      ? matchAdaptiveRule(nativeContext.process_name, nativeContext.window_title, rules)
      : matchAdaptiveRule(activeApp.processName, activeApp.displayName, rules);

  const handleCreateCustomProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customName.trim();
    if (!trimmed) return;
    const entry: CustomAdaptiveProfile = {
      id: `custom-prof-${Date.now()}`,
      name: trimmed,
      category: 'custom',
      description: `${EQ_PRESETS[customEq].name} EQ · ${customSpatial.replace('_', ' ')} · ${customPerf} perf`,
      eqPreset: customEq,
      spatialMode: customSpatial,
      targetMaxVolume: customMaxVol,
      bassPreserveCutDb: 0,
      duckingSensitivity: customSensitivity,
      performancePreset: customPerf,
      createdAt: Date.now(),
    };
    onSaveCustomProfile(entry);
    onSelectCustomProfile(entry);
    setCustomName('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">
            Adaptive Audio Intelligence
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Smooth gain automation combining foreground application rules, custom profiles, performance modes, and measurable RMS telemetry
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={async () => {
              const wasActive = adaptive.useLiveSidechainMic;
              const nextActive = await onToggleSidechainMic();
              if (!wasActive && !nextActive) {
                setMicNotice(
                  'Microphone sidechain permission was denied or is unavailable in this browser context.'
                );
              } else if (nextActive) {
                setMicNotice('Live microphone sidechain active: ducking responds to ambient input.');
              } else {
                setMicNotice(null);
              }
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium border flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
              adaptive.useLiveSidechainMic
                ? 'nox-active-surface text-white'
                : 'nox-glass-subtle text-zinc-200 hover:text-white'
            }`}
          >
            {adaptive.useLiveSidechainMic ? (
              <Mic className="w-4 h-4" />
            ) : (
              <MicOff className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
            )}
            <span>
              {adaptive.useLiveSidechainMic ? 'Live Mic Sidechain Active' : 'Enable Mic Sidechain'}
            </span>
          </button>

          <button
            onClick={() => onUpdateAdaptive({ manualOverride: !adaptive.manualOverride })}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
              adaptive.manualOverride
                ? 'nox-active-surface text-white'
                : 'nox-glass-subtle text-zinc-200 hover:text-white'
            }`}
          >
            {adaptive.manualOverride ? 'Manual Override: On' : 'Manual Override'}
          </button>

          <button
            onClick={() => onUpdateAdaptive({ enabled: !adaptive.enabled })}
            className={`px-4 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              adaptive.enabled
                ? 'nox-accent-btn text-white'
                : 'bg-black/60 border border-white/15 text-zinc-400'
            }`}
          >
            Engine {adaptive.enabled ? 'Enabled' : 'Disabled'}
          </button>
        </div>
      </div>

      {micNotice && (
        <div
          className="rounded-xl border px-4 py-2.5 text-xs text-zinc-200 flex items-center justify-between gap-3"
          style={{
            backgroundColor: 'rgba(var(--nox-tint-rgb), 0.42)',
            borderColor: 'rgba(var(--nox-accent-rgb), 0.45)',
          }}
        >
          <span>{micNotice}</span>
          <button onClick={() => setMicNotice(null)} className="text-zinc-400 hover:text-white text-[11px]">
            Dismiss
          </button>
        </div>
      )}

      {/* Performance Mode Selector */}
      <div className="nox-glass p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
            <h2 className="font-display text-sm font-semibold text-white">
              System Performance Profile
            </h2>
          </div>
          <span className="text-xs font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
            Active: {performancePreset.toUpperCase()}
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {PERFORMANCE_MODES.map((m) => {
            const active = performancePreset === m.id;
            return (
              <button
                key={m.id}
                onClick={() => onSelectPerformancePreset(m.id)}
                className={`p-3 rounded-xl border text-left transition-colors ${
                  active
                    ? 'nox-active-surface text-white'
                    : 'bg-black/55 border-white/10 text-zinc-300 hover:text-white'
                }`}
              >
                <p className="text-xs font-semibold">{m.label}</p>
                <p className="text-[11px] text-zinc-400 mt-0.5">{m.desc}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Measurable Audio Features */}
      <div className="nox-glass p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-white">
            Measured Signal Telemetry
          </h2>
          <span className="text-xs font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
            Adaptive Music Multiplier: {Math.round(metrics.adaptiveGain * 100)}%
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pt-1">
          <div className="space-y-1">
            <p className="text-[11px] text-zinc-400">RMS Loudness</p>
            <p className="text-lg font-mono text-white">{metrics.rmsDb.toFixed(1)} dBFS</p>
          </div>
          <div className="space-y-1">
            <p className="text-[11px] text-zinc-400">Short-Term</p>
            <p className="text-lg font-mono text-white">{metrics.shortTermDb.toFixed(1)} dBFS</p>
          </div>
          <div className="space-y-1">
            <p className="text-[11px] text-zinc-400">Dynamic Range</p>
            <p className="text-lg font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
              {metrics.dynamicRangeDb.toFixed(1)} dB
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-[11px] text-zinc-400">Transient Delta</p>
            <p className="text-lg font-mono text-white">{metrics.transientDelta.toFixed(2)}</p>
          </div>
          <div className="space-y-1">
            <p className="text-[11px] text-zinc-400">External / App Signal</p>
            <p className="text-lg font-mono text-zinc-100">{metrics.externalSignalDb.toFixed(1)} dB</p>
          </div>
          <div className="space-y-1">
            <p className="text-[11px] text-zinc-400">Spectral Balance (L/M/H)</p>
            <div className="flex items-center gap-1.5 h-6 pt-1">
              <div className="flex-1 h-2 rounded-full bg-black/75 overflow-hidden border border-white/10">
                <div
                  className="h-full transition-[width] duration-75"
                  style={{
                    width: `${Math.min(100, metrics.bassEnergy * 100)}%`,
                    backgroundColor: 'rgba(var(--nox-accent-rgb), 0.72)',
                  }}
                />
              </div>
              <div className="flex-1 h-2 rounded-full bg-black/75 overflow-hidden border border-white/10">
                <div
                  className="h-full transition-[width] duration-75"
                  style={{
                    width: `${Math.min(100, metrics.midEnergy * 100)}%`,
                    backgroundColor: 'var(--nox-accent-primary)',
                  }}
                />
              </div>
              <div className="flex-1 h-2 rounded-full bg-black/75 overflow-hidden border border-white/10">
                <div
                  className="h-full transition-[width] duration-75"
                  style={{
                    width: `${Math.min(100, metrics.highEnergy * 100)}%`,
                    backgroundColor: 'var(--nox-accent-secondary)',
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Foreground App Detection (Tauri Live vs Browser Context Simulator) & Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_1fr] gap-6">
        <div className="nox-glass p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-white">
                Foreground Application Context
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                {tauriActive
                  ? `Native Desktop IPC (${nativeContext?.process_name || 'polling...'} · ${activeWasapiCount} active WASAPI sessions)`
                  : 'Browser sandbox preview — simulate Windows foreground switching (real Win32 HWND monitoring runs inside Tauri 2)'}
              </p>
            </div>
            <span
              className="text-[11px] font-mono flex items-center gap-1.5 shrink-0"
              style={{ color: 'var(--nox-accent-secondary)' }}
            >
              <Monitor className="w-3.5 h-3.5" />
              {tauriActive ? 'Native IPC' : 'Web Simulator'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {SIMULATED_APP_CONTEXTS.map((app) => {
              const active = app.id === adaptive.activeAppId;
              return (
                <button
                  key={app.id}
                  onClick={() => onSelectAppContext(app.id)}
                  className={`text-left px-3.5 py-2.5 rounded-xl border transition-all ${
                    active
                      ? 'nox-active-surface text-white'
                      : 'bg-black/60 border-white/10 text-zinc-300 hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium truncate">{app.displayName}</span>
                    <span
                      className="text-[10px] font-mono shrink-0"
                      style={{ color: 'var(--nox-accent-secondary)' }}
                    >
                      {GAMING_PROFILES[app.recommendedProfile].name}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-zinc-400 truncate mt-1">
                    {app.processName} · {app.displayMode}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="text-[11px] font-mono text-zinc-400 pt-1 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
            <span>
              {activeMatchedRule
                ? `Matched Rule: ${activeMatchedRule.appLabel} (${GAMING_PROFILES[activeMatchedRule.profileId].name})`
                : 'No active automation rule match — using profile defaults'}
            </span>
            {activeMatchedRule && (
              <span style={{ color: 'var(--nox-accent-secondary)' }}>
                Cap {Math.round(activeMatchedRule.maxMusicVolume * 100)}% · Floor{' '}
                {Math.round(activeMatchedRule.duckingFloor * 100)}%
              </span>
            )}
          </div>

          {activeApp.category === 'game_exclusive' && (
            <div
              className="rounded-xl border p-3 flex items-start gap-2.5 text-xs text-zinc-200"
              style={{
                backgroundColor: 'rgba(var(--nox-tint-rgb), 0.48)',
                borderColor: 'rgba(var(--nox-secondary-rgb), 0.45)',
              }}
            >
              <AlertTriangle
                className="w-4 h-4 shrink-0 mt-0.5"
                style={{ color: 'var(--nox-accent-secondary)' }}
              />
              <p className="leading-relaxed">
                <strong className="text-white">{activeApp.displayName}</strong> is set to Exclusive Fullscreen. NOX never injects DLLs into games or anti-cheat spaces; switch the title to Borderless Fullscreen to keep the floating glass overlay visible.
              </p>
            </div>
          )}
        </div>

        {/* Adaptive Engine Tuning Sliders */}
        <div className="nox-glass p-5 space-y-4">
          <h2 className="font-display text-sm font-semibold text-white">
            Transition &amp; Ducking Parameters
          </h2>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300">Ducking Sensitivity</span>
              <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                {Math.round(adaptive.sensitivity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1.0}
              step={0.05}
              value={adaptive.sensitivity}
              onChange={(e) => onUpdateAdaptive({ sensitivity: Number(e.target.value) })}
              className="w-full nox-slider"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300">Gain Transition Speed</span>
              <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                {adaptive.responseSpeedMs} ms
              </span>
            </div>
            <input
              type="range"
              min={80}
              max={1200}
              step={20}
              value={adaptive.responseSpeedMs}
              onChange={(e) => onUpdateAdaptive({ responseSpeedMs: Number(e.target.value) })}
              className="w-full nox-slider"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-zinc-300">Minimum Floor</span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {Math.round(adaptive.minVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.55}
                step={0.02}
                value={adaptive.minVolume}
                onChange={(e) => onUpdateAdaptive({ minVolume: Number(e.target.value) })}
                className="w-full nox-slider"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-zinc-300">Maximum Ceiling</span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {Math.round(adaptive.maxVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.45}
                max={1.0}
                step={0.02}
                value={adaptive.maxVolume}
                onChange={(e) => onUpdateAdaptive({ maxVolume: Number(e.target.value) })}
                className="w-full nox-slider"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              onClick={() =>
                onUpdateAdaptive({
                  preserveEnvironmentalAudio: !adaptive.preserveEnvironmentalAudio,
                })
              }
              className={`px-3 py-2 rounded-xl border text-left text-xs transition-colors ${
                adaptive.preserveEnvironmentalAudio
                  ? 'nox-active-surface text-white'
                  : 'border-white/15 text-zinc-400'
              }`}
            >
              <span className="font-medium block">Preserve Environmental Audio</span>
              <span className="text-[11px] text-zinc-400">
                {adaptive.preserveEnvironmentalAudio
                  ? 'Early -52 dBFS onset + steeper ducking curve'
                  : 'Standard -38 dBFS external onset threshold'}
              </span>
            </button>

            <button
              onClick={() => onUpdateAdaptive({ avoidBassMasking: !adaptive.avoidBassMasking })}
              className={`px-3 py-2 rounded-xl border text-left text-xs transition-colors ${
                adaptive.avoidBassMasking
                  ? 'nox-active-surface text-white'
                  : 'border-white/15 text-zinc-400'
              }`}
            >
              <span className="font-medium block">Avoid Sub-Bass Masking</span>
              <span className="text-[11px] text-zinc-400">Trim low end in FPS profiles</span>
            </button>
          </div>
        </div>
      </div>

      {/* Specialized Gaming & Workflow Profiles */}
      <div className="space-y-3">
        <h2 className="font-display text-base font-semibold text-white">
          Built-In Gaming &amp; Workflow Profiles
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {Object.values(GAMING_PROFILES).map((profile) => {
            const active =
              adaptive.activeProfileId === profile.id && !adaptive.activeCustomProfileId;
            return (
              <button
                key={profile.id}
                onClick={() => onSelectProfile(profile.id)}
                className={`text-left p-4 transition-all hover:-translate-y-0.5 ${
                  active ? 'nox-glass-elevated nox-active-surface' : 'nox-glass'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-white">{profile.name}</h3>
                  <span
                    className="text-[11px] font-mono"
                    style={{ color: 'var(--nox-accent-secondary)' }}
                  >
                    Max {Math.round(profile.targetMaxVolume * 100)}%
                  </span>
                </div>
                <p className="text-xs text-zinc-400 mt-2 leading-relaxed">
                  {profile.description}
                </p>
                <p className="text-[11px] font-mono text-zinc-500 mt-3">
                  EQ: {profile.eqPreset.replace('_', ' ')} · Spatial: {profile.spatialMode.replace('_', ' ')}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* User-Created Custom Profiles */}
      <div className="nox-glass p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
          <div>
            <h2 className="font-display text-sm font-semibold text-white">
              Custom Adaptive Profiles ({adaptive.customProfiles?.length || 0})
            </h2>
            <p className="text-xs text-zinc-400">
              Combine your preferred EQ preset, spatial mode, volume ceiling, and performance profile into reusable custom presets
            </p>
          </div>
        </div>

        {(adaptive.customProfiles?.length || 0) > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {adaptive.customProfiles.map((cp) => {
              const active = adaptive.activeCustomProfileId === cp.id;
              return (
                <div
                  key={cp.id}
                  className={`p-3.5 rounded-xl border flex items-start justify-between gap-2 transition-colors ${
                    active ? 'nox-active-surface text-white' : 'bg-black/55 border-white/10'
                  }`}
                >
                  <button
                    onClick={() => onSelectCustomProfile(cp)}
                    className="text-left flex-1 min-w-0"
                  >
                    <p className="text-xs font-semibold text-white truncate">{cp.name}</p>
                    <p className="text-[11px] text-zinc-400 mt-0.5 truncate">{cp.description}</p>
                    <p
                      className="text-[10px] font-mono mt-1.5"
                      style={{ color: 'var(--nox-accent-secondary)' }}
                    >
                      Cap {Math.round(cp.targetMaxVolume * 100)}% · Duck {Math.round(cp.duckingSensitivity * 100)}%
                    </p>
                  </button>
                  <button
                    onClick={() => onDeleteCustomProfile(cp.id)}
                    aria-label={`Delete custom profile ${cp.name}`}
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-white"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <form
          onSubmit={handleCreateCustomProfile}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1fr_1fr_auto] gap-2.5 pt-2 border-t border-white/10 items-center"
        >
          <input
            type="text"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder="Custom profile name (e.g. Late Night Mix)"
            className="px-3 py-2 rounded-xl bg-black/75 border text-xs text-white placeholder:text-zinc-500 focus:outline-none"
            style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
          />
          <select
            value={customEq}
            onChange={(e) => setCustomEq(e.target.value as EqPresetId)}
            aria-label="Custom profile EQ preset"
            className="px-3 py-2 rounded-xl bg-black/75 border text-xs text-zinc-200 focus:outline-none"
            style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
          >
            {Object.values(EQ_PRESETS).map((p) => (
              <option key={p.id} value={p.id} className="bg-black">
                EQ: {p.name}
              </option>
            ))}
          </select>
          <select
            value={customSpatial}
            onChange={(e) => setCustomSpatial(e.target.value as SpatialMode)}
            aria-label="Custom profile Spatial mode"
            className="px-3 py-2 rounded-xl bg-black/75 border text-xs text-zinc-200 focus:outline-none"
            style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
          >
            <option value="stereo_pure" className="bg-black">Spatial: Stereo Pure</option>
            <option value="spatial_3d" className="bg-black">Spatial: 3D HRTF</option>
            <option value="motion_8d" className="bg-black">Spatial: 8D Motion</option>
          </select>
          <select
            value={customPerf}
            onChange={(e) => setCustomPerf(e.target.value as PerformancePresetId)}
            aria-label="Custom profile performance preset"
            className="px-3 py-2 rounded-xl bg-black/75 border text-xs text-zinc-200 focus:outline-none"
            style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
          >
            {PERFORMANCE_MODES.map((m) => (
              <option key={m.id} value={m.id} className="bg-black">
                Perf: {m.label}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={!customName.trim()}
            className="px-4 py-2 rounded-xl nox-accent-btn text-xs font-medium text-white flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-45"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Save Profile</span>
          </button>

          <div className="sm:col-span-2 lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div className="flex items-center gap-3 text-xs">
              <span className="text-zinc-400 whitespace-nowrap">Max Ceiling:</span>
              <input
                type="range"
                min={0.35}
                max={1}
                step={0.05}
                value={customMaxVol}
                onChange={(e) => setCustomMaxVol(Number(e.target.value))}
                className="flex-1 nox-slider"
              />
              <span className="font-mono w-10 text-right" style={{ color: 'var(--nox-accent-secondary)' }}>
                {Math.round(customMaxVol * 100)}%
              </span>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="text-zinc-400 whitespace-nowrap">Ducking Sensitivity:</span>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={customSensitivity}
                onChange={(e) => setCustomSensitivity(Number(e.target.value))}
                className="flex-1 nox-slider"
              />
              <span className="font-mono w-10 text-right" style={{ color: 'var(--nox-accent-secondary)' }}>
                {Math.round(customSensitivity * 100)}%
              </span>
            </div>
          </div>
        </form>
      </div>

      {/* User-Defined Automation Rules */}
      <div className="nox-glass p-5 space-y-4">
        <div>
          <h2 className="font-display text-sm font-semibold text-white">
            Application Automation Rules
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Map Windows executable names to specific EQ, spatial, and adaptive ceiling behaviors
          </p>
        </div>

        <div className="divide-y divide-white/10">
          {rules.map((rule) => (
            <div key={rule.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-white">{rule.appLabel}</p>
                <p className="font-mono text-[11px] text-zinc-400 truncate">{rule.processPattern}</p>
              </div>
              <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                {GAMING_PROFILES[rule.profileId].name} · Cap {Math.round(rule.maxMusicVolume * 100)}%
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => onToggleRule(rule.id)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] transition-colors ${
                    rule.enabled
                      ? 'nox-active-surface text-white'
                      : 'border-white/15 text-zinc-400'
                  }`}
                >
                  {rule.enabled ? 'Active' : 'Paused'}
                </button>
                <button
                  onClick={() => onDeleteRule(rule.id)}
                  aria-label="Delete rule"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newLabel.trim() || !newPattern.trim()) return;
            onAddRule({
              id: `rule-${Date.now()}`,
              appLabel: newLabel.trim(),
              processPattern: newPattern.trim(),
              profileId: newProfile,
              maxMusicVolume: GAMING_PROFILES[newProfile].targetMaxVolume,
              duckingFloor: 0.2,
              enabled: true,
            });
            setNewLabel('');
            setNewPattern('');
          }}
          className="grid grid-cols-1 sm:grid-cols-[1fr_1.4fr_180px_auto] gap-2.5 pt-2 border-t border-white/10"
        >
          <input
            type="text"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="Rule label (e.g. Studio DAW)"
            className="px-3 py-2 rounded-xl bg-black/75 border text-xs text-white placeholder:text-zinc-500 focus:outline-none"
            style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
          />
          <input
            type="text"
            value={newPattern}
            onChange={(e) => setNewPattern(e.target.value)}
            placeholder="Executables (e.g. Ableton.exe;FL64.exe)"
            className="px-3 py-2 rounded-xl bg-black/75 border text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none"
            style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
          />
          <select
            value={newProfile}
            onChange={(e) => setNewProfile(e.target.value as GamingProfileId)}
            className="px-3 py-2 rounded-xl bg-black/75 border text-xs text-zinc-200 focus:outline-none"
            style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
          >
            {Object.values(GAMING_PROFILES).map((p) => (
              <option key={p.id} value={p.id} className="bg-black text-zinc-100">
                {p.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl nox-accent-btn text-xs font-medium text-white flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Rule</span>
          </button>
        </form>
      </div>

      {/* Honest Scope Statement */}
      <div className="rounded-2xl bg-black/55 border border-white/10 p-4 flex items-start gap-3 text-xs text-zinc-400">
        <ShieldAlert
          className="w-4 h-4 shrink-0 mt-0.5"
          style={{ color: 'var(--nox-accent-secondary)' }}
        />
        <p className="leading-relaxed">
          <strong className="text-white font-medium">Deterministic Adaptive Scope:</strong> NOX adapts playback using measurable RMS loudness, spectral balance, optional sidechain audio input, and explicit application rules. It never fabricates semantic game events or hooks into protected game memory.
        </p>
      </div>
    </div>
  );
}
