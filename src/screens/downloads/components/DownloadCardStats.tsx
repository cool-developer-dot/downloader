import { memo } from 'react';
import { View } from 'react-native';

import { DsText } from '@/design';
import { useTranslation } from '@/localization';
import { selectDownloadRow, useDownloadsStore } from '@/store/downloads';
import { useSettingsStore } from '@/store/settings';

import { useDownloadProgressDetails } from '../hooks/useDownloadProgressDetails';
import { formatTransferSpeed } from '../utils/download-format';
import { DownloadSpeedGraph } from './DownloadSpeedGraph';

/**
 * "Each download shows" (guide screen 10): the current speed (#311), average speed (#312), remaining size (#308),
 * elapsed time (#314) and speed graph (#316) of an unfinished download, each only while its pill is on and its value
 * is known.
 */
export const DownloadCardStats = memo(function DownloadCardStats({ id, testID }: { id: string; testID?: string }) {
  const { t } = useTranslation();
  const speedOn = useSettingsStore((state) => state.cardSpeed);
  const averageOn = useSettingsStore((state) => state.cardAverageSpeed);
  const remainingOn = useSettingsStore((state) => state.cardRemaining);
  const elapsedOn = useSettingsStore((state) => state.cardElapsed);
  const graphOn = useSettingsStore((state) => state.cardGraph);
  const running = useDownloadsStore((state) => selectDownloadRow(state, id)?.status === 'DOWNLOADING');
  const speed = useDownloadsStore((state) => formatTransferSpeed(state.transferById[id]?.bytesPerSecond ?? null));
  const details = useDownloadProgressDetails(id);

  const line = [
    speedOn && running ? speed : null,
    averageOn && details.averageSpeed ? t('guideNotes.cardAverage', { speed: details.averageSpeed }) : null,
    remainingOn && details.remaining ? t('guideNotes.cardRemaining', { size: details.remaining }) : null,
    elapsedOn && details.elapsed ? t('guideNotes.cardElapsed', { time: details.elapsed }) : null,
  ]
    .flatMap((part) => (part ? [part.replaceAll(' ', '\u00a0')] : [])) // one that doesn't fit moves down whole
    .join(' · ');
  const graph = graphOn ? details.graph : null;
  if (!line && !graph) return null;
  return (
    <View style={{ marginTop: 4, gap: 6 }} testID={testID}>
      {line ? <DsText variant="rowSub">{line}</DsText> : null}
      {graph ? (
        <DownloadSpeedGraph
          points={graph.points}
          maxBps={graph.maxBps}
          height={24}
          accessibilityLabel={t('lightDownloads.speedGraphA11y', { seconds: graph.points.length, max: formatTransferSpeed(graph.maxBps) ?? '—' })}
        />
      ) : null}
    </View>
  );
});
