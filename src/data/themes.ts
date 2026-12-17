import { FontPresetId, ThemeId, ThemePreset, ThemeTokens } from '../types/nox';

export const FONT_PRESET_MAP: Record<
  FontPresetId,
  { label: string; description: string; display: string; body: string }
> = {
  studio_sans: {
    label: 'Studio Sans',
    description: 'Plus Jakarta Sans + DM Sans (NOX Reference)',
    display: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
    body: "'DM Sans', system-ui, -apple-system, sans-serif",
  },
  cinema_condensed: {
    label: 'Cinema Condensed',
    description: 'Barlow Condensed display + DM Sans body',
    display: "'Barlow Condensed', 'Plus Jakarta Sans', sans-serif",
    body: "'DM Sans', system-ui, -apple-system, sans-serif",
  },
  editorial_serif: {
    label: 'Editorial Luxury',
    description: 'Playfair Display headings + DM Sans body',
    display: "'Playfair Display', Georgia, serif",
    body: "'DM Sans', system-ui, -apple-system, sans-serif",
  },
  technical_mono: {
    label: 'Telemetry Mono',
    description: 'JetBrains Mono precision studio instrumentation',
    display: "'JetBrains Mono', ui-monospace, monospace",
    body: "'JetBrains Mono', ui-monospace, monospace",
  },
};

