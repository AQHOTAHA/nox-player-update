import { AiMasterHistoryEntry, AppSettings, Playlist, Track, TrackBackupRecord } from '../types/nox';

const DB_NAME = 'nox_audio_environment';
const DB_VERSION = 2;

const STORE_TRACKS = 'tracks';
const STORE_AUDIO_BLOBS = 'audio_blobs';
const STORE_PLAYLISTS = 'playlists';
const STORE_SETTINGS = 'settings';
const STORE_TRACK_BACKUPS = 'track_backups';
const STORE_BACKUP_BLOBS = 'backup_blobs';
const STORE_MASTER_HISTORY = 'master_history';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_TRACKS)) {
        db.createObjectStore(STORE_TRACKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_AUDIO_BLOBS)) {
        db.createObjectStore(STORE_AUDIO_BLOBS);
      }
      if (!db.objectStoreNames.contains(STORE_PLAYLISTS)) {
        db.createObjectStore(STORE_PLAYLISTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS);
      }
      if (!db.objectStoreNames.contains(STORE_TRACK_BACKUPS)) {
        db.createObjectStore(STORE_TRACK_BACKUPS, { keyPath: 'trackId' });
      }
      if (!db.objectStoreNames.contains(STORE_BACKUP_BLOBS)) {
        db.createObjectStore(STORE_BACKUP_BLOBS);
      }
      if (!db.objectStoreNames.contains(STORE_MASTER_HISTORY)) {
        db.createObjectStore(STORE_MASTER_HISTORY, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function loadPersistedTracks(): Promise<Track[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_TRACKS, 'readonly');
      const req = tx.objectStore(STORE_TRACKS).getAll();
      req.onsuccess = () => resolve((req.result as Track[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveTrackRecord(track: Track, audioBuffer?: ArrayBuffer): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const stores = audioBuffer ? [STORE_TRACKS, STORE_AUDIO_BLOBS] : [STORE_TRACKS];
    const tx = db.transaction(stores, 'readwrite');
    tx.objectStore(STORE_TRACKS).put(track);
    if (audioBuffer) {
      tx.objectStore(STORE_AUDIO_BLOBS).put(audioBuffer, track.id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadTrackBlob(trackId: string): Promise<ArrayBuffer | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_AUDIO_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_AUDIO_BLOBS).get(trackId);
      req.onsuccess = () => resolve((req.result as ArrayBuffer) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function verifyLibraryBlobs(tracks: Track[]): Promise<Set<string>> {
  const missingIds = new Set<string>();
  try {
    const db = await openDb();
    const keys: IDBValidKey[] = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_AUDIO_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_AUDIO_BLOBS).getAllKeys();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    const keySet = new Set(keys.map(String));
    for (const track of tracks) {
      if ((!track.isBuiltIn || track.hasMasteredOverride) && !keySet.has(track.id)) {
        missingIds.add(track.id);
      }
    }
  } catch {
    // Ignore storage read failure
  }
  return missingIds;
}

export async function deleteTrackRecord(trackId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(
      [STORE_TRACKS, STORE_AUDIO_BLOBS, STORE_TRACK_BACKUPS, STORE_BACKUP_BLOBS],
      'readwrite'
    );
    tx.objectStore(STORE_TRACKS).delete(trackId);
    tx.objectStore(STORE_AUDIO_BLOBS).delete(trackId);
    tx.objectStore(STORE_TRACK_BACKUPS).delete(trackId);
    tx.objectStore(STORE_BACKUP_BLOBS).delete(trackId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveTrackBackup(
  trackId: string,
  originalTrackMeta: Track,
  originalAudioBuffer: ArrayBuffer | null
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const stores = originalAudioBuffer
      ? [STORE_TRACK_BACKUPS, STORE_BACKUP_BLOBS]
      : [STORE_TRACK_BACKUPS];
    const tx = db.transaction(stores, 'readwrite');
    const record: TrackBackupRecord = {
      trackId,
      originalTrackMeta,
      createdAt: Date.now(),
    };
    tx.objectStore(STORE_TRACK_BACKUPS).put(record);
    if (originalAudioBuffer) {
      tx.objectStore(STORE_BACKUP_BLOBS).put(originalAudioBuffer, trackId);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadTrackBackup(
  trackId: string
): Promise<{ meta: TrackBackupRecord; blob: ArrayBuffer | null } | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_TRACK_BACKUPS, STORE_BACKUP_BLOBS], 'readonly');
      const metaReq = tx.objectStore(STORE_TRACK_BACKUPS).get(trackId);
      const blobReq = tx.objectStore(STORE_BACKUP_BLOBS).get(trackId);
      let meta: TrackBackupRecord | undefined;
      let blob: ArrayBuffer | undefined;
      metaReq.onsuccess = () => {
        meta = metaReq.result as TrackBackupRecord | undefined;
      };
      blobReq.onsuccess = () => {
        blob = blobReq.result as ArrayBuffer | undefined;
      };
      tx.oncomplete = () => {
        if (!meta) resolve(null);
        else resolve({ meta, blob: blob || null });
      };
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    return null;
  }
}

export async function deleteTrackBackup(trackId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_TRACK_BACKUPS, STORE_BACKUP_BLOBS], 'readwrite');
    tx.objectStore(STORE_TRACK_BACKUPS).delete(trackId);
    tx.objectStore(STORE_BACKUP_BLOBS).delete(trackId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function removeOverriddenTrackBlob(trackId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIO_BLOBS, 'readwrite');
    tx.objectStore(STORE_AUDIO_BLOBS).delete(trackId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadMasterHistory(): Promise<AiMasterHistoryEntry[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_MASTER_HISTORY, 'readonly');
      const req = tx.objectStore(STORE_MASTER_HISTORY).getAll();
      req.onsuccess = () => {
        const rows = (req.result as AiMasterHistoryEntry[]) || [];
        rows.sort((a, b) => b.timestamp - a.timestamp);
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveMasterHistoryEntry(entry: AiMasterHistoryEntry): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_MASTER_HISTORY, 'readwrite');
    tx.objectStore(STORE_MASTER_HISTORY).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearMasterHistory(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_MASTER_HISTORY, 'readwrite');
    tx.objectStore(STORE_MASTER_HISTORY).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadPlaylists(): Promise<Playlist[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PLAYLISTS, 'readonly');
      const req = tx.objectStore(STORE_PLAYLISTS).getAll();
      req.onsuccess = () => resolve((req.result as Playlist[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function savePlaylist(playlist: Playlist): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PLAYLISTS, 'readwrite');
    tx.objectStore(STORE_PLAYLISTS).put(playlist);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deletePlaylist(playlistId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PLAYLISTS, 'readwrite');
    tx.objectStore(STORE_PLAYLISTS).delete(playlistId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadPersistedSettings(): Promise<Partial<AppSettings> | null> {
  try {
    const db = await openDb();
    const fromIdb = await new Promise<Partial<AppSettings> | null>((resolve, reject) => {
      const tx = db.transaction(STORE_SETTINGS, 'readonly');
      const req = tx.objectStore(STORE_SETTINGS).get('user_settings');
      req.onsuccess = () => resolve((req.result as Partial<AppSettings>) || null);
      req.onerror = () => reject(req.error);
    });
    if (fromIdb) return fromIdb;
  } catch {
    // Fall through to localStorage backup
  }

  try {
    const raw = localStorage.getItem('nox_settings_fallback');
    if (raw) return JSON.parse(raw) as Partial<AppSettings>;
  } catch {
    // Ignore storage read error
  }
  return null;
}

export async function savePersistedSettings(settings: AppSettings): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SETTINGS, 'readwrite');
      tx.objectStore(STORE_SETTINGS).put(settings, 'user_settings');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    try {
      localStorage.setItem('nox_settings_fallback', JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }
}

export async function clearPlaybackHistoryTimestamps(): Promise<void> {
  try {
    const db = await openDb();
    const tracks = await loadPersistedTracks();
    if (tracks.length === 0) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_TRACKS, 'readwrite');
      const store = tx.objectStore(STORE_TRACKS);
      for (const track of tracks) {
        if (track.lastPlayedAt !== undefined) {
          const cleaned = { ...track };
          delete cleaned.lastPlayedAt;
          store.put(cleaned);
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage clear errors on unload
  }
}

export interface NoxStorageSummary {
  trackCount: number;
  audioBlobCount: number;
  audioBytes: number;
  backupCount: number;
  backupBytes: number;
  playlistCount: number;
  masterHistoryCount: number;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
}

export async function getNoxStorageSummary(): Promise<NoxStorageSummary> {
  const empty: NoxStorageSummary = {
    trackCount: 0,
    audioBlobCount: 0,
    audioBytes: 0,
    backupCount: 0,
    backupBytes: 0,
    playlistCount: 0,
    masterHistoryCount: 0,
    browserUsageBytes: null,
    browserQuotaBytes: null,
  };

  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(
        [
          STORE_TRACKS,
          STORE_AUDIO_BLOBS,
          STORE_TRACK_BACKUPS,
          STORE_BACKUP_BLOBS,
          STORE_PLAYLISTS,
          STORE_MASTER_HISTORY,
        ],
        'readonly'
      );

      const tracksReq = tx.objectStore(STORE_TRACKS).count();
      const playlistsReq = tx.objectStore(STORE_PLAYLISTS).count();
      const backupsReq = tx.objectStore(STORE_TRACK_BACKUPS).count();
      const historyReq = tx.objectStore(STORE_MASTER_HISTORY).count();
      const audioBlobsReq = tx.objectStore(STORE_AUDIO_BLOBS).getAll();
      const backupBlobsReq = tx.objectStore(STORE_BACKUP_BLOBS).getAll();

      tracksReq.onsuccess = () => {
        empty.trackCount = tracksReq.result || 0;
      };
      playlistsReq.onsuccess = () => {
        empty.playlistCount = playlistsReq.result || 0;
      };
      backupsReq.onsuccess = () => {
        empty.backupCount = backupsReq.result || 0;
      };
      historyReq.onsuccess = () => {
        empty.masterHistoryCount = historyReq.result || 0;
      };
      audioBlobsReq.onsuccess = () => {
        const list = (audioBlobsReq.result as unknown[]) || [];
        empty.audioBlobCount = list.length;
        empty.audioBytes = list.reduce<number>(
          (sum, buf) => sum + (buf instanceof ArrayBuffer ? buf.byteLength : 0),
          0
        );
      };
      backupBlobsReq.onsuccess = () => {
        const list = (backupBlobsReq.result as unknown[]) || [];
        empty.backupBytes = list.reduce<number>(
          (sum, buf) => sum + (buf instanceof ArrayBuffer ? buf.byteLength : 0),
          0
        );
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IDB read failure in restricted environments
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') empty.browserUsageBytes = est.usage;
      if (typeof est.quota === 'number') empty.browserQuotaBytes = est.quota;
    }
  } catch {
    // Ignore storage estimate failure
  }

  return empty;
}

