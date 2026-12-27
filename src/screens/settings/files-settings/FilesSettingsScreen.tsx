import { memo, useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Linking } from 'react-native';

import { AppModal } from '@/components/modals/AppModal';
import { DsHeader, DsIcon, DsRow, DsRowGroup, DsScreen, DsSectionLabel } from '@/design';
import {
  FILES_FONT_SIZES,
  FILES_SORT_DIRECTIONS,
  FILES_SORT_KEYS,
  FILES_THUMBNAIL_SIZES,
  GRID_COLUMNS,
  LIST_THUMBNAIL_DP,
  setFilesViewSettings,
  type FilesSortDirection,
  type FilesSortKey,
  type FilesThumbnailSize,
} from '@/files/ui/files-view-settings';
import { DATE_FORMATS, ROOT_FOLDER, setFilesExtras, toggled, useFilesExtra, type DateFormat, type DetailColumn } from '@/files/ui/files-extras';
import { setFolderLook, useFolderLook, type LookChange } from '@/files/ui/folder-look';
import { ASSOCIATION_KINDS, type AssociationKind } from '@/files/ui/viewers';
import { hasNoMedia, setNoMedia } from '@/files/ops/nomedia';
import { useCustomOrderStore } from '@/files/organize/organize-stores';
import { rescanLibrary } from '@/files/ui/files-source';
import { pickTreeFolder } from '@/downloads/v2/tree-export-port';
import { GuideScreen, useGuideInfo, useGuideSwitches, type GuideBindings } from '@/guide';
import { intlLocaleForLanguage, translate, useTranslation, type TranslationKey } from '@/localization';
import { FolderAccessSettingsRow } from '@/files/folder-access/FolderAccessChips';
import { fileChecksumPath, filesFolderPath, navigation, routePaths } from '@/navigation';
import { useAndroidBackHandler } from '@/navigation/hooks';
import { updateThemePreference } from '@/services/auth/settings.service';
import { AppearanceSection } from '@/screens/settings/components/AppearanceSection';
import { selectThemeMode, useThemeStore, type ThemePreference } from '@/store/theme';

import { announce, stoppedByReadOnly } from '@/screens/files/announce';
import { pickFolder } from '@/screens/files/ask';
import { PlacesSheet, type Places } from '@/screens/files/browse/PlacesSheet';
import { useFolderLists } from '@/screens/files/browse/use-folder-lists';
import { CheckSheet } from '@/screens/files/components/CheckSheet';
import { FilePickerModal } from '@/screens/files/components/FilePickerModal';
import { openSelectionDialog, SelectionMoreHost } from '@/screens/files/components/SelectionMoreHost';
import { formatFileDate } from '@/screens/files/utils/file-rows';
import { filesCapabilities } from '@/files/api';
import { keepLabel } from '@/files/ui/bin-labels';
import { getBinSettings, onBinChanged, setBinSettings } from '@/files/ui/trash-port';
import { useSaveLocationStore } from '@/downloads/v2/save-location-store';

import { ChoiceSheet, type ChoiceOption } from '../browser-settings/ChoiceSheet';

const SIZE_LABELS: Record<FilesThumbnailSize, TranslationKey> = {
  small: 'fileManager.sizeSmall',
  medium: 'fileManager.sizeMedium',
  large: 'fileManager.sizeLarge',
};
const SORT_LABELS: Record<FilesSortKey, TranslationKey> = {
  name: 'fileManager.sortName',
  date: 'fileManager.sortDate',
  size: 'fileManager.sortSize',
  type: 'fileManager.sortType',
};
const DIRECTION_LABELS: Record<FilesSortDirection, TranslationKey> = {
  asc: 'fileManager.sortAscending',
  desc: 'fileManager.sortDescending',
};
const THEME_LABELS: Record<ThemePreference, TranslationKey> = {
  blue: 'settings.themeBlue',
  light: 'settings.themeLight',
  dark: 'settings.themeDark',
  red: 'settings.themeRed',
  cream: 'settings.themeCream',
  midnight: 'settings.themeMidnight',
  blush: 'settings.themeBlush',
};

const DATE_LABELS: Record<DateFormat, TranslationKey> = {
  auto: 'filesGuide.dateAuto',
  short: 'filesGuide.dateShort',
  long: 'filesGuide.dateLong',
  iso: 'filesGuide.dateIso',
};
const ASSOCIATION_LABELS: Record<AssociationKind, TranslationKey> = {
  image: 'filesTab.images',
  text: 'filesGuide.kindText',
  epub: 'filesGuide.kindBook',
  pdf: 'filesGuide.kindPdf',
  archive: 'filesGuide.kindArchive',
};

