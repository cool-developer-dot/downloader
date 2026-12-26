/**
 * #863 Scheduled cleaning: once a week, when VidoraX is opened, the one-tap clean runs by itself. It takes what that
 * button takes (cache, leftovers of downloads, what the Recycle bin was going to delete anyway), never a file.
 */
import { logOperation } from '@/files/ops/history';
import { filesExtras, setFilesExtras } from '@/files/ui/files-extras';
import { translate } from '@/localization';

import { planOneTapClean, runClean } from './cleanup-api';
import { cleanIsDue } from './find-items';

export async function runScheduledClean(now = Date.now()): Promise<void> {
  if (!cleanIsDue(filesExtras(), now)) return;
  setFilesExtras({ lastClean: now });
  const plan = await planOneTapClean();
  if (plan.total <= 0) return;
  await runClean(plan);
  logOperation('delete', translate('guide.f863'));
}
