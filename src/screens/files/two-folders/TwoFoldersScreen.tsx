import { useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useMemo, useState } from 'react';
import { FlatList, useWindowDimensions, View, type ListRenderItem } from 'react-native';

import { showAppDialog } from '@/components/modals/app-dialog';
import { ds, DsButton, DsButtonRow, DsChip, DsChipRow, DsHeader, DsIconButton, DsRow, DsScreen, DsText } from '@/design';
import { copyFilesTo, moveFilesTo } from '@/files/ops/file-ops';
import { JobStopped } from '@/files/ops/jobs';
import { compareWith, type Compared } from '@/files/ui/compare-folders';
import { fileBytes, fileLabel } from '@/files/ui/file-fields';
import { ROOT_FOLDER } from '@/files/ui/files-extras';
import type { FileEntry, FolderEntry } from '@/files/ui/files-index';
import { useTheme } from '@/hooks/use-theme';
import { intlLocaleForLanguage, useTranslation, type TranslationKey } from '@/localization';
import { navigation } from '@/navigation';

import { metaLineOf } from '../hooks/meta-line';
import { announce, stoppedByReadOnly } from '../announce';
import { pickFolder } from '../ask';
import { ListCardCell } from '../components/ListCardCell';
import { SelectRow } from '../components/SelectRow';
import { useFolderView } from '../hooks/use-files-data';
import { fileTypeIcon, formatFileBytes } from '../utils/file-rows';

const COMPARED: Record<Compared, TranslationKey> = {
  same: 'filesGuide.sameFile',
  different: 'filesGuide.differentFile',
  'only-here': 'filesGuide.onlyHere',
};
type Entry = { key: string; folder: FolderEntry } | { key: string; file: FileEntry };
type Side = 'first' | 'second';
const NONE: ReadonlySet<string> = new Set();
const NO_FILES: readonly FileEntry[] = [];
const NO_FOLDERS: readonly FolderEntry[] = [];

/**
 * #755 Two folders (`/files/two-folders?left=`): two folders on one screen, one above the other (side by side when the
 * phone is turned). Files checked in one go to the other with Copy or Move. Compare (#955) says next to each file
 * whether the other folder has it too.
 */
