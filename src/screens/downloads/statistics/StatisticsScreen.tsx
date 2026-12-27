import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';

import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import type { ActionSheetItem } from '@/components/bottom-sheets/ActionSheet';
import { ConfirmModal } from '@/components/modals/ConfirmModal';
import { DsCard, DsStatCard, DsText, ds } from '@/design';
import { refreshDataUsageSummary, useDataUsageStore } from '@/downloads/v2/data-usage-store';
import { GuideScreen, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { downloadDetailsPath, navigation, routePaths } from '@/navigation';
import { useDownloadHistoryScreen } from '@/screens/download-history/useDownloadHistoryScreen';
import { useQueueBackup } from '@/screens/download-history/useQueueBackup';
import { formatDownloadFileSize } from '@/screens/downloads/utils/download-format';
import { useDownloadsStore } from '@/store/downloads';
import { selectDataLimitDailyMb, useSettingsStore } from '@/store/settings';

const MIB = 1024 * 1024;

function bytesLabel(bytes: number): string {
  return formatDownloadFileSize(String(Math.max(0, Math.round(bytes)))) ?? '0 B';
}

/**
 * Guide screen 15 "Statistics": today / this month / all downloads / the largest one (data-usage counters H6 and the
 * downloads store), then the data limit alert (#422), the error log, and the list's history: clear it or export it.
 */
export const StatisticsScreen = memo(function StatisticsScreen() {
  const { t, rtl } = useTranslation();
  const history = useDownloadHistoryScreen();
  const summary = useDataUsageStore((state) => state.summary);
  const dailyMb = useSettingsStore(selectDataLimitDailyMb);
  const engineRowsById = useDownloadsStore((state) => state.engineRowsById);
  const itemsById = useDownloadsStore((state) => state.itemsById);
  const backup = useQueueBackup();
  const [queueSheet, setQueueSheet] = useState(false);

  useEffect(() => {
    refreshDataUsageSummary();
  }, []);

  const { totalCount, largest } = useMemo(() => {
    const rows = new Map<string, { id: string; title: string; size: number }>();
    for (const [id, item] of [...Object.entries(itemsById), ...Object.entries(engineRowsById)]) {
      const size = Number(item.fileSize);
      // A cancelled or failed download was never on the phone: it can't be the largest.
      const kept = item.status === 'COMPLETED' && Number.isFinite(size);
      rows.set(id, { id, title: item.title?.trim() || item.fileName?.trim() || t('downloads.untitled'), size: kept ? size : 0 });
    }
    let best: { id: string; title: string; size: number } | null = null;
    for (const row of rows.values()) {
      if (row.size > 0 && (!best || row.size > best.size)) {
        best = row;
      }
    }
    return { totalCount: rows.size, largest: best };
  }, [engineRowsById, itemsById, t]);

  const openDataUsage = useCallback(() => navigation.push(routePaths.dataUsage), []);
  const openHistory = useCallback(() => navigation.push(routePaths.downloadHistory), []);
  const [exportSheet, setExportSheet] = useState(false);
  const none = t('lightStatistics.none');

  const bindings: GuideBindings<15> = {
    f416: { onPress: openDataUsage, value: bytesLabel(summary.todayBytes), testID: 'downloads-statistics-daily' },
    f417: { onPress: openDataUsage, value: bytesLabel(summary.monthBytes), testID: 'downloads-statistics-monthly' },
    f418: { onPress: () => navigation.navigate(routePaths.downloads), value: String(totalCount), testID: 'downloads-statistics-count' },
    f419: {
      onPress: () => (largest ? navigation.push(downloadDetailsPath(largest.id)) : undefined),
      value: largest ? largest.title : none,
      disabled: !largest,
      testID: 'downloads-statistics-largest',
    },
    f422: {
      onPress: openDataUsage,
      value: dailyMb > 0 ? t('lightStatistics.perDay', { limit: bytesLabel(dailyMb * MIB) }) : t('common.off'),
      testID: 'downloads-statistics-data-limit',
    },
    f421: { onPress: openHistory, note: t('guideNotes.errorLog'), testID: 'downloads-statistics-errors' },
    f415: {
      onPress: history.requestClear,
      disabled: history.clearableCount === 0 || history.busy != null,
      note: history.clearableCount > 0 ? t('downloadHistory.clearHint', { count: history.clearableCount }) : t('downloadHistory.clearNothing'),
      testID: 'downloads-statistics-clear',
    },
    f423: {
      onPress: () => setExportSheet(true),
      disabled: history.rowCount === 0 || history.busy != null,
      testID: 'downloads-statistics-export',
    },
  };

  const exportActions = useMemo<ActionSheetItem[]>(
    () =>
      (['json', 'csv'] as const).map((kind) => ({
        id: `export-${kind}`,
        label: t(kind === 'json' ? 'downloadHistory.exportJson' : 'downloadHistory.exportCsv'),
        onPress: () => {
          setExportSheet(false);
          void history.exportHistory(kind);
        },
      })),
    [history, t],
  );

  const queueActions = useMemo<ActionSheetItem[]>(
    () => [
      {
        id: 'export',
        label: t('queueBackup.export'),
        icon: 'export-variant',
        onPress: () => {
          setQueueSheet(false);
          if (backup.exportCount > 0 && !backup.busy) backup.exportQueue();
        },
      },
      ...(backup.canSendQueue
        ? [
            {
              id: 'send',
              label: t('queueBackup.send'),
              icon: 'cellphone-arrow-down',
              onPress: () => {
                setQueueSheet(false);
                if (backup.exportCount > 0 && !backup.busy) backup.sendQueue();
              },
            },
          ]
        : []),
      {
        id: 'import',
        label: t('queueBackup.import'),
        icon: 'import',
        onPress: () => {
          setQueueSheet(false);
          if (!backup.busy) backup.importQueue();
        },
      },
    ],
    [backup, t],
  );

  const importSummary = backup.summary;

  return (
    <GuideScreen
      screen={15}
      bindings={bindings}
      testID="downloads-statistics-screen"
      before={
        <View style={{ gap: ds.space.grid }}>
          <View style={{ flexDirection: rtl.rowDirection, gap: ds.space.grid }}>
            <DsStatCard value={bytesLabel(summary.todayBytes)} label={t('lightStatistics.today')} testID="downloads-statistics-today" />
            <DsStatCard value={bytesLabel(summary.monthBytes)} label={t('lightStatistics.month')} testID="downloads-statistics-month" />
            <DsStatCard value={String(totalCount)} label={t('lightStatistics.total')} testID="downloads-statistics-total" />
          </View>
          <DsCard>
            <DsText variant="cardTitle">{t('lightStatistics.largestDownload')}</DsText>
            <DsText variant="body" color="textPrimary" numberOfLines={1} style={{ marginTop: 4 }}>
              {largest ? t('lightStatistics.largestLine', { title: largest.title, size: bytesLabel(largest.size) }) : none}
            </DsText>
          </DsCard>
        </View>
      }
      other={[{ id: 'downloads-statistics-queue-backup', label: t('lightStatistics.exportImportQueue'), onPress: () => setQueueSheet(true) }]}>
      <ActionSheetModal
        visible={queueSheet}
        onClose={() => setQueueSheet(false)}
        title={t('queueBackup.section')}
        subtitle={backup.exportCount > 0 ? t('queueBackup.exportHint', { count: backup.exportCount }) : t('queueBackup.exportNothing')}
        actions={queueActions}
        testID="downloads-statistics-queue-sheet"
      />
      <ConfirmModal
        visible={importSummary != null}
        variant={importSummary?.fileError ? 'error' : 'success'}
        title={importSummary?.fileError ? t('queueBackup.importFailedTitle') : t('queueBackup.summaryTitle')}
        message={
          importSummary?.fileError ??
          (importSummary
            ? t('queueBackup.summary', {
                added: importSummary.added.length,
                duplicates: importSummary.duplicates,
                refused: importSummary.refused,
                invalid: importSummary.invalid,
              })
            : '')
        }
        confirmLabel={t('common.ok')}
        cancelLabel={t('common.close')}
        onConfirm={backup.dismissSummary}
        onCancel={backup.dismissSummary}
        testID="downloads-statistics-queue-summary"
      />
      <ActionSheetModal visible={exportSheet} onClose={() => setExportSheet(false)} title={t('guide.f423')} actions={exportActions} testID="downloads-statistics-export-sheet" />
      <ConfirmModal
        visible={history.clearConfirmVisible}
        variant="delete"
        title={t('downloadHistory.clearConfirmTitle')}
        message={t('downloadHistory.clearConfirmMessage', { count: history.clearableCount })}
        confirmLabel={t('downloadHistory.clear')}
        cancelLabel={t('common.cancel')}
        onConfirm={history.confirmClear}
        onCancel={history.cancelClear}
        testID="downloads-statistics-clear-confirm"
      />
    </GuideScreen>
  );
});
