@echo off
echo ====================================================
echo   NOX — Intelligent Audio Environment (Windows Build)
echo ====================================================
echo.
where cargo >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Rust toolchain not found. Install from https://rustup.rs/
  pause
  exit /b 1
)
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js 20+ not found. Install from https://nodejs.org/
  pause
  exit /b 1
)
echo [1/3] Installing npm dependencies...
call npm install
if %errorlevel% neq 0 exit /b 1

echo [2/3] Building frontend bundle...
call npm run build
if %errorlevel% neq 0 exit /b 1

echo [3/3] Building Windows MSI and NSIS (.exe) installers via Tauri 2...
call npx tauri build --target x86_64-pc-windows-msvc
if %errorlevel% neq 0 exit /b 1

echo.
echo Build complete! Installers are located in:
echo   src-tauri\target\x86_64-pc-windows-msvc\release\bundle\msi\
echo   src-tauri\target\x86_64-pc-windows-msvc\release\bundle\nsis\
pause