export const THEME_PRESETS: Record<ThemeId, ThemePreset> = {
  nox_original: {
    id: 'nox_original',
    number: '01',
    name: 'NOX ORIGINAL',
    subtitle: 'Pure Pitch-Black & Crimson Red',
    description:
      'The signature NOX identity: light-absorbing pitch-black canvas, deep crimson liquid glass, and subtle arterial motion.',
    tokens: {
      primaryAccent: '#9E0B14',
      secondaryAccent: '#DC2626',
      bgColor: '#000000',
      surfaceTint: '#4A0408',
      glassOpacity: 0.44,
      blurIntensity: 24,
      borderIntensity: 0.42,
      glowIntensity: 0.55,
      cornerRadius: 16,
      animationIntensity: 0.85,
      fontPreset: 'studio_sans',
      bloodDripsEnabled: true,
    },
  },
  obsidian: {
    id: 'obsidian',
    number: '02',
    name: 'OBSIDIAN',
    subtitle: 'Ultra-Dark Graphite & Subtle Silver',
    description:
      'Architectural dark obsidian glass with brushed graphite trim, restrained silver highlights, and luxury studio minimalism.',
    tokens: {
      primaryAccent: '#52525B',
      secondaryAccent: '#D4D4D8',
      bgColor: '#030304',
      surfaceTint: '#18181B',
      glassOpacity: 0.52,
      blurIntensity: 26,
      borderIntensity: 0.36,
      glowIntensity: 0.25,
      cornerRadius: 14,
      animationIntensity: 0.7,
      fontPreset: 'studio_sans',
      bloodDripsEnabled: false,
    },
  },
  bloodline: {
    id: 'bloodline',
    number: '03',
    name: 'BLOODLINE',
    subtitle: 'Deep Black & Intense Blood-Red',
    description:
      'Aggressive dark cinema atmosphere with deeper arterial saturation, heightened rim reflections, and visceral crimson glow.',
    tokens: {
      primaryAccent: '#7F060E',
      secondaryAccent: '#EF4444',
      bgColor: '#000000',
      surfaceTint: '#5C0309',
      glassOpacity: 0.56,
      blurIntensity: 28,
      borderIntensity: 0.54,
      glowIntensity: 0.78,
      cornerRadius: 16,
      animationIntensity: 1.0,
      fontPreset: 'cinema_condensed',
      bloodDripsEnabled: true,
    },
  },
  midnight: {
    id: 'midnight',
    number: '04',
    name: 'MIDNIGHT',
    subtitle: 'Midnight Navy & Electric Blue',
    description:
      'Deep nocturnal navy surfaces illuminated by refined cobalt and crisp electric blue acoustic telemetry.',
    tokens: {
      primaryAccent: '#1D4ED8',
      secondaryAccent: '#38BDF8',
      bgColor: '#02040A',
      surfaceTint: '#0A1935',
      glassOpacity: 0.48,
      blurIntensity: 24,
      borderIntensity: 0.42,
      glowIntensity: 0.58,
      cornerRadius: 16,
      animationIntensity: 0.8,
      fontPreset: 'studio_sans',
      bloodDripsEnabled: false,
    },
  },
  void: {
    id: 'void',
    number: '05',
    name: 'VOID',
    subtitle: 'Pure Monochromatic Minimalism',
    description:
      'Zero distraction pure black and charcoal surfaces engineered for distraction-free mastering and focused listening.',
    tokens: {
      primaryAccent: '#3F3F46',
      secondaryAccent: '#F4F4F5',
      bgColor: '#000000',
      surfaceTint: '#0D0D10',
      glassOpacity: 0.36,
      blurIntensity: 18,
      borderIntensity: 0.24,
      glowIntensity: 0.1,
      cornerRadius: 10,
      animationIntensity: 0.45,
      fontPreset: 'technical_mono',
      bloodDripsEnabled: false,
    },
  },
  nebula: {
    id: 'nebula',
    number: '06',
    name: 'NEBULA',
    subtitle: 'Deep Purple & Cosmic Glass',
    description:
      'Rich nocturnal plum glass surfaces paired with cosmic violet accents and serene atmospheric depth.',
    tokens: {
      primaryAccent: '#7C3AED',
      secondaryAccent: '#C084FC',
      bgColor: '#040208',
      surfaceTint: '#1E0B36',
      glassOpacity: 0.46,
      blurIntensity: 28,
      borderIntensity: 0.44,
      glowIntensity: 0.62,
      cornerRadius: 18,
      animationIntensity: 0.85,
      fontPreset: 'editorial_serif',
      bloodDripsEnabled: false,
    },
  },
  arctic: {
    id: 'arctic',
    number: '07',
    name: 'ARCTIC',
    subtitle: 'Frosted Glass, Ice Blue & Silver',
    description:
      'Cool subzero dark slate with high-clarity frosted glass refraction, ice-blue indicators, and metallic silver accents.',
    tokens: {
      primaryAccent: '#0284C7',
      secondaryAccent: '#7DD3FC',
      bgColor: '#03070C',
      surfaceTint: '#0C1E2E',
      glassOpacity: 0.42,
      blurIntensity: 32,
      borderIntensity: 0.4,
      glowIntensity: 0.48,
      cornerRadius: 16,
      animationIntensity: 0.75,
      fontPreset: 'studio_sans',
      bloodDripsEnabled: false,
    },
  },
  emerald: {
    id: 'emerald',
    number: '08',
    name: 'EMERALD',
    subtitle: 'Dark Forest Green & Jade Glass',
    description:
      'Deep botanical obsidian paired with luminous emerald highlights and balanced studio-grade glass depth.',
    tokens: {
      primaryAccent: '#059669',
      secondaryAccent: '#34D399',
      bgColor: '#010604',
      surfaceTint: '#05261A',
      glassOpacity: 0.46,
      blurIntensity: 24,
      borderIntensity: 0.42,
      glowIntensity: 0.52,
      cornerRadius: 16,
      animationIntensity: 0.8,
      fontPreset: 'studio_sans',
      bloodDripsEnabled: false,
    },
  },
};

export function hexToRgbTuple(hex: string, fallback = '158, 11, 20'): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `${r}, ${g}, ${b}`;
    }
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `${r}, ${g}, ${b}`;
    }
  }
  return fallback;
}

/**
 * Ensures background luminance stays dark enough so NOX's light foreground typography
 * never loses contrast, even if a user experiments with bright hex colors.
 */
export function clampDarkBackgroundHex(hex: string): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return '#000000';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return '#000000';
  // Cap maximum channel luminance to keep a true dark studio backdrop (#00..#18)
  const cap = (v: number) => Math.min(24, Math.max(0, v)).toString(16).padStart(2, '0');
  return `#${cap(r)}${cap(g)}${cap(b)}`;
}

/**
 * Computes an accessible readable highlight color from any primary/secondary accent
 * so small monospace labels stay legible on near-black glass.
 */
