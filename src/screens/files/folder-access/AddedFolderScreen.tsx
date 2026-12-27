import { useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';

import { showAppDialog } from '@/components/modals/app-dialog';
import { ds, DsButton, DsHeader, DsRow, DsScreen, DsText } from '@/design';
import type { DsIconName } from '@/design/DsIcon';
import type { FileType } from '@/files/engine/file-types';
import {
  cachedPicked,
  importFolder,
  listPicked,
  openPickedWith,
  playableIdOf,
  prefetchSubfolders,
  resolveTreeParam,
  type PickedDocument,
} from '@/files/folder-access/folder-access-api';
import { translatePlural, useTranslation, type TranslationKey } from '@/localization';
import { navigation, openPlayer } from '@/navigation';
import { routePaths } from '@/navigation/constants/route-paths';
import { formatBytesLabel } from '@/storage-manager';

import { announce } from '../announce';

const ICON: Record<FileType, DsIconName> = {
  video: 'film',
  audio: 'music',
  image: 'image',
  doc: 'file-text',
  archive: 'archive',
  apk: 'package',
  other: 'file-down',
};

/** What a file is, under its name until its size is read (rows keep their height when the sizes arrive). */
const KIND: Record<FileType, TranslationKey> = {
  video: 'filesCore.kindVideo',
  audio: 'filesCore.kindAudio',
  image: 'filesCore.kindImage',
  doc: 'filesCore.kindDoc',
  archive: 'filesCore.kindArchive',
  apk: 'filesCore.kindApk',
  other: 'filesCore.kindOther',
};

/** How long the first read may take before the screen says big folders take a few seconds. */
const SLOW_HINT_MS = 2000;
/** A detailed listing this recent is not read again when the folder opens (back and forth in a big folder). */
const FRESH_MS = 30_000;

/**
 * F15: inside a folder the user picked (and its subfolders). Read-only: videos and audio play in place, other files
 * (PDF, Word, Excel…) open in another app, subfolders open, and the header's button copies the folder's videos into
 * VidoraX. Nothing here is renamed or deleted.
 *
 * Big folders (a phone's DCIM/Camera holds thousands of photos, and Android's storage provider checks every one): the
 * names are read first and drawn, then the sizes; a folder opened before in this app run shows at once and is read
 * again behind it; the subfolders' names are read ahead while this folder is on screen. A failed read says so, with
 * Try again — never an endless spinner.
 */
export const AddedFolderScreen = memo(function AddedFolderScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ tree: string; doc?: string; name?: string }>();
  const { doc, name } = params;
  // The router can hand the tree URI back decoded; use the exact one VidoraX holds the grant for.
  const tree = useMemo(() => resolveTreeParam(params.tree ?? ''), [params.tree]);
  const parentId = doc ?? null;
  const [items, setItems] = useState<PickedDocument[] | null>(() => cachedPicked(tree, parentId)?.documents ?? null);
  const [error, setError] = useState(false);
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    const cached = cachedPicked(tree, parentId);
    setItems(cached?.documents ?? null);
    setError(false);
    setSlow(false);
    const slowTimer = setTimeout(() => alive && setSlow(true), SLOW_HINT_MS);
    void (async () => {
      let shown = cached != null;
      try {
        if (!cached) {
          const names = await listPicked(tree, parentId, { details: false });
          if (!alive) return;
          setItems(names.documents);
          shown = true;
          if (names.details) return;
          void prefetchSubfolders(tree, names.documents.filter((item) => item.isDirectory), () => alive);
        }
        if (cached?.details && Date.now() - cached.at < FRESH_MS) {
          void prefetchSubfolders(tree, cached.documents.filter((item) => item.isDirectory), () => alive);
          return;
        }
        const full = await listPicked(tree, parentId, { details: true });
        if (!alive) return;
        setItems(full.documents);
        if (cached) {
          void prefetchSubfolders(tree, full.documents.filter((item) => item.isDirectory), () => alive);
        }
      } catch {
        // A failed second read keeps the names already shown; a first read that failed says so (with Try again).
        if (alive && !shown) {
          setItems([]);
          setError(true);
        }
      } finally {
        clearTimeout(slowTimer);
      }
    })();
    return () => {
      alive = false;
      clearTimeout(slowTimer);
    };
  }, [attempt, parentId, tree]);

  const openItem = useCallback(
    (item: PickedDocument) => {
      if (item.isDirectory) {
        navigation.push({ pathname: routePaths.addedFolder, params: { tree, doc: item.documentId, name: item.name } });
        return;
      }
      const mediaId = playableIdOf(item);
      if (mediaId) {
        const queue = (items ?? []).map(playableIdOf).filter((id): id is string => Boolean(id));
        openPlayer(mediaId, queue);
        return;
      }
      if (item.fileType === 'apk') {
        // VidoraX never installs apps (that needs REQUEST_INSTALL_PACKAGES), so an APK is not handed to the installer.
        announce(t('fileManager.apkNotInstalled'));
        return;
      }
      void openPickedWith(item).then((result) => {
        if (result !== 'ok') announce(t(result === 'no-app' ? 'fileManager.noApp' : 'files.openFailed'));
      });
    },
    [items, t, tree],
  );

  const runImport = useCallback(async () => {
    const result = await importFolder(tree).catch(() => null);
    void showAppDialog({
      title: t('filesCore.importTitle'),
      message: result
        ? [
            t('filesCore.importCopied', { count: result.imported }),
            result.duplicates > 0 ? translatePlural(result.duplicates, { one: 'filesCore.importAlreadyOne', other: 'filesCore.importAlready' }) : '',
          ]
            .filter(Boolean)
            .join(' ')
        : t('filesCore.importFailed'),
      confirmLabel: t('common.ok'),
      cancelLabel: null,
      variant: result ? 'success' : 'warning',
    });
  }, [t, tree]);

  const subtitleOf = (item: PickedDocument): string => {
    if (item.isDirectory) return t('filesCore.folder');
    const size = item.sizeBytes != null ? formatBytesLabel(item.sizeBytes) : null;
    return size ?? t(KIND[item.fileType ?? 'other']);
  };

  return (
    <DsScreen scroll={false} contentContainerStyle={{ paddingHorizontal: ds.space.screenX }} testID="added-folder-screen">
      <DsHeader
        title={name || t('filesCore.foldersTitle')}
        subtitle={items && !error ? (items.length === 1 ? t('filesCore.itemCountOne') : t('filesCore.itemCount', { count: items.length })) : undefined}
        onBack={() => navigation.back()}
        action={doc ? undefined : { icon: 'download', accessibilityLabel: t('filesCore.importA11y'), onPress: () => void runImport() }}
      />
      {items == null ? (
        <View style={{ alignItems: 'center', paddingTop: 32, gap: 12, paddingHorizontal: 8 }} testID="added-folder-loading">
          <ActivityIndicator />
          <DsText variant="body" align="center" accessibilityLiveRegion="polite">
            {t('filesCore.readingFolder')}
          </DsText>
          {slow ? (
            <DsText variant="rowSub" align="center" testID="added-folder-slow-hint">
              {t('filesCore.readingFolderSlow')}
            </DsText>
          ) : null}
        </View>
      ) : error ? (
        <View style={{ paddingVertical: 24, gap: 16 }} testID="added-folder-error">
          <DsText variant="rowSub">{t('filesCore.readFailed')}</DsText>
          <DsButton label={t('common.retry')} variant="secondary" icon="refresh-cw" onPress={() => setAttempt((n) => n + 1)} testID="added-folder-retry" />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.documentId}
          initialNumToRender={20}
          maxToRenderPerBatch={30}
          windowSize={11}
          renderItem={({ item }) => (
            <DsRow
              icon={item.isDirectory ? 'folder' : ICON[item.fileType ?? 'other']}
              title={item.name}
              subtitle={subtitleOf(item)}
              onPress={() => openItem(item)}
              testID={`added-folder-item-${item.name}`}
            />
          )}
          ListEmptyComponent={
            <View style={{ paddingVertical: 24 }}>
              <DsText variant="rowSub">{t('filesCore.emptyFolder')}</DsText>
            </View>
          }
        />
      )}
    </DsScreen>
  );
});
