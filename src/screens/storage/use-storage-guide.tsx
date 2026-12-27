import { useState, type ReactNode } from 'react';

import { formatFileBytes } from '@/screens/files/utils/file-rows';
import { emptyFolders } from '@/files/cleanup/find-items';
import { testCapacity, testSpeed } from '@/files/cleanup/card-check';
import { pickTreeFolder } from '@/downloads/v2/tree-export-port';
import { saveFilesTo } from '@/files/ops/file-ops';
import { JobStopped } from '@/files/ops/jobs';
import { requestDelete } from '@/files/trash/useDeleteWithUndo';
import { getLowSpaceSettings, setLowSpaceSettings } from '@/files/ui/cleanup-port';
import { cleanCandidates, withWatchHistory } from '@/files/ui/clean-downloads';
import { fileBytes, fileLabel } from '@/files/ui/file-fields';
import { filesExtras, setFilesExtras, useFilesExtra } from '@/files/ui/files-extras';
import { isScreenshot } from '@/files/ui/smart-collections';
import type { GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { filesFolderPath, filesSearchWithPath, filesTypePath, navigation, routePaths } from '@/navigation';
import { buildPlaybackSummaryMap, listLocalPlaybackSummaries } from '@/playback/hooks';
import { announce, stoppedByReadOnly } from '@/screens/files/announce';
import { askChoice, pickFiles, pickFolder } from '@/screens/files/ask';
import { PlacesSheet, type Place, type Places } from '@/screens/files/browse/PlacesSheet';
import { openJobsSheet } from '@/screens/files/components/JobsHost';
import { listAllFiles, listAllFilesAndFolders } from '@/screens/files/hooks/use-files-data';
import { useFoldersStore } from '@/store/organization/folders';

const GB = 1024 ** 3;
const MONTH = 30 * 24 * 60 * 60 * 1000;
const size = (bytes: number) => formatFileBytes(bytes) ?? '0 B';

/** The search page, opened with one of its choices already open or set (guide screen 59, SEARCH & FIND). */
const search = (params: Record<string, string>) => () => navigation.push({ pathname: routePaths.filesSearch, params });

/** Storage's guide groups (screen 59): Search & find, Find to clean, Clean and Card check. */
export function useStorageGuide({ cleanable, clean, refresh }: { cleanable: number; clean: () => void; refresh: () => void }): { bindings: GuideBindings<59>; sheets: ReactNode } {
  const { t } = useTranslation();
  const [sheet, setSheet] = useState<Places | null>(null);
  const [lowSpaceOn, setLowSpaceOn] = useState(() => getLowSpaceSettings().enabled);
  const recursive = useFilesExtra('recursive');
  const fastIndex = useFilesExtra('fastIndex');
  const scheduled = useFilesExtra('scheduledClean');
  const savedCount = useFilesExtra('savedSearches').length;

  const showSearches = () =>
    setSheet({
      title: t('guide.f815'),
      empty: t(filesExtras().hideHistory ? 'filesGuide.searchesHidden' : 'filesGuide.searchesNone'),
      places: filesExtras().searches.map((words) => ({
        id: words,
        icon: 'history',
        label: words,
        open: search({ q: words }),
        remove: () => {
          setFilesExtras({ searches: filesExtras().searches.filter((other) => other !== words) });
          showSearches();
        },
      })),
      action: filesExtras().searches.length > 0 ? { label: t('filesGuide.clearSearches'), run: () => setFilesExtras({ searches: [] }) } : undefined,
    });
  const showSaved = () =>
    setSheet({
      title: t('guide.f816'),
      empty: t('filesGuide.savedNone'),
      places: filesExtras().savedSearches.map((saved) => ({
        id: saved.name,
        icon: 'bookmark',
        label: saved.name,
        sub: saved.query || undefined,
        open: search({ ...saved.params, q: saved.query }),
        remove: () => {
          setFilesExtras({ savedSearches: filesExtras().savedSearches.filter((other) => other.name !== saved.name) });
          showSaved();
        },
      })),
      action: { label: t('filesGuide.searchNew'), run: search({}) },
    });
  const searchIn = async () => {
    const folder = await pickFolder(t('guide.f817'), { top: t('filesGuide.everyFolder'), existing: true });
    if (folder) search(folder.id ? { folder: folder.id } : {})();
  };

  const showEmptyFolders = async () => {
    const { files, folders } = await listAllFilesAndFolders({ includeHidden: true });
    const empty = emptyFolders(folders, files);
    const names = new Map(folders.map((folder) => [folder.id, folder.name] as const));
    const removeAll = async (ids: readonly string[]) => {
      if (stoppedByReadOnly()) return;
      let gone = 0;
      for (const id of ids) {
        await useFoldersStore
          .getState()
          .deleteFolder(id)
          .then(() => (gone += 1))
          .catch(() => undefined);
      }
      announce(t('filesGuide.foldersGone', { count: gone }));
      refresh();
    };
    setSheet({
      title: t('guide.f820'),
      empty: t('filesGuide.emptyFoldersNone'),
      places: empty.map((folder) => ({ id: folder.id, icon: 'folder', label: folder.name, sub: folder.parentId ? names.get(folder.parentId) : undefined, open: () => navigation.push(filesFolderPath(folder.id)), remove: () => void removeAll([folder.id]).then(showEmptyFolders), deletes: true })),
      action: empty.length > 1 ? { label: t('filesGuide.foldersDelete', { count: empty.length }), run: () => void removeAll(empty.map((folder) => folder.id)) } : undefined,
    });
  };
  const showEmptyFiles = async () => {
    const empty = (await listAllFiles()).filter((file) => file.localAvailability === 'available' && fileBytes(file) === 0);
    const remove = (ids: string[]) => () => stoppedByReadOnly() || requestDelete({ ids, source: 'batch', onDone: refresh });
    setSheet({
      title: t('guide.f971'),
      empty: t('filesGuide.emptyFilesNone'),
      places: empty.map((file) => ({ id: file.id, icon: 'file', label: fileLabel(file), sub: file.folderName ?? undefined, remove: remove([file.id]), deletes: true })),
      action: empty.length > 1 ? { label: t('filesGuide.foldersDelete', { count: empty.length }), run: remove(empty.map((file) => file.id)) } : undefined,
    });
  };

  /** #981: what could go, largest first; every line opens the place where the user decides. */
  const showSuggestions = async () => {
    const files = (await listAllFiles()).filter((file) => file.localAvailability === 'available');
    const now = Date.now();
    // Watch history is not on the list's items (a file the browser saved even says "completed"): the page's own rule.
    const history = buildPlaybackSummaryMap(listLocalPlaybackSummaries());
    const watched = new Set(cleanCandidates(withWatchHistory(files, history), { watched: true }, { now }).map((file) => file.id));
    const line = (id: string, icon: Place['icon'], label: string, wanted: (file: (typeof files)[number]) => boolean, open: () => void): (Place & { bytes: number }) | null => {
      const found = files.filter(wanted);
      const bytes = found.reduce((sum, file) => sum + fileBytes(file), 0);
      return found.length > 0 ? { id, icon, label, sub: t('filesGuide.suggestSub', { count: found.length, size: size(bytes) }), open, bytes } : null;
    };
    const lines = [
      cleanable > 0 ? { id: 'clean', icon: 'eraser' as const, label: t('fileManager.oneTapClean'), sub: size(cleanable), open: clean, bytes: cleanable } : null,
      line('watched', 'film', t('fileManager.cleanWatched'), (file) => watched.has(file.id), () => navigation.push({ pathname: routePaths.filesCleanDownloads, params: { watched: '1' } })),
      line('large', 'database', t('guide.f822'), (file) => fileBytes(file) > 100 * 1024 * 1024, () => navigation.push(filesSearchWithPath({ minMb: 100, sort: 'size' }))),
      line('old', 'clock', t('guide.f823'), (file) => Date.parse(file.downloadedAt ?? '') < now - 6 * MONTH, () => navigation.push(filesSearchWithPath({ oldMonths: 6 }))),
      line('screenshots', 'smartphone', t('filesGuide.suggestScreenshots'), isScreenshot, () => navigation.push(filesTypePath('screenshots'))),
      line('apk', 'package', t('filesGuide.suggestApks'), (file) => file.fileType === 'apk', () => navigation.push(filesTypePath('apk'))),
    ].filter((entry) => entry !== null);
    setSheet({
      title: t('guide.f981'),
      empty: t('filesGuide.suggestNone'),
      places: lines.sort((a, b) => b.bytes - a.bytes).map(({ bytes: _bytes, ...place }) => place),
    });
  };
  const moveToCard = async () => {
    if (stoppedByReadOnly()) return;
    const files = await pickFiles({ title: t('guide.f859') });
    if (!files || files.length === 0) return;
    announce(t('filesGuide.cardPick'));
    try {
      const saved = await saveFilesTo(files, null);
      if (saved === false) return;
      requestDelete({ ids: files.map((file) => file.id), source: 'batch', name: files.length === 1 ? fileLabel(files[0]!) : undefined, onDone: refresh });
    } catch (error) {
      if (!(error instanceof JobStopped)) announce(t('filesGuide.splitFailed'));
    }
  };

  const speedTest = async () => {
    const where = await askChoice({
      title: t('guide.f969'),
      options: [
        { value: 'card', label: t('filesGuide.speedCard') },
        { value: 'phone', label: t('filesGuide.speedPhone') },
      ],
    });
    const tree = where === 'card' ? await pickTreeFolder() : null;
    if (!where || (where === 'card' && !tree)) return;
    openJobsSheet();
    try {
      const result = await testSpeed(t('guide.f969'), tree);
      setSheet({
        title: t('guide.f969'),
        places: [
          { id: 'write', icon: 'upload', label: t('filesGuide.speedWrite'), value: `${size(result.write)}/s` },
          { id: 'read', icon: 'download', label: t('filesGuide.speedRead'), value: `${size(result.read)}/s`, sub: t('filesGuide.speedReadNote') },
          { id: 'video', icon: 'film', label: t('filesGuide.speedVideo'), value: t(result.write > 30 * 1024 * 1024 ? 'filesGuide.yes' : 'filesGuide.no') },
        ],
      });
    } catch (error) {
      if (!(error instanceof JobStopped)) announce(t('filesGuide.cardFailed'));
    }
  };
  const capacityTest = async () => {
    const amount = await askChoice({
      title: t('guide.f970'),
      options: [
        { value: String(GB), label: t('filesGuide.capacityQuick') },
        { value: String(8 * GB), label: '8 GB' },
        { value: String(1024 * GB), label: t('filesGuide.capacityFull') },
      ],
    });
    const tree = amount ? await pickTreeFolder() : null;
    if (!amount || !tree) return;
    openJobsSheet();
    try {
      const { written, good, full } = await testCapacity(t('guide.f970'), tree, Number(amount));
      const fine = written > 0 && good === written;
      setSheet({
        title: t('guide.f970'),
        places: [
          { id: 'written', icon: 'upload', label: t('filesGuide.capacityWritten'), value: size(written) },
          { id: 'good', icon: fine ? 'circle-check' : 'alert-triangle', label: t('filesGuide.capacityGood'), value: size(good) },
          {
            id: 'verdict',
            icon: 'info',
            label: fine
              ? t(full ? 'filesGuide.capacityReal' : 'filesGuide.capacityPart')
              : t('filesGuide.capacityFake'),
          },
        ],
      });
    } catch (error) {
      if (!(error instanceof JobStopped)) announce(t('filesGuide.cardFailed'));
    }
  };

  const bindings: GuideBindings<59> = {
    f807: { onPress: search({}) },
    f808: { value: recursive, onChange: (next) => setFilesExtras({ recursive: next }), hint: t('filesGuide.recursiveHint') },
    f809: { onPress: search({ open: 'type' }) },
    f810: { onPress: search({ open: 'size' }) },
    f811: { onPress: search({ open: 'date' }) },
    f812: { onPress: search({ open: 'extension' }) },
    f813: {
      onPress: () => {
        setFilesExtras({ regex: true });
        search({})();
      },
    },
    f814: { onPress: search({ content: '1' }) },
    f815: { onPress: showSearches },
    f816: { onPress: showSaved, value: savedCount > 0 ? String(savedCount) : undefined },
    f817: { onPress: () => void searchIn() },
    f818: { value: fastIndex, onChange: (next) => setFilesExtras({ fastIndex: next }), hint: t('filesGuide.fastIndexHint') },
    f825: { onPress: search({ open: 'sort' }) },
    f819: { onPress: () => navigation.push(routePaths.filesDuplicates), testID: 'storage-duplicates' },
    f820: { onPress: () => void showEmptyFolders() },
    f821: { onPress: () => navigation.push(`${routePaths.filesDuplicates}?kind=similar`) },
    f822: { onPress: () => navigation.push(filesSearchWithPath({ minMb: 100, sort: 'size' })), testID: 'storage-filter-large' },
    f823: { onPress: () => navigation.push(filesSearchWithPath({ oldMonths: 6 })), testID: 'storage-filter-old' },
    f824: { onPress: search({ recent: '1', sort: 'date' }) },
    f971: { onPress: () => void showEmptyFiles() },
    f955: { onPress: () => navigation.push(routePaths.filesTwoFolders) },
    f856: { onPress: () => navigation.push(routePaths.filesCleanDownloads), testID: 'storage-clean-downloads' },
    f858: { onPress: () => navigation.push(filesTypePath('screenshots')) },
    f859: { onPress: () => void moveToCard() },
    f863: {
      value: scheduled,
      // The first one is a week from now: the button above cleans at once.
      onChange: (next) => setFilesExtras({ scheduledClean: next, lastClean: Date.now() }),
      hint: t('filesGuide.scheduledHint'),
    },
    f981: { onPress: () => void showSuggestions() },
    f855: {
      value: lowSpaceOn,
      onChange: (enabled) => {
        setLowSpaceSettings({ enabled });
        setLowSpaceOn(enabled);
      },
      testID: 'storage-low-space-switch',
    },
    f969: { onPress: () => void speedTest() },
    f970: { onPress: () => void capacityTest() },
  };
  return { bindings, sheets: <PlacesSheet sheet={sheet} onClose={() => setSheet(null)} /> };
}
