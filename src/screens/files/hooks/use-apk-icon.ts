import { Directory, File, Paths } from 'expo-file-system';
import { useEffect, useState } from 'react';

import { readApk, readSmallEntry } from '@/files/info/apk-info';
import { reading } from '@/files/ops/bytes';
import { useFilesExtra } from '@/files/ui/files-extras';
import type { FileEntry } from '@/files/ui/files-index';
import { isSystemDownloadId } from '@/files/ui/library-files';

const known = new Map<string, Promise<string | null>>();

async function iconOf(file: FileEntry): Promise<string | null> {
  const folder = new Directory(Paths.cache, 'apk-icons');
  const kept = new File(folder, `${file.id.replace(/[^A-Za-z0-9_-]/g, '_')}.png`);
  if (kept.exists) return kept.uri;
  return reading(file, async (source) => {
    const { icon } = await readApk(source);
    if (!icon) return null;
    folder.create({ idempotent: true, intermediates: true });
    kept.write(await readSmallEntry(source, icon, 1024 * 1024));
    return kept.uri;
  });
}

/** #780 APK icons: the app's own icon out of its APK; null while unknown, off, or for a file in Android's Downloads. */
export function useApkIcon(file: FileEntry): string | null {
  const wanted = useFilesExtra('apkIcons') && file.fileType === 'apk' && !isSystemDownloadId(file.id) && file.localAvailability !== 'missing';
  const [icon, setIcon] = useState<{ id: string; uri: string | null } | null>(null);
  useEffect(() => {
    if (!wanted) return undefined;
    let live = true;
    if (!known.has(file.id)) known.set(file.id, iconOf(file).catch(() => null));
    void known.get(file.id)!.then((uri) => live && setIcon({ id: file.id, uri }));
    return () => {
      live = false;
    };
  }, [file, wanted]);
  return wanted && icon?.id === file.id ? icon.uri : null;
}
