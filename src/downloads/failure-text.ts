import { getActiveLanguage, getFlattenedCatalog } from '@/localization/translate';

/**
 * Why a download failed, for the person reading it. The row keeps the words it failed with: English ones from the
 * JavaScript engine, or the language the app had then. In another language the reason comes from its code instead.
 */
export function failureText(item: { errorCode?: string | null; errorMessage?: string | null }): string | null {
  const stored = item.errorMessage?.trim() || null;
  if (getActiveLanguage() === 'en' || !item.errorCode) {
    return stored;
  }
  const catalog = getFlattenedCatalog();
  return catalog[`downloadFailures.${item.errorCode}`] ?? catalog[`errors.codes.${item.errorCode}`] ?? stored;
}
