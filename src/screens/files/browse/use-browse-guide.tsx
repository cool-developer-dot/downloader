import { deviceName, modelName, osVersion, platformApiLevel, supportedCpuArchitectures, totalMemory } from 'expo-device';
import { useState, type ReactNode } from 'react';
import { useWindowDimensions } from 'react-native';

import type { DsIconName } from '@/design';
import { storageSpace, typeCounts } from '@/files/api';
import { folderAccessAvailable } from '@/files/folder-access/folder-access-api';
import { newTextFile, pasteInto, useFilesClipboard } from '@/files/ops/file-ops';
import { fileLabel } from '@/files/ui/file-fields';
import { shortcutUrlOf } from '@/files/ui/file-shortcut';
import { filesExtras, ROOT_FOLDER, setFilesExtras, useFilesExtra } from '@/files/ui/files-extras';
import { folderAtPath, folderBefore } from '@/files/ui/folder-places';
import { SMART_COLLECTIONS } from '@/files/ui/smart-collections';
import { useGuideInfo, type GuideBindings } from '@/guide';
import { useTranslation, type TranslationKey } from '@/localization';
import { fileViewPath, filesTypePath, navigation, routePaths } from '@/navigation';

import { announce, stoppedByReadOnly } from '../announce';
import { askText, makeFolder, pickFile, pickFolder } from '../ask';
import { listAllFilesAndFolders } from '../hooks/use-files-data';
import { FILE_TYPE_ICONS, formatFileBytes } from '../utils/file-rows';
import { TILE_TYPES, tileLabelKey } from '../utils/type-tiles';
import { PlacesSheet, type Place, type Places } from './PlacesSheet';
import { useFilesKeys } from './use-files-keys';
import { useFolderLists } from './use-folder-lists';

export type SelectMode = 'multi' | 'all' | 'invert' | 'drag';

export const SMART_LABELS: Record<(typeof SMART_COLLECTIONS)[number], TranslationKey> = {
  large: 'filesGuide.smartLarge',
  week: 'filesGuide.smartWeek',
  unwatched: 'filesGuide.smartUnwatched',
  screenshots: 'filesGuide.smartScreenshots',
  tagged: 'filesGuide.smartTagged',
  old: 'filesGuide.smartOld',
};
const SMART_ICONS: Record<(typeof SMART_COLLECTIONS)[number], DsIconName> = { large: 'hard-drive', week: 'clock', unwatched: 'film', screenshots: 'smartphone', tagged: 'tags', old: 'history' };

export type BrowseGuide = {
  /** The folder on screen; null on the Files tab itself. */
  folderId: string | null;
  folderName: string;
  parent: { id: string | null } | null;
  /** Opens a folder (`root`: the top level). */
  open: (id: string) => void;
  select: (mode: SelectMode) => void;
  selecting?: boolean;
  favoritesCount?: number;
  recentCount?: number;
};

