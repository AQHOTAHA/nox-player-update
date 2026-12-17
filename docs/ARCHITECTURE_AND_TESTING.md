# NOX — Intelligent Audio Environment
## Architecture, Windows Build Instructions & Verification Report

### 1. System Architecture
NOX separates UI rendering from real-time audio DSP processing and optional native desktop integration:

- **Web & Tauri Frontend (`src/`)**:
  - React 19 + TypeScript + Tailwind CSS v4 Liquid Glass workspace, 8 theme presets (`NOX ORIGINAL` black-and-crimson default), dynamic blur (`--nox-blur`), live Theme Surface Preview, theme-aware parallax blood drips, typography pairings, and JSON theme import/export (`ThemeStudioView.tsx`).
  - 12 real-time Web Audio `AnalyserNode` Canvas visualizers (`frequency_tunnel`, `landscape_3d`, `bars`, `circular`, `waveform`, `neon_eq`, `particles`, `audio_rings`, `oscilloscope`, `liquid_wave`, `spectrum`, `cinematic`) with Active Theme palette sync and reduced-motion cadence (`AudioVisualizerCanvas.tsx`, `VisualizersView.tsx`), plus draggable non-modal floating control overlay (`FloatingGlassOverlay.tsx`) toggled via `Ctrl+Alt+Space`.
  - Smart music library (`libraryEngine.ts`, `queueEngine.ts`) with recursive folder drag-drop, folder-aware album parsing, batch duplicate detection, Up Next queue reordering, synced `.lrc` lyrics editing, and monotonic playback cancellation guards.
  - Typed event bus (`src/core/noxEvents.ts`), validated full-bundle JSON settings portability (`src/core/settingsPortability.ts`), and Tauri 2 IPC + File System Access runtime adapter (`src/core/desktopBridge.ts`).
  - IndexedDB v2 persistence (`src/db/noxDb.ts`) storing tracks, audio blobs, playlists, original unmastered track backups (`track_backups` / `backup_blobs`), and AI mastering history (`master_history`) with live storage/quota auditing (`getNoxStorageSummary`) and safe `localStorage` fallback.
- **Real-Time & Offline Audio DSP (`src/audio/`, `src/core/dspMath.ts`)**:
  - `NoxAudioEngine.ts`: Dual-deck `AudioBufferSourceNode` with proactive end-of-track crossfade handoff, playback speed (`0.5x–2.0x`), preamp, bass/treble shelves, switchable 10/20-band peaking EQ with log-frequency interpolation & exact RBJ biquad frequency response curves (`dspMath.ts`), `StereoPannerNode`, HRTF Binaural `PannerNode`, `motion_8d` parity, dynamics compressor with live gain-reduction metering, integrated `-14 dBFS` / ReplayGain loudness leveling, `-0.4 dBFS` brickwall limiter, adaptive environmental ducking (`computeAdaptiveTargetGain`), and microphone sidechain routing.
  - `wavExport.ts` & `AiMasterView.tsx`: True pre/post PCM signal analysis (Peak dBFS, RMS dBFS, Crest Factor, Clipped Samples, Low/Mid/Air spectral balance percentages), live 32-bit EQ+Air transfer curve preview, history blueprint recall, offline Web Audio DSP rendering (`48–192 kHz`), and Lanczos-4 windowed sinc resampling up to `384 kHz / 32-bit IEEE Float WAV` for export or user-confirmed disk replacement.
- **Native Windows Desktop Layer (`src-tauri/`)**:
  - Tauri 2 multi-window setup (`main.rs`, `tauri.conf.json`) with global shortcut `Ctrl+Alt+Space` and non-focus-stealing `alwaysOnTop` overlay.
  - `db_sqlite.rs`: SQLite WAL persistence scaffold (`AppState` queries).
  - `window_monitor.rs` & `audio_wasapi.rs`: Win32 foreground handle and WASAPI architecture modules (containing stubbed process/session descriptors until compiled on Windows MSVC — see Honest Status below).

### 2. Building on Windows 10 / 11
Target baseline hardware: Intel Core i3-10100, 16 GB RAM, AMD Radeon RX 580 8 GB, Windows 10/11 x64.

```bash
npm install
npm run build
npx tauri build --target x86_64-pc-windows-msvc
```

### 3. Honest Testing & Capability Report
- **Verified in Web/Node Environment**:
  - TypeScript typecheck (`tsc --noEmit`), Vite production build (`npm run build`), Vitest unit test suite (`src/core/__tests__/noxCore.test.ts`), Express API endpoints (`/api/health`, `/api/download/nox-source.zip`, `/api/ai/master-track`), IndexedDB v2 schema migrations and storage audit, internal mastered track replacement & backup restoration, pre/post PCM signal + spectral analysis, duplicate detection, blob integrity verification, custom adaptive profiles, environmental ducking math, and validated JSON settings portability.
- **Windows-Only / Unverified Rust Modules (Cannot Execute Inside Linux Sandbox)**:
  - Compiling `.msi` / NSIS `.exe` installers requires a Windows MSVC host with Rustup and WebView2.
  - `src-tauri/src/audio_wasapi.rs` and `src-tauri/src/window_monitor.rs` define the IPC commands wired into `src/core/desktopBridge.ts`, but return placeholder session/foreground values until compiled and implemented against full `windows-rs` COM/Process APIs on a Windows host.
  - Honest 32-bit / 384 kHz DSP boundary: offline 32-bit float processing avoids quantization clipping and harmonic aliasing, and Lanczos-4 sinc interpolation produces valid 384 kHz PCM containers, though it cannot reconstruct high-frequency studio information that was permanently discarded in lossy MP3/AAC files.
