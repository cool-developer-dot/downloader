import { create } from 'zustand';

/** `download`: any number of them; `text` (#281 "Copy from image"): the one to read. */
export type PageImagesPurpose = 'download' | 'text';

/**
 * #280 "Download Images" opens over the page itself (`PageImagesHost`), not over the Page menu: a page under another
 * screen can't answer what pictures it has.
 */
export const usePageImages = create<{ open: PageImagesPurpose | null; show: (purpose: PageImagesPurpose) => void; hide: () => void }>()((set) => ({
  open: null,
  show: (purpose) => set({ open: purpose }),
  hide: () => set({ open: null }),
}));