export const TwoFoldersScreen = memo(function TwoFoldersScreen() {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const params = useLocalSearchParams<{ left?: string; sync?: string }>();
  const [folders, setFolders] = useState<Record<Side, string>>({ first: params.left || ROOT_FOLDER, second: ROOT_FOLDER });
  const first = useFolderView(folders.first);
  const second = useFolderView(folders.second);
  const [picked, setPicked] = useState<{ side: Side; ids: ReadonlySet<string> }>({ side: 'first', ids: new Set() });
  const [compare, setCompare] = useState(params.sync === '1');
  const views = { first, second };
  const firstFiles = first.data.listing?.files ?? NO_FILES;
  const secondFiles = second.data.listing?.files ?? NO_FILES;
  const filesOf = { first: firstFiles, second: secondFiles };

  const open = useCallback((side: Side, id: string) => {
    setFolders((current) => ({ ...current, [side]: id }));
    setPicked((current) => (current.side === side ? { side, ids: new Set() } : current));
  }, []);
  /** A tap in the other folder starts a new selection there: files go one way at a time. */
  const toggle = useCallback((side: Side, id: string) => {
    setPicked((current) => {
      const ids = new Set(current.side === side ? current.ids : []);
      if (!ids.delete(id)) ids.add(id);
      return { side, ids };
    });
  }, []);

  const names = useMemo(() => {
    const listed = (files: readonly FileEntry[]) => files.map((file) => ({ id: file.id, name: fileLabel(file), bytes: fileBytes(file) }));
    return { first: listed(firstFiles), second: listed(secondFiles) };
  }, [firstFiles, secondFiles]);
  const compared = useMemo(
    () => (compare ? { first: compareWith(names.first, names.second), second: compareWith(names.second, names.first) } : null),
    [compare, names],
  );
  const title = (side: Side) => (folders[side] === ROOT_FOLDER ? t('filesTab.title') : (views[side].data.folder?.name ?? ''));
  const other: Side = picked.side === 'first' ? 'second' : 'first';

  const send = async (mode: 'copy' | 'move') => {
    if (stoppedByReadOnly()) return;
    const files = filesOf[picked.side].filter((file) => picked.ids.has(file.id));
    const target = folders[other] === ROOT_FOLDER ? null : folders[other];
    try {
      const count = await (mode === 'copy' ? copyFilesTo : moveFilesTo)(files, target, title(other));
      announce(count > 0 ? t(mode === 'copy' ? 'filesGuide.copiedDone' : 'filesGuide.movedDone', { count }) : t('filesGuide.sentNone'));
    } catch (error) {
      if (!(error instanceof JobStopped)) announce(t('filesGuide.splitFailed'));
    }
    setPicked({ side: picked.side, ids: new Set() });
    first.reload();
    second.reload();
  };

  /** #956 Folder Sync: each folder gets the files only the other one has. Files that differ stay as they are. */
  const sync = async () => {
    if (stoppedByReadOnly()) return;
    const missing = (side: Side) => {
      const found = compareWith(names[side], names[side === 'first' ? 'second' : 'first']);
      return filesOf[side].filter((file) => found.get(file.id) === 'only-here');
    };
    const idOf = (side: Side) => (folders[side] === ROOT_FOLDER ? null : folders[side]);
    const [fromFirst, fromSecond] = [missing('first'), missing('second')];
    const wanted = [...fromFirst, ...fromSecond];
    if (wanted.length === 0) {
      announce(t('settingsGuide.syncNothing'));
      return;
    }
    const bytes = formatFileBytes(wanted.reduce((sum, file) => sum + fileBytes(file), 0)) ?? '0 B';
    const sure = await showAppDialog({
      title: t('guide.f956'),
      message: t('filesGuide.syncAsk', { count: wanted.length, size: bytes }),
      confirmLabel: t('fileManager.copy'),
      cancelLabel: t('common.cancel'),
    });
    if (!sure) return;
    try {
      const count = (await copyFilesTo(fromFirst, idOf('second'), title('second'))) + (await copyFilesTo(fromSecond, idOf('first'), title('first')));
      announce(t('filesGuide.copiedDone', { count }));
    } catch (error) {
      if (!(error instanceof JobStopped)) announce(t('filesGuide.splitFailed'));
    }
    first.reload();
    second.reload();
  };

  const pane = (side: Side) => (
    <Pane
      side={side}
      title={title(side)}
      folderId={folders[side]}
      parentId={views[side].data.folder?.parentId ?? null}
      subfolders={views[side].data.listing?.folders ?? NO_FOLDERS}
      files={filesOf[side]}
      picked={picked.side === side ? picked.ids : NONE}
      compared={compared?.[side] ?? null}
      onOpen={open}
      onToggle={toggle}
    />
  );

  return (
    <DsScreen scroll={false} edges={['top', 'bottom']} testID="files-two-folders-screen">
      <View style={{ flex: 1, paddingHorizontal: ds.space.screenX, gap: 10 }}>
        <DsHeader title={t('guide.f755')} onBack={() => navigation.back()} />
        <DsChipRow>
          <DsChip label={t('guide.f955')} selected={compare} onPress={() => setCompare((on) => !on)} testID="files-two-compare" />
          <DsChip label={t('guide.f956')} onPress={() => void sync()} disabled={folders.first === folders.second || !first.data.listing || !second.data.listing} testID="files-two-sync" />
        </DsChipRow>
        <View style={{ flex: 1, gap: 12, flexDirection: width > height ? 'row' : 'column' }}>
          {pane('first')}
          {pane('second')}
        </View>
        {picked.ids.size > 0 ? (
          <DsButtonRow>
            <DsButton flex label={t('filesGuide.copyTo', { folder: title(other) })} onPress={() => void send('copy')} disabled={folders.first === folders.second} testID="files-two-copy" />
            <DsButton flex label={t('filesGuide.moveTo', { folder: title(other) })} variant="secondary" onPress={() => void send('move')} disabled={folders.first === folders.second} testID="files-two-move" />
          </DsButtonRow>
        ) : null}
      </View>
    </DsScreen>
  );
});


