import { Track } from '../types/nox';

export interface MediaSessionHandlers {
  onPlay: () => void;
  onPause: () => void;
  onPreviousTrack: () => void;
  onNextTrack: () => void;
  onSeekTo: (timeSeconds: number) => void;
  onSeekBy: (deltaSeconds: number) => void;
}

/**
 * Registers Android lockscreen, notification shade, and Bluetooth headset controls
 * via the standard Web Media Session API.
 */
export function bindAndroidMediaSessionHandlers(handlers: MediaSessionHandlers): () => void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
    return () => {};
  }

  const ms = navigator.mediaSession;
  const safeSet = (
    action: MediaSessionAction,
    fn: MediaSessionActionHandler | null
  ) => {
    try {
      ms.setActionHandler(action, fn);
    } catch {
      // Unsupported action in older browsers
    }
  };

  safeSet('play', () => handlers.onPlay());
  safeSet('pause', () => handlers.onPause());
  safeSet('previoustrack', () => handlers.onPreviousTrack());
  safeSet('nexttrack', () => handlers.onNextTrack());
  safeSet('seekto', (details) => {
    if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
      handlers.onSeekTo(Math.max(0, details.seekTime));
    }
  });
  safeSet('seekbackward', (details) => {
    handlers.onSeekBy(-(details.seekOffset || 10));
  });
  safeSet('seekforward', (details) => {
    handlers.onSeekBy(details.seekOffset || 10);
  });

  return () => {
    safeSet('play', null);
    safeSet('pause', null);
    safeSet('previoustrack', null);
    safeSet('nexttrack', null);
    safeSet('seekto', null);
    safeSet('seekbackward', null);
    safeSet('seekforward', null);
  };
}

export function updateAndroidMediaMetadata(
  track: Track | undefined,
  isPlaying: boolean
): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !track) {
    return;
  }
  const ms = navigator.mediaSession;
  ms.playbackState = isPlaying ? 'playing' : 'paused';

  if (typeof MediaMetadata !== 'undefined') {
    const absArt =
      track.artworkUrl.startsWith('http') || track.artworkUrl.startsWith('data:')
        ? track.artworkUrl
        : `${window.location.origin}${track.artworkUrl.startsWith('/') ? '' : '/'}${track.artworkUrl}`;
    ms.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: `${track.album} · NOX Audio`,
      artwork: [
        { src: absArt, sizes: '512x512', type: 'image/jpeg' },
        { src: `${window.location.origin}/pwa-192x192.png`, sizes: '192x192', type: 'image/png' },
        { src: `${window.location.origin}/pwa-512x512.png`, sizes: '512x512', type: 'image/png' },
      ],
    });
  }
}

export function updateAndroidMediaPosition(
  duration: number,
  position: number,
  playbackRate: number
): void {
  if (
    typeof navigator === 'undefined' ||
    !('mediaSession' in navigator) ||
    typeof navigator.mediaSession.setPositionState !== 'function'
  ) {
    return;
  }
  if (!Number.isFinite(duration) || duration <= 0) return;
  try {
    navigator.mediaSession.setPositionState({
      duration,
      playbackRate: Math.max(0.25, playbackRate || 1),
      position: Math.max(0, Math.min(duration, position)),
    });
  } catch {
    // Ignore transient range mismatches while switching tracks
  }
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

/**
 * Keeps Android display awake cleanly while full-screen Visualizer Studio is open.
 */
export async function requestScreenWakeLock(): Promise<WakeLockSentinelLike | null> {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as unknown as {
    wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
  };
  if (!nav.wakeLock) return null;
  try {
    return await nav.wakeLock.request('screen');
  } catch {
    return null;
  }
}
