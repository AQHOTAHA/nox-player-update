import { computeAdaptiveTargetGain } from '../core/adaptiveMatcher';
import { computeChannelListRmsDb, computeNormalizationDb } from '../core/dspMath';
import { EQ_FREQUENCIES_10, EQ_FREQUENCIES_20 } from '../data/presets';
import { loadTrackBlob } from '../db/noxDb';
import { AppSettings, AudioMetrics, EqBandCount } from '../types/nox';
import { renderStudioTrackBuffer } from './studioTracks';

function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export class PlaybackSupersededError extends Error {
  constructor() {
    super('Playback request was superseded by a newer track selection.');
    this.name = 'PlaybackSupersededError';
  }
}

/**
 * Generates an asymmetric even/odd studio harmonic saturation curve for the
 * 4x-oversampled WaveShaper exciter stage.
 */
export function createHarmonicExciterCurve(samples = 4096): Float32Array<ArrayBuffer> {
  const buf = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    // Soft analog-style saturation adding subtle 2nd & 3rd harmonics without harsh clipping
    curve[i] = Math.tanh(x * 2.2) + 0.08 * (x * x) - 0.08;
  }
  return curve;
}

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
}

type PlaybackCallbacks = {
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onTrackEnded: () => void;
  onMetricsUpdate: (metrics: AudioMetrics) => void;
};

export class NoxAudioEngine {
  private ctx: AudioContext | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private measuredRmsDbCache = new Map<string, number>();

  // Playback deck state
  private activeSource: AudioBufferSourceNode | null = null;
  private activeDeckGain: GainNode | null = null;
  private currentTrackId: string | null = null;
  private currentBuffer: AudioBuffer | null = null;
  private isPlaying = false;
  private startOffset = 0;
  private startCtxTime = 0;
  private playbackRate = 1.0;

  // DSP Chain nodes (Web Audio 32-bit IEEE Float precision)
  private preampNode: GainNode | null = null;
  private bassShelfNode: BiquadFilterNode | null = null;
  private trebleShelfNode: BiquadFilterNode | null = null;
  private eqNodes: BiquadFilterNode[] = [];
  private currentBandCount: EqBandCount = 10;

  // AI 32-bit Mastering Enhancement Stage (13.5 kHz Air + 4x Oversampled Harmonic Exciter)
  private airShelfNode: BiquadFilterNode | null = null;
  private exciterDryGain: GainNode | null = null;
  private exciterWetGain: GainNode | null = null;
  private exciterHighPass: BiquadFilterNode | null = null;
  private exciterShaper: WaveShaperNode | null = null;

  private balanceNode: StereoPannerNode | null = null;

  // Spatial Audio nodes
  private spatialDryGain: GainNode | null = null;
  private spatialWetGain: GainNode | null = null;
  private spatialPanner: PannerNode | null = null;
  private widthSplitter: ChannelSplitterNode | null = null;
  private widthMerger: ChannelMergerNode | null = null;
  private widthDelayR: DelayNode | null = null;

  // Dynamics & Safety
  private compressorNode: DynamicsCompressorNode | null = null;
  private limiterNode: DynamicsCompressorNode | null = null;
  private normalizationGain: GainNode | null = null;
  private adaptiveGainNode: GainNode | null = null;
  private masterGainNode: GainNode | null = null;
  private analyserNode: AnalyserNode | null = null;

  // Output device routing
  private mediaDest: MediaStreamAudioDestinationNode | null = null;
  private sinkAudioEl: HTMLAudioElement | null = null;
  private currentSinkId = 'default';

  // Sidechain / Microphone input for Adaptive Intelligence
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micAnalyser: AnalyserNode | null = null;

  // Loops & state
  private rafId: number | null = null;
  private callbacks: PlaybackCallbacks | null = null;
  private lastSettings: AppSettings | null = null;
  private prevRmsLinear = 0;
  private shortTermHistory: number[] = [];
  private adaptiveMultiplier = 1.0;
  private nativeSessionPeakDb: number | null = null;
  private nativeSessionUpdatedAt = 0;
  private motionAngleRad = 0;
  private lastTickTime = performance.now();
  private loadRequestId = 0;
  private appliedNormalizationDb = 0;
  private lastReplayGainDb = 0;
  private crossfadeDispatchedForSource = false;

  public setExternalSessionPeak(peakLinear: number | null): void {
    if (peakLinear === null || !Number.isFinite(peakLinear) || peakLinear < 0) {
      this.nativeSessionPeakDb = null;
      return;
    }
    this.nativeSessionPeakDb = peakLinear > 1e-5 ? 20 * Math.log10(peakLinear) : -68;
    this.nativeSessionUpdatedAt = performance.now();
  }

