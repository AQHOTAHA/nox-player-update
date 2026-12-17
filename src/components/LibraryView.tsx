import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Download,
  FileAudio,
  FolderOpen,
  Heart,
  ListMusic,
  ListPlus,
  Music2,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { downloadTrackAudioFile } from '../audio/wavExport';
import { formatLyricsToLrc, parseLrcText } from '../core/libraryEngine';
import { Playlist, Track } from '../types/nox';
import { BloodDripEdge } from './BloodDripLayer';

interface LibraryViewProps {
  tracks: Track[];
  playlists: Playlist[];
  queueTracks: Track[];
  hasCustomQueue: boolean;
  currentTrackId: string;
  isPlaying: boolean;
  currentTime: number;
  importNotice: string | null;
  onDismissImportNotice: () => void;
  onPlayTrack: (trackId: string, queueIds?: string[] | null) => void;
  onToggleFavorite: (trackId: string) => void;
  onImportFiles: (
    files: FileList | File[],
    onProgress?: (done: number, total: number, fileName: string) => void
  ) => Promise<void>;
  onDeleteTrack: (trackId: string) => void;
  onUpdateTrackMetadata?: (
    trackId: string,
    patch: Partial<Pick<Track, 'title' | 'artist' | 'album' | 'replayGainDb' | 'lyrics'>>
  ) => Promise<void>;
  onRestoreOriginalTrack: (trackId: string) => Promise<void>;
  onVerifyIntegrity: () => Promise<number>;
  onCreatePlaylist: (name: string, description: string) => void;
  onRenamePlaylist?: (playlistId: string, name: string, description?: string) => Promise<void>;
  onAddTrackToPlaylist: (playlistId: string, trackId: string) => void;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  onReorderPlaylistTrack?: (playlistId: string, fromIndex: number, toIndex: number) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onPlayNextInQueue?: (trackId: string) => void;
  onAddToQueue?: (trackId: string) => void;
  onRemoveFromQueue?: (trackId: string) => void;
  onReorderQueue?: (fromIndex: number, toIndex: number) => void;
  onClearQueue?: () => void;
  lowResourceMode?: boolean;
}

type LibraryFilter =
  | 'all'
  | 'favorites'
  | 'recent'
  | 'most_played'
  | 'ai_mastered'
  | 'hires'
  | 'playlists';
type SortKey = 'added' | 'title' | 'artist' | 'album' | 'duration' | 'plays';
type AsideTab = 'lyrics' | 'queue';

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatListeningDuration(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec <= 0) return '0m';
  const mins = Math.floor(totalSec / 60);
  const hrs = Math.floor(mins / 60);
  if (hrs > 0) return `${hrs}h ${mins % 60}m`;
  return `${mins}m`;
}

async function collectDroppedFiles(dt: DataTransfer): Promise<File[]> {
  const items = dt.items ? Array.from(dt.items) : [];
  const entries = items
    .map((item) =>
      (item as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null })
        .webkitGetAsEntry?.()
    )
    .filter((entry): entry is FileSystemEntry => Boolean(entry));

  if (entries.length === 0) {
    return Array.from(dt.files || []);
  }

  const collected: File[] = [];

  async function walk(entry: FileSystemEntry, prefix = ''): Promise<void> {
    if (entry.isFile) {
      const file = await new Promise<File | null>((resolve) => {
        (entry as FileSystemFileEntry).file(
          (f) => resolve(f),
          () => resolve(null)
        );
      });
      if (file) {
        if (prefix && !file.webkitRelativePath) {
          try {
            Object.defineProperty(file, 'webkitRelativePath', {
              value: `${prefix}/${file.name}`,
              configurable: true,
            });
          } catch {
            // Ignore read-only webkitRelativePath on strict runtimes
          }
        }
        collected.push(file);
      }
      return;
    }

    if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
      while (true) {
        const batch = await new Promise<FileSystemEntry[]>((resolve) => {
          reader.readEntries(
            (res) => resolve(res),
            () => resolve([])
          );
        });
        if (!batch.length) break;
        for (const child of batch) {
          await walk(child, nextPrefix);
        }
      }
    }
  }

  for (const entry of entries) {
    await walk(entry);
  }
  return collected.length > 0 ? collected : Array.from(dt.files || []);
}

