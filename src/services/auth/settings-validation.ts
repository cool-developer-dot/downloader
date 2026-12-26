import type { ThemeMode, UpdateSettingsRequest } from '@/api/types';
import {
  isSupportedLanguage,
  normalizeLanguageCode,
} from '@/constants/languages';
import type { ThemePreference } from '@/store/theme';
import { isThemePreference, normalizeThemePreference } from '@/theme/theme-preference';

const VALID_API_THEMES: ThemeMode[] = ['SYSTEM', 'BLUE', 'LIGHT', 'LOGO', 'DARK', 'RED', 'CREAM', 'MIDNIGHT', 'BLUSH'];

export function isValidThemePreference(value: unknown): value is ThemePreference {
  return isThemePreference(value);
}

export function isValidApiTheme(value: unknown): value is ThemeMode {
  return typeof value === 'string' && VALID_API_THEMES.includes(value as ThemeMode);
}

const API_BY_PREFERENCE: Record<ThemePreference, ThemeMode> = {
  blue: 'BLUE',
  light: 'LIGHT',
  dark: 'DARK',
  red: 'RED',
  cream: 'CREAM',
  midnight: 'MIDNIGHT',
  blush: 'BLUSH',
};

export function themePreferenceToApi(mode: ThemePreference): ThemeMode {
  return API_BY_PREFERENCE[normalizeThemePreference(mode)];
}

/** Legacy LOGO (the old brand-red chrome) → red; legacy SYSTEM → light (no OS takeover). */
export function apiThemeToPreference(theme: ThemeMode): ThemePreference {
  return normalizeThemePreference(theme);
}

export function validateLanguageOrThrow(language: string): string {
  const normalized = normalizeLanguageCode(language);
  if (!isSupportedLanguage(normalized)) {
    throw new Error(`Unsupported language code: ${language}`);
  }
  return normalized;
}

export function validateThemePreferenceOrThrow(mode: ThemePreference): ThemePreference {
  const normalized = normalizeThemePreference(mode);
  if (!isValidThemePreference(normalized)) {
    throw new Error(`Invalid theme preference: ${String(mode)}`);
  }
  return normalized;
}

export function sanitizeUpdatePayload(
  payload: UpdateSettingsRequest,
): UpdateSettingsRequest {
  const next: UpdateSettingsRequest = {};

  if (payload.theme !== undefined) {
    if (!isValidApiTheme(payload.theme)) {
      throw new Error(`Invalid theme: ${String(payload.theme)}`);
    }
    next.theme = payload.theme;
  }

  if (payload.language !== undefined) {
    next.language = validateLanguageOrThrow(payload.language);
  }

  if (payload.notificationsEnabled !== undefined) {
    if (typeof payload.notificationsEnabled !== 'boolean') {
      throw new Error('notificationsEnabled must be a boolean');
    }
    next.notificationsEnabled = payload.notificationsEnabled;
  }

  if (payload.wifiOnlyDownloads !== undefined) {
    if (typeof payload.wifiOnlyDownloads !== 'boolean') {
      throw new Error('wifiOnlyDownloads must be a boolean');
    }
    next.wifiOnlyDownloads = payload.wifiOnlyDownloads;
  }

  if (payload.autoResumeDownloads !== undefined) {
    if (typeof payload.autoResumeDownloads !== 'boolean') {
      throw new Error('autoResumeDownloads must be a boolean');
    }
    next.autoResumeDownloads = payload.autoResumeDownloads;
  }

  if (payload.downloadDirectory !== undefined) {
    const trimmed = payload.downloadDirectory.trim();
    if (trimmed.length === 0 || trimmed.length > 255) {
      throw new Error('downloadDirectory must be a non-empty string up to 255 characters');
    }
    next.downloadDirectory = trimmed;
  }

  return next;
}
