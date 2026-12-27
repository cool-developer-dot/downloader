import { Directory, File, Paths } from 'expo-file-system';

import { getDownloadsRootDirectory } from '@/downloads/engine/file-paths';

import type { AppStorageBreakdown } from '../types/storage.types';

/** Long enough for the page's first frame and its safe-area insets; the numbers fill in after it. */
const SCAN_AFTER_MS = 60;

type ScanStats = {
  errors: boolean;
};

function isDirectory(entry: Directory | File): entry is Directory {
  return entry instanceof Directory;
}

function readFileSize(file: File): number {
  try {
    if (!file.exists) {
      return 0;
    }
    const size = file.size;
    return typeof size === 'number' && Number.isFinite(size) && size > 0
      ? Math.trunc(size)
      : 0;
  } catch {
    return 0;
  }
}

/**
 * A folder's size with everything in it, in one native call. Walking it from JavaScript asks the native side three
 * times per file, and a browser cache of some thousand files then held the whole app still while a page opened.
 */
function sumDirectoryBytes(dir: Directory, stats: ScanStats): number {
  try {
    const size = dir.size;
    return typeof size === 'number' && Number.isFinite(size) && size > 0 ? Math.trunc(size) : 0;
  } catch {
    stats.errors = true;
    return 0;
  }
}

function scanDownloadsRoot(stats: ScanStats): { videosBytes: number; tempBytes: number } {
  let videosBytes = 0;
  let tempBytes = 0;

  const root = getDownloadsRootDirectory();
  if (!root.exists) {
    return { videosBytes, tempBytes };
  }

  let itemDirs: Directory[];
  try {
    itemDirs = root.list().filter(isDirectory);
  } catch {
    stats.errors = true;
    return { videosBytes, tempBytes };
  }

  for (const itemDir of itemDirs) {
    let children: (Directory | File)[];
    try {
      children = itemDir.list();
    } catch {
      stats.errors = true;
      continue;
    }

    for (const child of children) {
      if (isDirectory(child)) {
        // Folders inside a download are its workspaces (HLS segments, ranges).
        tempBytes += sumDirectoryBytes(child, stats);
        continue;
      }

      if (child.name.endsWith('.rangepart')) {
        tempBytes += readFileSize(child);
      } else {
        videosBytes += readFileSize(child);
      }
    }
  }

  return { videosBytes, tempBytes };
}

function scanDocumentsOtherBytes(
  downloadsRoot: Directory,
  stats: ScanStats,
): number {
  const documents = Paths.document;
  if (!documents.exists) {
    return 0;
  }

  let total = 0;
  let entries: (Directory | File)[];
  try {
    entries = documents.list();
  } catch {
    stats.errors = true;
    return 0;
  }

  for (const entry of entries) {
    if (isDirectory(entry)) {
      if (entry.uri === downloadsRoot.uri || entry.name === downloadsRoot.name) {
        continue;
      }
      total += sumDirectoryBytes(entry, stats);
      continue;
    }
    total += readFileSize(entry);
  }

  return total;
}

export function scanAppStorageSync(): AppStorageBreakdown {
  const stats: ScanStats = { errors: false };
  const downloadsRoot = getDownloadsRootDirectory();
  const { videosBytes, tempBytes } = scanDownloadsRoot(stats);

  let cacheBytes = 0;
  try {
    if (Paths.cache.exists) {
      cacheBytes = sumDirectoryBytes(Paths.cache, stats);
    }
  } catch {
    stats.errors = true;
  }

  const otherBytes = scanDocumentsOtherBytes(downloadsRoot, stats);

  // Thumbnails and cached images live in app cache (expo-image disk cache).
  const imagesBytes = 0;

  const totalBytes = videosBytes + tempBytes + cacheBytes + otherBytes + imagesBytes;

  return {
    totalBytes,
    videosBytes,
    imagesBytes,
    cacheBytes,
    tempBytes,
    otherBytes,
    estimated: stats.errors,
    scanError: stats.errors ? 'partial_scan' : null,
  };
}

let pending: Promise<AppStorageBreakdown> | null = null;

/** The scan, after the page asking for it is drawn. Callers in the same moment (the Storage page has three) share one. */
export function scanAppStorageAsync(): Promise<AppStorageBreakdown> {
  pending ??= new Promise<AppStorageBreakdown>((resolve, reject) => {
    setTimeout(() => {
      pending = null;
      try {
        resolve(scanAppStorageSync());
      } catch (error) {
        reject(error);
      }
    }, SCAN_AFTER_MS);
  });
  return pending;
}
