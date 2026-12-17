import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Download,
  FileAudio,
  FolderOpen,
  Heart,
  ListPlus,
  Music2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { downloadTrackAudioFile } from '../audio/wavExport';
import { Playlist, Track } from '../types/nox';
import { BloodDripEdge } from './BloodDripLayer';

interface LibraryViewProps {
  tracks: Track[];
  playlists: Playlist[];
  currentTrackId: string;
  isPlaying: boolean;
  currentTime: number;
  importNotice: string | null;
  onDismissImportNotice: () => void;
  onPlayTrack: (trackId: string, queueIds?: string[] | null) => void;
  onToggleFavorite: (trackId: string) => void;
  onImportFiles: (files: FileList) => Promise<void>;
  onDeleteTrack: (trackId: string) => void;
  onRestoreOriginalTrack: (trackId: string) => Promise<void>;
  onVerifyIntegrity: () => Promise<number>;
  onCreatePlaylist: (name: string, description: string) => void;
  onAddTrackToPlaylist: (playlistId: string, trackId: string) => void;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  onReorderPlaylistTrack?: (playlistId: string, fromIndex: number, toIndex: number) => void;
  onDeletePlaylist: (playlistId: string) => void;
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
type SortKey = 'added' | 'title' | 'artist' | 'duration' | 'plays';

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

export function LibraryView({
  tracks,
  playlists,
  currentTrackId,
  isPlaying,
  currentTime,
  importNotice,
  onDismissImportNotice,
  onPlayTrack,
  onToggleFavorite,
  onImportFiles,
  onDeleteTrack,
  onRestoreOriginalTrack,
  onVerifyIntegrity,
  onCreatePlaylist,
  onAddTrackToPlaylist,
  onRemoveTrackFromPlaylist,
  onReorderPlaylistTrack,
  onDeletePlaylist,
  lowResourceMode = false,
}: LibraryViewProps) {
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [sortBy, setSortBy] = useState<SortKey>('added');
  const [search, setSearch] = useState('');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [integrityNote, setIntegrityNote] = useState<string | null>(null);
  const [showLyrics, setShowLyrics] = useState(true);
  const [playlistMenuTrackId, setPlaylistMenuTrackId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const currentTrack = tracks.find((t) => t.id === currentTrackId) || tracks[0];

  const stats = useMemo(() => {
    let totalPlays = 0;
    let totalListenSec = 0;
    let masteredCount = 0;
    let missingCount = 0;
    for (const t of tracks) {
      totalPlays += t.playCount || 0;
      totalListenSec += t.totalListenSec || 0;
      if (t.hasMasteredOverride) masteredCount++;
      if (t.isMissingBlob) missingCount++;
    }
    return { totalPlays, totalListenSec, masteredCount, missingCount };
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
          t.album.toLowerCase().includes(q)
      );
    }

    if (
      filter !== 'recent' &&
      filter !== 'most_played' &&
      !(filter === 'playlists' && selectedPlaylistId)
    ) {
      list.sort((a, b) => {
        if (sortBy === 'title') return a.title.localeCompare(b.title);
        if (sortBy === 'artist') return a.artist.localeCompare(b.artist);
        if (sortBy === 'duration') return b.duration - a.duration;
        if (sortBy === 'plays') return (b.playCount || 0) - (a.playCount || 0);
        return b.addedAt - a.addedAt;
      });
    }

    return list;
  }, [tracks, filter, sortBy, search, selectedPlaylistId, playlists]);

  const activeSelectedPlaylist =
    filter === 'playlists' && selectedPlaylistId
      ? playlists.find((p) => p.id === selectedPlaylistId) || null
      : null;

