import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { TextField } from '@/components/inputs/TextField';
import { AppModal } from '@/components/modals/AppModal';
import { ds, DsButton, DsCard, DsChip, DsChipRow, DsHeader, DsScreen, DsSearchField, DsText } from '@/design';
import { fileBytes, fileLabel } from '@/files/ui/file-fields';
import { FILE_TYPES, type FileType } from '@/files/ui/file-types';
import { hiddenFolderIds, useLockedNowIds } from '@/files/ui/locked-folders';
import { createCoalescedLoad } from '@/files/ui/coalesced-load';
import { subscribeFiles, type FileEntry, type FolderEntry } from '@/files/ui/files-source';
import { inSelectionOrder } from '@/files/ui/selection';
import { useSelection } from '@/files/ui/use-selection';
import {
  DATE_RANGES,
  DEFAULT_OLD_MONTHS,
  extensionsPresent,
  hasFilters,
  OLD_MONTHS,
  patternOf,
  SEARCH_SORTS,
  searchFiles,
  SIZE_BUCKETS,
  type DateRange,
  type OldMonths,
  type SearchFilters,
  type SearchItem,
  type SearchSort,
  type SizeBucket,
} from '@/files/search/files-search';
import { filesWithText } from '@/files/search/content-search';
import { searchOptionsFromParams, searchParamsOf, searchStateFromParams } from '@/files/search/search-params';
import { filesExtras, setFilesExtras, useFilesExtra, withFirst } from '@/files/ui/files-extras';
import { folderSubtreeIds } from '@/files/ui/folder-tree';
import { useItemHiddenStore, useItemNotesStore, useItemTagsStore, useTagColorsStore } from '@/library/item-organize-store';
import { SWATCH_IDS, type SwatchId } from '@/files/organize/swatches';
import { colorsOfTags } from '@/files/organize/tag-colors';
import { withoutHiddenItems } from '@/files/organize/hidden-items';
import { useFilesViewSettings } from '@/files/ui/files-view-settings';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation, type TranslationKey } from '@/localization';
import { navigation } from '@/navigation';
import { ChoiceSheet, type ChoiceOption } from '@/screens/settings/browser-settings/ChoiceSheet';

import { announce } from './announce';
import { askText, pickFolder } from './ask';
import { FileEntriesList } from './components/FileEntriesList';
import { SWATCH_LABELS } from './components/SwatchPicker';
import { SelectionBar, type SelectedEntry } from './components/SelectionBar';
import { SelectionHeader } from './components/SelectionHeader';
import { FileActionsSheet } from './FileActionsSheet';
import { listAllFilesAndFolders } from './hooks/use-files-data';
import { useFilesSettingsAction } from './hooks/use-files-settings-action';
import { useOpenFile } from './hooks/use-open-file';
import { useSelectionMoreActions } from './hooks/use-selection-more';
import { fileEntryOf, type FolderListEntry } from './utils/file-rows';
import { tileLabelKey, type TileType } from './utils/type-tiles';

/** Typing settles for this long before the results change (#807). */
const SEARCH_DEBOUNCE_MS = 150;

const SHEETS = ['type', 'size', 'date', 'extension', 'old', 'sort', 'color'] as const;
type Sheet = (typeof SHEETS)[number] | null;
type Hit = SearchItem & { file: FileEntry };

/** #818 Fast index: the last list, shown at once the next time the search opens. */
let lastData: { files: FileEntry[]; folders: FolderEntry[]; now: number } | null = null;

const SIZE_LABELS: Record<SizeBucket, TranslationKey> = {
  'under-10mb': 'fileManager.sizeUnder10',
  '10-100mb': 'fileManager.size10to100',
  '100mb-1gb': 'fileManager.size100to1g',
  'over-1gb': 'fileManager.sizeOver1g',
};
const DATE_LABELS: Record<(typeof DATE_RANGES)[number], TranslationKey> = {
  today: 'fileManager.dateToday',
  '7-days': 'fileManager.date7',
  '30-days': 'fileManager.date30',
  'this-year': 'fileManager.dateYear',
};
const SORT_LABELS: Record<SearchSort, TranslationKey> = {
  best: 'fileManager.sortBest',
  name: 'fileManager.sortName',
  date: 'fileManager.sortDate',
  size: 'fileManager.sortSize',
};

