import { useRef, useState } from 'react';
import {
  Check,
  Download,
  Palette,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import {
  clampDarkBackgroundHex,
  FONT_PRESET_MAP,
  getReadableAccentHex,
  hexToRgbTuple,
  sanitizeImportedThemeTokens,
  THEME_PRESETS,
} from '../data/themes';
import {
  FontPresetId,
  SavedCustomTheme,
  ThemeId,
  ThemeSettings,
  ThemeTokens,
} from '../types/nox';

interface ThemeStudioViewProps {
  theme: ThemeSettings;
  onSelectPreset: (themeId: ThemeId) => void;
  onUpdateTokens: (patch: Partial<ThemeTokens>) => void;
  onSaveCustomTheme: (name: string) => void;
  onApplySavedTheme: (saved: SavedCustomTheme) => void;
  onDeleteSavedTheme: (id: string) => void;
  onResetDefaultTheme: () => void;
  onImportThemeTokens?: (tokens: ThemeTokens, themeName?: string) => void;
}

const ORDERED_THEME_IDS: ThemeId[] = [
  'nox_original',
  'obsidian',
  'bloodline',
  'midnight',
  'void',
  'nebula',
  'arctic',
  'emerald',
];

export function ThemeStudioView({
  theme,
  onSelectPreset,
  onUpdateTokens,
  onSaveCustomTheme,
  onApplySavedTheme,
  onDeleteSavedTheme,
  onResetDefaultTheme,
  onImportThemeTokens,
}: ThemeStudioViewProps) {
  const [customName, setCustomName] = useState('');
  const [ioStatus, setIoStatus] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const activePreset = THEME_PRESETS[theme.activeThemeId] || THEME_PRESETS.nox_original;
  const tokens = theme.customTokens;
  const blurValue = tokens.blurIntensity ?? 24;
  const activeFontPreset: FontPresetId = tokens.fontPreset || 'studio_sans';
  const fontSpec = FONT_PRESET_MAP[activeFontPreset];

  const isCustomized =
    tokens.primaryAccent.toLowerCase() !== activePreset.tokens.primaryAccent.toLowerCase() ||
    tokens.secondaryAccent.toLowerCase() !== activePreset.tokens.secondaryAccent.toLowerCase() ||
    tokens.surfaceTint.toLowerCase() !== activePreset.tokens.surfaceTint.toLowerCase() ||
    clampDarkBackgroundHex(tokens.bgColor) !== activePreset.tokens.bgColor.toLowerCase() ||
    Math.abs(tokens.glassOpacity - activePreset.tokens.glassOpacity) > 0.005 ||
    Math.abs(blurValue - (activePreset.tokens.blurIntensity ?? 24)) > 0.5 ||
    Math.abs(tokens.borderIntensity - activePreset.tokens.borderIntensity) > 0.005 ||
    Math.abs(tokens.glowIntensity - activePreset.tokens.glowIntensity) > 0.005 ||
    tokens.cornerRadius !== activePreset.tokens.cornerRadius ||
    Math.abs(tokens.animationIntensity - activePreset.tokens.animationIntensity) > 0.005 ||
    activeFontPreset !== activePreset.tokens.fontPreset ||
    tokens.bloodDripsEnabled !== activePreset.tokens.bloodDripsEnabled;

  const previewPrimaryRgb = hexToRgbTuple(tokens.primaryAccent, '158, 11, 20');
  const previewSecondaryRgb = hexToRgbTuple(tokens.secondaryAccent, '220, 38, 38');
  const previewTintRgb = hexToRgbTuple(tokens.surfaceTint, '74, 4, 8');
  const previewBg = clampDarkBackgroundHex(tokens.bgColor);
  const previewBgRgb = hexToRgbTuple(previewBg, '0, 0, 0');
  const previewReadableAccent = getReadableAccentHex(tokens.secondaryAccent);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customName.trim();
    if (!trimmed) return;
    onSaveCustomTheme(trimmed);
    setCustomName('');
  };

  const handleExportThemeJson = () => {
    const payload = {
      schema: 'nox-theme/v2',
      exportedAt: new Date().toISOString(),
      name: `${activePreset.name} Custom`,
      baseThemeId: theme.activeThemeId,
      tokens,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nox-theme-${theme.activeThemeId}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1200);
    setIoStatus('Exported active theme configuration to JSON.');
  };

  const handleImportThemeFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { tokens?: Partial<ThemeTokens>; name?: string } & Partial<ThemeTokens>;
      const rawTokens = parsed.tokens && typeof parsed.tokens === 'object' ? parsed.tokens : parsed;
      const sanitized = sanitizeImportedThemeTokens(rawTokens);

      if (onImportThemeTokens) {
        onImportThemeTokens(sanitized, typeof parsed.name === 'string' ? parsed.name : file.name.replace(/\.json$/i, ''));
      } else {
        onUpdateTokens(sanitized);
      }
      setIoStatus(`Imported theme "${typeof parsed.name === 'string' ? parsed.name : file.name}".`);
    } catch {
      setIoStatus('Invalid theme JSON file. Expected NOX theme tokens schema.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-2xl font-semibold text-white">Theme Studio</h1>
            <span
              className="px-2.5 py-0.5 rounded-md text-[11px] font-mono border"
              style={{
                color: 'var(--nox-accent-secondary)',
                borderColor: 'rgba(var(--nox-accent-rgb), 0.45)',
                backgroundColor: 'rgba(var(--nox-accent-rgb), 0.14)',
              }}
            >
              {activePreset.number} · {activePreset.name}
            </span>
            {isCustomized && (
              <span className="px-2 py-0.5 rounded-md text-[10px] font-mono uppercase tracking-wider border border-white/15 bg-white/5 text-zinc-200">
                Customized
              </span>
            )}
          </div>
          <p className="text-sm text-zinc-400 mt-1">
            Switch between 8 curated acoustic atmospheres or customize colors, Liquid Glass blur, typography, and portable JSON themes
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportThemeFile}
            className="hidden"
          />
          <button
            onClick={() => importInputRef.current?.click()}
            className="px-3.5 py-2 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
            <span>Import JSON</span>
          </button>
          <button
            onClick={handleExportThemeJson}
            className="px-3.5 py-2 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
            <span>Export JSON</span>
          </button>
          <button
            onClick={onResetDefaultTheme}
            className="px-4 py-2 rounded-xl nox-glass-subtle text-xs font-medium text-zinc-100 flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" style={{ color: 'var(--nox-accent-secondary)' }} />
            <span>Reset to NOX Original</span>
          </button>
        </div>
      </div>

      {ioStatus && (
        <div
          className="px-4 py-2.5 rounded-xl border text-xs text-zinc-200 flex items-center justify-between"
          style={{
            backgroundColor: 'rgba(var(--nox-accent-rgb), 0.14)',
            borderColor: 'rgba(var(--nox-secondary-rgb), 0.4)',
          }}
        >
          <span>{ioStatus}</span>
          <button onClick={() => setIoStatus(null)} className="text-zinc-400 hover:text-white text-[11px]">
            Dismiss
          </button>
        </div>
      )}

      {/* 8 Curated Theme Cards with Live Mini UI Previews */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {ORDERED_THEME_IDS.map((id) => {
          const preset = THEME_PRESETS[id];
          const isActive = theme.activeThemeId === id;
          const accentRgb = hexToRgbTuple(preset.tokens.primaryAccent);
          const secRgb = hexToRgbTuple(preset.tokens.secondaryAccent);
          const tintRgb = hexToRgbTuple(preset.tokens.surfaceTint);

          return (
            <button
              key={id}
              onClick={() => onSelectPreset(id)}
              className={`group text-left p-4 transition-all hover:-translate-y-0.5 ${
                isActive ? 'nox-glass-elevated nox-active-surface' : 'nox-glass'
              }`}
            >
              {/* Live Miniature Theme Preview Window */}
              <div
                className="relative h-24 w-full overflow-hidden p-2.5 flex flex-col justify-between mb-3 transition-transform duration-300 group-hover:scale-[1.01]"
                style={{
                  backgroundColor: preset.tokens.bgColor,
                  borderRadius: `${Math.max(8, preset.tokens.cornerRadius - 4)}px`,
                  border: `1px solid rgba(${accentRgb}, ${Math.max(0.28, preset.tokens.borderIntensity)})`,
                  boxShadow: `inset 0 0 24px -10px rgba(${accentRgb}, ${preset.tokens.glowIntensity * 0.65})`,
                }}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: preset.tokens.secondaryAccent }}
                    />
                    <span className="text-[9px] font-mono tracking-wider text-zinc-300">
                      NOX {preset.number}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span
                      className="w-3 h-1 rounded-full"
                      style={{ backgroundColor: preset.tokens.primaryAccent }}
                    />
                    <span
                      className="w-1.5 h-1 rounded-full"
                      style={{ backgroundColor: preset.tokens.secondaryAccent }}
                    />
                  </div>
                </div>

                <div
                  className="px-2 py-1.5 flex items-end justify-between gap-2"
                  style={{
                    background: `linear-gradient(155deg, rgba(${tintRgb}, ${
                      preset.tokens.glassOpacity * 0.9
                    }) 0%, rgba(0,0,0,0.86) 100%)`,
                    border: `1px solid rgba(${secRgb}, ${preset.tokens.borderIntensity * 0.65})`,
                    borderRadius: `${Math.max(6, preset.tokens.cornerRadius - 6)}px`,
                  }}
                >
                  <div className="space-y-1">
                    <div className="w-10 h-1.5 rounded-full bg-white/80" />
                    <div className="w-7 h-1 rounded-full bg-white/30" />
                  </div>
                  <div className="flex items-end gap-0.5 h-4">
                    {[0.45, 0.85, 0.6, 1, 0.7].map((bar, idx) => (
                      <span
                        key={idx}
                        className="w-1 rounded-t-sm"
                        style={{
                          height: `${Math.round(bar * 14)}px`,
                          backgroundColor:
                            idx % 2 === 0
                              ? preset.tokens.secondaryAccent
                              : preset.tokens.primaryAccent,
                        }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="text-[10px] font-mono"
                    style={{ color: isActive ? 'var(--nox-accent-secondary)' : '#A1A1AA' }}
                  >
                    {preset.number}
                  </span>
                  <h3 className="font-display text-sm font-semibold text-white truncate">
                    {preset.name}
                  </h3>
                </div>
                {isActive && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono shrink-0"
                    style={{
                      backgroundColor: 'rgba(var(--nox-accent-rgb), 0.25)',
                      color: 'var(--nox-accent-secondary)',
                      border: '1px solid rgba(var(--nox-secondary-rgb), 0.45)',
                    }}
                  >
                    <Check className="w-2.5 h-2.5" />
                    Active
                  </span>
                )}
              </div>

              <p className="text-[11px] font-medium text-zinc-300 mt-1">{preset.subtitle}</p>
              <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed line-clamp-2">
                {preset.description}
              </p>
            </button>
          );
        })}
      </div>

      {/* Advanced Theme Customizer + Saved Custom Themes */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Live Token Editor */}
        <div className="lg:col-span-7 nox-glass p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
              <h2 className="font-display text-base font-semibold text-white">
                Advanced Theme Customization
              </h2>
            </div>
            <span className="text-[11px] font-mono text-zinc-400">
              Live CSS Token Engine
            </span>
          </div>

          {/* Live Interactive Surface Preview */}
          <div
            aria-label="Live theme surface preview"
            className="relative overflow-hidden p-4 transition-all"
            style={{
              backgroundColor: previewBg,
              borderRadius: `${tokens.cornerRadius}px`,
              border: `1px solid rgba(${previewPrimaryRgb}, ${Math.max(0.28, tokens.borderIntensity)})`,
              boxShadow: `inset 0 0 42px -14px rgba(${previewPrimaryRgb}, ${tokens.glowIntensity * 0.72})`,
              fontFamily: fontSpec.body,
            }}
          >
            <div
              className="relative p-3.5 flex flex-wrap items-center justify-between gap-4"
              style={{
                borderRadius: `${Math.max(6, tokens.cornerRadius - 3)}px`,
                background: `linear-gradient(160deg, rgba(${previewTintRgb}, ${
                  tokens.glassOpacity * 0.88
                }) 0%, rgba(${previewBgRgb}, 0.92) 100%)`,
                backdropFilter: `blur(${blurValue}px) saturate(145%)`,
                WebkitBackdropFilter: `blur(${blurValue}px) saturate(145%)`,
                border: `1px solid rgba(${previewSecondaryRgb}, ${tokens.borderIntensity * 0.75})`,
                boxShadow: `inset 0 1px 0 rgba(${previewSecondaryRgb}, ${
                  tokens.glowIntensity * 0.35
                }), 0 12px 30px -12px rgba(${previewPrimaryRgb}, ${tokens.glowIntensity * 0.75})`,
              }}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: previewReadableAccent,
                      boxShadow: `0 0 10px rgba(${previewSecondaryRgb}, 0.85)`,
                    }}
                  />
                  <span
                    className="text-[10px] font-mono uppercase tracking-wider"
                    style={{ color: previewReadableAccent }}
                  >
                    Live Surface Preview · {fontSpec.label}
                  </span>
                </div>
                <p
                  className="text-sm font-semibold text-white truncate"
                  style={{ fontFamily: fontSpec.display }}
                >
                  NOX Liquid Glass Environment
                </p>
                <p className="text-[11px] text-zinc-400">
                  {Math.round(tokens.glassOpacity * 100)}% glass · {blurValue}px blur ·{' '}
                  {tokens.cornerRadius}px radius · Drip Edge {tokens.bloodDripsEnabled ? 'On' : 'Off'}
                </p>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <span
                  className="px-2.5 py-1 text-[11px] font-mono border text-zinc-100"
                  style={{
                    borderRadius: `${Math.max(6, Math.round(tokens.cornerRadius * 0.65))}px`,
                    background: `rgba(${previewTintRgb}, 0.45)`,
                    borderColor: `rgba(${previewSecondaryRgb}, ${tokens.borderIntensity})`,
                  }}
                >
                  {previewBg}
                </span>
                <span
                  className="px-3 py-1.5 text-xs font-medium text-white border"
                  style={{
                    borderRadius: `${Math.max(6, Math.round(tokens.cornerRadius * 0.7))}px`,
                    background: `linear-gradient(180deg, rgba(${previewPrimaryRgb}, 0.96) 0%, rgba(${previewTintRgb}, 0.98) 100%)`,
                    borderColor: `rgba(${previewSecondaryRgb}, 0.52)`,
                    boxShadow: `0 8px 20px -6px rgba(${previewPrimaryRgb}, ${
                      tokens.glowIntensity * 0.9
                    })`,
                  }}
                >
                  Accent Control
                </span>
              </div>
            </div>
          </div>

          {/* Color Pickers */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            {(
              [
                ['primaryAccent', 'Primary Accent', tokens.primaryAccent],
                ['secondaryAccent', 'Secondary Accent', tokens.secondaryAccent],
                ['surfaceTint', 'Glass Tint', tokens.surfaceTint],
                ['bgColor', 'Canvas Base', clampDarkBackgroundHex(tokens.bgColor)],
              ] as const
            ).map(([field, label, val]) => (
              <label
                key={field}
                className="nox-glass-subtle p-3 flex items-center justify-between gap-2 cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-[11px] text-zinc-300 truncate">{label}</p>
                  <p className="text-[10px] font-mono text-zinc-400 uppercase mt-0.5">{val}</p>
                </div>
                <input
                  type="color"
                  value={val}
                  onChange={(e) =>
                    onUpdateTokens({
                      [field]:
                        field === 'bgColor'
                          ? clampDarkBackgroundHex(e.target.value)
                          : e.target.value,
                    })
                  }
                  className="w-8 h-8 rounded-lg cursor-pointer bg-transparent border border-white/15 shrink-0"
                />
              </label>
            ))}
          </div>

          {/* Quantitative Glass, Blur & Motion Sliders */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 pt-2 border-t border-white/10">
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-zinc-300">Glass Opacity</span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {Math.round(tokens.glassOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.25}
                max={0.92}
                step={0.02}
                value={tokens.glassOpacity}
                onChange={(e) => onUpdateTokens({ glassOpacity: Number(e.target.value) })}
                className="w-full nox-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-zinc-300">Blur Intensity</span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {blurValue}px
                </span>
              </div>
              <input
                type="range"
                min={8}
                max={40}
                step={1}
                value={blurValue}
                onChange={(e) => onUpdateTokens({ blurIntensity: Number(e.target.value) })}
                className="w-full nox-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-zinc-300">Border Intensity</span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {Math.round(tokens.borderIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.15}
                max={0.85}
                step={0.02}
                value={tokens.borderIntensity}
                onChange={(e) => onUpdateTokens({ borderIntensity: Number(e.target.value) })}
                className="w-full nox-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-zinc-300">Glow Intensity</span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {Math.round(tokens.glowIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={tokens.glowIntensity}
                onChange={(e) => onUpdateTokens({ glowIntensity: Number(e.target.value) })}
                className="w-full nox-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-zinc-300">Corner Radius</span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {tokens.cornerRadius}px
                </span>
              </div>
              <input
                type="range"
                min={8}
                max={24}
                step={1}
                value={tokens.cornerRadius}
                onChange={(e) => onUpdateTokens({ cornerRadius: Number(e.target.value) })}
                className="w-full nox-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-zinc-300">Animation Intensity</span>
                <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
                  {Math.round(tokens.animationIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={tokens.animationIntensity}
                onChange={(e) => onUpdateTokens({ animationIntensity: Number(e.target.value) })}
                className="w-full nox-slider"
              />
            </div>
          </div>

          {/* Typography & Signature Drip Edge */}
          <div className="pt-3 border-t border-white/10 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Type className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
                <span className="text-xs font-medium text-white">Typography Pairing</span>
              </div>
              <button
                onClick={() => onUpdateTokens({ bloodDripsEnabled: !tokens.bloodDripsEnabled })}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  tokens.bloodDripsEnabled
                    ? 'nox-active-surface text-white'
                    : 'border-white/15 text-zinc-400 hover:text-white'
                }`}
              >
                Atmospheric Drip Edge: {tokens.bloodDripsEnabled ? 'Enabled' : 'Off'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(Object.entries(FONT_PRESET_MAP) as [FontPresetId, (typeof FONT_PRESET_MAP)[FontPresetId]][]).map(
                ([fontId, spec]) => {
                  const selected = activeFontPreset === fontId;
                  return (
                    <button
                      key={fontId}
                      onClick={() => onUpdateTokens({ fontPreset: fontId })}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        selected
                          ? 'nox-active-surface text-white'
                          : 'bg-black/50 border-white/10 text-zinc-300 hover:text-white'
                      }`}
                    >
                      <p className="text-sm font-semibold" style={{ fontFamily: spec.display }}>
                        {spec.label}
                      </p>
                      <p className="text-[11px] text-zinc-400 mt-0.5">{spec.description}</p>
                    </button>
                  );
                }
              )}
            </div>
          </div>
        </div>

        {/* Save & Load Custom Themes */}
        <div className="lg:col-span-5 nox-glass p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4" style={{ color: 'var(--nox-accent-secondary)' }} />
              <h2 className="font-display text-base font-semibold text-white">
                Save Custom Configuration
              </h2>
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">
              Snapshot your palette, blur intensity, typography, corner radius, and motion tuning into IndexedDB, or export portable JSON themes.
            </p>

            <form onSubmit={handleSave} className="flex gap-2">
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Theme name (e.g. Late Night Studio)"
                maxLength={36}
                className="flex-1 px-3 py-2 rounded-xl bg-black/75 border text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                style={{ borderColor: 'rgba(var(--nox-accent-rgb), 0.35)' }}
              />
              <button
                type="submit"
                disabled={!customName.trim()}
                className="px-4 py-2 rounded-xl nox-accent-btn text-xs font-medium text-white flex items-center gap-1.5 disabled:opacity-45"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </form>

            <div className="space-y-2 pt-2 border-t border-white/10">
              <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                Saved Custom Themes ({theme.savedCustomThemes.length})
              </p>

              {theme.savedCustomThemes.length === 0 ? (
                <div className="p-4 rounded-xl bg-black/50 border border-white/10 text-xs text-zinc-500 text-center">
                  No custom snapshots saved yet. Customize any sliders or typography and save above.
                </div>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {theme.savedCustomThemes.map((saved) => {
                    const isApplied =
                      saved.tokens.primaryAccent.toLowerCase() === tokens.primaryAccent.toLowerCase() &&
                      saved.tokens.secondaryAccent.toLowerCase() === tokens.secondaryAccent.toLowerCase() &&
                      clampDarkBackgroundHex(saved.tokens.bgColor) === previewBg &&
                      saved.tokens.cornerRadius === tokens.cornerRadius &&
                      (saved.tokens.blurIntensity ?? 24) === blurValue &&
                      (saved.tokens.fontPreset || 'studio_sans') === activeFontPreset;

                    return (
                      <div
                        key={saved.id}
                        className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border transition-colors ${
                          isApplied
                            ? 'nox-active-surface'
                            : 'bg-black/60 border-white/10 hover:border-white/20'
                        }`}
                      >
                        <button
                          onClick={() => onApplySavedTheme(saved)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/25"
                            style={{
                              background: `linear-gradient(135deg, ${saved.tokens.primaryAccent}, ${saved.tokens.secondaryAccent})`,
                            }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <p className="text-xs font-medium text-white truncate">{saved.name}</p>
                              {isApplied && (
                                <span
                                  className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border shrink-0"
                                  style={{
                                    color: 'var(--nox-accent-secondary)',
                                    borderColor: 'rgba(var(--nox-secondary-rgb), 0.45)',
                                    backgroundColor: 'rgba(var(--nox-accent-rgb), 0.2)',
                                  }}
                                >
                                  Applied
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] font-mono text-zinc-400">
                              {THEME_PRESETS[saved.baseThemeId]?.name || 'Custom'} ·{' '}
                              {saved.tokens.blurIntensity ?? 24}px blur · {saved.tokens.cornerRadius}px
                            </p>
                          </div>
                        </button>
                        <button
                          onClick={() => onDeleteSavedTheme(saved.id)}
                          aria-label={`Delete ${saved.name}`}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-white/5"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div
            className="p-3.5 rounded-xl border text-[11px] text-zinc-300 flex items-center justify-between"
            style={{
              backgroundColor: 'rgba(var(--nox-tint-rgb), 0.25)',
              borderColor: 'rgba(var(--nox-accent-rgb), 0.32)',
            }}
          >
            <span>Dark Luminance Guard</span>
            <span className="font-mono" style={{ color: 'var(--nox-accent-secondary)' }}>
              Enforced ({clampDarkBackgroundHex(tokens.bgColor)})
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
