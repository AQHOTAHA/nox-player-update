# NOX — Intelligent Audio Environment
## Architecture, Windows Build Instructions & Verification Report

### 1. System Architecture
NOX separates UI rendering from real-time audio DSP processing and optional native desktop integration:

- **Web & Tauri Frontend (`src/`)**:
  - React 19 + TypeScript + Tailwind CSS v4 Liquid Glass workspace, 8 theme presets (`NOX ORIGINAL` black-and-crimson default), dynamic blur (`--nox-blur`), typography pairings, and JSON theme import/export (`ThemeStudioView.tsx`).
  - 8 real-time Web Audio `AnalyserNode` Canvas visualizers (`AudioVisualizerCanvas.tsx`, `VisualizersView.tsx`), draggable non-modal floating control overlay (`FloatingGlassOverlay.tsx`) toggled via `Ctrl+Alt+Space`.
  - Typed event bus (`src/core/noxEvents.ts`) and Tauri 2 IPC + File System Access runtime adapter (`src/core/desktopBridge.ts`).
  - IndexedDB v2 persistence (`src/db/noxDb.ts`) storing tracks, audio blobs, playlists, original unmastered track backups (`track_backups` / `backup_blobs`), and AI mastering history (`master_history`) with safe `localStorage` fallback.
- **Real-Time & Offline Audio DSP (`src/audio/`)**:
  - `NoxAudioEngine.ts`: Dual-deck `AudioBufferSourceNode` with crossfade, playback speed (`0.75x–1.5x`), preamp, bass/treble shelves, switchable 10/20-band peaking EQ, `StereoPannerNode`, HRTF Binaural `PannerNode`, dynamics compressor, `-0.4 dBFS` brickwall limiter, cache invalidation on mastered track replacement, and optional microphone sidechain ducking.
  - `wavExport.ts`: True pre/post PCM signal analysis (Peak dBFS, RMS dBFS, Crest Factor, Clipped Samples), offline Web Audio DSP rendering (`48–192 kHz`), and Lanczos-4 windowed sinc resampling up to `384 kHz / 32-bit IEEE Float WAV` for export or user-confirmed disk replacement, paired with browser-decodable 32-bit float internal library buffers so mastered tracks play immediately inside Chromium/WebView2.
- **Native Windows Desktop Layer (`src-tauri/`)**:
  - Tauri 2 multi-window setup (`main.rs`, `tauri.conf.json`) with global shortcut `Ctrl+Alt+Space` and non-focus-stealing `alwaysOnTop` overlay.
  - `db_sqlite.rs`: SQLite WAL persistence scaffold (`AppState` queries).
  - `window_monitor.rs` & `audio_wasapi.rs`: Win32 foreground handle and WASAPI architecture modules (currently containing stubbed process/session reads — see Honest Status below).

### 2. Building on Windows 10 / 11
Target baseline hardware: Intel Core i3-10100, 16 GB RAM, AMD Radeon RX 580 8 GB, Windows 10/11 x64.

```bash
npm install
npm run build
npx tauri build --target x86_64-pc-windows-msvc
```

### 3. Honest Testing & Capability Report
- **Verified in Web/Node Environment**:
  - TypeScript typecheck (`tsc --noEmit`), ESLint (`npm run lint`), Vite production build (`npm run build`), Express API endpoints (`/api/health`, `/api/download/nox-source.zip`, `/api/ai/master-track`), IndexedDB v2 schema migrations, internal mastered track replacement & backup restoration, pre/post PCM signal analysis, duplicate detection, blob integrity verification, custom adaptive profiles, and Theme Studio JSON import/export.
- **Windows-Only / Unverified Rust Modules (Cannot Execute Inside Linux Sandbox)**:
  - Compiling `.msi` / NSIS `.exe` installers requires a Windows MSVC host with Rustup and WebView2.
  - `src-tauri/src/audio_wasapi.rs` and `src-tauri/src/window_monitor.rs` define the IPC commands wired into `src/core/desktopBridge.ts`, but still return placeholder session/foreground values until compiled and implemented against full `windows-rs` COM/Process APIs on a Windows host.
  - Honest 32-bit / 384 kHz DSP boundary: offline 32-bit float processing avoids quantization clipping and harmonic aliasing, and Lanczos-4 sinc interpolation produces valid 384 kHz PCM containers, though it cannot reconstruct high-frequency studio information that was permanently discarded in lossy MP3/AAC files.
