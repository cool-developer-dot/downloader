import type { openAnyFileWith, shareAnyFile } from '@/files/ops/file-ops';
import { filesExtras } from '@/files/ui/files-extras';
import { translate, type TranslationKey } from '@/localization';
import { AccessibilityInfo, Platform, ToastAndroid } from 'react-native';

/** A short message: a toast on Android, and read out by TalkBack. */
export function announce(message: string): void {
  if (Platform.OS === 'android') {
    ToastAndroid.show(message, ToastAndroid.SHORT);
  }
  AccessibilityInfo.announceForAccessibility(message);
}

type Say = (key: TranslationKey) => string;

/** Says what came of "Open with" when nothing on the screen shows it. */
export function announceOpen(result: Awaited<ReturnType<typeof openAnyFileWith>>, t: Say): void {
  if (result === 'no-app') announce(t('fileManager.noApp'));
  else if (result === 'saved') announce(t('filesGuide.savedToOpen'));
  else if (result === 'failed') announce(t('files.openFailed'));
}

export function announceShare(result: Awaited<ReturnType<typeof shareAnyFile>>, t: Say): void {
  if (result === 'saved') announce(t('filesGuide.savedToShare'));
  else if (result === 'failed') announce(t('files.shareFailed'));
}

/** #983 Read-only mode: while it is on, whatever would change files says so instead. True when it stopped the action. */
export function stoppedByReadOnly(): boolean {
  if (!filesExtras().readOnly) return false;
  // A guest can't switch it off, so the way to do that is not for them.
  announce(translate(filesExtras().guest ? 'browserProfiles.notInGuest' : 'filesGuide.readOnlyOn'));
  return true;
}
