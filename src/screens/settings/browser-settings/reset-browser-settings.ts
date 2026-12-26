import { BROWSER_SETTING_KEYS } from '@/browser/settings/browser-setting-keys';
import { applySettings } from '@/screens/settings/backup-reset/apply-settings';
import type { SettingsKey } from '@/store/settings';
import { settingsResetEntries } from '@/store/settings/reset';
import { initialSettingsState } from '@/store/settings/state';

const BROWSER_KEYS = new Set<string>(BROWSER_SETTING_KEYS);

/** Every browser setting back to its default (the app's Reset, limited to `BROWSER_SETTING_KEYS`); the language is kept. */
export function resetBrowserSettings(): void {
  const entries = settingsResetEntries(initialSettingsState as unknown as Record<string, unknown>).filter(([key]) =>
    BROWSER_KEYS.has(key),
  ) as [SettingsKey, unknown][];
  applySettings(entries);
}
