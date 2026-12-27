/**
 * Files F1: the data behind the Files screens, read only through the F12 contract (`@/files/api`, via
 * `files-source.ts`). Each hook loads when its screen comes into focus and again whenever `subscribeFiles` says the
 * files changed while it is in front (no polling); pull to refresh runs `rescanLibrary()` first. One load runs at a
 * time (`coalesced-load.ts`), so running downloads can't keep a list from showing.
 */

import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  folderPath,
  folderStats,
  listFolder,
  rescanLibrary,
  storageSpace,
  subscribeFiles,
  typeCounts,
  type FileEntry,
  type FolderEntry,
} from '@/files/ui/files-source';
import { createCoalescedLoad } from '@/files/ui/coalesced-load';
import { typeCountsOf, type FolderContents, type FolderStats, type TypeCounts } from '@/files/ui/files-index';
import { nearestExistingFolder } from '@/files/ui/folder-tree';
import { hiddenFolderIds, useLockedNowIds, withoutLockedFiles } from '@/files/ui/locked-folders';
import { withoutHiddenItems } from '@/files/organize/hidden-items';
import { useFolderColorsStore } from '@/files/organize/organize-stores';
import { ROOT_FOLDER } from '@/files/ui/files-extras';
import { useFilesViewSettings } from '@/files/ui/files-view-settings';
import { useItemHiddenStore } from '@/library/item-organize-store';
import { useFoldersStore } from '@/store/organization/folders';
import { setHiddenIdsProvider } from '@/files/api';
import { recentFiles } from '@/files/ui/recent-files';

// F7 #911: Faran's engine leaves hidden files out of listFolder unless `includeHidden`; this is where they live.
setHiddenIdsProvider(() => new Set(useItemHiddenStore.getState().hiddenIds));

export type LoadStatus = 'loading' | 'ready' | 'error';

export type StorageSpace = Awaited<ReturnType<typeof storageSpace>>;

/** Runs `load` on focus and whenever the files change while the screen is in front; `refresh` rescans first. */
function useReloading<T>(load: () => Promise<T>, initial: T) {
  const [data, setData] = useState<T>(initial);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [refreshing, setRefreshing] = useState(false);
  // One loader per `load` (another folder or type is another list): an answer for the old one is never shown.
  const loader = useMemo(
    () =>
      createCoalescedLoad(load, {
        data: (next) => {
          setData(next);
          setStatus('ready');
        },
        error: () => setStatus('error'),
      }),
    [load],
  );
  useEffect(() => () => loader.cancel(), [loader]);
  const run = loader.run;

  // On focus, and again on every change `subscribeFiles` reports while the screen is in front.
  useFocusEffect(
    useCallback(() => {
      void run();
      return subscribeFiles(() => {
        void run();
      });
    }, [run]),
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await rescanLibrary();
    } catch {
      // The reload below still shows what is known.
    }
    await run();
    setRefreshing(false);
  }, [run]);

  return { data, status, refreshing, refresh, reload: run };
}

async function statsFor(folders: readonly FolderEntry[], leftOut: ReadonlySet<string>): Promise<Record<string, FolderStats>> {
  return folders.length > 0 ? folderStats(folders.map((folder) => folder.id), leftOut) : {};
}

export type FilesHome = {
  listing: FolderContents | null;
  /** F7 #750: how many favourite files (the "Favorites · {n}" row). */
  favoritesCount: number;
  /** #752: files added in the last 30 days. */
  recentCount: number;
  statsById: Record<string, FolderStats>;
  counts: TypeCounts | null;
  space: StorageSpace | null;
};

const EMPTY_HOME: FilesHome = { listing: null, favoritesCount: 0, recentCount: 0, statsById: {}, counts: null, space: null };

const NONE: ReadonlySet<string> = new Set();

/** F7 #911: hidden files leave every Files list until "Show hidden files" is on. */
function useHiddenFilter(): { hiddenIds: ReadonlySet<string>; showHidden: boolean; leftOut: ReadonlySet<string> } {
  const hiddenIds = useItemHiddenStore((state) => state.hiddenIds);
  const { showHidden } = useFilesViewSettings();
  const set = useMemo(() => new Set(hiddenIds), [hiddenIds]);
  return { hiddenIds: set, showHidden, leftOut: showHidden ? NONE : set };
}

/**
 * The Files tab: the top-level folders with their stats, the type counts and the free space. F10: a locked folder's
 * files are left out of the counts until it is opened with the PIN.
 */
export function useFilesHome() {
  const lockedNow = useLockedNowIds();
  const { hiddenIds, showHidden, leftOut } = useHiddenFilter();
  const load = useCallback(async (): Promise<FilesHome> => {
    const [listing, space, all] = await Promise.all([
      listFolder(null, { includeHidden: showHidden }),
      storageSpace(),
      listAllFilesAndFolders({ includeHidden: showHidden }),
    ]);
    // F7: a deleted folder's colour is forgotten (only once the folder list really loaded).
    const folders = useFoldersStore.getState();
    if (folders.initialized && !folders.error) {
      useFolderColorsStore.getState().prune(all.folders.map((folder) => folder.id));
    }
    const visible = withoutHiddenItems(withoutLockedFiles(all.files, hiddenFolderIds(lockedNow, all.folders)), hiddenIds, showHidden);
    let counts: TypeCounts;
    if (lockedNow.length === 0 && (showHidden || hiddenIds.size === 0)) {
      counts = await typeCounts();
    } else {
      counts = typeCountsOf(visible);
    }
    return {
      listing,
      counts,
      space,
      favoritesCount: visible.filter((file) => file.favorite).length,
      // The same files the Recent list shows (the browser's downloads included).
      recentCount: recentFiles(withoutHiddenItems(await listVisibleFiles(lockedNow, { includeHidden: showHidden }), hiddenIds, showHidden), Date.now()).length,
      statsById: await statsFor(listing.folders, leftOut),
    };
  }, [hiddenIds, leftOut, lockedNow, showHidden]);
  return useReloading(load, EMPTY_HOME);
}

