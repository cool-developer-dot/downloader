import { File } from 'expo-file-system';

import { withExpectedSystemScreen } from '@/security/app-lock/expected-system-screen';

const MAX_FILE_BYTES = 512 * 1024;

export type LinksFile = { text: string } | { error: 'too-large' | 'unreadable' };

/** Import Links from File (#293): the text of the .txt file the user picks; null when they pick none. */
export async function pickLinksFile(): Promise<LinksFile | null> {
  try {
    // The system file picker is part of this action: App Lock does not relock for it (fix/app-lock-grace).
    const picked = await withExpectedSystemScreen(() => File.pickFileAsync({ mimeTypes: ['text/plain', 'text/*'] }));
    if (picked.canceled || !picked.result) return null;
    const file = picked.result;
    if (typeof file.size === 'number' && file.size > MAX_FILE_BYTES) return { error: 'too-large' };
    return { text: (await file.text()).slice(0, MAX_FILE_BYTES) };
  } catch {
    return { error: 'unreadable' };
  }
}
