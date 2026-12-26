import { memo, useCallback } from 'react';

import { DsHeader, DsScreen } from '@/design';
import { useTranslation } from '@/localization';
import { navigation } from '@/navigation';

import { BatchAddBody } from './BatchAddBody';
import { useBatchAdd } from './useBatchAdd';

/**
 * Batch Add (#292): several links (pasted, or from a .txt file, #293) — or a numbered pattern (#485) or a playlist
 * (#368) — choose which to add (#369), within the download rules (#505); each one is checked and, if possible, added.
 * Opened from Add (guide screen 11) and the Link grabber (43).
 */
export const BatchAddScreen = memo(function BatchAddScreen() {
  const { t } = useTranslation();
  const batch = useBatchAdd();
  const goBack = useCallback(() => navigation.back(), []);

  return (
    <DsScreen testID="batch-add-screen">
      <DsHeader title={t('linkIntake.batchTitle')} onBack={goBack} testID="batch-add-header" />
      <BatchAddBody batch={batch} />
    </DsScreen>
  );
});
