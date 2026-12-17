import { ChangeEvent, useRef, useState } from 'react';
import { CheckCircle2, Cpu, Download, FileCode2, Info, Monitor, Shield, Upload } from 'lucide-react';
import { noxEngine } from '../audio/NoxAudioEngine';
import { isTauriRuntime, supportsFileSystemPicker } from '../core/desktopBridge';
import { AppSettings } from '../types/nox';
import { PWAInstallButton } from './PWAInstallButton';

interface WindowsArchViewProps {
  settings: AppSettings;
  onImportSettings?: (rawJson: unknown) => AppSettings;
}

export function WindowsArchView({ settings, onImportSettings }: WindowsArchViewProps) {
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleImportConfig = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportSettings) return;
    try {
      const parsed = JSON.parse(await file.text());
      onImportSettings(parsed);
      setImportStatus(`Restored validated NOX settings from "${file.name}".`);
    } catch (err) {
      setImportStatus(err instanceof Error ? err.message : 'Invalid configuration JSON.');
    }
  };
  const handleExportConfig = () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nox-audio-config.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const capabilityMatrix = [
    {
      feature: '10-Band & 20-Band EQ, Preamp, Compressor & Limiter',
      webStatus: 'Live in Web Audio DSP',
      nativeStatus: 'Rust Native DSP + WASAPI',
      supported: true,
    },
    {
      feature: 'Spatial 3D & 8D Motion (HRTF Binaural)',
      webStatus: 'Live HRTF PannerNode',
      nativeStatus: 'HRIR Convolution Engine',
      supported: true,
    },
    {
      feature: 'Local Audio Import (MP3, WAV, FLAC, AAC, M4A, OGG, OPUS)',
      webStatus: 'Live + IndexedDB Storage',
      nativeStatus: 'Symphonia + SQLite Index',
      supported: true,
    },
    {
      feature: 'Visualizer Studio (12 Real-Time FFT, 3D & Time-Domain Engines)',
      webStatus: 'Live 60fps AnalyserNode',
      nativeStatus: 'Shared Ringbuffer + GPU Canvas',
      supported: true,
    },
    {
      feature: 'Dynamic 8-Theme Engine & Custom Glass Tokens',
      webStatus: 'Live CSS Token Engine + IndexedDB',
      nativeStatus: 'Synchronized Desktop Theme Shell',
      supported: true,
    },
    {
      feature: 'Floating Liquid Glass Overlay (Ctrl + Alt + Space)',
      webStatus: 'Live In-App + Backdrop Sim',
      nativeStatus: 'Tauri 2 Borderless Always-On-Top + Win32 Acrylic/Mica',
      supported: true,
    },
    {
      feature: 'OS-Wide Active Process & Per-App WASAPI Session Monitoring',
      webStatus: 'Simulated Context + Live Mic Sidechain',
      nativeStatus: 'Win32 GetForegroundWindow + IAudioSessionManager2',
      supported: true,
    },
    {
      feature: 'System-Wide EQ for Third-Party Apps',
      webStatus: 'Independent NOX Playback Path',
      nativeStatus: 'Requires Optional Virtual Audio Cable / APO Driver',
      supported: false,
    },
    {
      feature: 'Overlay over Exclusive Fullscreen Games',
      webStatus: 'Detected & Advises Borderless',
      nativeStatus: 'Advises Borderless Fullscreen (Zero Anti-Cheat Injection)',
      supported: false,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-white">
          Download NOX & Windows 10 / 11 Build Package
        </h1>
        <p className="text-sm text-zinc-400 mt-1">
          Install NOX directly as a standalone offline desktop app, or download the complete source and Tauri 2 Windows installer project
        </p>
      </div>

      {/* Primary Download & Install Actions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="nox-glass-elevated p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <h2 className="font-display text-base font-semibold text-white">
              Install Standalone App
            </h2>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Installs NOX as an offline-capable Progressive Web App in its own window with taskbar shortcut and local IndexedDB library.
            </p>
          </div>
          <PWAInstallButton />
        </div>

        <div className="nox-glass-elevated p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <h2 className="font-display text-base font-semibold text-white">
              Windows Desktop Source (.zip)
            </h2>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Downloads the full React + TypeScript + <span className="font-mono">src-tauri/</span> Rust WASAPI/SQLite project with <span className="font-mono">build-windows.bat</span>.
            </p>
          </div>
          <a
            href="/api/download/nox-source.zip"
            download="NOX-Windows-Source-1.0.0.zip"
            className="px-4 py-2.5 rounded-xl nox-accent-btn text-xs font-medium text-white flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>Download NOX-Windows-Source.zip</span>
          </a>
        </div>

        <div className="nox-glass p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <h2 className="font-display text-base font-semibold text-white">
              Portable Profile &amp; EQ Config
            </h2>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Export or restore your validated 10/20-band EQ curves, spatial settings, theme tokens, adaptive rules, and gaming profiles as JSON.
            </p>
            {importStatus && (
              <p className="text-[11px] font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                {importStatus}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={handleExportConfig}
              className="flex-1 px-3.5 py-2.5 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-100 flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
            >
              <FileCode2 className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
              <span>Export (.json)</span>
            </button>
            {onImportSettings && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportConfig}
                  className="hidden"
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 px-3.5 py-2.5 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-100 flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                >
                  <Upload className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
                  <span>Import (.json)</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Live Runtime & Cross-Platform Readiness */}
      {(() => {
        const isTauri = isTauriRuntime();
        const isStandalone =
          typeof window !== 'undefined' &&
          (window.matchMedia?.('(display-mode: standalone)').matches ||
            (window.navigator as unknown as { standalone?: boolean }).standalone === true);
        const runtimeLabel = isTauri
          ? 'Tauri 2 Desktop IPC'
          : isStandalone
            ? 'Standalone PWA Window'
            : 'Browser Runtime';
        const sampleRateKhz = (noxEngine.getContextSampleRate() / 1000).toFixed(1);
        const hasMediaSession = typeof navigator !== 'undefined' && 'mediaSession' in navigator;
        const hasDiskPicker = supportsFileSystemPicker();
        const hasServiceWorker = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
        const hasMicSidechain =
          typeof navigator !== 'undefined' &&
          Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

        const checks = [
          { label: 'Execution Shell', value: runtimeLabel, active: true },
          { label: 'Audio Output Engine', value: `${sampleRateKhz} kHz · Web Audio 32f`, active: true },
          {
            label: 'Media Session / Lockscreen',
            value: hasMediaSession ? 'Active (Hardware & Lockscreen)' : 'Unavailable',
            active: hasMediaSession,
          },
          {
            label: 'Direct Disk Save Picker',
            value: hasDiskPicker ? 'File System Access API' : 'Download Blob Fallback',
            active: hasDiskPicker,
          },
          {
            label: 'Offline PWA Service Worker',
            value: hasServiceWorker ? 'Supported' : 'Unavailable',
            active: hasServiceWorker,
          },
          {
            label: 'Adaptive Mic Sidechain',
            value: hasMicSidechain ? 'Ready (getUserMedia)' : 'Unavailable',
            active: hasMicSidechain,
          },
        ];

        return (
          <div className="nox-glass p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
                <h2 className="font-display text-sm font-semibold text-white">
                  Live Cross-Platform Runtime Diagnostics
                </h2>
              </div>
              <span className="text-[11px] font-mono text-zinc-400">
                {isTauri ? 'Native Desktop IPC Connected' : 'Web / Android PWA Sandbox'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {checks.map((item) => (
                <div
                  key={item.label}
                  className="nox-glass-subtle px-3.5 py-2.5 flex items-center justify-between gap-3"
                >
                  <span className="text-[11px] text-zinc-400">{item.label}</span>
                  <span
                    className="text-[11px] font-mono text-right"
                    style={{
                      color: item.active ? 'var(--nox-accent-secondary)' : '#A1A1AA',
                    }}
                  >
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Honest Runtime Boundary Notice */}
      <div className="nox-glass p-5 flex items-start gap-3.5">
        <Info className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--nox-accent-secondary)' }} />
        <div className="space-y-1.5 text-xs text-zinc-300 leading-relaxed">
          <p className="font-medium text-white text-sm">
            Why the Windows Native Download is a Source + Build Bundle
          </p>
          <p>
            This server runs in a Linux cloud sandbox without a Windows MSVC toolchain, WiX Toolset, or NSIS compiler, so it cannot compile signed <span className="font-mono">.msi</span> or <span className="font-mono">.exe</span> binaries directly. Extract <span className="font-mono">NOX-Windows-Source-1.0.0.zip</span> on Windows 10/11 and run <span className="font-mono">build-windows.bat</span> to produce native Windows installers, or click <strong>Install Standalone App</strong> for immediate offline desktop use.
          </p>
        </div>
      </div>

      {/* Capability & Verification Matrix */}
      <div className="nox-glass overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-white">
            Implementation & Honesty Verification Matrix
          </h2>
          <span className="text-xs font-mono text-zinc-400">
            Target Spec: i3-10100 · 16 GB · RX 580
          </span>
        </div>

        <div className="divide-y divide-white/10">
          <div className="grid grid-cols-[1.4fr_1fr_1fr] gap-4 px-5 py-2.5 text-[11px] font-medium text-zinc-400">
            <span>Capability</span>
            <span>Web / PWA Execution</span>
            <span>Windows Tauri 2 Native</span>
          </div>

          {capabilityMatrix.map((row) => (
            <div
              key={row.feature}
              className="grid grid-cols-1 md:grid-cols-[1.4fr_1fr_1fr] gap-2 md:gap-4 px-5 py-3 text-xs items-center"
            >
              <div className="flex items-center gap-2 text-white font-medium">
                {row.supported ? (
                  <CheckCircle2
                    className="w-4 h-4 shrink-0"
                    style={{ color: 'var(--nox-accent-secondary)' }}
                  />
                ) : (
                  <Shield className="w-4 h-4 text-zinc-400 shrink-0" />
                )}
                <span>{row.feature}</span>
              </div>
              <span className="font-mono text-[11px] text-zinc-300">{row.webStatus}</span>
              <span
                className="font-mono text-[11px]"
                style={{ color: 'var(--nox-accent-secondary)' }}
              >
                {row.nativeStatus}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Windows Build Commands */}
      <div className="nox-glass p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Monitor className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
          <h2 className="font-display text-sm font-semibold text-white">
            Building the Windows 10 / 11 Installer (.msi & NSIS .exe)
          </h2>
        </div>
        <pre
          className="rounded-xl bg-black border p-4 text-xs font-mono text-zinc-200 overflow-x-auto leading-relaxed"
          style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
        >
{`# Unzip NOX-Windows-Source-1.0.0.zip on Windows 10/11 (Rustup + Node.js 20+ installed)
# Option 1: Double-click build-windows.bat
# Option 2: Run in PowerShell / Terminal:
npm install
npm run build
npx tauri build --target x86_64-pc-windows-msvc`}
        </pre>
      </div>
    </div>
  );
}
