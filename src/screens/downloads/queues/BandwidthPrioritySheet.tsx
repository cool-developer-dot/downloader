import { memo, useMemo } from 'react';

import { DsRowGroup, DsText } from '@/design';
import { useDownloadBandwidth } from '@/downloads/v2/bandwidth';
import { GuideRow } from '@/guide';
import { useTranslation } from '@/localization';
import { LightSheet } from '@/screens/settings/download-settings/light/LightSheet';
import { useDownloadsStore } from '@/store/downloads';

const LIVE = new Set(['DOWNLOADING', 'PAUSED', 'QUEUED']);

/** The unfinished downloads' ids as one string, so progress ticks don't re-render the sheet. */
function selectLiveIds(state: ReturnType<typeof useDownloadsStore.getState>): string {
  return Object.entries(state.engineRowsById)
    .filter(([, item]) => LIVE.has(item.status))
    .map(([id]) => id)
    .join('\n');
}

const PriorityRow = memo(function PriorityRow({ id }: { id: string }) {
  const { t } = useTranslation();
  const title = useDownloadsStore((state) => {
    const item = state.engineRowsById[id] ?? state.itemsById[id];
    return item?.title?.trim() || item?.fileName?.trim() || null;
  });
  const bandwidth = useDownloadBandwidth(id);
  return (
    <DsRowGroup>
      <GuideRow
        label={title ?? t('downloads.untitled')}
        control="toggle"
        binding={{ value: bandwidth.priority, onChange: (value) => void bandwidth.setPriority(value), disabled: !bandwidth.available }}
        testID={`bandwidth-priority-${id}`}
      />
    </DsRowGroup>
  );
});

/** Bandwidth Priority (#346): which unfinished downloads get the bigger share of the speed. The same mark as in Details. */
export const BandwidthPrioritySheet = memo(function BandwidthPrioritySheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const signature = useDownloadsStore(selectLiveIds);
  const ids = useMemo(() => (signature ? signature.split('\n') : []), [signature]);
  return (
    <LightSheet visible={visible} title={t('guide.f346')} subtitle={t('settings.downloadPriorityHint')} onClose={onClose} testID="bandwidth-priority-sheet">
      {ids.length === 0 ? <DsText variant="body">{t('guideNotes.noUnfinished')}</DsText> : ids.map((id) => <PriorityRow key={id} id={id} />)}
    </LightSheet>
  );
});