export function getReadableAccentHex(hex: string): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return '#F87171';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return '#F87171';
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (lum >= 0.34) return `#${clean}`;
  // Lift dark accent proportionally toward light while preserving hue
  const boost = (c: number) => Math.min(245, Math.round(c + (245 - c) * 0.42));
  return `#${boost(r).toString(16).padStart(2, '0')}${boost(g).toString(16).padStart(2, '0')}${boost(b).toString(16).padStart(2, '0')}`;
}

export function sanitizeImportedThemeTokens(raw: Partial<ThemeTokens>): ThemeTokens {
  const base = THEME_PRESETS.nox_original.tokens;
  const clampNum = (val: unknown, min: number, max: number, fb: number) =>
    typeof val === 'number' && Number.isFinite(val) ? Math.min(max, Math.max(min, val)) : fb;
  const safeHex = (val: unknown, fb: string) =>
    typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim()) ? val.trim() : fb;
  const fontPreset: FontPresetId =
    raw.fontPreset && raw.fontPreset in FONT_PRESET_MAP ? raw.fontPreset : base.fontPreset;

  return {
    primaryAccent: safeHex(raw.primaryAccent, base.primaryAccent),
    secondaryAccent: safeHex(raw.secondaryAccent, base.secondaryAccent),
    bgColor: clampDarkBackgroundHex(safeHex(raw.bgColor, base.bgColor)),
    surfaceTint: safeHex(raw.surfaceTint, base.surfaceTint),
    glassOpacity: clampNum(raw.glassOpacity, 0.25, 0.92, base.glassOpacity),
    blurIntensity: clampNum(raw.blurIntensity, 8, 40, base.blurIntensity),
    borderIntensity: clampNum(raw.borderIntensity, 0.15, 0.85, base.borderIntensity),
    glowIntensity: clampNum(raw.glowIntensity, 0, 1, base.glowIntensity),
    cornerRadius: clampNum(raw.cornerRadius, 8, 24, base.cornerRadius),
    animationIntensity: clampNum(raw.animationIntensity, 0, 1, base.animationIntensity),
    fontPreset,
    bloodDripsEnabled:
      typeof raw.bloodDripsEnabled === 'boolean' ? raw.bloodDripsEnabled : base.bloodDripsEnabled,
  };
}

export function applyThemeTokensToDocument(tokens: ThemeTokens): void {
  const root = document.documentElement;
  const safeBg = clampDarkBackgroundHex(tokens.bgColor);
  const accentRgb = hexToRgbTuple(tokens.primaryAccent, '158, 11, 20');
  const secondaryRgb = hexToRgbTuple(tokens.secondaryAccent, '220, 38, 38');
  const tintRgb = hexToRgbTuple(tokens.surfaceTint, '74, 4, 8');
  const readableSecondary = getReadableAccentHex(tokens.secondaryAccent);
  const blurPx = Math.min(40, Math.max(8, tokens.blurIntensity ?? 24));
  const fontSpec = FONT_PRESET_MAP[tokens.fontPreset] || FONT_PRESET_MAP.studio_sans;

  root.style.setProperty('--nox-bg-primary', safeBg);
  root.style.setProperty('--nox-bg-rgb', hexToRgbTuple(safeBg, '0, 0, 0'));
  root.style.setProperty('--nox-accent-primary', tokens.primaryAccent);
  root.style.setProperty('--nox-accent-secondary', readableSecondary);
  root.style.setProperty('--nox-accent-raw-secondary', tokens.secondaryAccent);
  root.style.setProperty('--nox-accent-rgb', accentRgb);
  root.style.setProperty('--nox-secondary-rgb', secondaryRgb);
  root.style.setProperty('--nox-tint-rgb', tintRgb);
  root.style.setProperty('--nox-glass-opacity', String(tokens.glassOpacity));
  root.style.setProperty('--nox-blur', `${blurPx}px`);
  root.style.setProperty('--nox-border-alpha', String(tokens.borderIntensity));
  root.style.setProperty('--nox-glow-intensity', String(tokens.glowIntensity));
  root.style.setProperty('--nox-radius', `${tokens.cornerRadius}px`);
  root.style.setProperty('--nox-anim-scale', String(tokens.animationIntensity));
  root.style.setProperty('--nox-font-display', fontSpec.display);
  root.style.setProperty('--nox-font-body', fontSpec.body);

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', safeBg);
  }
}