  const visibleQueueIds = useMemo(() => filteredTracks.map((t) => t.id), [filteredTracks]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setImporting(true);
    try {
      await onImportFiles(files);
    } finally {
      setImporting(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      await handleFiles(e.dataTransfer.files);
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

  const activeLyricIndex = useMemo(() => {
    if (!currentTrack?.lyrics?.length) return -1;
    let idx = 0;
    for (let i = 0; i < currentTrack.lyrics.length; i++) {
      if (currentTime >= currentTrack.lyrics[i].time) idx = i;
    }
    return idx;
  }, [currentTrack, currentTime]);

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
            <span>{importing ? 'Decoding Audio...' : 'Import Audio Files'}</span>
          </button>
        </div>
      </div>

      {/* Notices: Duplicate Import / Missing File Integrity */}
      {(importNotice || integrityNote || stats.missingCount > 0) && (
        <div
          className="rounded-xl px-4 py-3 border text-xs text-zinc-200 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'rgba(var(--nox-tint-rgb), 0.36)',
            borderColor: 'rgba(var(--nox-secondary-rgb), 0.42)',
          }}
        >
          <div className="flex items-center gap-2">
            {stats.missingCount > 0 ? (
              <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--nox-accent-secondary)' }} />
            ) : (
              <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--nox-accent-secondary)' }} />
            )}
            <span>
              {importNotice || integrityNote || `${stats.missingCount} track(s) are missing their stored audio blob.`}
            </span>
          </div>
          {(importNotice || integrityNote) && (
            <button
              onClick={() => {
                onDismissImportNotice();
                setIntegrityNote(null);
              }}
              className="text-[11px] text-zinc-400 hover:text-white"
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
            Drop local audio files here for duplicate-checked IndexedDB storage. Original files on disk remain untouched unless explicitly replaced in AI Master.
          </span>
        </div>
        <button
          onClick={() => setShowLyrics((v) => !v)}
          className="text-xs hover:underline whitespace-nowrap shrink-0 transition-colors"
          style={{ color: 'var(--nox-accent-secondary)' }}
        >
          {showLyrics ? 'Hide Active Lyrics' : 'Show Active Lyrics'}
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
          {(
            [
              ['all', 'All Tracks'],
              ['favorites', 'Favorites'],
              ['most_played', 'Most Played'],
              ['recent', 'Recently Played'],
              ['ai_mastered', 'AI Mastered'],
              ['hires', 'Hi-Res 96k+'],
              ['playlists', 'Playlists'],
            ] as [LibraryFilter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setFilter(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                filter === id
                  ? 'nox-active-surface text-white'
                  : 'border-transparent text-zinc-400 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 flex-1 sm:flex-initial justify-end">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, artist, album"
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-black/75 border text-xs text-white placeholder:text-zinc-500 focus:outline-none"
              style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
            />
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            aria-label="Sort tracks"
            className="px-3 py-2 rounded-xl bg-black/75 border text-xs text-zinc-200 focus:outline-none"
            style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
          >
            <option value="added" className="bg-black text-zinc-100">Sort: Recently Added</option>
            <option value="plays" className="bg-black text-zinc-100">Sort: Most Played</option>
            <option value="title" className="bg-black text-zinc-100">Sort: Title</option>
            <option value="artist" className="bg-black text-zinc-100">Sort: Artist</option>
            <option value="duration" className="bg-black text-zinc-100">Sort: Duration</option>
          </select>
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
                    onClick={() =>
                      setSelectedPlaylistId(selectedPlaylistId === pl.id ? null : pl.id)
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                      selectedPlaylistId === pl.id
                        ? 'nox-active-surface text-white'
                        : 'bg-black/60 border-white/10 text-zinc-300 hover:text-white'
                    }`}
                  >
                    {pl.name} ({pl.trackIds.length})
                  </button>
                  <button
                    onClick={() => {
                      if (selectedPlaylistId === pl.id) setSelectedPlaylistId(null);
                      onDeletePlaylist(pl.id);
                    }}
                    title="Delete playlist"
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

      {/* Main Content Split: Track Table + Active Track Lyrics/Inspection */}
      <div className={`grid gap-6 ${showLyrics ? 'lg:grid-cols-[1fr_320px]' : 'grid-cols-1'}`}>
        <div className="nox-glass overflow-hidden">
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
              <div className="grid grid-cols-[44px_1fr_140px_90px_176px] items-center px-4 py-2.5 text-[11px] text-zinc-400 font-medium">
                <span></span>
                <span>Track</span>
                <span className="hidden sm:block">Format</span>
                <span className="text-right">Duration</span>
                <span className="text-right">Actions</span>
              </div>

              {filteredTracks.map((track, rowIndex) => {
                const active = track.id === currentTrackId;
                const playQueueArg = filter === 'all' && !search.trim() ? null : visibleQueueIds;
                const playlistIndex = activeSelectedPlaylist
                  ? activeSelectedPlaylist.trackIds.indexOf(track.id)
                  : -1;
                return (
                  <div
                    key={track.id}
                    className={`grid grid-cols-[44px_1fr_auto] sm:grid-cols-[44px_1fr_140px_90px_176px] items-center px-4 py-2.5 transition-colors ${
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

                    <div className="flex items-center justify-end gap-0.5 relative">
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
                          setPlaylistMenuTrackId(
                            playlistMenuTrackId === track.id ? null : track.id
                          )
                        }
                        aria-label="Add to playlist"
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

                      {playlistMenuTrackId === track.id && (
                        <div className="absolute right-0 top-9 z-20 w-48 nox-glass-elevated p-2 space-y-1">
                          <p className="px-2 py-1 text-[11px] text-zinc-400">Assign to Playlist</p>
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

        {/* Active Track & Synchronized Lyrics Panel */}
        {showLyrics && currentTrack && (
          <aside className="relative nox-glass p-5 flex flex-col justify-between space-y-5 h-fit overflow-visible">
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
              <div>
                <h3 className="font-display text-lg font-semibold text-white">
                  {currentTrack.title}
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {currentTrack.artist} · {currentTrack.album}
                </p>
                <p
                  className="text-[11px] font-mono mt-1.5"
                  style={{ color: 'var(--nox-accent-secondary)' }}
                >
                  {currentTrack.format} · ReplayGain {currentTrack.replayGainDb ?? 0} dB
                </p>
              </div>
            </div>

            <div className="border-t border-white/10 pt-4 space-y-2.5">
              <h4 className="text-xs font-medium text-zinc-400">Timed Lyrics</h4>
              {currentTrack.lyrics && currentTrack.lyrics.length > 0 ? (
                <div className="space-y-2">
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
                  No synchronized LRC lyrics embedded for this local audio file.
                </p>
              )}
            </div>

            <BloodDripEdge variant="card" disabled={lowResourceMode} />
          </aside>
        )}
      </div>
    </div>
  );
}
