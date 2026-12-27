import { create } from 'zustand';

/**
 * #280 "Download Images" opens over the page itself (`PageImagesHost`), not over the Page menu: a page under another
 * screen can't answer what pictures it has.
 */
export const usePageImages = create<{ open: boolean; show: () => void; hide: () => void }>()((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
}));
