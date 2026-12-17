import { Track } from '../types/nox';

export const BUILTIN_TRACKS: Track[] = [
  {
    id: 'nox-studio-obsidian',
    title: 'Obsidian Horizon',
    artist: 'Vespera & Kael',
    album: 'Monolith Sessions',
    duration: 48,
    format: 'WAV · 48 kHz',
    sampleRate: 48000,
    bitrateKbps: 2304,
    artworkUrl: '/src/assets/images/album_obsidian_horizon_1797132603014.jpg',
    accentColor: '#9E0B14',
    isBuiltIn: true,
    isFavorite: true,
    addedAt: 1730000001000,
    replayGainDb: -0.8,
    lyrics: [
      { time: 0, text: 'Sub-harmonic monolith rises through twilight mist' },
      { time: 12, text: 'Refracted silver echoes across calm nocturnal glass' },
      { time: 24, text: 'Binaural horizon widens beyond the stereo frame' },
      { time: 36, text: 'Deep resonance settles into silence and crystalline air' },
    ],
  },
  {
    id: 'nox-studio-cryo',
    title: 'Cryo Drift',
    artist: 'Aetheris',
    album: 'Refraction Suite',
    duration: 44,
    format: 'FLAC · 48 kHz',
    sampleRate: 48000,
    bitrateKbps: 1411,
    artworkUrl: '/src/assets/images/album_cryo_drift_1797132603332.jpg',
    accentColor: '#B91C1C',
    isBuiltIn: true,
    isFavorite: false,
    addedAt: 1730000002000,
    replayGainDb: -1.2,
    lyrics: [
      { time: 0, text: 'Crystalline frost particles suspended in stereo space' },
      { time: 11, text: 'Ice-blue harmonics shimmer above a warm sub pulse' },
      { time: 22, text: 'Every transient carved cleanly without clipping or glare' },
      { time: 33, text: 'Drifting through zero-gravity acoustic geometry' },
    ],
  },
  {
    id: 'nox-studio-midnight',
    title: 'Midnight Circuit',
    artist: 'Noren',
    album: 'Nocturne Telemetry',
    duration: 52,
    format: 'WAV · 48 kHz',
    sampleRate: 48000,
    bitrateKbps: 2304,
    artworkUrl: '/src/assets/images/album_midnight_circuit_1797132603083.jpg',
    accentColor: '#7A070E',
    isBuiltIn: true,
    isFavorite: true,
    addedAt: 1730000003000,
    replayGainDb: -0.4,
    lyrics: [
      { time: 0, text: 'Rain-slicked asphalt mirrors distant violet beacons' },
      { time: 13, text: 'Tight low-end kick locks with crisp hi-hat transients' },
      { time: 26, text: 'Adaptive headroom preserves every environmental cue' },
      { time: 39, text: 'Late-night momentum through quiet city corridors' },
    ],
  },
  {
    id: 'nox-studio-subzero',
    title: 'Subzero Echo',
    artist: 'Sable & Lin',
    album: 'Basalt Acoustics',
    duration: 40,
    format: 'FLAC · 48 kHz',
    sampleRate: 48000,
    bitrateKbps: 1411,
    artworkUrl: '/src/assets/images/album_subzero_echo_1797132603384.jpg',
    accentColor: '#8C0A12',
    isBuiltIn: true,
    isFavorite: false,
    addedAt: 1730000004000,
    replayGainDb: -1.0,
    lyrics: [
      { time: 0, text: 'Carved basalt frequencies resonate in warm dark air' },
      { time: 10, text: 'Delicate upper overtones trace the orbital binaural arc' },
      { time: 20, text: 'Dynamic compressor holds steady beneath the crest' },
      { time: 30, text: 'Clean studio tail fades into pure obsidian stillness' },
    ],
  },
];

/**
 * Generates rich, musical stereo AudioBuffers for built-in studio reference tracks
 * using OfflineAudioContext so users have real harmonic, percussive, and sub-bass content
 * to test EQ, HRTF Spatial 3D, 8D Motion, Compressor, and Visualizers out of the box.
 */
