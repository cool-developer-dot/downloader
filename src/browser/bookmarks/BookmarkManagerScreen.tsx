import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { View, type TextInput } from 'react-native';

import { Pressable } from '@/components/base/Pressable';
import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import type { ActionSheetItem } from '@/components/bottom-sheets/ActionSheet';
import { pendingNavigationService } from '@/browser/services';
import { announceTabsLimitReached } from '@/browser/services/tabs-limit-notice';
import { useBrowserStore } from '@/browser/stores';
import { isValidBrowserPageUrl } from '@/browser/utils';
import { DsButton, DsCard, DsChip, DsChipRow, DsRowScroll, DsScreen, DsSearchField, DsText, ds } from '@/design';
import { GuideGroups, GuideOther, GuideTopBar, useGuideInfo, useGuideSwitches, type GuideBindings } from '@/guide';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import { navigation } from '@/navigation';
import { bookmarkOrganizerRepository, type BookmarkFolder, type OrganizedBookmark } from '@/storage/repositories';
import { useBookmarksStore } from '@/store/bookmarks';
import { useSettingsStore } from '@/store/settings';
import { BookmarkDeleteDialog } from '@/screens/bookmarks/components';
import { openReadingListUri } from '@/browser/capture/offline-pages.service';

import {
  addToHomeScreen,
  bookmarkAllTabs,
  bookmarkChanges,
  bookmarkEditRequests,
  change,
  exportBookmarks,
  importBookmarks,
  notify,
} from './bookmarks.service';
import { BookmarkRow, bookmarkRowHeight, FolderRow } from './components/BookmarkRows';
import { BookmarkEditHost, FolderNameSheet, FolderPickerSheet } from './components/BookmarkSheets';
import { LinkCheckSheet } from './components/LinkCheckSheet';
import { ReadingListView } from './components/ReadingListView';
import { SortableRows } from './components/SortableRows';

type Row = { id: string; kind: 'folder'; folder: BookmarkFolder } | { id: string; kind: 'bookmark'; bookmark: OrganizedBookmark };
/** Rows of a level shown above the guide's options; "Show all" lists the rest. */
const SHOWN_FIRST = 6;

function openInBrowser(url: string): void {
  pendingNavigationService.set(url, { targetTabId: useBrowserStore.getState().activeTabId });
  navigation.returnToBrowser();
}

function openInNewTab(url: string): void {
  const result = useBrowserStore.getState().createTab({ url });
  if (result.status === 'LIMIT_REACHED') {
    announceTabsLimitReached();
    return;
  }
  navigation.returnToBrowser();
}

/**
 * Guide screen 4 "Bookmarks" over B9's bookmark organizer: New folder, Import and Export in the top bar; the folders
 * and bookmarks of the current level (a few at the root until "Show all"), then the guide's Organise, Lists and Manage.
 * Inside a folder a breadcrumb line sits above the card. Rows can be dragged (SortableRows); a long press opens the
 * row's actions (rename / move / delete, Move up / Move down, Edit, Add to home screen…).
 */
