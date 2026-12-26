import { router, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import type { ActionSheetItem } from '@/components/bottom-sheets/ActionSheet';
import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import { ds, DsHeader, DsScreen, DsText } from '@/design';
import { openAnyFileWith, shareAnyFile } from '@/files/ops/file-ops';
import { recordOpened } from '@/files/ops/history';
import { fileLabel } from '@/files/ui/file-fields';
import type { FileEntry } from '@/files/ui/files-index';
import { VIEWER_KINDS, viewerOf, type ViewerKind } from '@/files/ui/viewers';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation, type TranslationKey } from '@/localization';
import { fileDetailsPath, fileViewPath, navigation } from '@/navigation';

import { metaLineOf } from '../hooks/meta-line';
import { announceOpen, announceShare } from '../announce';
import { listAllFiles } from '../hooks/use-files-data';
import { BookViewer } from './BookViewer';
import { HexViewer } from './HexViewer';
import { ImageViewer } from './ImageViewer';
import { PictureEditor } from './PictureEditor';
import { TextViewer } from './TextViewer';

type Shown = ViewerKind | 'picture';
const AS: Record<ViewerKind, TranslationKey> = { image: 'guide.f864', text: 'guide.f868', code: 'guide.f869', epub: 'guide.f870', hex: 'guide.f967' };

/** `/files/view/[id]?as=`: one file in VidoraX's own viewer — picture, text, code, e-book, bytes — or the picture editor. */
export const ViewerScreen = memo(function ViewerScreen() {
  const theme = useTheme();
  const { t, language } = useTranslation();
  const { id, as, edit, slideshow } = useLocalSearchParams<{ id: string; as?: string; edit?: string; slideshow?: string }>();
  const [files, setFiles] = useState<FileEntry[] | null>(null);
  const [shownId, setShownId] = useState(id);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    let live = true;
    setShownId(id);
    recordOpened(id);
    void listAllFiles().then(
      (all) => live && setFiles(all),
      () => live && setFiles([]),
    );
    return () => {
      live = false;
    };
  }, [id]);

  const opened = files?.find((file) => file.id === id) ?? null;
  const file = files?.find((entry) => entry.id === shownId) ?? opened;
  const kind: Shown = as === 'picture' ? 'picture' : VIEWER_KINDS.includes(as as ViewerKind) ? (as as ViewerKind) : ((opened && viewerOf(opened.fileName, opened.mimeType)) ?? 'hex');
  const pictures = useMemo(
    () => (kind === 'image' && files && opened ? files.filter((entry) => entry.id === id || (entry.folderId === opened.folderId && viewerOf(entry.fileName, entry.mimeType) === 'image')) : []),
    [files, id, kind, opened],
  );
  const onShow = useCallback((next: FileEntry) => setShownId(next.id), []);

  const go = (run: () => void) => () => {
    setMenu(false);
    run();
  };
  const actions: ActionSheetItem[] = file
    ? [
        { id: 'share', label: t('common.share'), onPress: go(() => void shareAnyFile(file).then((result) => announceShare(result, t))) },
        {
          id: 'open-with',
          label: t('library.openWith'),
          onPress: go(() => void openAnyFileWith(file).then((result) => announceOpen(result, t))),
        },
        { id: 'details', label: t('fileManager.details'), onPress: go(() => navigation.push(fileDetailsPath(file.id))) },
        ...(kind === 'image' ? [{ id: 'picture', label: t('guide.f874'), onPress: go(() => router.replace(fileViewPath(file.id, 'picture'))) }] : []),
        ...(['text', 'code', 'hex'] as const)
          .filter((other) => other !== kind)
          .map((other) => ({ id: other, label: t(AS[other]), onPress: go(() => router.replace(fileViewPath(file.id, other))) })),
      ]
    : [];

  return (
    <DsScreen
      scroll={false}
      edges={['top']}
      testID="files-viewer-screen"
      fixedHeader={
        <View style={{ paddingHorizontal: ds.space.screenX }}>
          <DsHeader
            title={file ? fileLabel(file) : t('common.loading')}
            subtitle={file ? metaLineOf(file, language) : undefined}
            onBack={() => navigation.back()}
            action={file ? { icon: 'ellipsis-vertical', accessibilityLabel: t('fileManager.selectionMenu'), onPress: () => setMenu(true), testID: 'files-viewer-menu' } : undefined}
          />
        </View>
      }>
      {files === null ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={theme.colors.primary} accessibilityLabel={t('common.loading')} />
      ) : !opened ? (
        <DsText variant="body" align="center" style={{ padding: 24 }}>
          {t('fileManager.detailsMissing')}
        </DsText>
      ) : kind === 'image' ? (
        <ImageViewer files={pictures} start={id} slideshow={slideshow === '1'} onShow={onShow} />
      ) : kind === 'picture' ? (
        <PictureEditor file={opened} onSaved={(saved) => router.replace(fileViewPath(saved, 'image'))} />
      ) : kind === 'epub' ? (
        <BookViewer file={opened} />
      ) : kind === 'hex' ? (
        <HexViewer file={opened} />
      ) : (
        <TextViewer file={opened} code={kind === 'code'} startEditing={edit === '1'} />
      )}
      <ActionSheetModal visible={menu} onClose={() => setMenu(false)} title={file ? fileLabel(file) : undefined} actions={actions} testID="files-viewer-sheet" />
    </DsScreen>
  );
});
