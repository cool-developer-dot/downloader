/**
 * #35 Paste & Go: what one tap does with whatever was copied. A link opens (also one inside a caption); an address
 * without `https://` opens too; any other text is searched. It used to take links only, so copying a few words and
 * tapping it did nothing but complain. Pure.
 */

import { classifyNavigationInput } from '@/browser/utils/url';

import { linkFromClipboardText } from './clipboard-link';
import { isYouTubeLink } from './pasted-link';

/** A search box takes a line, not a page of copied text. */
export const MAX_PASTED_SEARCH = 300;

export type PasteAndGoDecision =
  | { kind: 'open'; url: string }
  | { kind: 'search'; url: string; query: string }
  /** Refused with the usual message; nothing loads. */
  | { kind: 'youtube'; url: string }
  /** Nothing was copied. */
  | { kind: 'empty' }
  /** An address the browser never opens (`javascript:`, `file:`…). */
  | { kind: 'refused' };

export function decidePasteAndGo(copied: string | null | undefined): PasteAndGoDecision {
  const link = linkFromClipboardText(copied);
  const text = (copied ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_PASTED_SEARCH).trim();
  if (!link && !text) return { kind: 'empty' };

  const intent = classifyNavigationInput(link ?? text);
  switch (intent.kind) {
    case 'navigate':
      return isYouTubeLink(intent.url) ? { kind: 'youtube', url: intent.url } : { kind: 'open', url: link ?? intent.url };
    case 'search':
      return { kind: 'search', url: intent.url, query: text };
    default:
      // An FTP file link is a download, not a page: openPastedLink takes it.
      return link ? { kind: 'open', url: link } : { kind: 'refused' };
  }
}
