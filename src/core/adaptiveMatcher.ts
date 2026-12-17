import { AdaptiveRule, SimulatedAppContext } from '../types/nox';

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