type Sheet = 'size' | 'font' | 'columns' | 'date' | 'direction' | 'associations' | null;

/** #972: adds or removes the file that hides a folder outside VidoraX from the gallery. */
async function changeNoMedia(): Promise<void> {
  if (stoppedByReadOnly()) return;
  const tree = await pickTreeFolder();
  if (!tree) return;
  try {
    const on = !hasNoMedia(tree);
    if (!setNoMedia(tree, on)) announce(translate('filesGuide.noMediaRefused'));
    else announce(translate(on ? 'filesGuide.noMediaOn' : 'filesGuide.noMediaOff'));
  } catch {
    announce(translate('filesGuide.noMediaFailed'));
  }
}

async function rescanMedia(): Promise<void> {
  announce(translate('filesGuide.rescanning'));
  try {
    await rescanLibrary();
    announce(translate('filesGuide.rescanned'));
  } catch {
    announce(translate('errors.unexpected'));
  }
}

/** #954: this folder (or one picked first) keeps the order its files are dragged into. */
async function changeDragOrder(folderId: string | null): Promise<void> {
  const id = folderId ?? (await pickFolder(translate('guide.f954')).then((picked) => picked && (picked.id ?? ROOT_FOLDER)));
  if (!id) return;
  const on = !(useCustomOrderStore.getState().byFolder[id]?.enabled ?? false);
  useCustomOrderStore.getState().setEnabled(id, on);
  announce(translate(on ? 'filesGuide.dragOrderOn' : 'filesGuide.dragOrderOff'));
  if (!folderId) navigation.push(filesFolderPath(id));
}

/** #778: the colour of one folder's icon. */
async function changeFolderColor(folderId: string | null): Promise<void> {
  const id = folderId ?? (await pickFolder(translate('guide.f778'), { top: false }))?.id;
  if (id) openSelectionDialog({ kind: 'color', fileIds: [], folderIds: [id], done: () => undefined });
}

/**
 * Guide screen 27 "File Manager Settings" on design 27: how the lists look (View, Sort, Look), how files behave
 * (Behaviour), then the app's own Storage access and Safety rows. Opened from a folder (`?folder=`) while folders keep
 * their own look (#764), the view and the sort are that folder's. Every change applies to the Files lists at once.
 */