export const BookmarkManagerScreen = memo(function BookmarkManagerScreen() {
  const theme = useTheme();
  const { t, tp, rtl } = useTranslation();
  const version = useSyncExternalStore(bookmarkChanges.subscribe, bookmarkChanges.getVersion, bookmarkChanges.getVersion);
  const total = useBookmarksStore((state) => state.total);
  const bookmarksInitialized = useBookmarksStore((state) => state.initialized);
  const bookmarksLoading = useBookmarksStore((state) => state.loading);
  const loadBookmarks = useBookmarksStore((state) => state.load);
  const bookmarksBar = useSettingsStore((state) => state.bookmarksBar === true);
  const updateSetting = useSettingsStore((state) => state.updateSetting);
  const { info, sheet } = useGuideInfo();
  const switches = useGuideSwitches({
    f81: { value: bookmarksBar, onChange: (next) => updateSetting('bookmarksBar', next), text: 'browserBookmarks.bookmarksBarHint' },
  });

  const [tab, setTab] = useState<'bookmarks' | 'reading'>('bookmarks');
  const [showAll, setShowAll] = useState(false);
  const [picking, setPicking] = useState<'edit' | 'notes' | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [path, setPath] = useState<BookmarkFolder[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [tags, setTags] = useState<{ tag: string; count: number }[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [tagsMode, setTagsMode] = useState(false);
  const [options, setOptions] = useState<Row | null>(null);
  const [nameSheet, setNameSheet] = useState<{ mode: 'new' | 'rename'; folder?: BookmarkFolder } | null>(null);
  const [moving, setMoving] = useState<Row | null>(null);
  const [deletingFolder, setDeletingFolder] = useState<{ folder: BookmarkFolder; bookmarks: number; folders: number } | null>(
    null,
  );
  const [checking, setChecking] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<OrganizedBookmark | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const searchRef = useRef<TextInput>(null);

  const searching = query.trim().length > 0 || tag != null || tagsMode;
  const fieldVisible = searchOpen || tagsMode;
  const rowHeight = bookmarkRowHeight();

  // The header's "N items" is the bookmarks store's total (refreshed after every change by bookmarkChanges).
  useEffect(() => {
    if (!bookmarksInitialized && !bookmarksLoading) void loadBookmarks(1).catch(() => undefined);
  }, [bookmarksInitialized, bookmarksLoading, loadBookmarks]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const [list, crumbs, allTags] = await Promise.all([
        searching
          ? bookmarkOrganizerRepository.search(query, tag).then((found) => ({ folders: [] as BookmarkFolder[], bookmarks: found }))
          : bookmarkOrganizerRepository.listFolder(folderId),
        bookmarkOrganizerRepository.folderPath(folderId),
        bookmarkOrganizerRepository.listTags(),
      ]);
      const folderCounts = await Promise.all(
        list.folders.map((folder) => bookmarkOrganizerRepository.countInFolder(folder.id).then((c) => [folder.id, c.bookmarks + c.folders] as const)),
      );
      if (cancelled) return;
      setRows([
        ...list.folders.map((folder): Row => ({ id: `f:${folder.id}`, kind: 'folder', folder })),
        ...list.bookmarks.map((bookmark): Row => ({ id: `b:${bookmark.id}`, kind: 'bookmark', bookmark })),
      ]);
      setCounts(Object.fromEntries(folderCounts));
      setPath(crumbs);
      setTags(allTags);
    };
    void load().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [folderId, query, searching, tag, version]);

  const folderCount = rows.filter((r) => r.kind === 'folder').length;
  const atRoot = folderId == null && !searching;
  const items = useMemo(() => (atRoot && !showAll ? rows.slice(0, SHOWN_FIRST) : rows), [atRoot, rows, showAll]);

  const saveOrder = useCallback(
    (next: Row[]) => {
      const folders = next.filter((r): r is Extract<Row, { kind: 'folder' }> => r.kind === 'folder').map((r) => r.folder.id);
      const bookmarks = next.filter((r): r is Extract<Row, { kind: 'bookmark' }> => r.kind === 'bookmark').map((r) => r.bookmark.id);
      setRows(next);
      void change(async () => {
        await bookmarkOrganizerRepository.setOrder(folderId, 'folders', folders);
        await bookmarkOrganizerRepository.setOrder(folderId, 'bookmarks', bookmarks);
      });
    },
    [folderId],
  );

  const moveTo = useCallback(
    (id: string, toIndex: number) => {
      const from = rows.findIndex((r) => r.id === id);
      if (from < 0 || from === toIndex || toIndex >= rows.length) return;
      const next = [...rows];
      const [item] = next.splice(from, 1);
      next.splice(toIndex, 0, item);
      saveOrder(next);
    },
    [rows, saveOrder],
  );

  const moveBy = useCallback(
    (row: Row, delta: -1 | 1) => {
      const index = rows.findIndex((r) => r.id === row.id);
      const target = index + delta;
      const [min, max] = row.kind === 'folder' ? [0, folderCount - 1] : [folderCount, rows.length - 1];
      if (index < 0 || target < min || target > max) return;
      moveTo(row.id, target);
    },
    [folderCount, moveTo, rows],
  );

  const goToFolder = useCallback((id: string | null) => {
    setFolderId(id);
    setQuery('');
    setTag(null);
    setTagsMode(false);
    setSearchOpen(false);
  }, []);

  const openRow = useCallback(
    (row: Row) => {
      if (row.kind === 'folder') goToFolder(row.folder.id);
      // "Edit Bookmark" / "Bookmark Notes" is waiting for the bookmark to change.
      else if (picking) {
        setPicking(null);
        bookmarkEditRequests.open(row.bookmark.id);
      } else openInBrowser(row.bookmark.url);
    },
    [goToFolder, picking],
  );

  const requestDeleteFolder = useCallback(async (folder: BookmarkFolder) => {
    const counted = await bookmarkOrganizerRepository.countInFolder(folder.id);
    setDeletingFolder({ folder, ...counted });
  }, []);

  const openSearch = useCallback(() => {
    if (tab !== 'bookmarks') setTab('bookmarks');
    setSearchOpen(true);
    // Already open: the button puts the cursor back in the field.
    searchRef.current?.focus();
  }, [tab]);

  const closeSearch = useCallback(() => {
    setQuery('');
    setTag(null);
    setSearchOpen(false);
    setTagsMode(false);
  }, []);

  const enterTagsMode = useCallback(() => {
    setTagsMode(true);
    setQuery('');
    setTag(null);
  }, []);

  const addCurrentPageToHome = useCallback(() => {
    const state = useBrowserStore.getState();
    const active = state.tabs.find((candidate) => candidate.id === state.activeTabId);
    if (!active || !isValidBrowserPageUrl(active.url)) {
      notify(t('lightBookmarks.noCurrentPage'));
      return;
    }
    void addToHomeScreen(active.url, active.title || active.url);
  }, [t]);

  const optionActions = useMemo((): ActionSheetItem[] => {
    if (!options) return [];
    const index = rows.findIndex((r) => r.id === options.id);
    const [min, max] = options.kind === 'folder' ? [0, folderCount - 1] : [folderCount, rows.length - 1];
    const list: ActionSheetItem[] = [];
    if (options.kind === 'bookmark') {
      const b = options.bookmark;
      list.push(
        { id: 'open', label: t('browserBookmarks.open'), icon: 'open-in-app', onPress: () => openInBrowser(b.url) },
        { id: 'open_tab', label: t('browserBookmarks.openNewTab'), icon: 'tab-plus', onPress: () => openInNewTab(b.url) },
        { id: 'edit', label: t('browserBookmarks.edit'), icon: 'pencil-outline', onPress: () => bookmarkEditRequests.open(b.id) },
        { id: 'move', label: t('browserBookmarks.moveTo'), icon: 'folder-move-outline', onPress: () => setMoving(options) },
      );
    } else {
      const f = options.folder;
      list.push(
        { id: 'open', label: t('browserBookmarks.open'), icon: 'folder-open-outline', onPress: () => openRow(options) },
        { id: 'rename', label: t('browserBookmarks.rename'), icon: 'pencil-outline', onPress: () => setNameSheet({ mode: 'rename', folder: f }) },
        { id: 'move', label: t('browserBookmarks.moveTo'), icon: 'folder-move-outline', onPress: () => setMoving(options) },
      );
    }
    if (!searching && index > min) list.push({ id: 'up', label: t('browserBookmarks.moveUp'), icon: 'arrow-up', onPress: () => moveBy(options, -1) });
    if (!searching && index >= 0 && index < max) {
      list.push({ id: 'down', label: t('browserBookmarks.moveDown'), icon: 'arrow-down', onPress: () => moveBy(options, 1) });
    }
    if (options.kind === 'bookmark') {
      const b = options.bookmark;
      list.push(
        { id: 'home', label: t('browserBookmarks.addToHome'), icon: 'cellphone-arrow-down', onPress: () => void addToHomeScreen(b.url, b.title) },
        { id: 'delete', label: t('browserBookmarks.delete'), icon: 'delete-outline', destructive: true, onPress: () => setConfirmDelete(b) },
      );
    } else {
      const f = options.folder;
      list.push({ id: 'delete', label: t('browserBookmarks.delete'), icon: 'delete-outline', destructive: true, onPress: () => void requestDeleteFolder(f) });
    }
    return list;
  }, [folderCount, moveBy, openRow, options, requestDeleteFolder, rows, searching, t]);

  const deleteFolderActions = useMemo((): ActionSheetItem[] => {
    if (!deletingFolder) return [];
    const id = deletingFolder.folder.id;
    const after = () => {
      if (path.some((f) => f.id === id)) setFolderId(deletingFolder.folder.parentId);
    };
    return [
      {
        id: 'move_up',
        label: t('browserBookmarks.deleteFolderMoveUp'),
        icon: 'folder-move-outline',
        onPress: () => void change(() => bookmarkOrganizerRepository.deleteFolder(id, 'moveUp'), t('browserBookmarks.deleted')).then(after),
      },
      {
        id: 'delete_all',
        label: t('browserBookmarks.deleteFolderAll'),
        icon: 'delete-outline',
        destructive: true,
        onPress: () => void change(() => bookmarkOrganizerRepository.deleteFolder(id, 'deleteAll'), t('browserBookmarks.deleted')).then(after),
      },
    ];
  }, [deletingFolder, path, t]);

  const renderRow = useCallback(
    (item: Row, index: number) => {
      const divided = index > 0;
      if (item.kind === 'folder') {
        return (
          <FolderRow
            folder={item.folder}
            itemCount={counts[item.folder.id] ?? null}
            height={rowHeight}
            divided={divided}
            onOpen={() => openRow(item)}
            onOptions={() => setOptions(item)}
          />
        );
      }
      return <BookmarkRow bookmark={item.bookmark} height={rowHeight} divided={divided} onOpen={() => openRow(item)} onOptions={() => setOptions(item)} />;
    },
    [counts, openRow, rowHeight],
  );

  const range = useCallback(
    (item: Row): [number, number] =>
      item.kind === 'folder' ? [0, Math.max(0, folderCount - 1)] : [folderCount, Math.max(folderCount, rows.length - 1)],
    [folderCount, rows.length],
  );

  const crumbs: { id: string | null; name: string; tags?: boolean }[] = tagsMode
    ? [
        { id: null, name: t('browserBookmarks.allTags') },
        { id: null, name: t('lightBookmarks.tagsNotes'), tags: true },
      ]
    : [{ id: null, name: t('browserBookmarks.allTags') }, ...path.map((f) => ({ id: f.id, name: f.name }))];
  const showCrumbs = tab === 'bookmarks' && (tagsMode || (path.length > 0 && !searching));

  // SortableRows' own header pads the gutters.
  // With nothing in it, the header is only the space above the list.
  const headerHasContent =
    (fieldVisible && tab === 'bookmarks') || Boolean(picking) || (tagsMode && tags.length > 0) || showCrumbs || Boolean(importProgress) || (tab === 'bookmarks' && items.length === 0);
  const header = (
    <View style={{ paddingHorizontal: ds.space.screenX, gap: ds.space.stack, paddingBottom: headerHasContent ? ds.space.stack : 0 }}>
      {fieldVisible && tab === 'bookmarks' ? (
        <DsSearchField
          ref={searchRef}
          value={query}
          onChangeText={setQuery}
          placeholder={t('browserBookmarks.searchPlaceholder')}
          autoFocus={!tagsMode}
          returnKeyType="search"
          actions={[{ icon: 'x', accessibilityLabel: t('lightBookmarks.searchCloseA11y'), onPress: closeSearch, testID: 'bookmark-manager-search-close' }]}
          testID="bookmark-manager-search"
        />
      ) : null}
      {picking ? (
        <DsCard testID="bookmark-manager-picking">
          <DsText variant="body" accessibilityLiveRegion="polite">
            {t(picking === 'edit' ? 'guideNotes.pickToEdit' : 'guideNotes.pickForNote')}
          </DsText>
          <DsButton variant="secondary" label={t('common.cancel')} onPress={() => setPicking(null)} style={{ marginTop: 10 }} testID="bookmark-manager-picking-cancel" />
        </DsCard>
      ) : null}
      {tagsMode && tags.length > 0 ? (
        <DsChipRow testID="bookmark-manager-tag-chips">
          {[{ tag: null as string | null, count: 0 }, ...tags].map((chip) => (
            <DsChip
              key={chip.tag ?? '__all'}
              label={chip.tag ? `#${chip.tag}` : t('browserBookmarks.allTags')}
              selected={chip.tag === tag}
              accessibilityLabel={chip.tag ? t('browserBookmarks.tagA11y', { tag: chip.tag }) : t('browserBookmarks.allTags')}
              onPress={() => setTag(chip.tag)}
              testID={`bookmark-tag-${chip.tag ?? 'all'}`}
            />
          ))}
        </DsChipRow>
      ) : null}
      {showCrumbs ? (
        <DsRowScroll contentContainerStyle={{ alignItems: 'center' }}>
          {crumbs.map((crumb, index) => {
            const last = index === crumbs.length - 1;
            return (
              <View key={crumb.tags ? 'tags' : (crumb.id ?? 'root')} style={{ flexDirection: rtl.rowDirection, alignItems: 'center' }}>
                {index > 0 ? <DsText variant="rowSub">{rtl.isRtl ? ' ‹ ' : ' › '}</DsText> : null}
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel={t('browserBookmarks.breadcrumbA11y', { name: crumb.name })}
                  accessibilityState={{ selected: last }}
                  disabled={last}
                  onPress={() => goToFolder(crumb.id)}
                  testID={`bookmark-crumb-${crumb.tags ? 'tags' : (crumb.id ?? 'root')}`}
                  style={{ minHeight: 32, justifyContent: 'center', paddingHorizontal: 2 }}>
                  <DsText variant={last ? 'tile' : 'rowSub'} color={last ? 'textPrimary' : 'primary'}>
                    {crumb.name}
                  </DsText>
                </Pressable>
              </View>
            );
          })}
        </DsRowScroll>
      ) : null}
      {importProgress ? (
        <DsText variant="body" accessibilityLiveRegion="polite">
          {t('browserBookmarks.importing', importProgress)}
        </DsText>
      ) : null}
      {tab === 'bookmarks' && items.length === 0 ? (
        <DsText variant="body" align="center" style={{ paddingVertical: 24 }}>
          {searching ? t('browserBookmarks.emptySearch') : t('browserBookmarks.empty')}
        </DsText>
      ) : null}
    </View>
  );

  const pick = (what: 'edit' | 'notes') => {
    if (rows.every((row) => row.kind === 'folder') && total === 0) return notify(t('browserBookmarks.empty'));
    goToFolder(null);
    setShowAll(true);
    setPicking(what);
  };
  const bindings: GuideBindings<4> = {
    f77: { onPress: () => setNameSheet({ mode: 'new' }), hint: t('browserBookmarks.newFolder'), testID: 'bookmark-manager-folders' },
    f84: {
      onPress: () => void importBookmarks((done, all) => setImportProgress({ done, total: all })).finally(() => setImportProgress(null)),
      testID: 'bookmark-manager-import',
    },
    f85: { onPress: () => void exportBookmarks(), testID: 'bookmark-manager-export' },
    f78: { onPress: () => pick('edit'), testID: 'bookmark-manager-edit' },
    f80: { onPress: info('f80', 'guideInfo.reorderBookmarks'), testID: 'bookmark-manager-reorder' },
    f81: { ...switches.row('f81'), testID: 'bookmark-manager-bar' },
    f92: { onPress: enterTagsMode, value: tags.length ? String(tags.length) : undefined, testID: 'bookmark-manager-tags' },
    f93: { onPress: () => pick('notes'), testID: 'bookmark-manager-notes' },
    f89: { onPress: () => setTab('reading'), testID: 'bookmark-manager-reading' },
    f91: { onPress: () => setChecking(true), testID: 'bookmark-manager-links' },
    f83: { onPress: () => void bookmarkAllTabs(), testID: 'bookmark-manager-bookmark-all' },
    f87: { onPress: addCurrentPageToHome, hint: t('guideNotes.addPageToHome'), testID: 'bookmark-manager-add-home' },
  };

  const footer =
    searching || picking || !atRoot ? null : (
      <View style={{ paddingHorizontal: ds.space.screenX, paddingTop: ds.space.stack, gap: 18 }}>
        {!showAll && rows.length > SHOWN_FIRST ? (
          <DsButton variant="secondary" fullWidth label={t('guideUi.showAll', { count: rows.length })} onPress={() => setShowAll(true)} testID="bookmark-manager-show-all" />
        ) : null}
        {showAll && rows.length > SHOWN_FIRST ? (
          <DsButton variant="secondary" fullWidth label={t('guideUi.showLess')} onPress={() => setShowAll(false)} testID="bookmark-manager-show-less" />
        ) : null}
        <GuideGroups screen={4} bindings={bindings} />
        <GuideOther
          items={[
            { id: 'bookmark-manager-search-button', label: t('browserBookmarks.searchPlaceholder'), onPress: openSearch },
            { id: 'bookmark-manager-clear', label: t('bookmarks.clearAllA11y'), control: 'button', disabled: total === 0, onPress: () => setConfirmClear(true) },
          ]}
        />
      </View>
    );

  const listCard = {
    height: items.length * rowHeight + 2,
    marginHorizontal: ds.space.screenX,
    backgroundColor: theme.colors.card,
    borderRadius: ds.radius.card,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    overflow: 'hidden' as const,
  };

  return (
    <DsScreen
      testID="bookmark-manager"
      scroll={tab === 'reading'}
      contentContainerStyle={{ paddingTop: 14 }}
      fixedHeader={<GuideTopBar screen={4} bindings={bindings} subtitle={tp('plurals.itemsOther', total, { count: total })} />}>
      {tab === 'reading' ? (
        <>
          <DsButton variant="secondary" fullWidth label={t('guideNotes.backToBookmarks')} onPress={() => setTab('bookmarks')} testID="bookmark-manager-back" />
          <ReadingListView onOpen={(uri) => void openReadingListUri(uri, openInBrowser)} />
        </>
      ) : (
        <SortableRows
          items={items}
          rowHeight={rowHeight}
          dragEnabled={!searching && !picking && (!atRoot || showAll || rows.length <= SHOWN_FIRST)}
          range={range}
          renderRow={renderRow}
          onMove={moveTo}
          onHold={(id) => setOptions(rows.find((r) => r.id === id) ?? null)}
          header={header}
          footer={footer}
          listStyle={items.length === 0 ? { height: 0 } : listCard}
          testID="bookmark-manager-list"
        />
      )}

      <ActionSheetModal
        visible={options != null}
        actions={optionActions}
        title={options ? (options.kind === 'folder' ? options.folder.name : options.bookmark.title) : undefined}
        onClose={() => setOptions(null)}
      />
      <ActionSheetModal
        visible={deletingFolder != null}
        actions={deleteFolderActions}
        title={deletingFolder ? t('browserBookmarks.deleteFolderTitle', { name: deletingFolder.folder.name }) : undefined}
        subtitle={
          deletingFolder
            ? t('browserBookmarks.deleteFolderMessage', { bookmarks: deletingFolder.bookmarks, folders: deletingFolder.folders })
            : undefined
        }
        onClose={() => setDeletingFolder(null)}
      />
      <FolderNameSheet
        visible={nameSheet != null}
        title={nameSheet?.mode === 'rename' ? t('browserBookmarks.rename') : t('browserBookmarks.newFolder')}
        initial={nameSheet?.folder?.name ?? ''}
        onSave={(name) => {
          if (nameSheet?.mode === 'rename' && nameSheet.folder) {
            const id = nameSheet.folder.id;
            void change(() => bookmarkOrganizerRepository.renameFolder(id, name));
          } else {
            void change(() => bookmarkOrganizerRepository.createFolder(folderId, name));
          }
        }}
        onClose={() => setNameSheet(null)}
      />
      <FolderPickerSheet
        visible={moving != null}
        selected={moving ? (moving.kind === 'folder' ? moving.folder.parentId : moving.bookmark.folderId) : null}
        exclude={moving?.kind === 'folder' ? moving.folder.id : null}
        onPick={(target) => {
          if (!moving) return;
          if (moving.kind === 'folder') void change(() => bookmarkOrganizerRepository.moveFolder(moving.folder.id, target));
          else void change(() => bookmarkOrganizerRepository.moveBookmark(moving.bookmark.id, target));
        }}
        onClose={() => setMoving(null)}
      />
      <LinkCheckSheet visible={checking} onClose={() => setChecking(false)} />
      <BookmarkDeleteDialog
        mode="delete"
        visible={confirmDelete != null}
        onConfirm={() => {
          const target = confirmDelete;
          setConfirmDelete(null);
          if (target) void change(() => useBookmarksStore.getState().remove(target.id), t('browserBookmarks.deleted'));
        }}
        onCancel={() => setConfirmDelete(null)}
      />
      <BookmarkDeleteDialog
        mode="clear"
        visible={confirmClear}
        onConfirm={() => {
          setConfirmClear(false);
          void change(() => useBookmarksStore.getState().clear(), t('browserBookmarks.deleted'));
        }}
        onCancel={() => setConfirmClear(false)}
      />
      <BookmarkEditHost />
      {switches.sheet}
      {sheet}
    </DsScreen>
  );
});