export async function renderStudioTrackBuffer(
  trackId: string,
  sampleRate = 48000
): Promise<AudioBuffer> {
  const track = BUILTIN_TRACKS.find((t) => t.id === trackId) || BUILTIN_TRACKS[0];
  const duration = track.duration;
  const offline = new OfflineAudioContext(2, Math.floor(duration * sampleRate), sampleRate);

  const master = offline.createGain();
  master.gain.value = 0.72;
  master.connect(offline.destination);

  // Subtle stereo delay ambience
  const delayL = offline.createDelay(0.5);
  const delayR = offline.createDelay(0.5);
  delayL.delayTime.value = 0.24;
  delayR.delayTime.value = 0.36;
  const delayGain = offline.createGain();
  delayGain.gain.value = 0.22;
  const merger = offline.createChannelMerger(2);
  delayL.connect(merger, 0, 0);
  delayR.connect(merger, 0, 1);
  merger.connect(delayGain);
  delayGain.connect(master);

  // Choose musical parameters per track
  const presets: Record<string, { roots: number[]; bpm: number; mode: 'ambient' | 'pulse' | 'circuit' | 'bass' }> = {
    'nox-studio-obsidian': { roots: [55.0, 48.99, 65.41, 43.65], bpm: 92, mode: 'ambient' },
    'nox-studio-cryo': { roots: [65.41, 73.42, 58.27, 49.0], bpm: 108, mode: 'pulse' },
    'nox-studio-midnight': { roots: [51.91, 61.74, 46.25, 58.27], bpm: 120, mode: 'circuit' },
    'nox-studio-subzero': { roots: [43.65, 55.0, 49.0, 41.2], bpm: 84, mode: 'bass' },
  };

  const cfg = presets[track.id] || presets['nox-studio-obsidian'];
  const beatDur = 60 / cfg.bpm;
  const totalBeats = Math.floor(duration / beatDur);

  // Warm evolving pad chords
  const chordInterval = beatDur * 8;
  const numChords = Math.ceil(duration / chordInterval);

  for (let c = 0; c < numChords; c++) {
    const start = c * chordInterval;
    const end = Math.min(duration, start + chordInterval + 0.6);
    const root = cfg.roots[c % cfg.roots.length];
    const intervals = [1, 1.498, 1.782, 2.245, 2.996]; // root, fifth, minor 7th, 9th, upper fifth

    intervals.forEach((ratio, idx) => {
      const osc = offline.createOscillator();
      const filter = offline.createBiquadFilter();
      const panner = offline.createStereoPanner();
      const env = offline.createGain();

      osc.type = idx === 0 ? 'triangle' : idx % 2 === 0 ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(root * ratio * (idx === 0 ? 1 : 2), start);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(idx === 0 ? 320 : 1200 + idx * 450, start);
      filter.frequency.exponentialRampToValueAtTime(idx === 0 ? 220 : 2400, Math.min(duration, start + chordInterval * 0.5));
      filter.frequency.exponentialRampToValueAtTime(650, end);

      panner.pan.value = ((idx % 2 === 0 ? -1 : 1) * (0.15 + idx * 0.14));

      const amp = idx === 0 ? 0.24 : 0.065;
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(amp, start + Math.min(1.4, chordInterval * 0.35));
      env.gain.setValueAtTime(amp * 0.85, Math.max(start + 0.5, end - 1.2));
      env.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(filter);
      filter.connect(panner);
      panner.connect(env);
      env.connect(master);
      env.connect(delayL);
      env.connect(delayR);

      osc.start(start);
      osc.stop(end + 0.05);
    });
  }

  // Arpeggiated plucks & rhythmic percussion
  for (let b = 0; b < totalBeats; b++) {
    const t = b * beatDur;
    if (t >= duration - 0.5) break;
    const chordIdx = Math.floor(t / chordInterval) % cfg.roots.length;
    const root = cfg.roots[chordIdx];

    // Kick drum on downbeats / 4-on-floor for circuit
    const isKick = cfg.mode === 'circuit' ? b % 1 === 0 : b % 2 === 0;
    if (isKick) {
      const kickOsc = offline.createOscillator();
      const kickGain = offline.createGain();
      kickOsc.type = 'sine';
      kickOsc.frequency.setValueAtTime(125, t);
      kickOsc.frequency.exponentialRampToValueAtTime(root * 0.85, t + 0.12);
      kickGain.gain.setValueAtTime(0.42, t);
      kickGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      kickOsc.connect(kickGain);
      kickGain.connect(master);
      kickOsc.start(t);
      kickOsc.stop(t + 0.3);
    }

    // Crisp hi-hat / transient tick on offbeats
    const subdivisions = cfg.mode === 'circuit' || cfg.mode === 'pulse' ? 2 : 1;
    for (let s = 0; s < subdivisions; s++) {
      const ht = t + (s + 0.5) * (beatDur / subdivisions);
      if (ht >= duration - 0.2) continue;

      const bufLen = Math.floor(sampleRate * 0.055);
      const noiseBuf = offline.createBuffer(1, bufLen, sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleRate * 0.012));
      }

      const noise = offline.createBufferSource();
      noise.buffer = noiseBuf;
      const hp = offline.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 6200;
      const ng = offline.createGain();
      ng.gain.value = s === 0 ? 0.09 : 0.05;
      const npan = offline.createStereoPanner();
      npan.pan.value = s === 0 ? -0.25 : 0.28;

      noise.connect(hp);
      hp.connect(npan);
      npan.connect(ng);
      ng.connect(master);
      noise.start(ht);
    }

    // Melodic crystalline pluck
    const arpSteps = [2, 3, 4, 3.56, 6, 4.49, 3, 5.34];
    const ratio = arpSteps[b % arpSteps.length];
    const pluck = offline.createOscillator();
    const pluckFilter = offline.createBiquadFilter();
    const pluckEnv = offline.createGain();
    const pluckPan = offline.createStereoPanner();

    pluck.type = 'triangle';
    pluck.frequency.setValueAtTime(root * ratio * 2, t);
    pluckFilter.type = 'lowpass';
    pluckFilter.frequency.setValueAtTime(3600, t);
    pluckFilter.frequency.exponentialRampToValueAtTime(480, t + beatDur * 0.75);

    pluckPan.pan.value = Math.sin(b * 0.85) * 0.55;
    pluckEnv.gain.setValueAtTime(0.0001, t);
    pluckEnv.gain.linearRampToValueAtTime(0.14, t + 0.012);
    pluckEnv.gain.exponentialRampToValueAtTime(0.0001, t + beatDur * 0.85);

    pluck.connect(pluckFilter);
    pluckFilter.connect(pluckPan);
    pluckPan.connect(pluckEnv);
    pluckEnv.connect(master);
    pluckEnv.connect(delayL);
    pluckEnv.connect(delayR);

    pluck.start(t);
    pluck.stop(t + beatDur * 0.9);
  }

  return offline.startRendering();
}