export const FilesSettingsScreen = memo(function FilesSettingsScreen() {
  const { t, language } = useTranslation();
  const locale = intlLocaleForLanguage(language);
  const { folder } = useLocalSearchParams<{ folder?: string }>();
  const folderId = folder || null;
  const settings = useFolderLook(folderId ?? '');
  const perFolderLook = useFilesExtra('perFolderLook');
  const forFolder = perFolderLook && folderId !== null;
  const columns = useFilesExtra('columns');
  const dateFormat = useFilesExtra('dateFormat');
  const folderSize = useFilesExtra('folderSize');
  const itemCount = useFilesExtra('itemCount');
  const apkIcons = useFilesExtra('apkIcons');
  const quickShareBar = useFilesExtra('quickShareBar');
  const openElsewhere = useFilesExtra('openElsewhere');
  const dragOrder = useCustomOrderStore((state) => (folderId ? (state.byFolder[folderId]?.enabled ?? false) : false));
  const [today] = useState(() => new Date().toISOString());
  const [places, setPlaces] = useState<Places | null>(null);
  const { openQuick } = useFolderLists({ folderId, open: (id) => navigation.push(filesFolderPath(id)), show: setPlaces });
  const { info, sheet: infoSheet } = useGuideInfo();
  const switches = useGuideSwitches({
    f764: { value: perFolderLook, onChange: (next) => setFilesExtras({ perFolderLook: next }), text: t('filesGuide.perFolderText') },
    f771: { value: folderSize, onChange: (next) => setFilesExtras({ folderSize: next }), text: t('filesGuide.folderSizeText') },
    f772: { value: itemCount, onChange: (next) => setFilesExtras({ itemCount: next }), text: t('filesGuide.itemCountText') },
  });
  const themeMode = useThemeStore(selectThemeMode);
  const [sheet, setSheet] = useState<Sheet>(null);
  // F8: the bin's own settings (F13's), shown while its bin is live.
  // Read fresh on every render, and a render whenever F13 says the bin changed (the Recycle bin page can change it).
  const [, binChanged] = useReducer((count: number) => count + 1, 0);
  useEffect(() => onBinChanged(binChanged), []);
  const binSettings = getBinSettings();
  const [sortPage, setSortPage] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [checksumPickerOpen, setChecksumPickerOpen] = useState(false);
  // F7 #946: where new downloads go — the existing save location (Download settings), or VidoraX's own folder.
  const saveLocationEnabled = useSaveLocationStore((s) => s.enabled);
  const saveLocationFolder = useSaveLocationStore((s) => s.folderName);
  const defaultFolder = saveLocationEnabled && saveLocationFolder ? saveLocationFolder : t('filesTab.vidoraxPath');
  const closeSheet = useCallback(() => setSheet(null), []);
  // The Sort by page is part of this screen: Back returns to the settings.
  useAndroidBackHandler({
    enabled: sortPage,
    onBackPress: () => {
      setSortPage(false);
      return true;
    },
  });

  const sizeLine = useCallback(
    (size: FilesThumbnailSize) =>
      settings.viewMode === 'grid'
        ? t('fileManager.sizeGridColumns', { size: t(SIZE_LABELS[size]), columns: GRID_COLUMNS[size] })
        : t('fileManager.sizeListDp', { size: t(SIZE_LABELS[size]), dp: LIST_THUMBNAIL_DP[size] }),
    [settings.viewMode, t],
  );
  const sizeOptions = useMemo(
    (): ChoiceOption<FilesThumbnailSize>[] =>
      FILES_THUMBNAIL_SIZES.map((size) => ({ value: size, label: t(SIZE_LABELS[size]), description: sizeLine(size) })),
    [sizeLine, t],
  );
  const sortSummary = t('fileManager.sortSummary', {
    key: t(SORT_LABELS[settings.sortKey]),
    direction: t(DIRECTION_LABELS[settings.sortDirection]),
  });

  const look = (change: LookChange) => () => setFolderLook(folderId, change);
  const bindings: GuideBindings<27> = {
    f761: { onPress: look({ viewMode: 'list' }), selected: settings.viewMode === 'list' },
    f762: { onPress: look({ viewMode: 'grid' }), selected: settings.viewMode === 'grid' },
    f763: { onPress: () => setSheet('size'), value: t(SIZE_LABELS[settings.thumbnailSize]), disabled: !settings.showThumbnails },
    f764: switches.row('f764'),
    f769: { onPress: () => setSheet('columns'), value: columns.map((column) => t(SORT_LABELS[column])).join(', ') || t('common.off') },
    f770: { value: settings.showExtensions, onChange: (on) => setFilesViewSettings({ showExtensions: on }), note: t('fileManager.showExtensionsHint') },
    f771: switches.row('f771'),
    f772: switches.row('f772'),
    f773: { onPress: () => setSheet('date'), value: formatFileDate(today, locale, dateFormat) ?? undefined },
    f765: { onPress: () => setSortPage(true), value: t(SORT_LABELS[settings.sortKey]) },
    f766: { onPress: () => setSheet('direction'), value: t(DIRECTION_LABELS[settings.sortDirection]) },
    f767: { value: settings.foldersFirst, onChange: (on) => setFilesViewSettings({ foldersFirst: on }), note: t('fileManager.foldersFirstHint') },
    f768: { value: settings.showHidden, onChange: (on) => setFilesViewSettings({ showHidden: on }), note: t('fileManager.showHiddenHint') },
    f775: { onPress: () => setThemeOpen(true), value: t(THEME_LABELS[themeMode]) },
    f776: { onPress: () => setSheet('font'), value: t(SIZE_LABELS[settings.fontSize]) },
    f778: { onPress: () => void changeFolderColor(folderId) },
    f779: { onPress: () => setFilesViewSettings({ showThumbnails: !settings.showThumbnails }), selected: !settings.showThumbnails, hint: t('filesGuide.typeIconsHint') },
    f780: { onPress: () => setFilesExtras({ apkIcons: !apkIcons }), selected: apkIcons },
    f978: { onPress: openQuick },
    f946: { onPress: () => navigation.push(routePaths.downloadSettings), value: defaultFolder, hint: t('fileManager.defaultFolderHint') },
    f947: { onPress: () => setSheet('associations'), value: openElsewhere.length > 0 ? String(openElsewhere.length) : undefined },
    f873: { onPress: info('f873', 'filesGuide.defaultAppText', { label: 'filesGuide.openAndroidSettings', run: () => void Linking.openSettings().catch(() => undefined) }) },
    f964: { onPress: info('f964', 'filesGuide.mouseText') },
    f954: { onPress: () => void changeDragOrder(folderId), selected: dragOrder },
    f972: { onPress: info('f972', 'filesGuide.noMediaText', { label: 'filesGuide.chooseFolder', run: () => void changeNoMedia() }) },
    f973: { onPress: () => void rescanMedia() },
    f975: { onPress: () => setFilesExtras({ quickShareBar: !quickShareBar }), selected: quickShareBar, hint: t('filesGuide.quickShareHint') },
  };

  const settingsAction = {
    icon: 'settings' as const,
    accessibilityLabel: t('lightBrowserSettings.openAppSettingsA11y'),
    onPress: () => navigation.navigate(routePaths.settings),
    testID: 'files-settings-app-settings',
  };

  if (sortPage) {
    const check = <DsIcon name="check" size={18} color="primary" strokeWidth={2.2} />;
    return (
      <DsScreen edges={['top', 'bottom']} testID="files-sort-screen">
        <DsHeader title={t('fileManager.sortBy')} subtitle={sortSummary} onBack={() => setSortPage(false)} action={settingsAction} />
        <DsSectionLabel first>{t('fileManager.sortBy')}</DsSectionLabel>
        <DsRowGroup testID="files-sort-keys">
          {FILES_SORT_KEYS.map((key) => (
            <DsRow
              key={key}
              title={t(SORT_LABELS[key])}
              trailing={settings.sortKey === key ? check : 'none'}
              accessibilityLabel={settings.sortKey === key ? t('fileManager.selectedA11y', { name: t(SORT_LABELS[key]) }) : t(SORT_LABELS[key])}
              onPress={() => setFolderLook(folderId, { sortKey: key })}
              testID={`files-sort-${key}`}
            />
          ))}
        </DsRowGroup>
        <DsSectionLabel>{t('fileManager.sortOrder')}</DsSectionLabel>
        <DsRowGroup testID="files-sort-directions">
          {FILES_SORT_DIRECTIONS.map((direction) => (
            <DsRow
              key={direction}
              title={t(DIRECTION_LABELS[direction])}
              trailing={settings.sortDirection === direction ? check : 'none'}
              accessibilityLabel={
                settings.sortDirection === direction
                  ? t('fileManager.selectedA11y', { name: t(DIRECTION_LABELS[direction]) })
                  : t(DIRECTION_LABELS[direction])
              }
              onPress={() => setFolderLook(folderId, { sortDirection: direction })}
              testID={`files-sort-${direction}`}
            />
          ))}
        </DsRowGroup>
        <DsRowGroup>
          <DsRow
            icon="folder"
            title={t('fileManager.foldersFirst')}
            subtitle={t('fileManager.foldersFirstHint')}
            toggle={{ value: settings.foldersFirst, onValueChange: (on) => setFilesViewSettings({ foldersFirst: on }) }}
            testID="files-sort-folders-first"
          />
        </DsRowGroup>
      </DsScreen>
    );
  }

  return (
    <GuideScreen
      screen={27}
      title={t('fileManager.settingsTitle')}
      subtitle={forFolder ? t('filesGuide.folderLookOnly') : t('fileManager.settingsSub')}
      bindings={bindings}
      edges={['top', 'bottom']}
      testID="files-settings-screen">
      {/* Faran's F15 (SD card and folders the user picked). */}
      <DsSectionLabel>{t('filesCore.storageAccessSection')}</DsSectionLabel>
      <DsRowGroup testID="files-settings-storage-access">
        <FolderAccessSettingsRow />
      </DsRowGroup>

      <DsSectionLabel>{t('fileManager.sectionSafety')}</DsSectionLabel>
      <DsRowGroup testID="files-settings-safety">
        {/* F8: the Recycle bin on or off, with how long it keeps files — only once F13's bin is live. */}
        {filesCapabilities.recycleBin ? (
          <DsRow
            icon="trash-2"
            title={t('fileManager.binTitle')}
            subtitle={binSettings.enabled ? t(keepLabel(binSettings.keepDays).key, keepLabel(binSettings.keepDays).params) : t('fileManager.binOff')}
            toggle={{
              value: binSettings.enabled,
              onValueChange: (enabled) => {
                setBinSettings({ enabled });
                binChanged();
              },
            }}
            testID="files-settings-recycle-bin"
          />
        ) : null}
        <DsRow
          icon="alert-triangle"
          title={t('fileManager.confirmDelete')}
          toggle={{
            value: settings.confirmDelete,
            onValueChange: (on) => setFilesViewSettings({ confirmDelete: on }),
            accessibilityHint: t('fileManager.confirmDeleteHint'),
          }}
          testID="files-settings-confirm-delete"
        />
        {/* F3 #827: pick a file, then check its SHA-256. */}
        <DsRow
          icon="shield-check"
          title={t('fileManager.checksumVerifyRow')}
          subtitle={t('fileManager.checksumVerifyHint')}
          onPress={() => setChecksumPickerOpen(true)}
          testID="files-settings-checksum"
        />
      </DsRowGroup>

      {switches.sheet}
      {infoSheet}
      <SelectionMoreHost />
      <PlacesSheet sheet={places} onClose={() => setPlaces(null)} />
      <CheckSheet
        visible={sheet === 'columns'}
        title={t('guide.f769')}
        note={t('filesGuide.columnsNote')}
        options={[
          { value: 'type', label: t('fileManager.sortType') },
          { value: 'size', label: t('fileManager.sortSize') },
          { value: 'date', label: t('fileManager.sortDate') },
        ]}
        checked={columns}
        onToggle={(column) => setFilesExtras({ columns: toggled(columns, column) as DetailColumn[] })}
        onClose={closeSheet}
      />
      <CheckSheet
        visible={sheet === 'associations'}
        title={t('guide.f947')}
        note={t('filesGuide.associationsNote')}
        options={ASSOCIATION_KINDS.map((kind) => ({ value: kind, label: t(ASSOCIATION_LABELS[kind]) }))}
        checked={openElsewhere as AssociationKind[]}
        onToggle={(kind) => setFilesExtras({ openElsewhere: toggled(openElsewhere, kind) })}
        onClose={closeSheet}
      />
      <ChoiceSheet
        visible={sheet === 'date'}
        title={t('guide.f773')}
        options={DATE_FORMATS.map((format) => ({ value: format, label: `${t(DATE_LABELS[format])} · ${formatFileDate(today, locale, format)}` }))}
        value={dateFormat}
        onSelect={(value) => {
          setFilesExtras({ dateFormat: value });
          closeSheet();
        }}
        onClose={closeSheet}
        testID="files-settings-date-sheet"
      />
      <ChoiceSheet
        visible={sheet === 'direction'}
        title={t('fileManager.sortOrder')}
        options={FILES_SORT_DIRECTIONS.map((direction) => ({ value: direction, label: t(DIRECTION_LABELS[direction]) }))}
        value={settings.sortDirection}
        onSelect={(sortDirection) => {
          setFolderLook(folderId, { sortDirection });
          closeSheet();
        }}
        onClose={closeSheet}
        testID="files-settings-direction-sheet"
      />
      <ChoiceSheet
        visible={sheet === 'font'}
        title={t('fileManager.fontSize')}
        options={FILES_FONT_SIZES.map((size) => ({ value: size, label: t(SIZE_LABELS[size]) }))}
        value={settings.fontSize}
        onSelect={(fontSize) => {
          setFilesViewSettings({ fontSize });
          closeSheet();
        }}
        onClose={closeSheet}
        testID="files-settings-font-sheet"
      />
      <ChoiceSheet
        visible={sheet === 'size'}
        title={t('fileManager.thumbnailSize')}
        options={sizeOptions}
        value={settings.thumbnailSize}
        onSelect={(thumbnailSize) => {
          setFilesViewSettings({ thumbnailSize });
          closeSheet();
        }}
        onClose={closeSheet}
        testID="files-settings-size-sheet"
      />
      <FilePickerModal
        visible={checksumPickerOpen}
        title={t('fileManager.pickFileTitle')}
        onPick={(file) => {
          setChecksumPickerOpen(false);
          navigation.push(fileChecksumPath(file.id));
        }}
        onClose={() => setChecksumPickerOpen(false)}
      />
      {/* #775 Accent colors: the app's own theme picker (Settings → Appearance); the picked theme colours Files too. */}
      <AppModal visible={themeOpen} onClose={() => setThemeOpen(false)} title={t('fileManager.accentColor')} showCloseButton testID="files-settings-theme">
        <AppearanceSection themeMode={themeMode} onThemeChange={(mode) => void updateThemePreference(mode)} testID="files-settings-theme-picker" />
      </AppModal>
    </GuideScreen>
  );
});
