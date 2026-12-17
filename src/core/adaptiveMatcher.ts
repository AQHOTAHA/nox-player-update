import { AdaptiveRule, AdaptiveSettings, SimulatedAppContext } from '../types/nox';

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function tokenMatches(token: string, target: string): boolean {
  const clean = token.trim().toLowerCase();
  if (!clean) return false;
  const hay = target.toLowerCase();

  if (clean.includes('*')) {
    const regexStr = clean.split('*').map(escapeRegex).join('.*');
    return new RegExp(`^${regexStr}$`, 'i').test(hay) || new RegExp(regexStr, 'i').test(hay);
  }
  return hay.includes(clean);
}

/**
 * Matches a live foreground process name or window title against user-configured AdaptiveRules.
 * Splits semicolon or comma-separated tokens (e.g. "VALORANT-Win64-Shipping.exe;cs2.exe;Apex").
 */
export function matchAdaptiveRule(
  processName: string,
  windowTitle: string | undefined,
  rules: AdaptiveRule[]
): AdaptiveRule | null {
  const proc = (processName || '').trim();
  const title = (windowTitle || '').trim();
  if (!proc && !title) return null;

  for (const rule of rules) {
    if (!rule.enabled) continue;
    const tokens = rule.processPattern
      .split(/[;,]/)
      .map((t) => t.trim())
      .filter(Boolean);

    for (const token of tokens) {
      if ((proc && tokenMatches(token, proc)) || (title && tokenMatches(token, title))) {
        return rule;
      }
    }
  }
  return null;
}

/**
 * Computes effective adaptive configuration from a simulated or native foreground app context,
 * honoring enabled user automation rules before falling back to preset app recommendations.
 */
export function resolveContextAutomation(
  app: SimulatedAppContext,
  rules: AdaptiveRule[]
) {
  const matchedRule = matchAdaptiveRule(app.processName, app.displayName, rules);
  return {
    matchedRule,
    profileId: matchedRule ? matchedRule.profileId : app.recommendedProfile,
    maxVolumeOverride: matchedRule ? matchedRule.maxMusicVolume : null,
    minFloorOverride: matchedRule ? matchedRule.duckingFloor : null,
  };
}

/**
 * Deterministic adaptive gain target calculation used by NoxAudioEngine.
 * When preserveEnvironmentalAudio is active, onset shifts earlier (-52 dBFS) with
 * steeper sensitivity so subtle environmental cues remain audible above music.
 */
export function computeAdaptiveTargetGain(
  externalSignalDb: number,
  adaptive: Pick<
    AdaptiveSettings,
    | 'enabled'
    | 'manualOverride'
    | 'sensitivity'
    | 'minVolume'
    | 'maxVolume'
    | 'preserveEnvironmentalAudio'
  >
): number {
  if (!adaptive.enabled || adaptive.manualOverride) {
    return 1.0;
  }

  const floor = Math.max(0.05, Math.min(adaptive.minVolume, adaptive.maxVolume));
  const ceiling = Math.min(1.0, Math.max(adaptive.minVolume, adaptive.maxVolume));

  const onsetDb = adaptive.preserveEnvironmentalAudio ? -52 : -38;
  const spanDb = adaptive.preserveEnvironmentalAudio ? 28 : 26;
  const activityNorm = Math.max(0, Math.min(1, (externalSignalDb - onsetDb) / spanDb));
  const curveScale = adaptive.preserveEnvironmentalAudio ? 1.15 : 1.0;
  const duckAmount = Math.min(1, activityNorm * adaptive.sensitivity * curveScale);

  return Math.max(floor, Math.min(ceiling, ceiling - duckAmount * (ceiling - floor)));
}

