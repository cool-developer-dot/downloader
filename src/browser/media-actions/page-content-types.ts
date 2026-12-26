import { create } from 'zustand';

/** How many recent pages' types are remembered (back/forward and tab switches look them up again). */
const MAX_PAGES = 50;

type PageContentTypesState = {
  /** `document.contentType` each recently loaded page reported, by its URL. */
  byUrl: Record<string, string>;
  record: (url: string, contentType: string) => void;
};

/**
 * The document type each page reported when it loaded (browser chrome bridge `ready`). Tells the download bar that
 * the page in front is a plain file the browser displays (a .txt, a .json, a subtitle, an image) so it can offer
 * "Download file". In memory only; never persisted.
 */
export const usePageContentTypes = create<PageContentTypesState>((set) => ({
  byUrl: {},
  record: (url, contentType) =>
    set((state) => {
      if (state.byUrl[url] === contentType) return state;
      const next: Record<string, string> = { ...state.byUrl };
      delete next[url];
      next[url] = contentType;
      const urls = Object.keys(next);
      for (const old of urls.slice(0, Math.max(0, urls.length - MAX_PAGES))) delete next[old];
      return { byUrl: next };
    }),
}));