/**
 * Files F6 · search, filters and sort (`/files/search`, the Files tab's 🔍): a focused field (results settle 150 ms
 * after typing), the chips Type, Size, Date, Extension, Old, Recent and Sort, the result count, and the results as
 * file rows with the matched part of the name in bold. It searches names, folder names, tags and notes; files in a
 * locked folder never match, and Private files are not in Files at all. F4's selection works on the results. With no
 * result: "No files match", and Clear filters while a filter is on.
 */
export const FilesSearchScreen = memo(function FilesSearchScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
  const settingsAction = useFilesSettingsAction();
  const lockedNow = useLockedNowIds();
  const tagsById = useItemTagsStore((s) => s.tagsById);
  const notesById = useItemNotesStore((s) => s.notesById);
  const tagColors = useTagColorsStore((s) => s.colors);
  // F7 #911: hidden files stay out of search until Show hidden files is on.
  const hiddenIds = useItemHiddenStore((s) => s.hiddenIds);
  const { showHidden } = useFilesViewSettings();
  /** The files, their folders, and when they were read (the "now" of the date filters). */
  const [data, setData] = useState<{ files: FileEntry[]; folders: FolderEntry[]; now: number } | null>(() => (filesExtras().fastIndex ? lastData : null));
  // F9: a link from the Storage page opens the search with its filters and sort set.
  const linkParams = useLocalSearchParams<Record<string, string>>();
  const [linked] = useState(() => ({ ...searchStateFromParams(linkParams), ...searchOptionsFromParams(linkParams) }));
  const [draft, setDraft] = useState(linked.query);
  const [query, setQuery] = useState(linked.query);
  const [folder, setFolder] = useState<string | null>(linked.folder);
  const [content, setContent] = useState(linked.content);
  /** The files with the words in them, and the words they were read for: until these are the ones typed, it is reading. */
  const [inside, setInside] = useState<{ words: string; ids: ReadonlySet<string> }>({ words: '', ids: new Set() });
  const reading = content && query.trim() !== '' && inside.words !== query.trim();
  const regex = useFilesExtra('regex');
  // A saved search looks the way it did when it was saved.
  useEffect(() => {
    if (linked.regex !== null) setFilesExtras({ regex: linked.regex });
  }, [linked]);
  const [onAtOpening] = useState(linked.content || linked.folder !== null || (linked.regex ?? regex));
  const recursive = useFilesExtra('recursive');
  const searches = useFilesExtra('searches');
  const [filters, setFilters] = useState<SearchFilters>(linked.filters);
  const [sort, setSort] = useState<SearchSort>(linked.sort ?? 'best');
  const [sheet, setSheet] = useState<Sheet>(SHEETS.find((name) => name === linked.open) ?? null);
  const [customOpen, setCustomOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [menuFile, setMenuFile] = useState<FileEntry | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const now = data?.now ?? 0;

  const loader = useMemo(
    () =>
      createCoalescedLoad(() => listAllFilesAndFolders({ includeHidden: showHidden }), {
        data: (next) => {
          lastData = { ...next, now: Date.now() };
          setData(lastData);
        },
        error: () => setData((shown) => shown ?? { files: [], folders: [], now: Date.now() }),
      }),
    [showHidden],
  );
  const load = loader.run;
  // On focus, and again whenever the files change while the search is in front (no polling, one read at a time).
  useFocusEffect(
    useCallback(() => {
      void loader.run();
      const unsubscribe = subscribeFiles(() => void loader.run());
      return () => {
        unsubscribe();
        loader.cancel();
      };
    }, [loader]),
  );
  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  const onChangeText = useCallback((value: string) => {
    setDraft(value);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setQuery(value), SEARCH_DEBOUNCE_MS);
  }, []);

  // #817 Search scope, with (#808) or without the folders inside it.
  const inScope = useMemo(() => (folder && data ? new Set(recursive ? folderSubtreeIds(folder, data.folders) : [folder]) : null), [data, folder, recursive]);
  const items = useMemo<Hit[]>(() => {
    if (!data) return [];
    const folderNames = new Map(data.folders.map((folder) => [folder.id, folder.name] as const));
    const files = inScope ? data.files.filter((file) => file.folderId && inScope.has(file.folderId)) : data.files;
    return withoutHiddenItems(files, new Set(hiddenIds), showHidden).map((file) => ({
      id: file.id,
      name: fileLabel(file),
      fileName: file.fileName,
      type: file.fileType,
      sizeBytes: fileBytes(file),
      date: file.downloadedAt,
      folderId: file.folderId,
      folderName: file.folderId ? (folderNames.get(file.folderId) ?? null) : null,
      tags: tagsById[file.id] ?? [],
      tagColors: colorsOfTags(tagColors, tagsById[file.id] ?? []),
      note: notesById[file.id] ?? null,
      file,
    }));
  }, [data, hiddenIds, inScope, notesById, showHidden, tagColors, tagsById]);

  const hidden = useMemo(() => hiddenFolderIds(lockedNow, data?.folders ?? []), [data, lockedNow]);
  const hits = useMemo(
    () => searchFiles(items, { query, filters, sort, hiddenFolderIds: hidden, now, regex, contentIds: content ? inside.ids : undefined }),
    [content, inside, filters, hidden, items, now, query, regex, sort],
  );
  // #814 Content search: the text files are read once the words stand still.
  useEffect(() => {
    if (!content || !query.trim()) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      const readable = items.filter((entry) => !entry.folderId || !hidden.has(entry.folderId)).map((entry) => entry.file);
      void filesWithText(readable, query, () => !live)
        .catch(() => new Set<string>())
        .then((found) => {
          if (!live) return;
          setInside({ words: query.trim(), ids: found });
        });
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [content, hidden, items, query]);

  // #815 Search history: what was searched for once a result is opened or the keyboard's search key is pressed.
  const remember = useCallback(() => {
    const words = query.trim();
    if (words.length > 1 && !filesExtras().hideHistory) setFilesExtras({ searches: withFirst(filesExtras().searches, words) });
  }, [query]);
  const saveSearch = useCallback(async () => {
    const name = await askText({ title: t('guide.f816'), label: t('filesGuide.nameField'), value: query.trim() || t('filesTab.searchA11y') });
    if (!name) return;
    const saved = { name, query: query.trim(), params: searchParamsOf({ filters, sort, folder, content, regex }) };
    setFilesExtras({ savedSearches: [saved, ...filesExtras().savedSearches.filter((other) => other.name !== name)] });
    announce(t('filesGuide.searchSaved'));
  }, [content, filters, folder, query, regex, sort, t]);
  const pickScope = useCallback(async () => {
    const picked = await pickFolder(t('guide.f817'), { top: t('filesGuide.everyFolder'), existing: true });
    if (picked) setFolder(picked.id);
  }, [t]);
  const entries = useMemo<FolderListEntry[]>(() => hits.map((hit) => fileEntryOf(hit.item.file)), [hits]);
  const matchById = useMemo(() => new Map(hits.map((hit) => [hit.item.id, hit.nameMatch] as const)), [hits]);
  const nameMatchOf = useCallback((file: FileEntry) => matchById.get(file.id) ?? null, [matchById]);
  const extensions = useMemo(() => extensionsPresent(items), [items]);
  const filtersOn = hasFilters(filters);

  const files = useMemo(() => hits.map((hit) => hit.item.file), [hits]);
  const openAny = useOpenFile(files);
  const openFile = useCallback(
    (file: FileEntry) => {
      remember();
      openAny(file);
    },
    [openAny, remember],
  );
  const keys = useMemo(() => entries.map((entry) => entry.key), [entries]);
  const selection = useSelection(keys);
  const selectedEntries = useMemo<SelectedEntry[]>(() => inSelectionOrder(entries, selection.selected), [entries, selection.selected]);
  const { clear: clearSelection } = selection;
  // F5 + F6: the search results' More ⋮ (Rename; F7 adds Tag, Color and Hide).
  const moreActions = useSelectionMoreActions();
  const afterChange = useCallback(() => {
    clearSelection();
    void load();
  }, [clearSelection, load]);

  const patch = useCallback((next: Partial<SearchFilters>) => setFilters((current) => ({ ...current, ...next })), []);
  const closeSheet = useCallback(() => setSheet(null), []);

  // Each chip's sheet: "any" (or off) first, then its choices.
  const typeOptions = useMemo<ChoiceOption<string>[]>(
    () => [{ value: 'any', label: t('fileManager.anyType') }, ...FILE_TYPES.filter((type) => type !== 'other').map((type) => ({ value: type, label: t(tileLabelKey(type as TileType)) }))],
    [t],
  );
  const sizeOptions = useMemo<ChoiceOption<string>[]>(
    () => [{ value: 'any', label: t('fileManager.anySize') }, ...SIZE_BUCKETS.map((bucket) => ({ value: bucket, label: t(SIZE_LABELS[bucket]) }))],
    [t],
  );
  const dateOptions = useMemo<ChoiceOption<string>[]>(
    () => [
      { value: 'any', label: t('fileManager.anyTime') },
      ...DATE_RANGES.map((range) => ({ value: range, label: t(DATE_LABELS[range]) })),
      { value: 'custom', label: t('fileManager.dateCustom') },
    ],
    [t],
  );
  const extensionOptions = useMemo<ChoiceOption<string>[]>(
    () => [{ value: 'any', label: t('fileManager.anyExtension') }, ...extensions.map((extension) => ({ value: extension, label: `.${extension}` }))],
    [extensions, t],
  );
  const oldOptions = useMemo<ChoiceOption<string>[]>(
    () => [{ value: 'off', label: t('fileManager.oldOff') }, ...OLD_MONTHS.map((months) => ({ value: String(months), label: t('fileManager.oldMonths', { months }) }))],
    [t],
  );
  const sortOptions = useMemo<ChoiceOption<SearchSort>[]>(() => SEARCH_SORTS.map((value) => ({ value, label: t(SORT_LABELS[value]) })), [t]);
  // F7 #977: filter by a tag's colour.
  const colorOptions = useMemo<ChoiceOption<string>[]>(
    () => [{ value: 'any', label: t('fileManager.anyColor') }, ...SWATCH_IDS.map((id) => ({ value: id, label: t(SWATCH_LABELS[id]) }))],
    [t],
  );

  const dateLabel = (range: DateRange) =>
    typeof range === 'object' ? t('fileManager.dateCustomValue', { from: range.from.slice(0, 10), to: range.to.slice(0, 10) }) : t(DATE_LABELS[range]);
  const chip = (label: TranslationKey, value: string | null, onPress: () => void, testID: string, selected = value !== null) => (
    <DsChip
      key={testID}
      label={value ? t('fileManager.chipValue', { chip: t(label), value }) : t(label)}
      selected={selected}
      onPress={onPress}
      testID={testID}
    />
  );

  // Opened with one of these on (the Storage page's Content Search, a saved search): shown first, where it is seen.
  const modeChips = (
    <>
      {chip('guide.f814', null, () => setContent((on) => !on), 'files-search-chip-content', content)}
      {chip('guide.f813', null, () => setFilesExtras({ regex: !regex }), 'files-search-chip-regex', regex)}
      {chip('guide.f817', folder ? (data?.folders.find((entry) => entry.id === folder)?.name ?? '…') : null, () => (folder ? setFolder(null) : void pickScope()), 'files-search-chip-scope')}
    </>
  );
  // The same for the filters: the ones it was opened with come first.
  const filterChips: [keyof SearchFilters, ReactNode][] = [
    ['types', chip('fileManager.chipType', filters.types?.[0] ? t(tileLabelKey(filters.types[0] as TileType)) : null, () => setSheet('type'), 'files-search-chip-type')],
    ['size', chip('fileManager.chipSize', filters.size ? t(SIZE_LABELS[filters.size]) : null, () => setSheet('size'), 'files-search-chip-size')],
    ['date', chip('fileManager.chipDate', filters.date ? dateLabel(filters.date) : null, () => setSheet('date'), 'files-search-chip-date')],
    ['extension', chip('fileManager.chipExtension', filters.extension ? `.${filters.extension}` : null, () => setSheet('extension'), 'files-search-chip-extension')],
    [
      'oldMonths',
      chip(
        'fileManager.chipOld',
        filters.oldMonths ? t('fileManager.oldMonths', { months: filters.oldMonths }) : null,
        // #823: on at 6 months; a second tap picks 3, 6 or 12 months, or turns it off.
        () => (filters.oldMonths ? setSheet('old') : patch({ oldMonths: DEFAULT_OLD_MONTHS })),
        'files-search-chip-old',
      ),
    ],
    ['recent', chip('fileManager.chipRecent', null, () => patch({ recent: !filters.recent }), 'files-search-chip-recent', filters.recent === true)],
    ['tagColor', chip('fileManager.chipColor', filters.tagColor ? t(SWATCH_LABELS[filters.tagColor as SwatchId]) : null, () => setSheet('color'), 'files-search-chip-color')],
  ];
  const header = (
    <View style={{ gap: ds.space.stack, paddingBottom: ds.space.stack }}>
      {selection.active ? (
        <SelectionHeader count={selection.count} onClose={selection.clear} onSelectAll={selection.selectAll} onInvert={selection.invert} />
      ) : (
        <DsHeader title={t('filesTab.searchA11y')} onBack={() => navigation.back()} action={settingsAction} />
      )}
      <DsSearchField
        value={draft}
        onChangeText={onChangeText}
        placeholder={t('fileManager.searchPlaceholder')}
        autoFocus={linked.open === null && linked.query === '' && linked.sort === null && Object.keys(linked.filters).length === 0}
        autoCorrect={false}
        returnKeyType="search"
        onSubmitEditing={remember}
        accessibilityLabel={t('filesTab.searchA11y')}
        actions={draft ? [{ icon: 'x', accessibilityLabel: t('common.clearInput'), onPress: () => onChangeText('') }] : undefined}
        testID="files-search-field"
      />
      <DsChipRow>
        {onAtOpening ? modeChips : null}
        {filters.minBytes ? (
          <DsChip label={t('fileManager.filterOver100')} selected onPress={() => patch({ minBytes: null })} testID="files-search-chip-min-size" />
        ) : null}
        {filterChips.filter(([name]) => name in linked.filters).map(([, shown]) => shown)}
        {filterChips.filter(([name]) => !(name in linked.filters)).map(([, shown]) => shown)}
        {onAtOpening ? null : modeChips}
        {chip('fileManager.chipSort', t(SORT_LABELS[sort]), () => setSheet('sort'), 'files-search-chip-sort', sort !== 'best')}
        {query.trim() || filtersOn ? <DsChip label={t('filesGuide.saveSearch')} onPress={() => void saveSearch()} testID="files-search-save" /> : null}
      </DsChipRow>
      {draft === '' && searches.length > 0 ? (
        <DsChipRow>
          {searches.slice(0, 8).map((words) => (
            <DsChip key={words} label={words} onPress={() => onChangeText(words)} testID={`files-search-again-${words}`} />
          ))}
          <DsChip label={t('common.clearInput')} onPress={() => setFilesExtras({ searches: [] })} testID="files-search-history-clear" />
        </DsChipRow>
      ) : null}
      {regex && query.trim() && !patternOf(query) ? <DsText variant="rowSub" color="error">{t('filesGuide.patternBroken')}</DsText> : null}
      {reading ? <DsText variant="rowSub">{t('filesGuide.readingFiles')}</DsText> : null}
      {data && !(reading && hits.length === 0) ? (
        <DsText variant="rowSub" accessibilityLiveRegion="polite" testID="files-search-count">
          {hits.length === 1 ? t('fileManager.resultsOne') : t('fileManager.resultsOther', { count: hits.length })}
        </DsText>
      ) : null}
    </View>
  );

  const empty = !data || reading ? (
    <ActivityIndicator color={theme.colors.primary} accessibilityLabel={t('common.loading')} />
  ) : (
    <DsCard testID="files-search-empty">
      <View style={{ gap: 10, alignItems: 'center', paddingVertical: 8 }}>
        <DsText variant="bodyStrong" align="center">
          {t('fileManager.noMatch')}
        </DsText>
        {filtersOn ? <DsButton label={t('fileManager.clearFilters')} variant="secondary" onPress={() => setFilters({})} testID="files-search-clear" /> : null}
      </View>
    </DsCard>
  );

  return (
    <DsScreen scroll={false} edges={['top', 'bottom']} testID="files-search-screen">
      <FileEntriesList
        entries={entries}
        header={header}
        empty={empty}
        folderMeta={() => ''}
        onPressFile={openFile}
        onMoreFile={setMenuFile}
        onPressFolder={() => undefined}
        refreshing={false}
        onRefresh={() => void load()}
        selection={selection}
        nameMatchOf={nameMatchOf}
        testID="files-search-results"
      />
      {selection.active ? <SelectionBar entries={selectedEntries} onDone={afterChange} moreActions={moreActions} /> : null}
      <FileActionsSheet file={menuFile} onClose={() => setMenuFile(null)} onOpen={openFile} onChanged={afterChange} />

      <ChoiceSheet
        visible={sheet === 'type'}
        title={t('fileManager.chipType')}
        options={typeOptions}
        value={filters.types?.[0] ?? 'any'}
        onSelect={(value) => {
          patch({ types: value === 'any' ? [] : [value as FileType] });
          closeSheet();
        }}
        onClose={closeSheet}
      />
      <ChoiceSheet
        visible={sheet === 'size'}
        title={t('fileManager.chipSize')}
        options={sizeOptions}
        value={filters.size ?? 'any'}
        onSelect={(value) => {
          patch({ size: value === 'any' ? null : (value as SizeBucket) });
          closeSheet();
        }}
        onClose={closeSheet}
      />
      <ChoiceSheet
        visible={sheet === 'date'}
        title={t('fileManager.chipDate')}
        options={dateOptions}
        value={!filters.date ? 'any' : typeof filters.date === 'object' ? 'custom' : filters.date}
        onSelect={(value) => {
          closeSheet();
          if (value === 'custom') {
            setCustomOpen(true);
            return;
          }
          patch({ date: value === 'any' ? null : (value as DateRange) });
        }}
        onClose={closeSheet}
      />
      <ChoiceSheet
        visible={sheet === 'extension'}
        title={t('fileManager.chipExtension')}
        options={extensionOptions}
        value={filters.extension ?? 'any'}
        onSelect={(value) => {
          patch({ extension: value === 'any' ? null : value });
          closeSheet();
        }}
        onClose={closeSheet}
      />
      <ChoiceSheet
        visible={sheet === 'old'}
        title={t('fileManager.chipOld')}
        options={oldOptions}
        value={filters.oldMonths ? String(filters.oldMonths) : 'off'}
        onSelect={(value) => {
          patch({ oldMonths: value === 'off' ? null : (Number(value) as OldMonths) });
          closeSheet();
        }}
        onClose={closeSheet}
      />
      <ChoiceSheet
        visible={sheet === 'color'}
        title={t('fileManager.chipColor')}
        options={colorOptions}
        value={filters.tagColor ?? 'any'}
        onSelect={(value) => {
          patch({ tagColor: value === 'any' ? null : value });
          closeSheet();
        }}
        onClose={closeSheet}
      />
      <ChoiceSheet
        visible={sheet === 'sort'}
        title={t('fileManager.chipSort')}
        options={sortOptions}
        value={sort}
        onSelect={(value) => {
          setSort(value);
          closeSheet();
        }}
        onClose={closeSheet}
      />
      <AppModal visible={customOpen} onClose={() => setCustomOpen(false)} title={t('fileManager.dateCustom')} showCloseButton>
        <View style={{ gap: 10 }}>
          <TextField label={t('fileManager.dateFrom')} value={customFrom} onChangeText={setCustomFrom} keyboardType="numbers-and-punctuation" />
          <TextField label={t('fileManager.dateTo')} value={customTo} onChangeText={setCustomTo} keyboardType="numbers-and-punctuation" />
          <DsButton
            label={t('fileManager.dateApply')}
            disabled={!/^\d{4}-\d{2}-\d{2}$/.test(customFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(customTo)}
            onPress={() => {
              patch({ date: { from: `${customFrom}T00:00:00`, to: `${customTo}T00:00:00` } });
              setCustomOpen(false);
            }}
            fullWidth
          />
        </View>
      </AppModal>
    </DsScreen>
  );
});