/** Every file and folder VidoraX keeps (walked through `listFolder`, so subfolders count once F12 nests them). */
export async function listAllFilesAndFolders(opts?: { includeHidden?: boolean }): Promise<{ files: FileEntry[]; folders: FolderEntry[] }> {
  const files: FileEntry[] = [];
  const folders: FolderEntry[] = [];
  const seen = new Set<string>();
  const queue: ({ id: string; name: string } | null)[] = [null];
  while (queue.length > 0) {
    const here = queue.shift() ?? null;
    const listing = await listFolder(here?.id ?? null, opts);
    // A file made in VidoraX doesn't know its folder's name.
    files.push(...listing.files.map((file) => (here && !file.folderName ? { ...file, folderName: here.name } : file)));
    for (const folder of listing.folders) {
      if (!seen.has(folder.id)) {
        seen.add(folder.id);
        folders.push(folder);
        queue.push({ id: folder.id, name: folder.name });
      }
    }
  }
  return { files, folders };
}

/** Every file VidoraX keeps, in every folder. */
export async function listAllFiles(): Promise<FileEntry[]> {
  return (await listAllFilesAndFolders()).files;
}

/** Every file a list may show now: a locked folder's files stay out until it is opened with the PIN (F10). */
export async function listVisibleFiles(lockedNow: readonly string[], opts?: { includeHidden?: boolean }): Promise<FileEntry[]> {
  const all = await listAllFilesAndFolders(opts);
  return lockedNow.length === 0 ? all.files : withoutLockedFiles(all.files, hiddenFolderIds(lockedNow, all.folders));
}

export type StorageOverview = { space: StorageSpace | null; counts: TypeCounts | null };

/** F9 · design 59: the Storage page's numbers — free, total and VidoraX's size, and each type's size. */
export function useStorageOverview() {
  const load = useCallback(async (): Promise<StorageOverview> => {
    const [space, counts] = await Promise.all([storageSpace(), typeCounts()]);
    return { space, counts };
  }, []);
  return useReloading(load, { space: null, counts: null });
}

const NO_FILES: FileEntry[] = [];

/** All the files a type list may show (the type lists keep the ones of their type); hidden ones only when shown. */
export function useAllFiles() {
  const lockedNow = useLockedNowIds();
  const { hiddenIds, showHidden } = useHiddenFilter();
  const load = useCallback(
    async () => withoutHiddenItems(await listVisibleFiles(lockedNow, { includeHidden: showHidden }), hiddenIds, showHidden),
    [hiddenIds, lockedNow, showHidden],
  );
  return useReloading(load, NO_FILES);
}

export type FolderView = {
  /** The folder itself (the last of its path); null while loading or when it is gone. */
  folder: FolderEntry | null;
  listing: FolderContents | null;
  /** The folder's path from the top level down to it (empty when it is gone). */
  path: FolderEntry[];
  statsById: Record<string, FolderStats>;
  /** Set when the folder no longer exists: the nearest existing folder of its last known path (null: the Files tab). */
  gone: { fallbackId: string | null } | null;
};

const EMPTY_FOLDER: FolderView = { folder: null, listing: null, path: [], statsById: {}, gone: null };

/**
 * One folder (or `root`, the top level with the files in no folder): its rows, its path (breadcrumbs, "Up to", Back) and its subfolders' stats. When the folder is deleted
 * while open, `gone` names where the screen goes instead.
 */
export function useFolderView(folderId: string) {
  const lastChainRef = useRef<string[]>([]);
  const { hiddenIds, showHidden, leftOut } = useHiddenFilter();
  const load = useCallback(async (): Promise<FolderView> => {
    if (folderId === ROOT_FOLDER) {
      const top = await listFolder(null, { includeHidden: showHidden });
      return { ...EMPTY_FOLDER, listing: { ...top, files: withoutHiddenItems(top.files, hiddenIds, showHidden) }, statsById: await statsFor(top.folders, leftOut) };
    }
    const path = await folderPath(folderId);
    const folder = path[path.length - 1];
    if (!folder || folder.id !== folderId) {
      const known = lastChainRef.current;
      const chain = known[known.length - 1] === folderId ? known : [folderId];
      const ancestors = chain.slice(0, -1);
      const paths = await Promise.all(ancestors.map((id) => folderPath(id)));
      const existing = new Set(paths.filter((p) => p.length > 0).map((p) => p[p.length - 1]!.id));
      return { ...EMPTY_FOLDER, gone: { fallbackId: nearestExistingFolder(ancestors, (id) => existing.has(id)) } };
    }
    const listing = await listFolder(folderId, { includeHidden: showHidden });
    lastChainRef.current = path.map((entry) => entry.id);
    const shown = { ...listing, files: withoutHiddenItems(listing.files, hiddenIds, showHidden) };
    return { folder, listing: shown, path, statsById: await statsFor(listing.folders, leftOut), gone: null };
  }, [folderId, hiddenIds, leftOut, showHidden]);
  return useReloading(load, EMPTY_FOLDER);
}
