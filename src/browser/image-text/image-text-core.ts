import type { TranslationKey } from '@/localization';
import type { ImageTextResult } from '@modules/vidorax-web';

/** What the sheet shows for a picture: its words, or why there are none. */
export type PictureText = { text: string } | { problem: TranslationKey; languages: boolean };

/** Pure: the module's answer as the sheet shows it. An answer without words counts as none found. */
export function pictureText(result: ImageTextResult | null): PictureText {
  const text = result?.status === 'ok' ? (result.text ?? '').trim() : '';
  if (text) return { text };
  switch (result?.status) {
    case 'ok':
    case 'empty':
      return { problem: 'imageText.none', languages: true };
    case 'unreadable':
      return { problem: 'imageText.unreadable', languages: false };
    case 'tooLarge':
      return { problem: 'imageText.tooLarge', languages: false };
    default:
      return { problem: 'imageText.failed', languages: false };
  }
}