/** What the guide's screen 26 can do, for the Files tab and for every folder screen: the same buttons act on the folder shown. */
export function useBrowseGuide({ folderId, folderName, parent, open, select, selecting = false, favoritesCount, recentCount }: BrowseGuide): { bindings: GuideBindings<26>; openPlus: () => void; sheets: ReactNode } {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const { info, sheet: infoSheet } = useGuideInfo();
  const [places, setPlaces] = useState<Places | null>(null);
  const overview = useFilesExtra('overview');
  const batteryInfo = useFilesExtra('batteryInfo');
  const breadcrumbs = useFilesExtra('breadcrumbs');
  const swipe = useFilesExtra('swipe');
  const dragMove = useFilesExtra('dragMove');
  const plusButton = useFilesExtra('plusButton');
  const tabs = useFilesExtra('tabs');
  const homeFolder = useFilesExtra('homeFolder');
  const clipboard = useFilesClipboard((state) => state.clipboard);
  const here = folderId === ROOT_FOLDER ? null : folderId;

  const flip = (key: 'overview' | 'breadcrumbs' | 'swipe' | 'dragMove' | 'plusButton', on: boolean, text?: TranslationKey) => () => {
    setFilesExtras({ [key]: !on });
    if (!on && text) announce(t(text));
  };

  const { openTabs, openStarred, openQuick, openHistory, openDrawer } = useFolderLists({ folderId, open, show: setPlaces });
  const goTo = (target: Parameters<typeof navigation.push>[0]) => () => navigation.push(target);

  const openCategories = async () => {
    const counts = await typeCounts().catch(() => null);
    setPlaces({
      title: t('guide.f753'),
      places: [...TILE_TYPES, 'other' as const].map((type) => ({
        id: type,
        icon: FILE_TYPE_ICONS[type],
        label: type === 'other' ? t('fileManager.otherTitle') : t(tileLabelKey(type)),
        value: counts ? String(counts[type]?.count ?? 0) : undefined,
        open: goTo(filesTypePath(type)),
      })),
    });
  };
  const openSmart = () =>
    setPlaces({
      title: t('guide.f942'),
      places: [
        ...SMART_COLLECTIONS.map((id) => ({ id, icon: SMART_ICONS[id], label: t(SMART_LABELS[id]), open: goTo(filesTypePath(id)) })),
        ...filesExtras().savedSearches.map((search) => ({
          id: `search-${search.name}`,
          icon: 'search' as const,
          label: search.name,
          sub: search.query || undefined,
          open: () => navigation.push({ pathname: routePaths.filesSearch, params: { ...search.params, q: search.query } }),
        })),
      ],
    });

  const openDevice = async () => {
    const space = await storageSpace().catch(() => null);
    const row = (id: string, icon: DsIconName, label: string, value: string | null | undefined): Place[] => (value ? [{ id, icon, label, value }] : []);
    setPlaces({
      title: t('guide.f929'),
      places: [
        ...row('model', 'smartphone', t('filesGuide.deviceModel'), modelName ?? deviceName),
        ...row('android', 'info', 'Android', osVersion ? `${osVersion}${platformApiLevel ? ` (API ${platformApiLevel})` : ''}` : null),
        ...row('memory', 'box', t('filesGuide.deviceMemory'), formatFileBytes(totalMemory)),
        ...row('storage', 'hard-drive', t('filesGuide.deviceStorage'), space ? `${formatFileBytes(space.freeBytes)} / ${formatFileBytes(space.totalBytes)}` : null),
        ...row('screen', 'monitor', t('filesGuide.deviceScreen'), `${Math.round(width)} × ${Math.round(height)} dp`),
        ...row('cpu', 'settings', t('filesGuide.deviceCpu'), supportedCpuArchitectures?.[0]),
      ],
    });
  };

  const goToPath = async () => {
    const typed = await askText({ title: t('guide.f757'), label: t('filesGuide.pathLabel'), note: t('filesGuide.pathNote') });
    if (typed == null) return;
    const { folders } = await listAllFilesAndFolders();
    const found = folderAtPath(typed, folders, ['VidoraX', 'Files', t('filesTab.title')]);
    if (found) open(found);
    else announce(t('filesGuide.pathNone', { path: typed }));
  };

  const newFile = async () => {
    if (stoppedByReadOnly()) return;
    const name = await askText({ title: t('guide.f787'), label: t('filesGuide.nameField'), value: 'notes.txt', confirm: t('common.create') });
    if (name == null) return;
    const { files } = await listAllFilesAndFolders();
    try {
      const made = await newTextFile(/\.\w+$/.test(name) ? name : `${name}.txt`, here, files.filter((file) => file.folderId === here).map(fileLabel));
      navigation.push(`${fileViewPath(made.id, 'text')}&edit=1`);
    } catch {
      announce(t('filesGuide.saveFailed'));
    }
  };
  const newFolder = async () => {
    if (!stoppedByReadOnly()) await makeFolder(here);
  };
  const shortcut = async () => {
    const file = await pickFile({ title: t('filesGuide.shortcutPick') });
    if (!file) return;
    const { addToHomeScreen } = await import('@/browser/bookmarks/bookmarks.service');
    await addToHomeScreen(shortcutUrlOf(file.id), fileLabel(file));
  };
  const paste = async () => {
    if (stoppedByReadOnly()) return;
    const count = await pasteInto(here, folderName).catch(() => 0);
    announce(count > 0 ? t('filesGuide.pasted', { count }) : t('filesGuide.pastedNone'));
  };
  const openPlus = () =>
    setPlaces({
      title: t('filesGuide.addTitle'),
      places: [
        { id: 'folder', icon: 'folder-plus', label: t('guide.f786'), open: () => void newFolder() },
        { id: 'file', icon: 'file-text', label: t('guide.f787'), open: () => void newFile() },
        { id: 'shortcut', icon: 'smartphone', label: t('guide.f805'), open: () => void shortcut() },
        ...(clipboard ? [{ id: 'paste', icon: 'clipboard' as const, label: t('guide.f783'), value: String(clipboard.files.length), open: () => void paste() }] : []),
      ],
    });

  useFilesKeys({
    search: () => navigation.push(routePaths.filesSearch),
    newFolder: () => void newFolder(),
    newFile: () => void newFile(),
    selectAll: () => select('all'),
    paste: () => void paste(),
    home: () => navigation.navigate(routePaths.files),
    storage: () => navigation.push(routePaths.storage),
    bin: () => navigation.push(routePaths.filesRecycleBin),
  });

  const back = () => {
    const previous = folderBefore(folderId);
    if (previous) open(previous);
    else announce(t('filesGuide.backNone'));
  };
  const setHome = async () => {
    const picked = await pickFolder(t('guide.f758'));
    if (!picked) return;
    setFilesExtras({ homeFolder: picked.id ?? '' });
    announce(picked.id ? t('filesGuide.homeSet', { name: picked.name }) : t('filesGuide.homeCleared'));
  };
  const card = (only: 'sd' | 'usb') => () => navigation.push({ pathname: routePaths.addedFolders, params: { only } });
  const noCards = info('f747', 'filesGuide.cardsNo');

  const bindings: GuideBindings<26> = {
    f757: { onPress: () => void goToPath() },
    f754: { onPress: openTabs, value: tabs.length > 0 ? String(tabs.length) : undefined },
    f745: { onPress: flip('overview', overview), selected: overview, hint: t('filesGuide.homeHint') },
    f746: { onPress: () => open(ROOT_FOLDER), selected: folderId === ROOT_FOLDER },
    f747: { onPress: folderAccessAvailable() ? card('sd') : noCards },
    f748: { onPress: folderAccessAvailable() ? card('usb') : noCards },
    f926: { value: batteryInfo, onChange: (next) => setFilesExtras({ batteryInfo: next }) },
    f929: { onPress: () => void openDevice() },
    f928: { onPress: info('f928', 'filesGuide.widgetHow') },
    f750: { onPress: goTo(routePaths.filesFavorites), value: favoritesCount ? String(favoritesCount) : undefined },
    f751: { onPress: openQuick },
    f752: { onPress: goTo(filesTypePath('recent')), value: recentCount ? String(recentCount) : undefined },
    f753: { onPress: () => void openCategories() },
    f940: { onPress: openStarred },
    f942: { onPress: openSmart },
    f741: { onPress: () => void pickFolder(t('guide.f741'), { existing: true }).then((picked) => picked && open(picked.id ?? ROOT_FOLDER)) },
    f742: { onPress: back },
    f743: { onPress: () => parent && (parent.id ? open(parent.id) : navigation.navigate(routePaths.files)), disabled: !parent },
    f744: { onPress: flip('breadcrumbs', breadcrumbs), selected: breadcrumbs },
    f755: { onPress: () => navigation.push(here ? `${routePaths.filesTwoFolders}?left=${encodeURIComponent(here)}` : routePaths.filesTwoFolders) },
    f756: { onPress: openDrawer },
    f758: { onPress: () => void setHome(), selected: homeFolder !== '' },
    f759: { onPress: flip('swipe', swipe, 'filesGuide.swipeHow'), selected: swipe },
    f760: { onPress: openHistory },
    f788: { onPress: () => select('multi'), selected: selecting },
    f789: { onPress: () => select('all') },
    f790: { onPress: () => select('invert') },
    f791: { onPress: () => select('drag') },
    f792: { onPress: flip('dragMove', dragMove, 'filesGuide.dragHow'), selected: dragMove },
    f786: { onPress: () => void newFolder() },
    f787: { onPress: () => void newFile() },
    f805: { onPress: () => void shortcut() },
    f962: { onPress: flip('plusButton', plusButton), selected: plusButton },
  };

  return {
    bindings,
    openPlus,
    sheets: (
      <>
        <PlacesSheet sheet={places} onClose={() => setPlaces(null)} />
        {infoSheet}
      </>
    ),
  };
}