  public setCallbacks(cb: PlaybackCallbacks) {
    this.callbacks = cb;
  }

  public getContextSampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }

  public async unlockAudioContext(): Promise<void> {
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
  }

  private ensureContext(settings: AppSettings) {
    if (this.ctx) return this.ctx;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx({ latencyHint: 'interactive' });
    this.ctx = ctx;

    // Create DSP Chain
    this.preampNode = ctx.createGain();
    this.bassShelfNode = ctx.createBiquadFilter();
    this.bassShelfNode.type = 'lowshelf';
    this.bassShelfNode.frequency.value = 95;

    this.trebleShelfNode = ctx.createBiquadFilter();
    this.trebleShelfNode.type = 'highshelf';
    this.trebleShelfNode.frequency.value = 10000;

    // AI 32-bit High-Frequency Air Restoration & 4x-Oversampled Harmonic Exciter
    this.airShelfNode = ctx.createBiquadFilter();
    this.airShelfNode.type = 'highshelf';
    this.airShelfNode.frequency.value = 13500;

    this.exciterDryGain = ctx.createGain();
    this.exciterDryGain.gain.value = 1.0;

    this.exciterWetGain = ctx.createGain();
    this.exciterWetGain.gain.value = 0.0;

    this.exciterHighPass = ctx.createBiquadFilter();
    this.exciterHighPass.type = 'highpass';
    this.exciterHighPass.frequency.value = 3400;
    this.exciterHighPass.Q.value = 0.7;

    this.exciterShaper = ctx.createWaveShaper();
    this.exciterShaper.curve = createHarmonicExciterCurve();
    this.exciterShaper.oversample = '4x';

    this.balanceNode = ctx.createStereoPanner();

    // Spatial paths
    this.spatialDryGain = ctx.createGain();
    this.spatialWetGain = ctx.createGain();

    this.spatialPanner = ctx.createPanner();
    this.spatialPanner.panningModel = 'HRTF';
    this.spatialPanner.distanceModel = 'inverse';
    this.spatialPanner.refDistance = 1;
    this.spatialPanner.maxDistance = 10;
    this.spatialPanner.rolloffFactor = 0.85;

    // Subtle binaural width delay
    this.widthSplitter = ctx.createChannelSplitter(2);
    this.widthMerger = ctx.createChannelMerger(2);
    this.widthDelayR = ctx.createDelay(0.05);
    this.widthDelayR.delayTime.value = 0.008;

    // Dynamics Compressor
    this.compressorNode = ctx.createDynamicsCompressor();
    this.compressorNode.knee.value = 14;
    this.compressorNode.attack.value = 0.008;
    this.compressorNode.release.value = 0.18;

    // Safety Brickwall Limiter (-0.3 dBFS ceiling)
    this.limiterNode = ctx.createDynamicsCompressor();
    this.limiterNode.threshold.value = -0.5;
    this.limiterNode.knee.value = 0;
    this.limiterNode.ratio.value = 20;
    this.limiterNode.attack.value = 0.001;
    this.limiterNode.release.value = 0.05;

    this.normalizationGain = ctx.createGain();
    this.adaptiveGainNode = ctx.createGain();
    this.masterGainNode = ctx.createGain();

    this.analyserNode = ctx.createAnalyser();
    this.analyserNode.fftSize = 2048;
    this.analyserNode.smoothingTimeConstant = 0.78;

    // Build EQ filter bank
    this.rebuildEqBank(settings.eq.bandCount);
    this.connectDspGraph();

    // Output routing
    this.analyserNode.connect(ctx.destination);

    this.lastSettings = settings;
    this.applySettings(settings);
    if (settings.outputDeviceId && settings.outputDeviceId !== 'default') {
      void this.setOutputDevice(settings.outputDeviceId);
    }
    this.startLoop();

    return ctx;
  }

  private rebuildEqBank(bandCount: EqBandCount) {
    if (!this.ctx) return;
    this.eqNodes.forEach((n) => n.disconnect());
    const freqs = bandCount === 10 ? EQ_FREQUENCIES_10 : EQ_FREQUENCIES_20;
    const q = bandCount === 10 ? 1.4 : 2.8;

    this.eqNodes = freqs.map((freq) => {
      const f = this.ctx!.createBiquadFilter();
      f.type = 'peaking';
      f.frequency.value = freq;
      f.Q.value = q;
      f.gain.value = 0;
      return f;
    });
    this.currentBandCount = bandCount;
  }

  private connectDspGraph() {
    if (
      !this.preampNode ||
      !this.bassShelfNode ||
      !this.trebleShelfNode ||
      !this.airShelfNode ||
      !this.exciterDryGain ||
      !this.exciterWetGain ||
      !this.exciterHighPass ||
      !this.exciterShaper ||
      !this.balanceNode ||
      !this.spatialDryGain ||
      !this.spatialWetGain ||
      !this.spatialPanner ||
      !this.widthSplitter ||
      !this.widthMerger ||
      !this.widthDelayR ||
      !this.compressorNode ||
      !this.limiterNode ||
      !this.normalizationGain ||
      !this.adaptiveGainNode ||
      !this.masterGainNode ||
      !this.analyserNode
    ) {
      return;
    }

    this.preampNode.disconnect();
    this.bassShelfNode.disconnect();
    this.trebleShelfNode.disconnect();
    this.eqNodes.forEach((n) => n.disconnect());
    this.airShelfNode.disconnect();
    this.exciterDryGain.disconnect();
    this.exciterWetGain.disconnect();
    this.exciterHighPass.disconnect();
    this.exciterShaper.disconnect();
    this.balanceNode.disconnect();
    this.spatialDryGain.disconnect();
    this.spatialWetGain.disconnect();
    this.spatialPanner.disconnect();
    this.widthSplitter.disconnect();
    this.widthMerger.disconnect();
    this.widthDelayR.disconnect();
    this.compressorNode.disconnect();
    this.limiterNode.disconnect();
    this.normalizationGain.disconnect();
    this.adaptiveGainNode.disconnect();
    this.masterGainNode.disconnect();

    this.preampNode.connect(this.bassShelfNode);
    this.bassShelfNode.connect(this.trebleShelfNode);

    let tail: AudioNode = this.trebleShelfNode;
    for (const eq of this.eqNodes) {
      tail.connect(eq);
      tail = eq;
    }

    // AI High-Frequency Air Shelf + Parallel 4x-Oversampled Harmonic Exciter
    tail.connect(this.airShelfNode);
    this.airShelfNode.connect(this.exciterDryGain);
    this.exciterDryGain.connect(this.balanceNode);

    this.airShelfNode.connect(this.exciterHighPass);
    this.exciterHighPass.connect(this.exciterShaper);
    this.exciterShaper.connect(this.exciterWetGain);
    this.exciterWetGain.connect(this.balanceNode);

    // Parallel Dry (Stereo Pure) and Wet (Spatial 3D / 8D HRTF)
    this.balanceNode.connect(this.spatialDryGain);
    this.spatialDryGain.connect(this.compressorNode);

    this.balanceNode.connect(this.widthSplitter);
    this.widthSplitter.connect(this.widthMerger, 0, 0);
    this.widthSplitter.connect(this.widthDelayR, 1);
    this.widthDelayR.connect(this.widthMerger, 0, 1);
    this.widthMerger.connect(this.spatialPanner);
    this.spatialPanner.connect(this.spatialWetGain);
    this.spatialWetGain.connect(this.compressorNode);

    this.compressorNode.connect(this.limiterNode);
    this.limiterNode.connect(this.normalizationGain);
    this.normalizationGain.connect(this.adaptiveGainNode);
    this.adaptiveGainNode.connect(this.masterGainNode);
    this.masterGainNode.connect(this.analyserNode);
  }

  public applySettings(settings: AppSettings, trackReplayGainDb?: number) {
    this.lastSettings = settings;
    if (trackReplayGainDb !== undefined) {
      this.lastReplayGainDb = trackReplayGainDb;
    }
    if (!this.ctx) return;

    const now = this.ctx.currentTime;

    if (settings.eq.bandCount !== this.currentBandCount) {
      this.rebuildEqBank(settings.eq.bandCount);
      this.connectDspGraph();
    }

    const aiMasterActive = settings.aiMaster.enabled && !settings.aiMaster.abBypass;
    const eqEnabled = settings.eq.enabled && !(settings.aiMaster.enabled && settings.aiMaster.abBypass);
    const gains = settings.eq.bandCount === 10 ? settings.eq.gains10 : settings.eq.gains20;

    // Preamp & shelves
    this.preampNode?.gain.setTargetAtTime(
      eqEnabled ? dbToGain(settings.eq.preampDb) : 1,
      now,
      0.02
    );
    this.bassShelfNode?.gain.setTargetAtTime(
      eqEnabled ? settings.eq.bassBoostDb : 0,
      now,
      0.02
    );
    this.trebleShelfNode?.gain.setTargetAtTime(
      eqEnabled ? settings.eq.trebleDb : 0,
      now,
      0.02
    );

    // AI High-Frequency Air Restoration & 4x-Oversampled Harmonic Exciter
    this.airShelfNode?.gain.setTargetAtTime(
      aiMasterActive ? settings.aiMaster.highFreqAirDb : 0,
      now,
      0.03
    );
    this.exciterWetGain?.gain.setTargetAtTime(
      aiMasterActive ? Math.max(0, Math.min(0.28, settings.aiMaster.harmonicExciterDrive * 0.28)) : 0,
      now,
      0.03
    );

    // Adaptive bass masking cut when gaming if enabled
    const adaptiveBassCut =
      settings.adaptive.enabled &&
      !settings.adaptive.manualOverride &&
      settings.adaptive.avoidBassMasking &&
      settings.adaptive.activeProfileId === 'fps_competitive'
        ? -2.5
        : 0;

    this.eqNodes.forEach((node, idx) => {
      const bandGain = eqEnabled ? (gains[idx] ?? 0) : 0;
      const lowIdxCut = idx < (this.currentBandCount === 10 ? 2 : 4) ? adaptiveBassCut : 0;
      node.gain.setTargetAtTime(bandGain + lowIdxCut, now, 0.025);
    });

    this.balanceNode?.pan.setTargetAtTime(settings.eq.stereoBalance, now, 0.02);

    // Spatial Audio Routing
    const mode = settings.spatial.mode;
    if (mode === 'stereo_pure') {
      this.spatialDryGain?.gain.setTargetAtTime(1.0, now, 0.04);
      this.spatialWetGain?.gain.setTargetAtTime(0.0, now, 0.04);
    } else if (mode === 'spatial_3d') {
      const intensity = settings.spatial.spatialDepth;
      this.spatialDryGain?.gain.setTargetAtTime(1 - intensity * 0.72, now, 0.04);
      this.spatialWetGain?.gain.setTargetAtTime(0.32 + intensity * 0.75, now, 0.04);
      if (this.widthDelayR) {
        const delaySec = settings.spatial.headphoneOptimized
          ? 0.004 + (settings.spatial.stereoWidth - 0.5) * 0.008
          : 0.001 + Math.max(0, settings.spatial.stereoWidth - 0.8) * 0.004;
        this.widthDelayR.delayTime.setTargetAtTime(Math.max(0.0005, delaySec), now, 0.04);
      }
      this.updatePannerPosition(
        settings.spatial.virtualAzimuthDeg,
        settings.spatial.virtualElevationDeg,
        settings.spatial.virtualDistance
      );
    } else if (mode === 'motion_8d') {
      const intensity = settings.spatial.spatialIntensity;
      this.spatialDryGain?.gain.setTargetAtTime(Math.max(0.08, 1 - intensity * 0.88), now, 0.04);
      this.spatialWetGain?.gain.setTargetAtTime(0.35 + intensity * 0.8, now, 0.04);
      if (this.widthDelayR) {
        const delaySec = settings.spatial.headphoneOptimized
          ? 0.004 + (settings.spatial.stereoWidth - 0.5) * 0.008
          : 0.001 + Math.max(0, settings.spatial.stereoWidth - 0.8) * 0.004;
        this.widthDelayR.delayTime.setTargetAtTime(Math.max(0.0005, delaySec), now, 0.04);
      }
    }

    // Compressor & Limiter
    if (this.compressorNode) {
      this.compressorNode.threshold.setTargetAtTime(
        settings.eq.compressorEnabled ? settings.eq.compressorThresholdDb : 0,
        now,
        0.02
      );
      this.compressorNode.ratio.setTargetAtTime(
        settings.eq.compressorEnabled ? settings.eq.compressorRatio : 1,
        now,
        0.02
      );
    }

    if (this.limiterNode) {
      this.limiterNode.threshold.setTargetAtTime(settings.eq.limiterEnabled ? -0.4 : 0, now, 0.02);
      this.limiterNode.ratio.setTargetAtTime(settings.eq.limiterEnabled ? 20 : 1, now, 0.02);
    }

    // Loudness Normalization (explicit ReplayGain tag or integrated buffer RMS toward -14 dBFS)
    const measuredRmsDb = this.currentTrackId
      ? (this.measuredRmsDbCache.get(this.currentTrackId) ?? null)
      : null;
    this.appliedNormalizationDb = settings.eq.loudnessNormalization
      ? computeNormalizationDb(measuredRmsDb, this.lastReplayGainDb)
      : 0;
    if (this.normalizationGain) {
      this.normalizationGain.gain.setTargetAtTime(dbToGain(this.appliedNormalizationDb), now, 0.04);
    }

    // Master Volume
    if (this.masterGainNode) {
      const targetVol = settings.muted ? 0 : settings.volume;
      this.masterGainNode.gain.setTargetAtTime(targetVol, now, 0.02);
    }

    // Playback Speed
    this.playbackRate = settings.playbackSpeed;
    if (this.activeSource) {
      this.activeSource.playbackRate.setTargetAtTime(this.playbackRate, now, 0.02);
    }
  }

  private measureAndCacheBufferRms(trackId: string, buffer: AudioBuffer) {
    if (this.measuredRmsDbCache.has(trackId)) return;
    const channels: Float32Array[] = [];
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      channels.push(buffer.getChannelData(ch));
    }
    this.measuredRmsDbCache.set(trackId, computeChannelListRmsDb(channels));
  }

  private updatePannerPosition(azimuthDeg: number, elevationDeg: number, distance: number) {
    if (!this.spatialPanner || !this.ctx) return;
    const clampedEl = Math.max(-45, Math.min(45, elevationDeg));
    const clampedDist = Math.max(0.6, Math.min(4.0, distance));
    const az = (azimuthDeg * Math.PI) / 180;
    const el = (clampedEl * Math.PI) / 180;
    const x = clampedDist * Math.cos(el) * Math.sin(az);
    const y = clampedDist * Math.sin(el);
    const z = -clampedDist * Math.cos(el) * Math.cos(az);
    const now = this.ctx.currentTime;
    this.spatialPanner.positionX.setTargetAtTime(x, now, 0.03);
    this.spatialPanner.positionY.setTargetAtTime(y, now, 0.03);
    this.spatialPanner.positionZ.setTargetAtTime(z, now, 0.03);
  }

  public invalidateTrackCache(trackId: string): void {
    this.bufferCache.delete(trackId);
    this.measuredRmsDbCache.delete(trackId);
  }

  private pruneBufferCache(protectedTrackIds: (string | null)[]): void {
    if (this.bufferCache.size <= 10) return;
    const keep = new Set(protectedTrackIds.filter((id): id is string => Boolean(id)));
    for (const key of this.bufferCache.keys()) {
      if (this.bufferCache.size <= 8) break;
      if (!keep.has(key)) {
        this.bufferCache.delete(key);
        this.measuredRmsDbCache.delete(key);
      }
    }
  }

  /**
   * Decodes and caches the next queued track ahead of playback end so gapless transitions
   * can switch sources without waiting on Web Audio decodeAudioData latency.
   */
  public async preloadTrack(
    trackId: string,
    isBuiltIn: boolean,
    preferStoredBlob = false
  ): Promise<void> {
    if (!this.ctx || this.bufferCache.has(trackId)) return;
    try {
      let buffer: AudioBuffer | null = null;
      if (!isBuiltIn || preferStoredBlob) {
        const raw = await loadTrackBlob(trackId);
        if (raw) {
          buffer = await this.ctx.decodeAudioData(raw.slice(0));
        }
      }
      if (!buffer && isBuiltIn) {
        buffer = await renderStudioTrackBuffer(trackId, this.ctx.sampleRate);
      }
      if (buffer) {
        this.pruneBufferCache([this.currentTrackId, trackId]);
        this.bufferCache.set(trackId, buffer);
        this.measureAndCacheBufferRms(trackId, buffer);
      }
    } catch {
      // Preload failures are non-fatal; normal playback handles error reporting
    }
  }

  public getCurrentTrackId(): string | null {
    return this.currentTrackId;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public async loadAndPlayTrack(
    trackId: string,
    isBuiltIn: boolean,
    settings: AppSettings,
    replayGainDb = 0,
    startAtSeconds = 0,
    preferStoredBlob = false
  ): Promise<number> {
    const requestId = ++this.loadRequestId;
    const ctx = this.ensureContext(settings);
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (requestId !== this.loadRequestId) {
      throw new PlaybackSupersededError();
    }

    let buffer = this.bufferCache.get(trackId);
    if (!buffer) {
      if (!isBuiltIn || preferStoredBlob) {
        const raw = await loadTrackBlob(trackId);
        if (requestId !== this.loadRequestId) {
          throw new PlaybackSupersededError();
        }
        if (raw) {
          buffer = await ctx.decodeAudioData(raw.slice(0));
        } else if (!isBuiltIn) {
          throw new Error('Local audio file buffer not found in storage.');
        }
      }
      if (!buffer) {
        buffer = await renderStudioTrackBuffer(trackId, ctx.sampleRate);
      }
      if (requestId !== this.loadRequestId) {
        throw new PlaybackSupersededError();
      }
      this.pruneBufferCache([this.currentTrackId, trackId]);
      this.bufferCache.set(trackId, buffer);
    }
    this.measureAndCacheBufferRms(trackId, buffer);

    this.stopCurrentSource(settings.eq.crossfadeSeconds);
    this.currentTrackId = trackId;
    this.currentBuffer = buffer;
    this.startOffset = Math.max(0, Math.min(startAtSeconds, buffer.duration - 0.1));
    this.applySettings(settings, replayGainDb);
    this.spawnSource(this.startOffset, settings.eq.crossfadeSeconds > 0);
    return buffer.duration;
  }

  private spawnSource(offset: number, fadeIn: boolean) {
    if (!this.ctx || !this.currentBuffer || !this.preampNode) return;

    const source = this.ctx.createBufferSource();
    source.buffer = this.currentBuffer;
    source.playbackRate.value = this.playbackRate;

    const deckGain = this.ctx.createGain();
    const now = this.ctx.currentTime;
    if (fadeIn && this.lastSettings && this.lastSettings.eq.crossfadeSeconds > 0.2 && offset < 0.2) {
      deckGain.gain.setValueAtTime(0.001, now);
      deckGain.gain.linearRampToValueAtTime(1.0, now + Math.min(1.5, this.lastSettings.eq.crossfadeSeconds * 0.45));
    } else {
      deckGain.gain.setValueAtTime(1.0, now);
    }

    source.connect(deckGain);
    deckGain.connect(this.preampNode);

    this.crossfadeDispatchedForSource = false;
    const expectedTrackId = this.currentTrackId;
    source.onended = () => {
      if (this.activeSource === source && this.isPlaying) {
        if (this.crossfadeDispatchedForSource) return;
        const elapsed = this.getCurrentTime();
        if (this.currentBuffer && elapsed >= this.currentBuffer.duration - 0.35 && this.currentTrackId === expectedTrackId) {
          this.isPlaying = false;
          this.startOffset = 0;
          this.callbacks?.onTrackEnded();
        }
      }
    };

    source.start(0, offset);
    this.activeSource = source;
    this.activeDeckGain = deckGain;
    this.startCtxTime = this.ctx.currentTime;
    this.isPlaying = true;
  }

  private stopCurrentSource(crossfadeSec = 0) {
    const oldSource = this.activeSource;
    const oldGain = this.activeDeckGain;
    this.activeSource = null;
    this.activeDeckGain = null;

    if (!oldSource || !oldGain || !this.ctx) return;

    oldSource.onended = null;
    const now = this.ctx.currentTime;
    if (crossfadeSec > 0.2 && this.isPlaying) {
      const fade = Math.min(2.5, crossfadeSec * 0.5);
      oldGain.gain.cancelScheduledValues(now);
      oldGain.gain.setValueAtTime(Math.max(0.001, oldGain.gain.value), now);
      oldGain.gain.exponentialRampToValueAtTime(0.0001, now + fade);
      setTimeout(() => {
        try {
          oldSource.stop();
          oldSource.disconnect();
          oldGain.disconnect();
        } catch {
          // already stopped
        }
      }, fade * 1000 + 60);
    } else {
      try {
        oldSource.stop();
        oldSource.disconnect();
        oldGain.disconnect();
      } catch {
        // already stopped
      }
    }
  }

  public async pause() {
    if (!this.isPlaying || !this.ctx) return;
    this.startOffset = this.getCurrentTime();
    this.isPlaying = false;
    this.stopCurrentSource(0);
  }

  public async resume(settings: AppSettings) {
    if (this.isPlaying || !this.currentBuffer) return;
    const ctx = this.ensureContext(settings);
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    this.spawnSource(this.startOffset, false);
  }

  public seek(seconds: number) {
    if (!this.currentBuffer) return;
    const clamped = Math.max(0, Math.min(seconds, this.currentBuffer.duration - 0.05));
    this.startOffset = clamped;
    if (this.isPlaying) {
      this.stopCurrentSource(0);
      this.spawnSource(clamped, false);
    } else {
      this.callbacks?.onTimeUpdate(clamped, this.currentBuffer.duration);
    }
  }

  public getCurrentTime(): number {
    if (!this.currentBuffer) return 0;
    if (!this.isPlaying || !this.ctx) return this.startOffset;
    const elapsed = (this.ctx.currentTime - this.startCtxTime) * this.playbackRate;
    return Math.min(this.currentBuffer.duration, this.startOffset + elapsed);
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyserNode;
  }

  public getMotionAngleDeg(): number {
    return ((this.motionAngleRad * 180) / Math.PI) % 360;
  }

  public async toggleLiveSidechainMic(enable: boolean): Promise<boolean> {
    if (!enable) {
      this.micStream?.getTracks().forEach((t) => t.stop());
      this.micSource?.disconnect();
      this.micStream = null;
      this.micSource = null;
      this.micAnalyser = null;
      return false;
    }

    try {
      if (!this.ctx && this.lastSettings) {
        this.ensureContext(this.lastSettings);
      }
      if (!this.ctx) return false;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      this.micStream = stream;
      this.micSource = this.ctx.createMediaStreamSource(stream);
      this.micAnalyser = this.ctx.createAnalyser();
      this.micAnalyser.fftSize = 512;
      this.micSource.connect(this.micAnalyser);
      return true;
    } catch {
      return false;
    }
  }

  public async listOutputDevices(): Promise<AudioDeviceOption[]> {
    if (!navigator.mediaDevices?.enumerateDevices) {
      return [{ deviceId: 'default', label: 'System Default Audio Output' }];
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputs = devices
        .filter((d) => d.kind === 'audiooutput')
        .map((d, idx) => ({
          deviceId: d.deviceId || `out-${idx}`,
          label: d.label || `Audio Output Device ${idx + 1}`,
        }));
      return outputs.length > 0
        ? outputs
        : [{ deviceId: 'default', label: 'System Default Audio Output' }];
    } catch {
      return [{ deviceId: 'default', label: 'System Default Audio Output' }];
    }
  }

  public async setOutputDevice(deviceId: string): Promise<boolean> {
    this.currentSinkId = deviceId || 'default';
    if (!this.ctx || !this.analyserNode) return true;

    if (this.currentSinkId === 'default') {
      try {
        this.analyserNode.disconnect();
        this.analyserNode.connect(this.ctx.destination);
        if (this.sinkAudioEl) {
          this.sinkAudioEl.pause();
          this.sinkAudioEl.srcObject = null;
        }
        this.mediaDest = null;
        this.sinkAudioEl = null;
        return true;
      } catch {
        return false;
      }
    }

    try {
      const anyEl = HTMLMediaElement.prototype as unknown as { setSinkId?: (id: string) => Promise<void> };
      if (!anyEl.setSinkId) return false;

      if (!this.mediaDest) {
        this.mediaDest = this.ctx.createMediaStreamDestination();
        this.sinkAudioEl = new Audio();
        this.sinkAudioEl.srcObject = this.mediaDest.stream;
        this.analyserNode.disconnect();
        this.analyserNode.connect(this.mediaDest);
      }

      const audioWithSink = this.sinkAudioEl as HTMLAudioElement & {
        setSinkId: (id: string) => Promise<void>;
      };
      await audioWithSink.setSinkId(this.currentSinkId);
      await this.sinkAudioEl?.play().catch(() => {});
      return true;
    } catch {
      try {
        this.analyserNode.disconnect();
        this.analyserNode.connect(this.ctx.destination);
        this.mediaDest = null;
        this.sinkAudioEl = null;
      } catch {
        // ignore
      }
      return false;
    }
  }

  public getCurrentSinkId(): string {
    return this.currentSinkId;
  }

  private startLoop() {
    if (this.rafId !== null) return;
    const timeData = new Float32Array(2048);
    const freqData = new Uint8Array(1024);
    const micData = new Float32Array(512);

    const tick = (nowMs: number) => {
      const dt = Math.min(0.1, (nowMs - this.lastTickTime) / 1000);
      this.lastTickTime = nowMs;

      if (this.currentBuffer && this.callbacks) {
        const elapsed = this.getCurrentTime();
        this.callbacks.onTimeUpdate(elapsed, this.currentBuffer.duration);

        // Proactive auto-crossfade handoff at end of track
        if (
          this.isPlaying &&
          this.lastSettings &&
          this.lastSettings.eq.crossfadeSeconds > 0.25 &&
          this.lastSettings.repeatMode !== 'one' &&
          !this.crossfadeDispatchedForSource &&
          elapsed > 0.5
        ) {
          const remainingRealSec =
            (this.currentBuffer.duration - elapsed) / Math.max(0.25, this.playbackRate);
          const fadeLead = Math.min(
            2.5,
            this.lastSettings.eq.crossfadeSeconds * 0.5,
            this.currentBuffer.duration * 0.25
          );
          if (remainingRealSec <= fadeLead && remainingRealSec > 0.04) {
            this.crossfadeDispatchedForSource = true;
            this.callbacks.onTrackEnded();
          }
        }
      }

      // Animate 8D Motion orbital trajectory
      if (this.lastSettings && this.lastSettings.spatial.mode === 'motion_8d' && this.isPlaying) {
        const rpm = this.lastSettings.spatial.motionSpeedRpm;
        const dir = this.lastSettings.spatial.motionDirection === 'cw' ? 1 : -1;
        this.motionAngleRad += dir * ((rpm * 2 * Math.PI) / 60) * dt;

        const dist = this.lastSettings.spatial.virtualDistance;
        const pattern = this.lastSettings.spatial.motionPattern;
        let azDeg = ((this.motionAngleRad * 180) / Math.PI) % 360;
        let elDeg = this.lastSettings.spatial.virtualElevationDeg;

        if (pattern === 'pendulum') {
          azDeg = Math.sin(this.motionAngleRad) * 115;
        } else if (pattern === 'figure8') {
          azDeg = Math.sin(this.motionAngleRad) * 140;
          elDeg = Math.sin(this.motionAngleRad * 2) * 24;
        }
        this.updatePannerPosition(azDeg, elDeg, dist);
      }

      // Compute real-time audio metrics + Adaptive Gain Intelligence
      if (this.analyserNode && this.lastSettings) {
        this.analyserNode.getFloatTimeDomainData(timeData);
        this.analyserNode.getByteFrequencyData(freqData);

        let sumSq = 0;
        let peak = 0;
        for (let i = 0; i < timeData.length; i++) {
          const s = timeData[i];
          sumSq += s * s;
          const abs = Math.abs(s);
          if (abs > peak) peak = abs;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        const rmsDb = rms > 1e-6 ? 20 * Math.log10(rms) : -72;
        const peakDb = peak > 1e-6 ? 20 * Math.log10(peak) : -72;

        this.shortTermHistory.push(rmsDb);
        if (this.shortTermHistory.length > 45) this.shortTermHistory.shift();
        const shortTermDb =
          this.shortTermHistory.reduce((a, b) => a + b, 0) / this.shortTermHistory.length;

        const transientDelta = Math.max(0, (rms - this.prevRmsLinear) * 100);
        this.prevRmsLinear = rms;

        const avgSlice = (start: number, end: number) => {
          let sum = 0;
          for (let i = start; i < end; i++) sum += freqData[i];
          return sum / ((end - start) * 255);
        };
        const bassEnergy = avgSlice(0, 12);
        const midEnergy = avgSlice(12, 110);
        const highEnergy = avgSlice(110, 420);

        let externalSignalDb = -60;
        const hasFreshNativePeak =
          this.nativeSessionPeakDb !== null && nowMs - this.nativeSessionUpdatedAt < 6000;

        if (this.lastSettings.adaptive.useLiveSidechainMic && this.micAnalyser) {
          this.micAnalyser.getFloatTimeDomainData(micData);
          let mSq = 0;
          for (let i = 0; i < micData.length; i++) mSq += micData[i] * micData[i];
          const mRms = Math.sqrt(mSq / micData.length);
          externalSignalDb = mRms > 1e-5 ? 20 * Math.log10(mRms) : -68;
        } else if (hasFreshNativePeak && this.nativeSessionPeakDb !== null) {
          externalSignalDb = this.nativeSessionPeakDb;
        } else {
          const appId = this.lastSettings.adaptive.activeAppId;
          const baseByApp: Record<string, number> = {
            desktop_idle: -58,
            valorant_borderless: -20 + Math.sin(nowMs * 0.004) * 5,
            cyberpunk_borderless: -26 + Math.sin(nowMs * 0.002) * 4,
            elden_exclusive: -23 + Math.sin(nowMs * 0.003) * 4,
            forza_horizon: -19 + Math.sin(nowMs * 0.005) * 3,
            vscode: -58,
            after_effects: -18 + Math.sin(nowMs * 0.0035) * 6,
            browser_media: -34 + Math.sin(nowMs * 0.0025) * 4,
          };
          externalSignalDb = baseByApp[appId] ?? -56;
        }

        const targetAdaptive = computeAdaptiveTargetGain(
          externalSignalDb,
          this.lastSettings.adaptive
        );

        const tauSec = Math.max(0.05, this.lastSettings.adaptive.responseSpeedMs / 1000);
        const alpha = 1 - Math.exp(-dt / tauSec);
        this.adaptiveMultiplier += (targetAdaptive - this.adaptiveMultiplier) * alpha;

        if (this.adaptiveGainNode && this.ctx) {
          this.adaptiveGainNode.gain.setTargetAtTime(
            Math.max(0.05, Math.min(1.0, this.adaptiveMultiplier)),
            this.ctx.currentTime,
            0.03
          );
        }

        this.callbacks?.onMetricsUpdate({
          rmsDb,
          shortTermDb,
          peakDb,
          dynamicRangeDb: Math.max(0, peakDb - rmsDb),
          bassEnergy,
          midEnergy,
          highEnergy,
          transientDelta,
          externalSignalDb,
          adaptiveGain: this.adaptiveMultiplier,
          compressorReductionDb: this.compressorNode
            ? Number(this.compressorNode.reduction.toFixed(2))
            : 0,
          appliedNormalizationDb: Number(this.appliedNormalizationDb.toFixed(2)),
          isClippingProtected: peakDb > -1.0 && this.lastSettings.eq.limiterEnabled,
        });
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  public dispose() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.stopCurrentSource(0);
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
  }
}

export const noxEngine = new NoxAudioEngine();
