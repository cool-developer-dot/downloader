import { memo } from 'react';
import { ScrollView, useWindowDimensions } from 'react-native';

import { Box } from '@/components/base/Box';
import { Text } from '@/components/base/Text';
import { Button } from '@/components/buttons/Button';
import { AppModal } from '@/components/modals/AppModal';
import { translatePlural, useTranslation, type TranslationKey } from '@/localization';
import { intlLocaleForLanguage } from '@/localization/config';
import type { BackupPreview, BackupPreviewRow } from '@/backup/backup-format';
import type { RestoreMode } from '@/backup/backup-restore';

// "1 folder", "1 file", "1 video" — never "1 folders".
const VIDEOS = { one: 'privacyBackup.countVideosOne', other: 'privacyBackup.countVideos' } as const;
const FOLDERS = { one: 'filesCore.countFoldersOne', other: 'filesCore.countFolders' } as const;
const FILES = { one: 'filesCore.countFilesOne', other: 'filesCore.countFiles' } as const;

const ROW_KEYS: Record<BackupPreviewRow['section'], TranslationKey> = {
  settings: 'privacyBackup.previewSettings',
  preferences: 'privacyBackup.previewPreferences',
  loops: 'privacyBackup.previewLoops',
  hiddenFolders: 'privacyBackup.previewHiddenFolders',
  playlists: 'privacyBackup.previewPlaylists',
  videoBookmarks: 'privacyBackup.previewBookmarks',
  playStats: 'privacyBackup.previewPlayCounts',
  files: 'filesCore.previewFiles',
  browserBookmarks: 'privacyBackup.previewBrowserBookmarks',
  browserHistory: 'privacyBackup.previewBrowserHistory',
};

export type BackupPreviewModalProps = {
  preview: BackupPreview | null;
  onChoose: (mode: RestoreMode) => void;
  onCancel: () => void;
  testID?: string;
};

/**
 * P11 #700: what a backup file holds — every section with its count, when it was made — before anything is written.
 * Merge or Replace (then a confirm that says what each does), or Cancel.
 */
export const BackupPreviewModal = memo(function BackupPreviewModal({
  preview,
  onChoose,
  onCancel,
  testID = 'backup-preview',
}: BackupPreviewModalProps) {
  const { t, language } = useTranslation();
  const { height } = useWindowDimensions();
  if (!preview) {
    return null;
  }
  const made = preview.exportedAt ? new Date(preview.exportedAt).toLocaleDateString(intlLocaleForLanguage(language), { dateStyle: 'medium' }) : null;
  // What the file has nothing of is left out: a list of zeros says nothing.
  const rows = preview.rows.filter((row) => row.count > 0 || (row.section === 'files' && row.items > 0));

  return (
    <AppModal visible onClose={onCancel} showCloseButton={false} testID={testID}>
      <Box gap={14}>
        <Text variant="title">{t('privacyBackup.previewTitle')}</Text>
        <ScrollView style={{ maxHeight: height * 0.5, flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
          {made ? (
            <Text variant="bodySmall" color="textSecondary">
              {t('privacyBackup.previewMade', { date: made })}
            </Text>
          ) : null}
          {preview.settingsOnly ? (
            <Text variant="bodySmall" color="textSecondary">
              {t('privacyBackup.previewSettingsOnly')}
            </Text>
          ) : null}
          {preview.empty ? (
            <Text variant="body">{t('privacyBackup.previewEmpty')}</Text>
          ) : (
            rows.map((row) => (
              <Text key={row.section} variant="body" testID={`${testID}-${row.section}`}>
                {row.section === 'playlists'
                  ? t(ROW_KEYS[row.section], { count: row.count, videos: translatePlural(row.videos, VIDEOS) })
                  : row.section === 'files'
                    ? t(ROW_KEYS[row.section], { folders: translatePlural(row.count, FOLDERS), files: translatePlural(row.items, FILES) })
                    : row.section === 'playStats'
                      ? t(ROW_KEYS[row.section], { videos: translatePlural(row.count, VIDEOS) })
                      : t(ROW_KEYS[row.section], { count: row.count })}
              </Text>
            ))
          )}
          <Text variant="caption" color="textSecondary">
            {t('privacyBackup.previewNever')}
          </Text>
        </ScrollView>
        <Box gap={10}>
          <Button
            title={t('privacyBackup.merge')}
            onPress={() => onChoose('merge')}
            disabled={preview.empty}
            fullWidth
            testID={`${testID}-merge`}
          />
          <Button
            title={t('privacyBackup.replace')}
            variant="outline"
            onPress={() => onChoose('replace')}
            disabled={preview.empty}
            fullWidth
            testID={`${testID}-replace`}
          />
          <Button title={t('common.cancel')} variant="ghost" onPress={onCancel} fullWidth testID={`${testID}-cancel`} />
        </Box>
      </Box>
    </AppModal>
  );
});
