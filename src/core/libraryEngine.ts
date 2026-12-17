import { LyricLine, Track } from '../types/nox';

export interface DuplicateCandidate {
  fileName?: string;
  fileSize?: number;
  title: string;
  artist: string;
  duration: number;
}

/**
 * Checks whether an incoming local audio file duplicates an existing track
 * either by exact (fileName, fileSize) or normalized (title, artist, duration ±1.5s).
 */
export function isDuplicateTrackCandidate(
  existingTracks: Pick<Track, 'fileName' | 'fileSize' | 'title' | 'artist' | 'duration'>[],
  candidate: DuplicateCandidate
): boolean {
  const normalizedTitle = candidate.title.trim().toLowerCase();
  const normalizedArtist = candidate.artist.trim().toLowerCase();

  for (const existing of existingTracks) {
    if (
      candidate.fileName &&
      typeof candidate.fileSize === 'number' &&
      existing.fileName === candidate.fileName &&
      existing.fileSize === candidate.fileSize
    ) {
      return true;
    }

    if (
      existing.title.trim().toLowerCase() === normalizedTitle &&
      existing.artist.trim().toLowerCase() === normalizedArtist &&
      Math.abs((existing.duration || 0) - candidate.duration) < 1.5
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Parses standard LRC timestamps ([mm:ss.xx] Lyric) into sorted LyricLine entries.
 * Plain untimed lines are assigned evenly spaced fallback timestamps (4s apart).
 */
export function parseLrcText(rawText: string): LyricLine[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  const timed: LyricLine[] = [];
  const plain: string[] = [];
  const tagRegex = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

  for (const line of lines) {
    const matches = [...line.matchAll(tagRegex)];
    const lyricBody = line.replace(tagRegex, '').trim();
    if (matches.length > 0) {
      if (!lyricBody) continue;
      for (const match of matches) {
        const mins = Number(match[1]);
        const secs = Number(match[2]);
        const fracRaw = match[3] || '0';
        const fracSec = Number(fracRaw) / Math.pow(10, fracRaw.length);
        const totalTime = Number((mins * 60 + secs + fracSec).toFixed(2));
        timed.push({ time: totalTime, text: lyricBody });
      }
    } else if (!/^\[[a-z]+:.*\]$/i.test(line)) {
      plain.push(line);
    }
  }

  if (timed.length > 0) {
    timed.sort((a, b) => a.time - b.time);
    return timed;
  }

  return plain.map((text, idx) => ({
    time: idx * 4,
    text,
  }));
}

export function formatLyricsToLrc(lyrics?: LyricLine[]): string {
  if (!lyrics || lyrics.length === 0) return '';
  return lyrics
    .map((line) => {
      const m = Math.floor(Math.max(0, line.time) / 60)
        .toString()
        .padStart(2, '0');
      const s = (Math.max(0, line.time) % 60).toFixed(2).padStart(5, '0');
      return `[${m}:${s}] ${line.text}`;
    })
    .join('\n');
}