export function LibraryView({
  tracks,
  playlists,
  queueTracks,
  hasCustomQueue,
  currentTrackId,
  isPlaying,
  currentTime,
  importNotice,
  onDismissImportNotice,
  onPlayTrack,
  onToggleFavorite,
  onImportFiles,
  onDeleteTrack,
  onUpdateTrackMetadata,
  onRestoreOriginalTrack,
  onVerifyIntegrity,
  onCreatePlaylist,
  onRenamePlaylist,
  onAddTrackToPlaylist,
  onRemoveTrackFromPlaylist,
  onReorderPlaylistTrack,
  onDeletePlaylist,
  onPlayNextInQueue,
  onAddToQueue,
  onRemoveFromQueue,
  onReorderQueue,
  onClearQueue,
  lowResourceMode = false,
}: LibraryViewProps) {
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [sortBy, setSortBy] = useState<SortKey>('added');
  const [sortAsc, setSortAsc] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [editingPlaylistName, setEditingPlaylistName] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    done: number;
    total: number;
    fileName: string;
  } | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [integrityNote, setIntegrityNote] = useState<string | null>(null);
  const [showAside, setShowAside] = useState(true);
  const [asideTab, setAsideTab] = useState<AsideTab>('lyrics');
  const [playlistMenuTrackId, setPlaylistMenuTrackId] = useState<string | null>(null);
  const [editingTrack, setEditingTrack] = useState<Track | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editArtist, setEditArtist] = useState('');
  const [editAlbum, setEditAlbum] = useState('');
  const [editReplayGain, setEditReplayGain] = useState('0');
  const [editLyricsText, setEditLyricsText] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const currentTrack = tracks.find((t) => t.id === currentTrackId) || tracks[0];

  useEffect(() => {
    if (!playlistMenuTrackId) return;
    const handlePointer = (e: PointerEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setPlaylistMenuTrackId(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPlaylistMenuTrackId(null);
    };
    window.addEventListener('pointerdown', handlePointer);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('pointerdown', handlePointer);
      window.removeEventListener('keydown', handleKey);
    };
  }, [playlistMenuTrackId]);

  const stats = useMemo(() => {
    let totalPlays = 0;
    let totalListenSec = 0;
    let masteredCount = 0;
    let missingCount = 0;
    let favoritesCount = 0;
    let hiresCount = 0;
    let recentCount = 0;
    for (const t of tracks) {
      totalPlays += t.playCount || 0;
      totalListenSec += t.totalListenSec || 0;
      if (t.hasMasteredOverride) masteredCount++;
      if (t.isMissingBlob) missingCount++;
      if (t.isFavorite) favoritesCount++;
      if ((t.sampleRate || 0) >= 88200) hiresCount++;
      if (t.lastPlayedAt) recentCount++;
    }
    return {
      totalPlays,
      totalListenSec,
      masteredCount,
      missingCount,
      favoritesCount,
      hiresCount,
      recentCount,
    };
  }, [tracks]);

  const filteredTracks = useMemo(() => {
    let list = [...tracks];

    if (filter === 'favorites') {
      list = list.filter((t) => t.isFavorite);
    } else if (filter === 'recent') {
      list = list
        .filter((t) => Boolean(t.lastPlayedAt))
        .sort((a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0));
    } else if (filter === 'most_played') {
      list = list
        .filter((t) => (t.playCount || 0) > 0)
        .sort((a, b) => (b.playCount || 0) - (a.playCount || 0));
    } else if (filter === 'ai_mastered') {
      list = list.filter((t) => Boolean(t.hasMasteredOverride));
    } else if (filter === 'hires') {
      list = list.filter((t) => (t.sampleRate || 0) >= 88200);
    } else if (filter === 'playlists' && selectedPlaylistId) {
      const pl = playlists.find((p) => p.id === selectedPlaylistId);
      if (pl) {
        const byId = new Map(list.map((t) => [t.id, t]));
        list = pl.trackIds
          .map((id) => byId.get(id))
          .filter((t): t is Track => Boolean(t));
      }
    }

    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.album.toLowerCase().includes(q) ||
          t.format.toLowerCase().includes(q)
      );
    }

    if (
      filter !== 'recent' &&
      filter !== 'most_played' &&
      !(filter === 'playlists' && selectedPlaylistId)
    ) {
      const dir = sortAsc ? 1 : -1;
      list.sort((a, b) => {
        if (sortBy === 'title') {
          return (sortAsc ? 1 : -1) * a.title.localeCompare(b.title);
        }
        if (sortBy === 'artist') {
          return (sortAsc ? 1 : -1) * a.artist.localeCompare(b.artist);
        }
        if (sortBy === 'album') {
          return (sortAsc ? 1 : -1) * a.album.localeCompare(b.album);
        }
        if (sortBy === 'duration') return dir * (a.duration - b.duration);
        if (sortBy === 'plays') return dir * ((a.playCount || 0) - (b.playCount || 0));
        return dir * (a.addedAt - b.addedAt);
      });
    }

    return list;
  }, [tracks, filter, sortBy, sortAsc, search, selectedPlaylistId, playlists]);

  const activeSelectedPlaylist =
    filter === 'playlists' && selectedPlaylistId
      ? playlists.find((p) => p.id === selectedPlaylistId) || null
      : null;

  const visibleQueueIds = useMemo(() => filteredTracks.map((t) => t.id), [filteredTracks]);

  const handleFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    setImporting(true);
    setImportProgress({ done: 0, total: files.length, fileName: '' });
    try {
      await onImportFiles(files, (done, total, fileName) => {
        setImportProgress({ done, total, fileName });
      });
    } finally {
      setImporting(false);
      setImportProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (folderInputRef.current) folderInputRef.current.value = '';
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = await collectDroppedFiles(e.dataTransfer);
    if (files.length > 0) {
      await handleFiles(files);
    }
  };

  const handleVerifyIntegrity = async () => {
    setVerifying(true);
    try {
      const missing = await onVerifyIntegrity();
      setIntegrityNote(
        missing === 0
          ? 'All local audio blobs and backups in IndexedDB passed integrity check.'
          : `${missing} local track${missing === 1 ? '' : 's'} missing stored audio data in IndexedDB.`
      );
    } finally {
      setVerifying(false);
    }
  };

  const openMetadataEditor = (track: Track) => {
    setEditingTrack(track);
    setEditTitle(track.title);
    setEditArtist(track.artist);
    setEditAlbum(track.album);
    setEditReplayGain(String(track.replayGainDb ?? 0));
    setEditLyricsText(formatLyricsToLrc(track.lyrics));
    setPlaylistMenuTrackId(null);
  };

  const handleSaveMetadata = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTrack || !onUpdateTrackMetadata) return;
    setSavingMeta(true);
    try {
      const parsedGain = Number(editReplayGain);
      const safeGain = Number.isFinite(parsedGain)
        ? Math.max(-18, Math.min(12, parsedGain))
        : 0;
      const parsedLyrics = parseLrcText(editLyricsText);
      await onUpdateTrackMetadata(editingTrack.id, {
        title: editTitle.trim() || editingTrack.title,
        artist: editArtist.trim() || editingTrack.artist,
        album: editAlbum.trim() || editingTrack.album,
        replayGainDb: safeGain,
        lyrics: parsedLyrics.length > 0 ? parsedLyrics : undefined,
      });
      setEditingTrack(null);
    } finally {
      setSavingMeta(false);
    }
  };

  const activeLyricIndex = useMemo(() => {
    if (!currentTrack?.lyrics?.length) return -1;
    let idx = 0;
    for (let i = 0; i < currentTrack.lyrics.length; i++) {
      if (currentTime >= currentTrack.lyrics[i].time) idx = i;
    }
    return idx;
  }, [currentTrack, currentTime]);

  const filterTabs: { id: LibraryFilter; label: string; count?: number }[] = [
    { id: 'all', label: 'All Tracks', count: tracks.length },
    { id: 'favorites', label: 'Favorites', count: stats.favoritesCount },
    { id: 'most_played', label: 'Most Played' },
    { id: 'recent', label: 'Recently Played', count: stats.recentCount },
    { id: 'ai_mastered', label: 'AI Mastered', count: stats.masteredCount },
    { id: 'hires', label: 'Hi-Res 96k+', count: stats.hiresCount },
    { id: 'playlists', label: 'Playlists', count: playlists.length },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Local Import Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">Local Music Library</h1>
          <p className="text-sm text-zinc-400 mt-1">
            {tracks.length} tracks · {stats.masteredCount} AI mastered · {stats.totalPlays} plays ({formatListeningDuration(stats.totalListenSec)})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".mp3,.wav,.flac,.aac,.m4a,.ogg,.opus,audio/*"
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            webkitdirectory=""
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />

          <button
            onClick={() => {
              setShowAside(true);
              setAsideTab('queue');
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition-colors ${
              showAside && asideTab === 'queue'
                ? 'nox-active-surface text-white'
                : 'nox-glass-subtle text-zinc-100'
            }`}
          >
            <ListMusic className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
            <span>Up Next ({queueTracks.length})</span>
          </button>

          <button
            onClick={handleVerifyIntegrity}
            disabled={verifying}
            className="px-3.5 py-2 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
            <span>{verifying ? 'Checking...' : 'Verify Integrity'}</span>
          </button>

          <button
            onClick={() => folderInputRef.current?.click()}
            disabled={importing}
            className="px-4 py-2 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-100 flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <FolderOpen className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
            <span>Scan Folder</span>
          </button>

          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
            className="px-4 py-2 rounded-xl nox-accent-btn text-xs font-medium text-white flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Upload className="w-4 h-4" />
            <span>
              {importing && importProgress
                ? `Importing ${Math.min(importProgress.done + 1, importProgress.total)}/${importProgress.total}`
                : importing
                  ? 'Decoding Audio...'
                  : 'Import Audio Files'}
            </span>
          </button>
        </div>
      </div>

      {/* Notices: Duplicate Import / Missing File Integrity / Progress */}
      {(importProgress || importNotice || integrityNote || stats.missingCount > 0) && (
        <div
          className="rounded-xl px-4 py-3 border text-xs text-zinc-200 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'rgba(var(--nox-tint-rgb), 0.36)',
            borderColor: 'rgba(var(--nox-secondary-rgb), 0.42)',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            {stats.missingCount > 0 && !importProgress ? (
              <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--nox-accent-secondary)' }} />
            ) : (
              <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--nox-accent-secondary)' }} />
            )}
            <span className="truncate">
              {importProgress
                ? `Decoding audio (${importProgress.done}/${importProgress.total})${
                    importProgress.fileName ? `: ${importProgress.fileName}` : '...'
                  }`
                : importNotice ||
                  integrityNote ||
                  `${stats.missingCount} track(s) are missing their stored audio blob.`}
            </span>
          </div>
          {!importProgress && (importNotice || integrityNote) && (
            <button
              onClick={() => {
                onDismissImportNotice();
                setIntegrityNote(null);
              }}
              className="text-[11px] text-zinc-400 hover:text-white shrink-0"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* Drag & Drop Surface */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className="rounded-2xl px-5 py-3.5 border border-dashed transition-colors flex flex-wrap items-center justify-between gap-3"
        style={{
          borderColor: isDragging
            ? 'var(--nox-accent-secondary)'
            : 'rgba(var(--nox-accent-rgb), 0.35)',
          backgroundColor: isDragging
            ? 'rgba(var(--nox-accent-rgb), 0.16)'
            : 'rgba(var(--nox-tint-rgb), 0.18)',
        }}
      >
        <div className="flex items-center gap-3 text-xs text-zinc-300">
          <FileAudio className="w-4 h-4 shrink-0" style={{ color: 'var(--nox-accent-secondary)' }} />
          <span>
            Drop local audio files or folders here for duplicate-checked IndexedDB storage. Original files on disk remain untouched unless explicitly replaced in AI Master.
          </span>
        </div>
        <button
          onClick={() => setShowAside((v) => !v)}
          className="text-xs hover:underline whitespace-nowrap shrink-0 transition-colors"
          style={{ color: 'var(--nox-accent-secondary)' }}
        >
          {showAside ? 'Hide Side Panel' : 'Show Lyrics & Queue'}
        </button>
      </div>

      {/* Smart Collections & Filter + Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          className="flex flex-wrap items-center gap-1 p-1 rounded-xl border"
          style={{
            backgroundColor: 'rgba(var(--nox-bg-rgb), 0.85)',
            borderColor: 'rgba(var(--nox-accent-rgb), 0.35)',
          }}
        >
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                filter === tab.id
                  ? 'nox-active-surface text-white'
                  : 'border-transparent text-zinc-400 hover:text-white'
              }`}
            >
              {tab.label}
              {typeof tab.count === 'number' ? ` (${tab.count})` : ''}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5 flex-1 sm:flex-initial justify-end">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, artist, album, format"
              className="w-full pl-9 pr-8 py-2 rounded-xl bg-black/75 border text-xs text-white placeholder:text-zinc-500 focus:outline-none"
              style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={sortBy}
            onChange={(e) => {
              const next = e.target.value as SortKey;
              setSortBy(next);
              if (next === 'title' || next === 'artist' || next === 'album') {
                setSortAsc(true);
              } else {
                setSortAsc(false);
              }
            }}
            aria-label="Sort tracks"
            className="px-3 py-2 rounded-xl bg-black/75 border text-xs text-zinc-200 focus:outline-none"
            style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
          >
            <option value="added" className="bg-black text-zinc-100">Sort: Recently Added</option>
            <option value="plays" className="bg-black text-zinc-100">Sort: Most Played</option>
            <option value="title" className="bg-black text-zinc-100">Sort: Title</option>
            <option value="artist" className="bg-black text-zinc-100">Sort: Artist</option>
            <option value="album" className="bg-black text-zinc-100">Sort: Album</option>
            <option value="duration" className="bg-black text-zinc-100">Sort: Duration</option>
          </select>

          <button
            onClick={() => setSortAsc((v) => !v)}
            title={sortAsc ? 'Sort Ascending' : 'Sort Descending'}
            aria-label={sortAsc ? 'Sort ascending' : 'Sort descending'}
            className="px-2.5 py-2 rounded-xl bg-black/75 border text-xs text-zinc-300 hover:text-white flex items-center gap-1 whitespace-nowrap shrink-0"
            style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            <span>{sortAsc ? 'Asc' : 'Desc'}</span>
          </button>
        </div>
      </div>

      {/* Playlists Management Strip when Playlists tab active */}
      {filter === 'playlists' && (
        <div className="nox-glass p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {playlists.length === 0 && (
                <span className="text-xs text-zinc-400">No playlists created yet.</span>
              )}
              {playlists.map((pl) => (
                <div key={pl.id} className="flex items-center gap-1">
                  <button
                    onClick={() => {
                      setSelectedPlaylistId(selectedPlaylistId === pl.id ? null : pl.id);
                      setEditingPlaylistId(null);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                      selectedPlaylistId === pl.id
                        ? 'nox-active-surface text-white'
                        : 'bg-black/60 border-white/10 text-zinc-300 hover:text-white'
                    }`}
                  >
                    {pl.name} ({pl.trackIds.length})
                  </button>
                  {onRenamePlaylist && (
                    <button
                      onClick={() => {
                        setEditingPlaylistId(pl.id);
                        setEditingPlaylistName(pl.name);
                        setSelectedPlaylistId(pl.id);
                      }}
                      title="Rename playlist"
                      aria-label={`Rename ${pl.name}`}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-white transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    onClick={() => {
                      if (selectedPlaylistId === pl.id) setSelectedPlaylistId(null);
                      if (editingPlaylistId === pl.id) setEditingPlaylistId(null);
                      onDeletePlaylist(pl.id);
                    }}
                    title="Delete playlist"
                    aria-label={`Delete ${pl.name}`}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-white transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newPlaylistName.trim()) return;
                onCreatePlaylist(newPlaylistName.trim(), 'Custom local playlist');
                setNewPlaylistName('');
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="New playlist name"
                className="px-3 py-1.5 rounded-lg bg-black/75 border text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg nox-accent-btn text-xs font-medium text-white flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create</span>
              </button>
            </form>
          </div>

          {editingPlaylistId && onRenamePlaylist && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!editingPlaylistName.trim()) return;
                await onRenamePlaylist(editingPlaylistId, editingPlaylistName.trim());
                setEditingPlaylistId(null);
              }}
              className="pt-3 border-t border-white/10 flex flex-wrap items-center gap-2 text-xs"
            >
              <span className="text-zinc-400">Rename playlist:</span>
              <input
                type="text"
                value={editingPlaylistName}
                onChange={(e) => setEditingPlaylistName(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-black/75 border text-xs text-white focus:outline-none"
                style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.45)' }}
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg nox-accent-btn text-xs font-medium text-white flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save Name</span>
              </button>
              <button
                type="button"
                onClick={() => setEditingPlaylistId(null)}
                className="px-3 py-1.5 rounded-lg nox-glass-subtle text-xs text-zinc-300 hover:text-white"
              >
                Cancel
              </button>
            </form>
          )}

          {activeSelectedPlaylist && activeSelectedPlaylist.trackIds.length > 0 && (
            <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-zinc-400">
                Playlist order active ({activeSelectedPlaylist.trackIds.length} track
                {activeSelectedPlaylist.trackIds.length === 1 ? '' : 's'})
              </span>
              <button
                onClick={() =>
                  onPlayTrack(visibleQueueIds[0] || activeSelectedPlaylist.trackIds[0], visibleQueueIds)
                }
                className="px-3.5 py-1.5 rounded-lg nox-accent-btn text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Play Playlist</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Content Split: Track Table + Active Track Lyrics & Up Next Queue */}
      <div className={`grid gap-6 ${showAside ? 'lg:grid-cols-[1fr_340px]' : 'grid-cols-1'}`}>
        <div className="nox-glass overflow-visible">
          {filteredTracks.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-3">
              <Music2
                className="w-8 h-8 mx-auto"
                style={{ color: 'rgba(var(--nox-accent-rgb), 0.65)' }}
              />
              <p className="text-sm font-medium text-zinc-200">No matching tracks in this view</p>
              <p className="text-xs text-zinc-400">
                Import local audio files or clear your current smart collection filter.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/5">
              <div className="grid grid-cols-[44px_1fr_auto] sm:grid-cols-[44px_1fr_140px_76px_176px] items-center px-4 py-2.5 text-[11px] text-zinc-400 font-medium">
                <span></span>
                <span>Track</span>
                <span className="hidden sm:block">Format</span>
                <span className="hidden sm:block text-right">Duration</span>
                <span className="text-right">Actions</span>
              </div>

              {filteredTracks.map((track, rowIndex) => {
                const active = track.id === currentTrackId;
                const playQueueArg = filter === 'all' && !search.trim() ? null : visibleQueueIds;
                const playlistIndex = activeSelectedPlaylist
                  ? activeSelectedPlaylist.trackIds.indexOf(track.id)
                  : -1;
                const isMenuOpen = playlistMenuTrackId === track.id;

                return (
                  <div
                    key={track.id}
                    className={`grid grid-cols-[44px_1fr_auto] sm:grid-cols-[44px_1fr_140px_76px_176px] items-center px-4 py-2.5 transition-colors ${
                      active ? '' : 'hover:bg-white/[0.03]'
                    }`}
                    style={
                      active
                        ? {
                            background:
                              'linear-gradient(90deg, rgba(var(--nox-accent-rgb), 0.24) 0%, rgba(var(--nox-tint-rgb), 0.2) 55%, transparent 100%)',
                          }
                        : undefined
                    }
                  >
                    <button
                      onClick={() => onPlayTrack(track.id, playQueueArg)}
                      aria-label={active && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                      className="relative w-9 h-9 rounded-lg overflow-hidden group shrink-0 border"
                      style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.45)' }}
                    >
                      <img
                        src={track.artworkUrl}
                        alt={track.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <span
                        className={`absolute inset-0 bg-black/65 flex items-center justify-center transition-opacity ${
                          active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {active && isPlaying ? (
                          <Pause className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
                        ) : (
                          <Play className="w-3.5 h-3.5 text-white ml-0.5" />
                        )}
                      </span>
                    </button>

                    <button
                      onClick={() => onPlayTrack(track.id, playQueueArg)}
                      className="min-w-0 text-left px-3 flex items-center gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-medium truncate ${active ? 'text-white' : 'text-zinc-200'}`}>
                          {track.title}
                        </p>
                        <p className="text-xs text-zinc-400 truncate">
                          {track.artist} · {track.album}
                          {(track.playCount || 0) > 0 ? ` · ${track.playCount} plays` : ''}
                          {track.hasMasteredOverride ? ' · AI Mastered' : ''}
                          {track.isMissingBlob ? ' · Missing Blob' : ''}
                        </p>
                      </div>
                      {active && isPlaying && (
                        <div className="hidden sm:flex items-end gap-[2px] h-3 shrink-0">
                          <span
                            className="w-[2px] h-2.5 rounded-full nox-eq-bar"
                            style={{ backgroundColor: 'var(--nox-accent-secondary)', animationDelay: '0s' }}
                          />
                          <span
                            className="w-[2px] h-3 rounded-full nox-eq-bar"
                            style={{ backgroundColor: 'var(--nox-accent-secondary)', animationDelay: '0.2s' }}
                          />
                          <span
                            className="w-[2px] h-2 rounded-full nox-eq-bar"
                            style={{ backgroundColor: 'var(--nox-accent-secondary)', animationDelay: '0.4s' }}
                          />
                        </div>
                      )}
                    </button>

                    <span className="hidden sm:block text-xs font-mono text-zinc-400 truncate">
                      {track.format}
                    </span>

                    <span className="hidden sm:block text-xs font-mono text-zinc-300 text-right tabular-nums">
                      {formatTime(track.duration)}
                    </span>

                    <div
                      ref={isMenuOpen ? menuContainerRef : undefined}
                      className="flex items-center justify-end gap-0.5 relative"
                    >
                      {activeSelectedPlaylist && onReorderPlaylistTrack && playlistIndex !== -1 && !search.trim() && (
                        <>
                          <button
                            onClick={() =>
                              onReorderPlaylistTrack(
                                activeSelectedPlaylist.id,
                                playlistIndex,
                                playlistIndex - 1
                              )
                            }
                            disabled={rowIndex === 0}
                            aria-label="Move track up in playlist"
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 disabled:opacity-25 transition-colors"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() =>
                              onReorderPlaylistTrack(
                                activeSelectedPlaylist.id,
                                playlistIndex,
                                playlistIndex + 1
                              )
                            }
                            disabled={rowIndex === filteredTracks.length - 1}
                            aria-label="Move track down in playlist"
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 disabled:opacity-25 transition-colors"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}

                      {track.hasBackup && (
                        <button
                          onClick={() => onRestoreOriginalTrack(track.id)}
                          title="Restore unmastered original backup"
                          aria-label={`Restore original ${track.title}`}
                          className="p-1.5 rounded-lg text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
                        </button>
                      )}

                      <button
                        onClick={() => onToggleFavorite(track.id)}
                        aria-label="Toggle favorite"
                        className="p-1.5 rounded-lg hover:bg-white/10 transition-colors"
                      >
                        <Heart
                          className="w-3.5 h-3.5 transition-colors"
                          style={
                            track.isFavorite
                              ? { fill: 'var(--nox-accent-primary)', color: 'var(--nox-accent-secondary)' }
                              : { color: '#A1A1AA' }
                          }
                        />
                      </button>

                      <button
                        onClick={() =>
                          setPlaylistMenuTrackId(isMenuOpen ? null : track.id)
                        }
                        aria-label="Queue, metadata, and playlist options"
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                      >
                        <ListPlus className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => downloadTrackAudioFile(track)}
                        title={
                          track.hasMasteredOverride
                            ? 'Download AI Mastered WAV'
                            : track.isBuiltIn
                              ? 'Download 48 kHz WAV'
                              : 'Download audio file'
                        }
                        aria-label={`Download ${track.title}`}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>

                      {!track.isBuiltIn && (
                        <button
                          onClick={() => onDeleteTrack(track.id)}
                          aria-label="Remove from library"
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {isMenuOpen && (
                        <div className="absolute right-0 top-9 z-30 w-56 nox-glass-elevated p-2 space-y-1">
                          {(onPlayNextInQueue || onAddToQueue || onUpdateTrackMetadata) && (
                            <div className="space-y-0.5 pb-1.5 border-b border-white/10">
                              {onPlayNextInQueue && (
                                <button
                                  onClick={() => {
                                    onPlayNextInQueue(track.id);
                                    setShowAside(true);
                                    setAsideTab('queue');
                                    setPlaylistMenuTrackId(null);
                                  }}
                                  className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-zinc-100 hover:bg-white/10 flex items-center justify-between"
                                >
                                  <span>Play Next</span>
                                  <span
                                    className="text-[11px]"
                                    style={{ color: 'var(--nox-accent-secondary)' }}
                                  >
                                    Queue
                                  </span>
                                </button>
                              )}
                              {onAddToQueue && (
                                <button
                                  onClick={() => {
                                    onAddToQueue(track.id);
                                    setShowAside(true);
                                    setAsideTab('queue');
                                    setPlaylistMenuTrackId(null);
                                  }}
                                  className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-zinc-100 hover:bg-white/10 flex items-center justify-between"
                                >
                                  <span>Add to Up Next</span>
                                  <span
                                    className="text-[11px]"
                                    style={{ color: 'var(--nox-accent-secondary)' }}
                                  >
                                    End
                                  </span>
                                </button>
                              )}
                              {onUpdateTrackMetadata && (
                                <button
                                  onClick={() => openMetadataEditor(track)}
                                  className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-zinc-100 hover:bg-white/10 flex items-center justify-between"
                                >
                                  <span>Edit Info & Lyrics</span>
                                  <Pencil className="w-3 h-3 text-zinc-400" />
                                </button>
                              )}
                            </div>
                          )}

                          <p className="px-2 pt-1 text-[11px] text-zinc-400">Assign to Playlist</p>
                          {playlists.length === 0 ? (
                            <p className="px-2 py-1 text-xs text-zinc-300">
                              Create a playlist in the Playlists tab first.
                            </p>
                          ) : (
                            playlists.map((pl) => {
                              const inList = pl.trackIds.includes(track.id);
                              return (
                                <button
                                  key={pl.id}
                                  onClick={() => {
                                    if (inList) onRemoveTrackFromPlaylist(pl.id, track.id);
                                    else onAddTrackToPlaylist(pl.id, track.id);
                                    setPlaylistMenuTrackId(null);
                                  }}
                                  className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-zinc-100 hover:bg-white/10 flex items-center justify-between"
                                >
                                  <span className="truncate">{pl.name}</span>
                                  <span
                                    className="text-[11px]"
                                    style={{ color: 'var(--nox-accent-secondary)' }}
                                  >
                                    {inList ? 'Remove' : 'Add'}
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Side Panel: Active Track Lyrics OR Live Up Next Queue */}
        {showAside && currentTrack && (
          <aside className="relative nox-glass p-5 flex flex-col justify-between space-y-5 h-fit overflow-visible">
            {/* Switch between Now Playing Lyrics and Live Queue */}
            <div
              className="grid grid-cols-2 gap-1 p-1 rounded-xl border"
              style={{
                backgroundColor: 'rgba(var(--nox-bg-rgb), 0.78)',
                borderColor: 'rgba(var(--nox-accent-rgb), 0.35)',
              }}
            >
              <button
                onClick={() => setAsideTab('lyrics')}
                className={`py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                  asideTab === 'lyrics'
                    ? 'nox-active-surface text-white'
                    : 'border-transparent text-zinc-400 hover:text-white'
                }`}
              >
                Track & Lyrics
              </button>
              <button
                onClick={() => setAsideTab('queue')}
                className={`py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                  asideTab === 'queue'
                    ? 'nox-active-surface text-white'
                    : 'border-transparent text-zinc-400 hover:text-white'
                }`}
              >
                Up Next ({queueTracks.length})
              </button>
            </div>

            {asideTab === 'lyrics' ? (
              <>
                <div className="space-y-4">
                  <div
                    className="relative aspect-square rounded-xl overflow-hidden border"
                    style={{
                      borderColor: 'rgba(var(--nox-accent-rgb), 0.45)',
                      boxShadow:
                        '0 12px 32px -8px rgba(var(--nox-accent-rgb), calc(var(--nox-glow-intensity) * 0.72))',
                    }}
                  >
                    <img
                      key={currentTrack.id}
                      src={currentTrack.artworkUrl}
                      alt={currentTrack.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover nox-artwork-fade"
                    />
                  </div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-display text-lg font-semibold text-white truncate">
                        {currentTrack.title}
                      </h3>
                      <p className="text-xs text-zinc-400 mt-0.5 truncate">
                        {currentTrack.artist} · {currentTrack.album}
                      </p>
                      <p
                        className="text-[11px] font-mono mt-1.5"
                        style={{ color: 'var(--nox-accent-secondary)' }}
                      >
                        {currentTrack.format} · ReplayGain {currentTrack.replayGainDb ?? 0} dB
                      </p>
                    </div>
                    {onUpdateTrackMetadata && (
                      <button
                        onClick={() => openMetadataEditor(currentTrack)}
                        title="Edit track metadata & lyrics"
                        aria-label={`Edit ${currentTrack.title}`}
                        className="p-2 rounded-lg nox-glass-subtle text-zinc-300 hover:text-white shrink-0"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="border-t border-white/10 pt-4 space-y-2.5">
                  <h4 className="text-xs font-medium text-zinc-400">Timed Lyrics</h4>
                  {currentTrack.lyrics && currentTrack.lyrics.length > 0 ? (
                    <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                      {currentTrack.lyrics.map((line, i) => (
                        <p
                          key={i}
                          className={`text-xs leading-relaxed transition-colors ${
                            i === activeLyricIndex ? 'text-white font-medium' : 'text-zinc-500'
                          }`}
                        >
                          {line.text}
                        </p>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500">
                      No synchronized LRC lyrics embedded for this local audio file. Click Edit to paste LRC lines.
                    </p>
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-zinc-400">
                    {hasCustomQueue ? 'Custom Playback Queue' : 'Library Playback Order'}
                  </span>
                  {hasCustomQueue && onClearQueue && (
                    <button
                      onClick={onClearQueue}
                      className="text-[11px] hover:underline"
                      style={{ color: 'var(--nox-accent-secondary)' }}
                    >
                      Reset Order
                    </button>
                  )}
                </div>

                <div className="space-y-1.5 max-h-[420px] overflow-y-auto pr-1">
                  {queueTracks.map((qt, qIdx) => {
                    const isCurrent = qt.id === currentTrackId;
                    return (
                      <div
                        key={`${qt.id}-${qIdx}`}
                        className={`flex items-center gap-2 p-2 rounded-xl border transition-colors ${
                          isCurrent
                            ? 'nox-active-surface'
                            : 'bg-black/45 border-white/10 hover:border-white/20'
                        }`}
                      >
                        <button
                          onClick={() =>
                            onPlayTrack(
                              qt.id,
                              queueTracks.map((item) => item.id)
                            )
                          }
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        >
                          <span className="text-[10px] font-mono text-zinc-500 w-4 text-right tabular-nums shrink-0">
                            {qIdx + 1}
                          </span>
                          <img
                            src={qt.artworkUrl}
                            alt={qt.title}
                            referrerPolicy="no-referrer"
                            className="w-8 h-8 rounded-md object-cover shrink-0 border border-white/10"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-white truncate">{qt.title}</p>
                            <p className="text-[11px] text-zinc-400 truncate">
                              {qt.artist} · {formatTime(qt.duration)}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-0.5 shrink-0">
                          {onReorderQueue && (
                            <>
                              <button
                                onClick={() => onReorderQueue(qIdx, qIdx - 1)}
                                disabled={qIdx === 0}
                                aria-label={`Move ${qt.title} up in queue`}
                                className="p-1 rounded text-zinc-400 hover:text-white disabled:opacity-25"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                onClick={() => onReorderQueue(qIdx, qIdx + 1)}
                                disabled={qIdx === queueTracks.length - 1}
                                aria-label={`Move ${qt.title} down in queue`}
                                className="p-1 rounded text-zinc-400 hover:text-white disabled:opacity-25"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                            </>
                          )}
                          {onRemoveFromQueue && queueTracks.length > 1 && (
                            <button
                              onClick={() => onRemoveFromQueue(qt.id)}
                              aria-label={`Remove ${qt.title} from queue`}
                              className="p-1 rounded text-zinc-400 hover:text-white"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <BloodDripEdge variant="card" disabled={lowResourceMode} />
          </aside>
        )}
      </div>

      {/* Metadata & LRC Lyrics Editor Modal */}
      {editingTrack && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setEditingTrack(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveMetadata}
            className="w-full max-w-lg nox-glass-elevated p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-white">
                  Edit Track Metadata & Lyrics
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Updates persist in IndexedDB and apply immediately to active playback.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTrack(null)}
                aria-label="Close editor"
                className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs">
                <span className="text-zinc-300">Title</span>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-black/75 border text-xs text-white focus:outline-none"
                  style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.4)' }}
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="text-zinc-300">Artist</span>
                <input
                  type="text"
                  value={editArtist}
                  onChange={(e) => setEditArtist(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-black/75 border text-xs text-white focus:outline-none"
                  style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.4)' }}
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="text-zinc-300">Album</span>
                <input
                  type="text"
                  value={editAlbum}
                  onChange={(e) => setEditAlbum(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-black/75 border text-xs text-white focus:outline-none"
                  style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.4)' }}
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="text-zinc-300">ReplayGain (dB)</span>
                <input
                  type="number"
                  step="0.2"
                  min={-18}
                  max={12}
                  value={editReplayGain}
                  onChange={(e) => setEditReplayGain(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-black/75 border text-xs font-mono text-white focus:outline-none"
                  style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.4)' }}
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-zinc-300">
                Synchronized Lyrics (LRC timestamps `[mm:ss.xx]` or plain lines)
              </span>
              <textarea
                rows={5}
                value={editLyricsText}
                onChange={(e) => setEditLyricsText(e.target.value)}
                placeholder={'[00:00.00] First line\n[00:12.50] Second line'}
                className="w-full px-3 py-2 rounded-xl bg-black/75 border text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none"
                style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.4)' }}
              />
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingTrack(null)}
                className="px-4 py-2 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingMeta}
                className="px-4 py-2 rounded-xl nox-accent-btn text-xs font-medium text-white"
              >
                {savingMeta ? 'Saving...' : 'Save Metadata'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
