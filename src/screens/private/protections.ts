import type { DsIconName } from '@/design';
import type { TranslateFn, TranslationKey } from '@/localization';
import { ALWAYS_ON_PROTECTIONS, type AlwaysOnProtection } from '@/screens/settings/security/security-settings';

const ROWS: Record<AlwaysOnProtection, { icon: DsIconName; title: TranslationKey; hint: TranslationKey }> = {
  fileEncryption: { icon: 'lock', title: 'fileManager.fileEncryption', hint: 'fileManager.fileEncryptionHint' },
  hideHistory: { icon: 'history', title: 'fileManager.hideHistory', hint: 'fileManager.hideHistoryHint' },
  malwareWarning: { icon: 'alert-triangle', title: 'fileManager.malwareWarning', hint: 'fileManager.malwareWarningHint' },
};

/**
 * Files F10: File encryption (#909), Hide history and Malware warning, the protections VidoraX never turns off, for the
 * Security screen's Other options.
 */
export function protections(t: TranslateFn) {
  return ALWAYS_ON_PROTECTIONS.map((key) => ({ key, icon: ROWS[key].icon, title: t(ROWS[key].title), hint: t(ROWS[key].hint) }));
}
