import { ChangeEvent, useEffect, useRef, useState } from 'react';
import { Download, HardDrive, Palette, RefreshCw, RotateCcw, Trash2, Upload } from 'lucide-react';
import { AudioDeviceOption, noxEngine } from '../audio/NoxAudioEngine';
import { isTauriRuntime, listNativeWasapiEndpoints } from '../core/desktopBridge';
import { GAMING_PROFILES } from '../data/presets';
import { THEME_PRESETS } from '../data/themes';
import { getNoxStorageSummary, NoxStorageSummary } from '../db/noxDb';
import { AppSettings, GamingProfileId, NavSection, ThemeId } from '../types/nox';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (updater: (prev: AppSettings) => AppSettings) => void;
  onNavigate: (section: NavSection) => void;
  onSelectTheme?: (themeId: ThemeId) => void;
  onSelectProfile?: (profileId: GamingProfileId) => void;
  onImportSettings?: (rawJson: unknown) => AppSettings;
  onClearPlaybackHistory?: () => Promise<void>;
  onClearMasterHistory?: () => Promise<void>;
  onResetDefaults: () => void;
}

type SettingsTab =
  | 'appearance'
  | 'devices'
  | 'dsp'
  | 'overlay'
  | 'performance'
  | 'library'
  | 'startup'
  | 'privacy';

