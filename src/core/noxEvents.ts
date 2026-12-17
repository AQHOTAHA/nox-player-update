export type NoxCoreEvent =
  | { type: 'playback:track'; trackId: string; title: string; artist: string }
  | { type: 'adaptive:profile'; profileName: string }
  | { type: 'track:replaced'; trackId: string; sampleRate: number; bitsPerSample: 16 | 24 | 32 }
  | { type: 'track:restored'; trackId: string }
  | { type: 'ai:mastered'; trackId: string; replacedInLibrary: boolean; replacedDiskFile: boolean }
  | { type: 'library:integrity'; missingCount: number; checkedAt: number }
  | { type: 'library:duplicates'; skippedCount: number }
  | { type: 'runtime:error'; scope: string; message: string };

type NoxEventListener = (event: NoxCoreEvent) => void;

class NoxEventBus {
  private listeners = new Set<NoxEventListener>();
  private recentEvents: (NoxCoreEvent & { ts: number })[] = [];

  public emit(event: NoxCoreEvent): void {
    this.recentEvents.unshift({ ...event, ts: Date.now() });
    if (this.recentEvents.length > 40) {
      this.recentEvents.length = 40;
    }
    this.listeners.forEach((listener) => {
      try {
        listener(event);
      } catch {
        // Isolate subscriber errors from core dispatch
      }
    });
  }

  public subscribe(listener: NoxEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getRecentEvents(): (NoxCoreEvent & { ts: number })[] {
    return [...this.recentEvents];
  }
}

export const noxEvents = new NoxEventBus();
