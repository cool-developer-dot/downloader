/** #637 Album Art: the picture inside a song's file, as a file of the cache that an <Image> can show. */

import { Directory, File, Paths } from 'expo-file-system';

import { withExpectedSystemScreen } from '@/security/app-lock/expected-system-screen';

import { loadFileTags } from './media-file-tags';

const extensionOf = (mimeType: string) => (/png/i.test(mimeType) ? 'png' : 'jpg');

/** Null when the file has no picture. */
export async function albumArtUri(mediaId: string): Promise<string | null> {
  const picture = (await loadFileTags(mediaId))?.picture;
  if (!picture) return null;
  const directory = new Directory(Paths.cache, 'album-art');
  if (!directory.exists) directory.create({ intermediates: true });
  const file = new File(directory, `${mediaId.replace(/[^\w-]/g, '_')}.${extensionOf(picture.mimeType)}`);
  if (!file.exists) {
    file.create();
    file.write(picture.bytes);
  }
  return file.uri;
}

/** Writes the picture into a folder the user picks; false when they pick none. */
export async function saveAlbumArt(mediaId: string, title: string): Promise<boolean> {
  const picture = (await loadFileTags(mediaId))?.picture;
  if (!picture) return false;
  const directory = await withExpectedSystemScreen(() => Directory.pickDirectoryAsync()).catch(() => null);
  if (!directory) return false;
  const name = title.replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 80) || 'cover';
  directory.createFile(`${name}.${extensionOf(picture.mimeType)}`, picture.mimeType).write(picture.bytes);
  return true;
}
