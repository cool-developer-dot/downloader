import { resolveDisplayTitle } from '@/downloads/quality/format';
import type { AnalyzedMediaSelection } from '@/downloads/quality/types';

/**
 * A pasted link as the native handoff takes it: the link is its own page (as in Batch Add), and it always has a name —
 * the analysis' title, else the link's file name. The sheet's Rename row and the download itself both read this, so
 * the name shown is the name saved.
 */
export function pastedLinkOffer(selection: AnalyzedMediaSelection): { selection: AnalyzedMediaSelection; pageUrl: string } {
  return {
    selection: selection.title?.trim() ? selection : { ...selection, title: resolveDisplayTitle(selection) },
    pageUrl: selection.finalUrl || selection.sourceUrl,
  };
}
