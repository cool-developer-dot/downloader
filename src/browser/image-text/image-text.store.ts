import { create } from 'zustand';

/** A picture to read: one on the page in front (`pageUrl`), or one picked from the phone. */
export type PictureToRead = { uri: string; pageUrl: string | null };

/** #281 "Copy text from image" of a picture on the page opens over the page (`ImageTextHost`). */
export const useImageText = create<{ picture: PictureToRead | null; read: (picture: PictureToRead) => void; close: () => void }>()((set) => ({
  picture: null,
  read: (picture) => set({ picture }),
  close: () => set({ picture: null }),
}));
