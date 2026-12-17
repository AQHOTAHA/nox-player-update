import { useState } from 'react';
import { Download, Smartphone, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  const buttonLabel = isIOS
    ? 'Install on iOS'
    : isAndroid
      ? 'Install Android App'
      : 'Install Standalone App';

  return (
    <>
      <button
        onClick={handleClick}
        className={
          compact
            ? 'w-full min-h-[42px] px-3 py-2 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-200 hover:text-white flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0'
            : 'min-h-[44px] px-4 py-2.5 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-100 flex items-center gap-2 transition-colors whitespace-nowrap shrink-0'
        }
      >
        {isIOS || isAndroid ? (
          <Smartphone className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
        ) : (
          <Download className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
        )}
        <span>{buttonLabel}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md nox-glass-elevated p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-base font-semibold text-white">
              {isIOS
                ? 'Install NOX on iPhone / iPad'
                : isAndroid
                  ? 'Install NOX on Android'
                  : 'Install NOX as a Standalone App'}
            </h3>
            {isIOS ? (
              <p className="text-xs text-zinc-300 leading-relaxed">
                1. Tap the <strong>Share</strong> icon in the Safari toolbar.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
            ) : isAndroid ? (
              <div className="space-y-2.5 text-xs text-zinc-300 leading-relaxed">
                <p>
                  Open NOX directly in <strong>Chrome for Android</strong> (outside embedded preview frames) for native Android PWA installation:
                </p>
                <p>
                  1. Tap the Chrome <strong>⋮</strong> menu in the top-right corner.
                  <br />
                  2. Tap <strong>Add to Home screen</strong> &rarr; <strong>Install</strong>.
                  <br />
                  3. NOX launches fullscreen with offline audio library, lockscreen Media Session controls, and home-screen long-press shortcuts.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs text-zinc-300 leading-relaxed">
                <p>
                  Browsers allow one-click PWA installation when NOX is opened directly in a top-level tab (outside an embedded preview frame):
                </p>
                <p>
                  1. Open NOX in its own browser tab (Chrome or Microsoft Edge on Windows 10/11).
                  <br />
                  2. Click the <strong>Install NOX Audio</strong> icon in the right side of the address bar, or open the browser menu and choose <strong>Apps &rarr; Install NOX</strong>.
                </p>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <a
                href="/api/download/nox-source.zip"
                download="NOX-Windows-Source-1.0.0.zip"
                className="px-3.5 py-2 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-200 hover:text-white whitespace-nowrap shrink-0"
              >
                Download Source (.zip)
              </a>
              <button
                onClick={() => setShowGuide(false)}
                className="px-4 py-2 rounded-xl nox-accent-btn text-xs font-medium text-white whitespace-nowrap shrink-0"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      className="fixed bottom-20 md:bottom-24 left-3 md:left-6 z-40 flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium text-white shadow-lg"
      style={{
        backgroundColor: 'rgba(var(--nox-tint-rgb), 0.92)',
        borderColor: 'rgba(var(--nox-secondary-rgb), 0.45)',
      }}
    >
      <WifiOff className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
      <span>Offline Mode — Cached local library and DSP engine active</span>
    </div>
  );
}