export function parseTrackMetadataFromFile(file: Pick<File, 'name'> & { webkitRelativePath?: string }): {
  title: string;
  artist: string;
  album: string;
  format: string;
} {
  const ext = file.name.split('.').pop()?.toUpperCase() || 'AUDIO';
  const rawBase = file.name.replace(/\.[^/.]+$/, '').replace(/_/g, ' ').trim();
  const cleanedBase = rawBase.replace(/^\d{1,3}\s*[-.]\s*/, '').trim() || rawBase;

  const relPath = typeof file.webkitRelativePath === 'string' ? file.webkitRelativePath : '';
  const pathParts = relPath.split('/').filter(Boolean);
  const folderAlbum =
    pathParts.length >= 2 ? pathParts[pathParts.length - 2].replace(/_/g, ' ').trim() : '';

  // Common "Artist - Title" filename parsing
  const dashSplit = cleanedBase.split(' - ');
  if (dashSplit.length >= 2) {
    return {
      artist: dashSplit[0].trim() || 'Local Artist',
      title: dashSplit.slice(1).join(' - ').trim() || cleanedBase,
      album: folderAlbum || 'Local Library',
      format: ext,
    };
  }

  return {
    title: cleanedBase || 'Untitled Track',
    artist: 'Local Artist',
    album: folderAlbum || 'Imported Folder',
    format: ext,
  };
}
