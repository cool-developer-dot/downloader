import type { SettingsState } from './types';

/**
 * 1.2.0: the client approved live recording, so it left beta and is on by default. Settings saved before then (no
 * `liveRecordingApproved` flag) are switched on once; after that the user's own choice is kept.
 */
export function liveRecordingMigration(
  persisted: Partial<SettingsState>,
): Pick<SettingsState, 'liveRecording' | 'liveRecordingApproved'> | Record<string, never> {
  return persisted.liveRecordingApproved === true ? {} : { liveRecording: true, liveRecordingApproved: true };
}

/**
 * "Sleep unused tabs" was off unless somebody found the setting; it is now an hour by default. Settings saved before
 * then (no `tabSleepDefaultOn` flag) still hold the old default "off" and move to the new one once; a time the user
 * chose, and an "off" chosen from now on, are kept.
 */
export function tabSleepMigration(
  persisted: Partial<SettingsState>,
): Partial<Pick<SettingsState, 'tabSleepAfter' | 'tabSleepDefaultOn'>> {
  if (persisted.tabSleepDefaultOn === true) return {};
  const untouched = persisted.tabSleepAfter === undefined || persisted.tabSleepAfter === 'off';
  return untouched ? { tabSleepAfter: '1h', tabSleepDefaultOn: true } : { tabSleepDefaultOn: true };
}
