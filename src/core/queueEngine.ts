import { RepeatMode, Track } from '../types/nox';

/**
 * Resolves the ordered list of tracks for the active playback queue.
 * Falls back to the full library if no scoped queue is active or all scoped tracks were removed.
 */
export function resolveQueueTracks(
  allTracks: Track[],
  activeQueueIds: string[] | null
): Track[] {
  if (!activeQueueIds || activeQueueIds.length === 0) {
    return allTracks;
  }
  const byId = new Map(allTracks.map((t) => [t.id, t]));
  const scoped = activeQueueIds
    .map((id) => byId.get(id))
    .filter((t): t is Track => Boolean(t));
  return scoped.length > 0 ? scoped : allTracks;
}

/**
 * Computes the next track ID to play, or 'stop' when repeat is 'off' at the end of the queue.
 */
export function computeNextTrackId(
  queueTracks: Track[],
  currentTrackId: string,
  shuffle: boolean,
  repeatMode: RepeatMode,
  rng: () => number = Math.random
): string | 'stop' | null {
  if (queueTracks.length === 0) return null;

  if (repeatMode === 'one') {
    const exists = queueTracks.some((t) => t.id === currentTrackId);
    return exists ? currentTrackId : queueTracks[0].id;
  }

  const idx = queueTracks.findIndex((t) => t.id === currentTrackId);
  if (shuffle && queueTracks.length > 1) {
    let nextIdx = idx >= 0 ? idx : 0;
    let guard = 0;
    while (nextIdx === idx && guard < 12) {
      nextIdx = Math.floor(rng() * queueTracks.length);
      guard++;
    }
    if (nextIdx === idx) {
      nextIdx = (idx + 1) % queueTracks.length;
    }
    return queueTracks[nextIdx].id;
  }

  if (idx === -1) {
    return queueTracks[0].id;
  }

  const nextIdx = (idx + 1) % queueTracks.length;
  if (nextIdx === 0 && repeatMode === 'off' && idx === queueTracks.length - 1) {
    return 'stop';
  }
  return queueTracks[nextIdx].id;
}

/**
 * Computes the previous track ID inside the active queue.
 */
export function computePrevTrackId(
  queueTracks: Track[],
  currentTrackId: string
): string | null {
  if (queueTracks.length === 0) return null;
  const idx = queueTracks.findIndex((t) => t.id === currentTrackId);
  if (idx === -1) return queueTracks[0].id;
  const prevIdx = (idx - 1 + queueTracks.length) % queueTracks.length;
  return queueTracks[prevIdx].id;
}

/**
 * Immutable helper to reorder track IDs inside a playlist.
 */
export function reorderIds(ids: string[], fromIndex: number, toIndex: number): string[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= ids.length ||
    toIndex >= ids.length ||
    fromIndex === toIndex
  ) {
    return ids;
  }
  const next = [...ids];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Inserts or moves trackId right after currentTrackId in the active playback queue.
 */
export function enqueueTrackNext(
  allTracks: Track[],
  activeQueueIds: string[] | null,
  currentTrackId: string,
  trackId: string
): string[] {
  const baseIds = resolveQueueTracks(allTracks, activeQueueIds).map((t) => t.id);
  const filtered = baseIds.filter((id) => id !== trackId);
  const currentIdx = filtered.indexOf(currentTrackId);
  if (currentIdx === -1) {
    return [trackId, ...filtered];
  }
  const next = [...filtered];
  next.splice(currentIdx + 1, 0, trackId);
  return next;
}

/**
 * Appends or moves trackId to the end of the active playback queue.
 */
export function enqueueTrackLast(
  allTracks: Track[],
  activeQueueIds: string[] | null,
  trackId: string
): string[] {
  const baseIds = resolveQueueTracks(allTracks, activeQueueIds).map((t) => t.id);
  return [...baseIds.filter((id) => id !== trackId), trackId];
}

/**
 * Removes trackId from a custom queue; returns null when no scoped queue remains.
 */
export function removeTrackFromQueue(
  activeQueueIds: string[] | null,
  trackId: string
): string[] | null {
  if (!activeQueueIds) return null;
  const next = activeQueueIds.filter((id) => id !== trackId);
  return next.length > 0 ? next : null;
}

