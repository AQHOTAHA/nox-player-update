import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import { type EntryData, ZipArchive } from 'archiver';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const disableHmr = process.env.DISABLE_HMR === 'true';

let geminiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return geminiClient;
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const val = typeof n === 'number' && Number.isFinite(n) ? n : Number(n);
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function normalizeBandArray(arr: unknown, targetLen: number): number[] {
  const raw = Array.isArray(arr) ? arr : [];
  const out: number[] = [];
  for (let i = 0; i < targetLen; i++) {
    out.push(Number(clamp(raw[i], -12, 12, 0).toFixed(1)));
  }
  return out;
}

const EQ_FREQS_10 = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const EQ_FREQS_20 = [
  31, 45, 62, 90, 125, 175, 250, 350, 500, 700,
  1000, 1400, 2000, 2800, 4000, 5600, 8000, 11200, 14000, 16000,
];

function interpolate10to20(g10: number[]): number[] {
  const fromLog = EQ_FREQS_10.map((f) => Math.log10(f));
  return EQ_FREQS_20.map((targetFreq) => {
    const targetLog = Math.log10(targetFreq);
    if (targetLog <= fromLog[0]) return Number(clamp(g10[0], -12, 12, 0).toFixed(1));
    const lastIdx = fromLog.length - 1;
    if (targetLog >= fromLog[lastIdx]) return Number(clamp(g10[lastIdx], -12, 12, 0).toFixed(1));
    let hi = 1;
    while (hi < fromLog.length && fromLog[hi] < targetLog) hi++;
    const lo = hi - 1;
    const t = (targetLog - fromLog[lo]) / Math.max(1e-6, fromLog[hi] - fromLog[lo]);
    const val = g10[lo] + (g10[hi] - g10[lo]) * t;
    return Number((Math.round(clamp(val, -12, 12, 0) * 2) / 2).toFixed(1));
  });
}

