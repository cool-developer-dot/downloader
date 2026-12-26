import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, View, type ListRenderItem } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ds, DsButton, DsCard, DsHeader, DsSearchField, DsText } from '@/design';
import { fileLabel } from '@/files/ui/file-fields';
import type { FileEntry } from '@/files/ui/files-index';
import { useTheme } from '@/hooks/use-theme';
import { intlLocaleForLanguage, useTranslation } from '@/localization';

import { metaLineOf } from '../hooks/meta-line';
import { listAllFiles } from '../hooks/use-files-data';
import {  fileTypeIcon } from '../utils/file-rows';
import { FileRow } from './FileRow';
import { SelectRow } from './SelectRow';

export type PickFilesModalProps = {
  title: string;
  filter?: (file: FileEntry) => boolean;
  /** Several files, in the order they were tapped; otherwise a tap picks one. */
  multiple?: boolean;
  /** What to say when no file fits. */
  empty?: string;
  onPick: (files: FileEntry[] | null) => void;
  testID?: string;
};

/** Picks one or several of VidoraX's files, by name. */
export const PickFilesModal = memo(function PickFilesModal({ title, filter, multiple = false, empty, onPick, testID = 'files-file-picker' }: PickFilesModalProps) {
  const theme = useTheme();
  const { t, language } = useTranslation();
  const [files, setFiles] = useState<FileEntry[] | null>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<readonly string[]>([]);
  const locale = intlLocaleForLanguage(language);

  useEffect(() => {
    let live = true;
    void listAllFiles()
      .catch(() => [] as FileEntry[])
      .then((all) => {
        if (live) setFiles((filter ? all.filter(filter) : all).sort((a, b) => fileLabel(a).localeCompare(fileLabel(b), undefined, { sensitivity: 'base', numeric: true })));
      });
    return () => {
      live = false;
    };
  }, [filter]);

  const shown = useMemo(() => {
    const wanted = query.trim().toLocaleLowerCase();
    return wanted ? (files ?? []).filter((file) => fileLabel(file).toLocaleLowerCase().includes(wanted)) : (files ?? []);
  }, [files, query]);
  const cancel = useCallback(() => onPick(null), [onPick]);

  const renderFile = useCallback<ListRenderItem<FileEntry>>(
    ({ item, index }) =>
      multiple ? (
        <SelectRow
          title={fileLabel(item)}
          meta={metaLineOf(item, locale)}
          icon={fileTypeIcon(item.fileType)}
          pictureUri={item.thumbnailUri}
          thumbnailSize={40}
          selected={picked.includes(item.id)}
          onToggle={() => setPicked((ids) => (ids.includes(item.id) ? ids.filter((id) => id !== item.id) : [...ids, item.id]))}
          first={index === 0}
          last={index === shown.length - 1}
          testID={`${testID}-${item.id}`}
        />
      ) : (
        <FileRow
          file={item}
          name={fileLabel(item)}
          meta={metaLineOf(item, locale)}
          showThumbnail
          first={index === 0}
          last={index === shown.length - 1}
          onPress={(file) => onPick([file])}
          testID={`${testID}-${item.id}`}
        />
      ),
    [locale, multiple, onPick, picked, shown.length, testID],
  );

  return (
    <Modal visible animationType="slide" onRequestClose={cancel} statusBarTranslucent>
      <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: theme.colors.background }} testID={testID}>
        <FlatList
          data={shown}
          keyExtractor={(file) => file.id}
          renderItem={renderFile}
          extraData={picked}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: ds.space.screenX, paddingBottom: 24 }}
          ListHeaderComponent={
            <View style={{ paddingBottom: ds.space.stack, gap: ds.space.stack }}>
              <DsHeader title={title} action={{ icon: 'x', accessibilityLabel: t('common.close'), onPress: cancel, testID: `${testID}-close` }} />
              {(files?.length ?? 0) > 8 ? <DsSearchField value={query} onChangeText={setQuery} placeholder={t('filesGuide.pickSearch')} testID={`${testID}-search`} /> : null}
            </View>
          }
          ListEmptyComponent={
            files === null ? (
              <ActivityIndicator color={theme.colors.primary} accessibilityLabel={t('common.loading')} />
            ) : (
              <DsCard>
                <DsText variant="body" align="center">
                  {empty ?? t('fileManager.typeEmpty')}
                </DsText>
              </DsCard>
            )
          }
        />
        {multiple ? (
          <View style={{ padding: ds.space.screenX }}>
            <DsButton
              label={t('filesGuide.pickDone', { count: picked.length })}
              disabled={picked.length === 0}
              fullWidth
              onPress={() => onPick(picked.map((id) => files!.find((file) => file.id === id)!))}
              testID={`${testID}-done`}
            />
          </View>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
});