export function SettingsView({
  settings,
  onUpdateSettings,
  onNavigate,
  onSelectTheme,
  onSelectProfile,
  onImportSettings,
  onClearPlaybackHistory,
  onClearMasterHistory,
  onResetDefaults,
}: SettingsViewProps) {
  const [tab, setTab] = useState<SettingsTab>('appearance');
  const [devices, setDevices] = useState<AudioDeviceOption[]>([
    { deviceId: 'default', label: 'System Default Audio Output' },
  ]);
  const [deviceStatus, setDeviceStatus] = useState<string>('');
  const [configNotice, setConfigNotice] = useState<string | null>(null);
  const [newFolder, setNewFolder] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [storageSummary, setStorageSummary] = useState<NoxStorageSummary | null>(null);
  const [loadingStorage, setLoadingStorage] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const refreshStorageSummary = async () => {
    setLoadingStorage(true);
    try {
      const summary = await getNoxStorageSummary();
      setStorageSummary(summary);
    } finally {
      setLoadingStorage(false);
    }
  };

  useEffect(() => {
    if (tab === 'privacy') {
      void refreshStorageSummary();
    }
  }, [tab]);

  const handleExportSettingsJson = () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nox-audio-config.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setConfigNotice('Exported validated NOX configuration bundle (.json).');
  };

  const handleImportSettingsFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportSettings) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      onImportSettings(parsed);
      setConfigNotice(`Imported and validated configuration from "${file.name}".`);
    } catch (err) {
      setConfigNotice(err instanceof Error ? err.message : 'Invalid NOX configuration file.');
    }
  };

  const refreshDevices = async () => {
    if (isTauriRuntime()) {
      const wasapi = await listNativeWasapiEndpoints();
      if (wasapi && wasapi.length > 0) {
        setDevices(
          wasapi.map((ep) => ({
            deviceId: ep.id,
            label: `${ep.friendly_name}${ep.is_default ? ' (Default)' : ''}`,
          }))
        );
        return;
      }
    }
    const list = await noxEngine.listOutputDevices();
    setDevices(list);
  };

  useEffect(() => {
    refreshDevices();
  }, []);

  const handleDeviceSwitch = async (deviceId: string) => {
    const ok = await noxEngine.setOutputDevice(deviceId);
    onUpdateSettings((prev) => ({ ...prev, outputDeviceId: deviceId }));
    setDeviceStatus(
      ok
        ? 'Output device updated via browser audio routing.'
        : 'Output device switching (setSinkId) is unavailable in this browser sandbox; native Windows WASAPI switching runs in the Tauri 2 desktop build.'
    );
  };

  const tabs: { id: SettingsTab; label: string }[] = [
    { id: 'appearance', label: 'Appearance' },
    { id: 'devices', label: 'Audio Devices' },
    { id: 'dsp', label: 'EQ, Spatial & Adaptive' },
    { id: 'overlay', label: 'Overlay & Shortcuts' },
    { id: 'performance', label: 'Performance' },
    { id: 'library', label: 'Music Library' },
    { id: 'startup', label: 'Startup' },
    { id: 'privacy', label: 'Privacy' },
  ];

  const activeThemePreset =
    THEME_PRESETS[settings.theme.activeThemeId] || THEME_PRESETS.nox_original;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">Settings Center</h1>
          <p className="text-sm text-zinc-400 mt-1">
            All preferences persist automatically in local IndexedDB storage
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportSettingsFile}
            className="hidden"
          />
          {onImportSettings && (
            <button
              onClick={() => importInputRef.current?.click()}
              className="px-3.5 py-2 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-100 flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
              <span>Import Config</span>
            </button>
          )}
          <button
            onClick={handleExportSettingsJson}
            className="px-3.5 py-2 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-100 flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
            <span>Export Config</span>
          </button>
          {confirmReset ? (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  onResetDefaults();
                  setConfirmReset(false);
                  setConfigNotice('Restored default NOX workspace, DSP, and adaptive settings.');
                }}
                className="px-3 py-2 rounded-xl nox-accent-btn text-xs font-medium text-white whitespace-nowrap shrink-0"
              >
                Confirm Reset
              </button>
              <button
                onClick={() => setConfirmReset(false)}
                className="px-3 py-2 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-300 hover:text-white whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirmReset(true)}
              className="px-4 py-2 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-100 flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
              <span>Reset Defaults</span>
            </button>
          )}
        </div>
      </div>

      {configNotice && (
        <p className="text-xs font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
          {configNotice}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-6">
        {/* Settings Section Rail */}
        <nav className="nox-glass p-2 space-y-1 h-fit">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-medium transition-colors border ${
                tab === t.id
                  ? 'nox-active-surface text-white'
                  : 'border-transparent text-zinc-400 hover:text-white hover:bg-white/5'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {/* Active Settings Panel */}
        <div className="nox-glass p-6 space-y-6">
          {tab === 'appearance' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    Appearance & Dynamic Theme Engine
                  </h2>
                  <p className="text-xs text-zinc-400 mt-1">
                    Active Theme: <span className="text-white font-medium">{activeThemePreset.number} {activeThemePreset.name}</span> — {activeThemePreset.subtitle}
                  </p>
                </div>

                <button
                  onClick={() => onNavigate('theme-studio')}
                  className="px-3.5 py-2 rounded-xl nox-accent-btn text-xs font-medium text-white flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <Palette className="w-3.5 h-3.5" />
                  <span>Open Theme Studio</span>
                </button>
              </div>

              {/* Quick 8-Theme Switcher */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-white/10">
                {Object.values(THEME_PRESETS).map((preset) => {
                  const selected = settings.theme.activeThemeId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      onClick={() => {
                        if (onSelectTheme) onSelectTheme(preset.id);
                        else {
                          onUpdateSettings((prev) => ({
                            ...prev,
                            theme: {
                              ...prev.theme,
                              activeThemeId: preset.id,
                              customTokens: { ...preset.tokens },
                            },
                          }));
                        }
                      }}
                      className={`px-3 py-2 rounded-xl border text-left transition-all flex items-center gap-2 ${
                        selected
                          ? 'nox-active-surface text-white'
                          : 'bg-black/50 border-white/10 text-zinc-300 hover:text-white'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full shrink-0 border border-white/20"
                        style={{
                          background: `linear-gradient(135deg, ${preset.tokens.primaryAccent}, ${preset.tokens.secondaryAccent})`,
                        }}
                      />
                      <span className="text-[11px] font-medium truncate">{preset.name}</span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-4 pt-3 border-t border-white/10">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-white">Theme Rim Lighting</p>
                    <p className="text-xs text-zinc-400">
                      Projects subtle ambient illumination within stage cards while keeping the backdrop ultra-dark
                    </p>
                  </div>
                  <button
                    onClick={() =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        performance: {
                          ...prev.performance,
                          ambientArtworkLighting: !prev.performance.ambientArtworkLighting,
                        },
                      }))
                    }
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      settings.performance.ambientArtworkLighting
                        ? 'nox-active-surface text-white'
                        : 'border-white/15 text-zinc-400'
                    }`}
                  >
                    {settings.performance.ambientArtworkLighting ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-zinc-300">Floating Glass Opacity</span>
                    <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                      {Math.round(settings.overlay.transparency * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.45}
                    max={0.96}
                    step={0.02}
                    value={settings.overlay.transparency}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        overlay: { ...prev.overlay, transparency: Number(e.target.value) },
                      }))
                    }
                    className="w-full nox-slider"
                  />
                </div>
              </div>
            </div>
          )}

          {tab === 'devices' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    Audio Output Devices
                  </h2>
                  <p className="text-xs text-zinc-400 mt-1">
                    Select active playback endpoint (WASAPI endpoint enumeration in Windows desktop; Web Audio sink routing in browser).
                  </p>
                </div>
                <button
                  onClick={refreshDevices}
                  className="px-3 py-1.5 rounded-lg nox-glass-subtle text-xs text-zinc-100 flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
                  <span>Refresh</span>
                </button>
              </div>

              <div className="space-y-2 pt-2 border-t border-white/10">
                {devices.map((d) => {
                  const active = settings.outputDeviceId === d.deviceId;
                  return (
                    <button
                      key={d.deviceId}
                      onClick={() => handleDeviceSwitch(d.deviceId)}
                      className={`w-full text-left px-4 py-3 rounded-xl border text-xs flex items-center justify-between transition-colors ${
                        active
                          ? 'nox-active-surface text-white'
                          : 'bg-black/60 border-white/10 text-zinc-300 hover:bg-white/5'
                      }`}
                    >
                      <span className="truncate pr-3">{d.label}</span>
                      <span
                        className="font-mono text-[11px]"
                        style={{ color: 'var(--nox-accent-secondary)' }}
                      >
                        {active ? 'Selected' : 'Select'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {deviceStatus && (
                <p className="text-xs" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {deviceStatus}
                </p>
              )}
            </div>
          )}

          {tab === 'dsp' && (
            <div className="space-y-5">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Equalizer, Spatial Audio & Adaptive Profiles
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Quick summary and direct navigation into NOX&apos;s dedicated DSP laboratories.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/10">
                <div className="p-4 rounded-xl bg-black/55 border border-white/10 space-y-2">
                  <p className="text-xs font-medium text-white">Equalizer Engine</p>
                  <p className="text-xs text-zinc-400">
                    {settings.eq.bandCount}-Band · Preset: {settings.eq.activePreset.replace('_', ' ')}
                  </p>
                  <button
                    onClick={() => onNavigate('audio-lab')}
                    className="text-xs hover:underline"
                    style={{ color: 'var(--nox-accent-secondary)' }}
                  >
                    Open Audio Lab
                  </button>
                </div>

                <div className="p-4 rounded-xl bg-black/55 border border-white/10 space-y-2">
                  <p className="text-xs font-medium text-white">Spatial Binaural Processor</p>
                  <p className="text-xs text-zinc-400">
                    Mode: {settings.spatial.mode.replace('_', ' ')} · {settings.spatial.headphoneOptimized ? 'Headphone HRTF' : 'Standard'}
                  </p>
                  <button
                    onClick={() => onNavigate('spatial-lab')}
                    className="text-xs hover:underline"
                    style={{ color: 'var(--nox-accent-secondary)' }}
                  >
                    Open Spatial Lab
                  </button>
                </div>

                <div className="p-4 rounded-xl bg-black/55 border border-white/10 space-y-2 sm:col-span-2">
                  <p className="text-xs font-medium text-white">Active Gaming & Workflow Profile</p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {Object.values(GAMING_PROFILES).map((p) => (
                      <button
                        key={p.id}
                        onClick={() => {
                          if (onSelectProfile) {
                            onSelectProfile(p.id as GamingProfileId);
                          } else {
                            onUpdateSettings((prev) => ({
                              ...prev,
                              adaptive: { ...prev.adaptive, activeProfileId: p.id as GamingProfileId },
                            }));
                          }
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                          settings.adaptive.activeProfileId === p.id
                            ? 'nox-active-surface text-white'
                            : 'border-white/15 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'overlay' && (
            <div className="space-y-5">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Floating Overlay & Keyboard Shortcuts
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Configure overlay visibility, always-on-top behavior, auto-hide timeout, and hotkey binding.
                </p>
              </div>

              <div className="space-y-4 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-white">Global Overlay Hotkey</p>
                    <p className="text-xs text-zinc-400">
                      Press anytime inside NOX (registered OS-wide in Windows Tauri 2 build)
                    </p>
                  </div>
                  <span
                    className="px-3 py-1.5 rounded-lg bg-black/70 border font-mono text-xs"
                    style={{
                      borderColor: 'rgba(var(--nox-accent-rgb), 0.4)',
                      color: 'var(--nox-accent-secondary)',
                    }}
                  >
                    {settings.shortcutOverlay}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-white">Always on Top</p>
                    <p className="text-xs text-zinc-400">
                      Keeps overlay pinned above borderless games, IDEs, and editors
                    </p>
                  </div>
                  <button
                    onClick={() =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        overlay: { ...prev.overlay, alwaysOnTop: !prev.overlay.alwaysOnTop },
                      }))
                    }
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      settings.overlay.alwaysOnTop
                        ? 'nox-active-surface text-white'
                        : 'border-white/15 text-zinc-400'
                    }`}
                  >
                    {settings.overlay.alwaysOnTop ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-zinc-300">Auto-Hide After Inactivity</span>
                    <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                      {settings.overlay.autoHideSeconds === 0
                        ? 'Disabled'
                        : `${settings.overlay.autoHideSeconds} seconds`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={30}
                    step={2}
                    value={settings.overlay.autoHideSeconds}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        overlay: { ...prev.overlay, autoHideSeconds: Number(e.target.value) },
                      }))
                    }
                    className="w-full nox-slider"
                  />
                </div>
              </div>
            </div>
          )}

          {tab === 'performance' && (
            <div className="space-y-5">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Performance & Hardware Optimization
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Tuned for target spec: {settings.performance.hardwareTargetLabel}
                </p>
              </div>

              <div className="space-y-4 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-white">Low-Resource Mode</p>
                    <p className="text-xs text-zinc-400">
                      Drops visualizer frame rate, pauses parallax & dripping animations, and minimizes GPU compositing
                    </p>
                  </div>
                  <button
                    onClick={() =>
                      onUpdateSettings((prev) => {
                        const nextLow = !prev.performance.lowResourceMode;
                        return {
                          ...prev,
                          performance: {
                            ...prev.performance,
                            lowResourceMode: nextLow,
                            visualizerQuality: nextLow ? 'low' : 'balanced',
                            ambientArtworkLighting: !nextLow,
                          },
                        };
                      })
                    }
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      settings.performance.lowResourceMode
                        ? 'nox-active-surface text-white'
                        : 'border-white/15 text-zinc-400'
                    }`}
                  >
                    {settings.performance.lowResourceMode ? 'Active' : 'Off'}
                  </button>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-white">Pause Canvas Visuals When Hidden</p>
                    <p className="text-xs text-zinc-400">
                      Halts overlay requestAnimationFrame loops when collapsed or hidden
                    </p>
                  </div>
                  <button
                    onClick={() =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        performance: {
                          ...prev.performance,
                          pauseVisualsWhenHidden: !prev.performance.pauseVisualsWhenHidden,
                        },
                      }))
                    }
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      settings.performance.pauseVisualsWhenHidden
                        ? 'nox-active-surface text-white'
                        : 'border-white/15 text-zinc-400'
                    }`}
                  >
                    {settings.performance.pauseVisualsWhenHidden ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'library' && (
            <div className="space-y-5">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Music Library Paths & Non-Destructive Safety
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Manage watched Windows folders for the native scanner and preserve original audio files.
                </p>
              </div>

              <div className="space-y-3 pt-2 border-t border-white/10">
                {settings.library.watchedFolders.map((folder) => (
                  <div
                    key={folder}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-black/55 border border-white/10 text-xs font-mono text-zinc-200"
                  >
                    <span>{folder}</span>
                    <button
                      onClick={() =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          library: {
                            ...prev.library,
                            watchedFolders: prev.library.watchedFolders.filter((f) => f !== folder),
                          },
                        }))
                      }
                      className="text-zinc-400 hover:text-white"
                    >
                      Remove
                    </button>
                  </div>
                ))}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const cleaned = newFolder.trim();
                    if (!cleaned) return;
                    onUpdateSettings((prev) => {
                      if (prev.library.watchedFolders.includes(cleaned)) return prev;
                      return {
                        ...prev,
                        library: {
                          ...prev.library,
                          watchedFolders: [...prev.library.watchedFolders, cleaned],
                        },
                      };
                    });
                    setNewFolder('');
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={newFolder}
                    onChange={(e) => setNewFolder(e.target.value)}
                    placeholder="Add Windows folder path (e.g. E:\\FLAC)"
                    className="flex-1 px-3 py-2 rounded-xl bg-black/75 border text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none"
                    style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl nox-accent-btn text-xs font-medium text-white whitespace-nowrap shrink-0"
                  >
                    Add Path
                  </button>
                </form>

                <div className="space-y-3 pt-3 border-t border-white/10">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-white">Non-Destructive File Protection</p>
                      <p className="text-xs text-zinc-400">
                        Automatically snapshot unmastered source buffers into IndexedDB backups before library replacements
                      </p>
                    </div>
                    <button
                      onClick={() =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          library: {
                            ...prev.library,
                            preserveOriginalFiles: !prev.library.preserveOriginalFiles,
                          },
                        }))
                      }
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors shrink-0 ${
                        settings.library.preserveOriginalFiles
                          ? 'nox-active-surface text-white'
                          : 'border-white/15 text-zinc-400'
                      }`}
                    >
                      {settings.library.preserveOriginalFiles ? 'Protected' : 'Off'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-white">Auto-Scan Watched Folders on Launch</p>
                      <p className="text-xs text-zinc-400">
                        Indexes configured Windows desktop folders automatically on Tauri startup
                      </p>
                    </div>
                    <button
                      onClick={() =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          library: {
                            ...prev.library,
                            autoScanOnStart: !prev.library.autoScanOnStart,
                          },
                        }))
                      }
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors shrink-0 ${
                        settings.library.autoScanOnStart
                          ? 'nox-active-surface text-white'
                          : 'border-white/15 text-zinc-400'
                      }`}
                    >
                      {settings.library.autoScanOnStart ? 'Enabled' : 'Disabled'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'startup' && (
            <div className="space-y-4">
              <h2 className="font-display text-base font-semibold text-white">
                Windows Startup & System Tray
              </h2>
              {(
                [
                  ['launchAtLogin', 'Launch NOX on Windows Sign-In', 'Starts background audio service quietly'],
                  ['startMinimizedToTray', 'Start Minimized to System Tray', 'Keeps desktop uncluttered until Ctrl+Alt+Space'],
                  ['restoreLastSession', 'Restore Last Track & Queue', 'Resumes playback state from local SQLite/IndexedDB'],
                  ['desktopNotifications', 'Desktop Track Notifications', 'Toast alert on profile or track transitions'],
                ] as const
              ).map(([key, title, desc]) => (
                <div key={key} className="flex items-center justify-between py-2.5 border-t border-white/10">
                  <div>
                    <p className="text-sm font-medium text-white">{title}</p>
                    <p className="text-xs text-zinc-400">{desc}</p>
                  </div>
                  <button
                    onClick={() =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        startup: { ...prev.startup, [key]: !prev.startup[key] },
                      }))
                    }
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      settings.startup[key]
                        ? 'nox-active-surface text-white'
                        : 'border-white/15 text-zinc-400'
                    }`}
                  >
                    {settings.startup[key] ? 'On' : 'Off'}
                  </button>
                </div>
              ))}
            </div>
          )}

          {tab === 'privacy' && (
            <div className="space-y-4">
              <h2 className="font-display text-base font-semibold text-white">
                Privacy & Local Processing
              </h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                NOX processes all audio buffers, equalizer filters, local file metadata, and adaptive loudness telemetry strictly on-device. No audio streams or process histories leave your machine.
              </p>

              {(
                [
                  ['localProcessingOnly', '100% Local Processing Only', 'Disable all external network metadata requests'],
                  ['disableTelemetry', 'Zero Background Analytics', 'No usage telemetry or diagnostic uploads'],
                  ['clearHistoryOnExit', 'Clear Recently Played on Exit', 'Wipe session playback timestamps automatically'],
                ] as const
              ).map(([key, title, desc]) => (
                <div key={key} className="flex items-center justify-between py-2.5 border-t border-white/10">
                  <div>
                    <p className="text-sm font-medium text-white">{title}</p>
                    <p className="text-xs text-zinc-400">{desc}</p>
                  </div>
                  <button
                    onClick={() =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        privacy: { ...prev.privacy, [key]: !prev.privacy[key] },
                      }))
                    }
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      settings.privacy[key]
                        ? 'nox-active-surface text-white'
                        : 'border-white/15 text-zinc-400'
                    }`}
                  >
                    {settings.privacy[key] ? 'Enforced' : 'Off'}
                  </button>
                </div>
              ))}

              {onClearPlaybackHistory && (
                <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-white">Clear Playback Timestamps Now</p>
                    <p className="text-xs text-zinc-400">
                      Immediately erases recently played timestamps while keeping favorites and audio files intact
                    </p>
                  </div>
                  <button
                    onClick={async () => {
                      await onClearPlaybackHistory();
                      setConfigNotice('Cleared session playback timestamps from local IndexedDB.');
                    }}
                    className="px-3.5 py-2 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-100 flex items-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
                    <span>Wipe Recent History</span>
                  </button>
                </div>
              )}

              {/* IndexedDB & Local Storage Audit */}
              <div className="pt-4 border-t border-white/10 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <HardDrive className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
                    <div>
                      <p className="text-sm font-medium text-white">Local IndexedDB &amp; Quota Audit</p>
                      <p className="text-xs text-zinc-400">
                        Live on-device record counts and PCM blob footprint stored in browser IndexedDB
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => void refreshStorageSummary()}
                    disabled={loadingStorage}
                    className="px-3 py-1.5 rounded-lg nox-glass-subtle text-xs text-zinc-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${loadingStorage ? 'animate-spin' : ''}`}
                      style={{ color: 'var(--nox-accent-secondary)' }}
                    />
                    <span>Refresh</span>
                  </button>
                </div>

                {storageSummary && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-xl bg-black/55 border border-white/10">
                      <p className="text-[11px] text-zinc-400">Saved Tracks / Playlists</p>
                      <p className="text-sm font-mono text-white mt-0.5">
                        {storageSummary.trackCount} / {storageSummary.playlistCount}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-black/55 border border-white/10">
                      <p className="text-[11px] text-zinc-400">Audio Blobs ({storageSummary.audioBlobCount})</p>
                      <p className="text-sm font-mono text-white mt-0.5">
                        {(storageSummary.audioBytes / (1024 * 1024)).toFixed(2)} MB
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-black/55 border border-white/10">
                      <p className="text-[11px] text-zinc-400">Original Backups ({storageSummary.backupCount})</p>
                      <p className="text-sm font-mono text-white mt-0.5">
                        {(storageSummary.backupBytes / (1024 * 1024)).toFixed(2)} MB
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-black/55 border border-white/10">
                      <p className="text-[11px] text-zinc-400">AI Master Logs</p>
                      <p className="text-sm font-mono text-white mt-0.5">
                        {storageSummary.masterHistoryCount} entries
                      </p>
                    </div>
                  </div>
                )}

                {storageSummary?.browserQuotaBytes && storageSummary.browserUsageBytes !== null && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-mono text-zinc-400">
                      <span>Browser Origin Storage Used</span>
                      <span style={{ color: 'var(--nox-accent-secondary)' }}>
                        {(storageSummary.browserUsageBytes / (1024 * 1024)).toFixed(1)} MB /{' '}
                        {(storageSummary.browserQuotaBytes / (1024 * 1024 * 1024)).toFixed(1)} GB
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.max(
                              1,
                              (storageSummary.browserUsageBytes / storageSummary.browserQuotaBytes) * 100
                            )
                          )}%`,
                          backgroundColor: 'var(--nox-accent-secondary)',
                        }}
                      />
                    </div>
                  </div>
                )}

                {onClearMasterHistory && (storageSummary?.masterHistoryCount ?? 0) > 0 && (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs text-zinc-400">
                      Remove archived 32-bit AI mastering blueprints without altering library audio
                    </span>
                    <button
                      onClick={async () => {
                        await onClearMasterHistory();
                        await refreshStorageSummary();
                        setConfigNotice('Cleared AI Mastering history log from IndexedDB.');
                      }}
                      className="px-3 py-1.5 rounded-lg nox-glass-subtle text-xs text-zinc-200 hover:text-white flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
                      <span>Clear Mastering Log</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
