import { memo } from 'react';

import { ConfirmModal } from '@/components/modals/ConfirmModal';
import { useTranslation } from '@/localization';

import type { useDownloadsBulkActions } from '../hooks/useDownloadsBulkActions';

export type BulkDialog = 'pause' | 'cancel' | null;

/**
 * The questions before Pause All (#327, only when some downloads would start over) and Cancel All (#329, always).
 */
export const DownloadsBulkDialogs = memo(function DownloadsBulkDialogs({
  bulk,
  open,
  onClose,
}: {
  bulk: ReturnType<typeof useDownloadsBulkActions>;
  open: BulkDialog;
  onClose: () => void;
}) {
  const { t, tp } = useTranslation();
  const { summary, pauseAll, cancelAll } = bulk;
  return (
    <>
      <ConfirmModal
        visible={open === 'pause'}
        variant="warning"
        title={t('downloadBulk.pauseAllTitle')}
        message={`${t('downloads.pauseUnsupported')}\n${t('downloadBulk.pauseRestartAffected', {
          downloads: tp('plurals.downloadsOther', summary.pauseRestartCount),
        })}`}
        confirmLabel={t('downloadBulk.pauseAll')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => {
          onClose();
          void pauseAll();
        }}
        onCancel={onClose}
        testID="downloads-pause-all-confirm"
      />
      <ConfirmModal
        visible={open === 'cancel'}
        variant="delete"
        title={t('downloadBulk.cancelAllTitle')}
        message={t('downloadBulk.cancelAllMessage', { downloads: tp('plurals.downloadsOther', summary.cancellableIds.length) })}
        confirmLabel={t('downloadBulk.cancelAll')}
        cancelLabel={t('downloadBulk.keepDownloading')}
        onConfirm={() => {
          onClose();
          void cancelAll();
        }}
        onCancel={onClose}
        testID="downloads-cancel-all-confirm"
      />
    </>
  );
});
