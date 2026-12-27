import { getV2Engine } from '@/downloads/v2/engine-port';
import { planAutoOrganize, siteOf, type OrganizeBy, type OrganizePlan } from '@/files/organize/auto-organize';
import { moveFileTo } from '@/files/ops/file-ops';
import { filesExtras } from '@/files/ui/files-extras';
import { createFolder, listFolder, type FileEntry, type FolderEntry } from '@/files/ui/files-source';
import { intlLocaleForLanguage, resolveLanguage, type SupportedLanguage } from '@/localization';
import { translate } from '@/localization/translate';
import { selectDownloadRow, useDownloadsStore } from '@/store/downloads';
import { useSettingsStore } from '@/store/settings';

import { tileLabelKey, type TileType } from './type-tiles';

/** The plan for the files in no folder, with the folders' names in the app's language. */
export function organizePlanFor(source: { files: FileEntry[]; folders: FolderEntry[] }, by: OrganizeBy, language: SupportedLanguage): OrganizePlan {
  const downloads = useDownloadsStore.getState();
  const monthFormat = new Intl.DateTimeFormat(intlLocaleForLanguage(language), { month: 'long', year: 'numeric' });
  const other = translate('fileManager.organizeOther');
  return planAutoOrganize(
    source.files.map((file) => ({
      id: file.id,
      type: file.fileType,
      folderId: file.folderId,
      date: file.downloadedAt,
      site: siteOf(selectDownloadRow(downloads, file.id)?.sourceUrl),
    })),
    source.folders,
    by,
    {
      type: (type) => (type === 'other' ? other : translate(tileLabelKey(type as TileType))),
      month: (iso) => monthFormat.format(new Date(iso)),
      other,
    },
  );
}

/** Carries a plan out: makes the missing folders and moves the files. Returns how many were moved. */
export async function applyOrganizePlan(plan: OrganizePlan): Promise<number> {
  let moved = 0;
  for (const group of plan.groups) {
    try {
      const folderId = group.folderId ?? (await createFolder(group.name, null)).id;
      for (const id of group.fileIds) {
        const ok = await moveFileTo({ id, folderId: null }, folderId)
          .then(() => true)
          .catch(() => false);
        if (ok) moved += 1;
      }
    } catch {
      // the next group still goes
    }
  }
  return moved;
}

let running: Promise<number> | null = null;
let again = false;

/**
 * #937 Auto Organize, when its switch (Auto organize screen) is on: every file in no folder goes into its folder, by
 * the chosen rule. One run at a time; a request during a run makes one more run after it. Returns how many files moved.
 */
export function runAutoOrganize(): Promise<number> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let moved = 0;
    do {
      again = false;
      const { autoOrganizeFiles, autoOrganizeBy, language } = useSettingsStore.getState();
      if (!autoOrganizeFiles || filesExtras().readOnly) return moved;
      const listing = await listFolder(null);
      moved += await applyOrganizePlan(organizePlanFor(listing, autoOrganizeBy, resolveLanguage(language)));
    } while (again);
    return moved;
  })()
    .catch(() => 0)
    .finally(() => {
      running = null;
    });
  return running;
}

const SETTLE_MS = 2_000;
let timer: ReturnType<typeof setTimeout> | null = null;
const LISTENER_KEY = '__vidoraxAutoOrganizeListener';

/** Listens for finished downloads and imports (idempotent: a Fast Refresh replaces the earlier listener) and tidies up at start. */
export function ensureAutoOrganize(): void {
  const engine = getV2Engine();
  if (!engine) return;
  const store = globalThis as unknown as Record<string, { remove(): void } | undefined>;
  store[LISTENER_KEY]?.remove();
  const soon = () => {
    if (!useSettingsStore.getState().autoOrganizeFiles) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void runAutoOrganize(), SETTLE_MS);
  };
  const downloads = engine.addListener('onDownloadStateChange', ({ record }) => record.state === 'completed' && soon());
  // Files that came in another way: opened from another app, or found in the watched folder (#944).
  const library = engine.addListener('onLibraryChange', ({ reason }) => reason === 'imported' && soon());
  store[LISTENER_KEY] = {
    remove: () => {
      downloads.remove();
      library.remove();
    },
  };
  void runAutoOrganize();
}