type PaneProps = {
  side: Side;
  title: string;
  folderId: string;
  parentId: string | null;
  subfolders: readonly FolderEntry[];
  files: readonly FileEntry[];
  picked: ReadonlySet<string>;
  compared: ReadonlyMap<string, Compared> | null;
  onOpen: (side: Side, folderId: string) => void;
  onToggle: (side: Side, fileId: string) => void;
};

const Pane = memo(function Pane({ side, title, folderId, parentId, subfolders, files, picked, compared, onOpen, onToggle }: PaneProps) {
  const theme = useTheme();
  const { t, rtl, language } = useTranslation();
  const locale = intlLocaleForLanguage(language);
  const entries = useMemo<Entry[]>(() => [...subfolders.map((folder) => ({ key: `folder:${folder.id}`, folder })), ...files.map((file) => ({ key: file.id, file }))], [files, subfolders]);
  const choose = async () => {
    const folder = await pickFolder(t('guide.f741'));
    if (folder) onOpen(side, folder.id ?? ROOT_FOLDER);
  };
  const render = useCallback<ListRenderItem<Entry>>(
    ({ item, index }) => {
      const edge = { first: index === 0, last: index === entries.length - 1 };
      if ('folder' in item) {
        return (
          <ListCardCell {...edge}>
            <DsRow icon="folder" title={item.folder.name} onPress={() => onOpen(side, item.folder.id)} testID={`files-two-${side}-${item.key}`} />
          </ListCardCell>
        );
      }
      const state = compared?.get(item.file.id);
      return (
        <SelectRow
          title={fileLabel(item.file)}
          meta={[state ? t(COMPARED[state]) : '', metaLineOf(item.file, locale)].filter(Boolean).join(' · ')}
          icon={fileTypeIcon(item.file.fileType)}
          selected={picked.has(item.file.id)}
          onToggle={() => onToggle(side, item.file.id)}
          {...edge}
          testID={`files-two-${side}-${item.key}`}
        />
      );
    },
    [compared, entries.length, locale, onOpen, onToggle, picked, side, t],
  );
  return (
    <View style={{ flex: 1, borderRadius: 18, borderWidth: 1, borderColor: theme.colors.border, overflow: 'hidden' }}>
      <View style={{ flexDirection: rtl.rowDirection, alignItems: 'center', gap: 6, paddingHorizontal: 10 }}>
        <DsText variant="bodyStrong" numberOfLines={1} style={{ flex: 1, textAlign: rtl.textAlign }}>
          {title}
        </DsText>
        {folderId !== ROOT_FOLDER ? <DsIconButton variant="plain" icon="corner-left-up" accessibilityLabel={t('guide.f743')} onPress={() => onOpen(side, parentId ?? ROOT_FOLDER)} testID={`files-two-${side}-up`} /> : null}
        <DsIconButton variant="plain" icon="folder-open" accessibilityLabel={t('filesGuide.chooseOther')} onPress={() => void choose()} testID={`files-two-${side}-choose`} />
      </View>
      <FlatList
        data={entries}
        keyExtractor={(entry) => entry.key}
        renderItem={render}
        extraData={picked}
        ListEmptyComponent={
          folderId === ROOT_FOLDER ? (
            <View style={{ alignItems: 'center', padding: 16 }}>
              <DsButton label={t('filesGuide.chooseFolder')} variant="secondary" onPress={() => void choose()} testID={`files-two-${side}-choose-first`} />
            </View>
          ) : (
            <DsText variant="body" align="center" style={{ padding: 16 }}>
              {t('filesGuide.folderEmpty')}
            </DsText>
          )
        }
        contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 8 }}
        testID={`files-two-${side}`}
      />
    </View>
  );
});