const NO_HMR_VITE_CLIENT = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}
export class ErrorOverlay extends HTMLElement {}
`;

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'NOX', version: '1.0.0' });
  });

  app.post('/api/ai/master-track', async (req, res) => {
    try {
      const { track, metrics, sourceAnalysis, focusGoal } = req.body ?? {};
      if (!track || typeof track.title !== 'string') {
        res.status(400).json({ error: 'Track metadata (title, artist, format) is required.' });
        return;
      }

      const ai = getGeminiClient();

      const masterSchema = {
        type: 'object',
        properties: {
          acousticProfile: {
            type: 'string',
            description:
              'Concise 2-3 sentence summary combining live web research on the track/artist production style and the measured audio metrics.',
          },
          targetGenre: {
            type: 'string',
            description: 'Detected musical genre or mastering style.',
          },
          targetLufs: {
            type: 'number',
            description: 'Target integrated loudness in LUFS, typically between -14 and -8.',
          },
          preampDb: {
            type: 'number',
            description: 'Preamp headroom trim in dB (-6 to +4) to prevent clipping.',
          },
          bassShelfDb: {
            type: 'number',
            description: '95 Hz low-shelf EQ boost/cut in dB (-4 to +6).',
          },
          trebleShelfDb: {
            type: 'number',
            description: '10 kHz high-shelf EQ boost/cut in dB (-4 to +6).',
          },
          highFreqAirDb: {
            type: 'number',
            description: '13.5 kHz air and micro-detail restoration boost in dB (0 to 5.5).',
          },
          harmonicExciterDrive: {
            type: 'number',
            description: '4x-oversampled warm harmonic exciter blend from 0.0 to 0.85.',
          },
          compressorThresholdDb: {
            type: 'number',
            description: 'Dynamics glue compressor threshold in dBFS (-28 to -8).',
          },
          compressorRatio: {
            type: 'number',
            description: 'Dynamics compressor ratio (1.2 to 6.0).',
          },
          spatialWidth: {
            type: 'number',
            description: 'Recommended stereo stage width multiplier (0.85 to 1.35).',
          },
          gains10: {
            type: 'array',
            items: { type: 'number' },
            description:
              'Exactly 10 EQ band gains in dB (-10 to +10) for [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] Hz.',
          },
          masteringNotes: {
            type: 'array',
            items: { type: 'string' },
            description: '3 to 4 crisp mastering engineering notes explaining what was enhanced.',
          },
        },
        required: [
          'acousticProfile',
          'targetGenre',
          'targetLufs',
          'preampDb',
          'bassShelfDb',
          'trebleShelfDb',
          'highFreqAirDb',
          'harmonicExciterDrive',
          'compressorThresholdDb',
          'compressorRatio',
          'spatialWidth',
          'gains10',
          'masteringNotes',
        ],
      };

      const safeTitle = String(track.title).slice(0, 140);
      const safeArtist = String(track.artist || 'Unknown Artist').slice(0, 120);
      const safeAlbum = String(track.album || 'Single').slice(0, 120);
      const safeFormat = String(track.format || 'Audio').slice(0, 80);
      const safeSampleRate = Number(track.sampleRate) || 48000;
      const safeDuration = Number(track.duration) || 180;
      const safeGoal =
        typeof focusGoal === 'string' && focusGoal.trim()
          ? focusGoal.trim().slice(0, 200)
          : 'Audiophile 32-bit / 384 kHz mastering clarity, harmonic restoration, dynamic punch, and sparkling upper air';

      const crestVal = Number(sourceAnalysis?.crestDb ?? sourceAnalysis?.crestFactorDb ?? 12);
      const spectralNote =
        sourceAnalysis &&
        typeof sourceAnalysis.lowPct === 'number' &&
        typeof sourceAnalysis.midPct === 'number' &&
        typeof sourceAnalysis.highPct === 'number'
          ? `, Spectral Balance Low ${sourceAnalysis.lowPct}% / Mid ${sourceAnalysis.midPct}% / Air ${sourceAnalysis.highPct}%`
          : '';
      const sourceTelemetryLine = sourceAnalysis
        ? `- Decoded File PCM Analysis: Peak ${Number(sourceAnalysis.peakDb ?? -3).toFixed(2)} dBFS, RMS ${Number(sourceAnalysis.rmsDb ?? -18).toFixed(2)} dBFS, Crest Factor ${crestVal.toFixed(1)} dB, Clipped Samples ${Number(sourceAnalysis.clippedSamples ?? 0)}${spectralNote}`
        : null;

      const prompt = [
        `Research and design an audiophile 32-bit IEEE Float / 384 kHz mastering profile for this track:`,
        `- Title: "${safeTitle}"`,
        `- Artist: "${safeArtist}"`,
        `- Album: "${safeAlbum}"`,
        `- Source Format: ${safeFormat} (${safeSampleRate} Hz, ${Math.round(safeDuration)}s)`,
        `- Listener Goal: ${safeGoal}`,
        sourceTelemetryLine,
        metrics
          ? `- Live Playback Telemetry: RMS ${Number(metrics.rmsDb ?? -24).toFixed(1)} dBFS, Peak ${Number(metrics.peakDb ?? -3).toFixed(1)} dBFS, Dynamic Range ${Number(metrics.dynamicRangeDb ?? 10).toFixed(1)} dB, Bass Energy ${Math.round((Number(metrics.bassEnergy) || 0) * 100)}%, Mid Energy ${Math.round((Number(metrics.midEnergy) || 0) * 100)}%, High Energy ${Math.round((Number(metrics.highEnergy) || 0) * 100)}%`
          : '- Live Playback Telemetry: Track in standby; rely on decoded PCM analysis and genre/artist reference.',
        ``,
        `Use Google Search to verify the artist/track sonic character, typical mix/mastering frequency balance, and audiophile mastering target (e.g. hi-res dynamic range, sub-bass control, vocal/instrument presence, high-frequency air restoration for 32-bit/384 kHz rendering). Return ONLY valid JSON matching the schema.`,
      ]
        .filter(Boolean)
        .join('\n');

      const systemInstruction =
        'You are a senior Grammy-caliber mastering and audio DSP engineer for NOX Studio. ' +
        'Always search the web for the artist, track, and genre mastering characteristics so your EQ curve, high-frequency air restoration, 4x-oversampled harmonic exciter drive, and dynamics settings genuinely elevate sound quality toward a transparent 32-bit float / 384 kHz hi-res master without harsh clipping. Keep preampDb conservative when boosting EQ bands.';

      let interaction;
      let lastError: unknown = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: systemInstruction,
            tools: [{ type: 'google_search' }],
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: masterSchema,
            },
            store: false,
          });
          break;
        } catch (err: unknown) {
          lastError = err;
          const status = (err as { status?: number })?.status;
          if (attempt === 0 && (!status || status >= 500)) {
            await new Promise((r) => setTimeout(r, 700));
            continue;
          }
          break;
        }
      }

      if (!interaction) {
        throw lastError || new Error('Gemini mastering request failed.');
      }

      const rawText = (interaction.output_text || '').trim();
      const cleanedJson = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      if (!cleanedJson) {
        throw new Error('Gemini returned an empty mastering profile.');
      }

      const parsed = JSON.parse(cleanedJson) as Record<string, unknown>;
      const gains10 = normalizeBandArray(parsed.gains10, 10);
      const gains20 = interpolate10to20(gains10);

      // Extract grounded web citations from Google Search annotations
      const sourcesMap = new Map<string, { url: string; title?: string }>();
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url && !sourcesMap.has(ann.url)) {
                  sourcesMap.set(ann.url, { url: ann.url, title: ann.title });
                }
              }
            }
          }
        }
      }

      const notesRaw = Array.isArray(parsed.masteringNotes) ? parsed.masteringNotes : [];
      const masteringNotes = notesRaw
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .slice(0, 5);

      const blueprint = {
        trackId: String(track.id || 'unknown'),
        trackTitle: safeTitle,
        trackArtist: safeArtist,
        acousticProfile:
          typeof parsed.acousticProfile === 'string' && parsed.acousticProfile.trim()
            ? parsed.acousticProfile.trim()
            : 'Grounded 32-bit floating-point mastering curve tuned for balanced clarity and dynamic headroom.',
        targetGenre:
          typeof parsed.targetGenre === 'string' && parsed.targetGenre.trim()
            ? parsed.targetGenre.trim()
            : 'Hi-Res Studio Master',
        targetLufs: Number(clamp(parsed.targetLufs, -18, -6, -12).toFixed(1)),
        preampDb: Number(clamp(parsed.preampDb, -8, 4, -1.5).toFixed(1)),
        bassShelfDb: Number(clamp(parsed.bassShelfDb, -6, 6, 1.5).toFixed(1)),
        trebleShelfDb: Number(clamp(parsed.trebleShelfDb, -6, 6, 1.5).toFixed(1)),
        highFreqAirDb: Number(clamp(parsed.highFreqAirDb, 0, 6, 2.4).toFixed(1)),
        harmonicExciterDrive: Number(clamp(parsed.harmonicExciterDrive, 0, 0.9, 0.28).toFixed(2)),
        compressorThresholdDb: Math.round(clamp(parsed.compressorThresholdDb, -34, -4, -16)),
        compressorRatio: Number(clamp(parsed.compressorRatio, 1.1, 8, 2.6).toFixed(1)),
        spatialWidth: Number(clamp(parsed.spatialWidth, 0.75, 1.45, 1.12).toFixed(2)),
        gains10,
        gains20,
        masteringNotes,
        sources: Array.from(sourcesMap.values()).slice(0, 6),
        generatedAt: Date.now(),
      };

      res.json({ blueprint });
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string };
      const status = typeof errorObj?.status === 'number' && errorObj.status >= 400 ? errorObj.status : 500;
      let message =
        err instanceof Error
          ? err.message
          : 'Failed to analyze track with Gemini AI and internet search.';
      if (status === 429) {
        message =
          'Gemini API rate/quota limit reached (429). Check your API key quota or select a billing-enabled key in Settings > Secrets.';
      } else if (status === 403) {
        message =
          'Gemini API permission denied (403). Please verify your GEMINI_API_KEY in Settings > Secrets.';
      }
      console.error('AI mastering route error:', err);
      res.status(status).json({ error: message });
    }
  });

  app.get('/api/download/nox-source.zip', (_req, res) => {
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="NOX-Windows-Source-1.0.0.zip"');

    const archive = new ZipArchive({ zlib: { level: 6 } });
    archive.on('error', (err: Error) => {
      console.error('Archive error:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to package NOX source archive.' });
      } else {
        res.end();
      }
    });

    archive.pipe(res);

    const rootDir = __dirname;
    const dirsToInclude = ['src', 'src-tauri', 'public', 'docs'];
    for (const dirName of dirsToInclude) {
      const fullPath = path.join(rootDir, dirName);
      if (fs.existsSync(fullPath)) {
        archive.directory(fullPath, dirName, (entry: EntryData) => {
          if (
            entry.name.includes('target/') ||
            entry.name.includes('node_modules/') ||
            entry.name.includes('.git/')
          ) {
            return false;
          }
          return entry;
        });
      }
    }

    const filesToInclude = [
      'index.html',
      'package.json',
      'tsconfig.json',
      'vite.config.ts',
      'metadata.json',
      'build-windows.bat',
      '.env.example',
      'server.ts',
    ];
    for (const fileName of filesToInclude) {
      const fullPath = path.join(rootDir, fileName);
      if (fs.existsSync(fullPath)) {
        archive.file(fullPath, { name: fileName });
      }
    }

    archive.finalize();
  });

  if (!isProduction) {
    if (disableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.send(NO_HMR_VITE_CLIENT);
      });
    }

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: disableHmr ? false : { server: httpServer },
        hmr: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`NOX server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
