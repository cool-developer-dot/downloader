import { memo, useMemo } from 'react';
import { FlatList, View } from 'react-native';

import { ds, DsButton, DsCard, DsHeader, DsRow, DsScreen, DsText, type DsIconName } from '@/design';
import { clearLog, useFilesHistory, type LogKind } from '@/files/ops/history';
import { intlLocaleForLanguage, useTranslation, type TranslationKey } from '@/localization';
import { navigation } from '@/navigation';

import { ListCardCell } from '../components/ListCardCell';

export const LOG_LABELS: Record<LogKind, TranslationKey> = {
  copy: 'filesGuide.logCopy',
  move: 'filesGuide.logMove',
  delete: 'filesGuide.logDelete',
  restore: 'filesGuide.logRestore',
  rename: 'filesGuide.logRename',
  create: 'filesGuide.logCreate',
  compress: 'filesGuide.logCompress',
  extract: 'filesGuide.logExtract',
  split: 'filesGuide.logSplit',
  join: 'filesGuide.logJoin',
  edit: 'filesGuide.logEdit',
  save: 'filesGuide.logSave',
  send: 'settingsGuide.logSend',
};
const ICONS: Record<LogKind, DsIconName> = {
  copy: 'copy', move: 'folder-open', delete: 'trash-2', restore: 'undo-2', rename: 'pencil', create: 'file', compress: 'file-archive', extract: 'package', split: 'scissors', join: 'link', edit: 'square-pen', save: 'save', send: 'share-2',
};

/** #957 Operation log (`/files/log`): what was done with files, newest first. Kept on this phone only. */
export const FilesLogScreen = memo(function FilesLogScreen() {
  const { t, language } = useTranslation();
  const log = useFilesHistory((state) => state.log);
  const when = useMemo(() => new Intl.DateTimeFormat(intlLocaleForLanguage(language), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }), [language]);
  return (
    <DsScreen scroll={false} edges={['top', 'bottom']} testID="files-log-screen">
      <FlatList
        data={log}
        keyExtractor={(entry, index) => `${entry.at}-${index}`}
        renderItem={({ item, index }) => (
          <ListCardCell first={index === 0} last={index === log.length - 1}>
            <DsRow icon={ICONS[item.kind]} title={item.count > 1 ? t('filesGuide.logMore', { name: item.name, count: item.count - 1 }) : item.name} subtitle={`${t(LOG_LABELS[item.kind])} · ${when.format(item.at)}`} trailing="none" />
          </ListCardCell>
        )}
        ListHeaderComponent={
          <View style={{ paddingBottom: ds.space.stack }}>
            <DsHeader title={t('guide.f957')} subtitle={t('filesGuide.logSub')} onBack={() => navigation.back()} />
          </View>
        }
        ListEmptyComponent={
          <DsCard>
            <DsText variant="body" align="center">
              {t('filesGuide.logNone')}
            </DsText>
          </DsCard>
        }
        ListFooterComponent={log.length > 0 ? <DsButton label={t('filesGuide.logClear')} variant="secondary" fullWidth onPress={clearLog} style={{ marginTop: ds.space.stack }} testID="files-log-clear" /> : null}
        contentContainerStyle={{ paddingHorizontal: ds.space.screenX, paddingBottom: 24 }}
        testID="files-log-list"
      />
    </DsScreen>
  );
});
