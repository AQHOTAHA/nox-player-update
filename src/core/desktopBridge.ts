import { AdaptiveRule, GamingProfileId } from '../types/nox';

export interface NativeForegroundContext {
  process_name: string;
  window_title: string;
  is_likely_exclusive_fullscreen: boolean;
}

export interface NativeAudioEndpointInfo {
  id: string;
  friendly_name: string;
  is_default: boolean;
}

export interface NativeAudioSessionPeak {
  process_id: number;
  peak_level: number;
  is_active: boolean;
}

interface NativeAdaptiveRuleRecord {
  id: string;
  process_pattern: string;
  app_label: string;
  profile_id: string;
  max_music_volume: number;
  ducking_floor: number;
  enabled: boolean;
}

interface TauriInternals {
  invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriInternals;
    showSaveFilePicker?: (options?: {
      suggestedName?: string;
      types?: { description?: string; accept: Record<string, string[]> }[];
    }) => Promise<FileSystemFileHandle>;
  }
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.__TAURI_INTERNALS__?.invoke === 'function'
  );
}

export async function invokeDesktopCommand<T>(
  command: string,
  args?: Record<string, unknown>
): Promise<T | null> {
  if (!isTauriRuntime() || !window.__TAURI_INTERNALS__?.invoke) {
    return null;
  }
  try {
    return await window.__TAURI_INTERNALS__.invoke<T>(command, args);
  } catch {
    return null;
  }
}

export async function getNativeForegroundContext(): Promise<NativeForegroundContext | null> {
  return invokeDesktopCommand<NativeForegroundContext>('get_foreground_context');
}

export async function listNativeWasapiEndpoints(): Promise<NativeAudioEndpointInfo[] | null> {
  return invokeDesktopCommand<NativeAudioEndpointInfo[]>('list_wasapi_endpoints');
}

export async function sampleNativeAudioSessions(): Promise<NativeAudioSessionPeak[] | null> {
  return invokeDesktopCommand<NativeAudioSessionPeak[]>('sample_active_audio_sessions');
}

const VALID_GAMING_PROFILES: ReadonlySet<string> = new Set([
  'fps_competitive',
  'immersive_gaming',
  'open_world',
  'racing',
  'coding_focus',
  'video_monitoring',
]);

export async function loadDesktopAdaptiveRules(): Promise<AdaptiveRule[] | null> {
  const records = await invokeDesktopCommand<NativeAdaptiveRuleRecord[]>(
    'load_desktop_adaptive_rules'
  );
  if (!records) return null;
  return records.map((r) => ({
    id: r.id,
    processPattern: r.process_pattern,
    appLabel: r.app_label,
    profileId: VALID_GAMING_PROFILES.has(r.profile_id)
      ? (r.profile_id as GamingProfileId)
      : 'fps_competitive',
    maxMusicVolume: r.max_music_volume,
    duckingFloor: r.ducking_floor,
    enabled: r.enabled,
  }));
}

export async function saveDesktopAdaptiveRule(rule: AdaptiveRule): Promise<boolean> {
  const res = await invokeDesktopCommand<boolean>('save_desktop_adaptive_rule', {
    rule: {
      id: rule.id,
      process_pattern: rule.processPattern,
      app_label: rule.appLabel,
      profile_id: rule.profileId,
      max_music_volume: rule.maxMusicVolume,
      ducking_floor: rule.duckingFloor,
      enabled: rule.enabled,
    } satisfies NativeAdaptiveRuleRecord,
  });
  return Boolean(res);
}

export async function deleteDesktopAdaptiveRule(ruleId: string): Promise<boolean> {
  const res = await invokeDesktopCommand<boolean>('delete_desktop_adaptive_rule', {
    ruleId,
  });
  return Boolean(res);
}

export function supportsFileSystemPicker(): boolean {
  return typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';
}

/**
 * Prompts the user to save/overwrite a target audio file on disk using the
 * browser's File System Access API (`showSaveFilePicker`), writing a downloadable
 * backup first if requested. Returns `'saved'`, `'cancelled'`, or `'unsupported'`.
 */
export async function saveAudioToUserChosenDiskFile(
  masterBlob: Blob,
  suggestedName: string,
  originalBackupBlob?: Blob | null,
  originalBackupFileName?: string
): Promise<'saved' | 'cancelled' | 'unsupported'> {
  if (!supportsFileSystemPicker() || !window.showSaveFilePicker) {
    return 'unsupported';
  }

  try {
    const handle = await window.showSaveFilePicker({
      suggestedName,
      types: [
        {
          description: 'WAV Lossless Audio',
          accept: { 'audio/wav': ['.wav'] },
        },
      ],
    });

    // Save a local downloadable backup before writing to disk if provided
    if (originalBackupBlob && originalBackupFileName) {
      const backupUrl = URL.createObjectURL(originalBackupBlob);
      const a = document.createElement('a');
      a.href = backupUrl;
      a.download = originalBackupFileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(backupUrl), 1500);
    }

    const writable = await handle.createWritable();
    await writable.write(masterBlob);
    await writable.close();
    return 'saved';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    throw err;
  }
}
