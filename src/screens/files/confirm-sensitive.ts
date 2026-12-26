import { showAppDialog } from '@/components/modals/app-dialog';
import { filesExtras } from '@/files/ui/files-extras';
import { translate } from '@/localization';
import { navigation, routePaths } from '@/navigation';

import { announce } from './announce';

/** #915 Permission prompt: while it is on, a sensitive place (Private, a folder outside VidoraX) asks before it opens. */
export async function sensitiveAllowed(name: string): Promise<boolean> {
  if (filesExtras().guest) {
    announce(translate('settingsGuide.guestClosed'));
    return false;
  }
  if (!filesExtras().askSensitive) return true;
  return showAppDialog({
    title: translate('filesGuide.sensitiveTitle', { name }),
    message: translate('filesGuide.sensitiveText'),
    confirmLabel: translate('common.open'),
    cancelLabel: translate('common.cancel'),
    variant: 'warning',
  });
}

export async function openPrivateFolder(): Promise<void> {
  if (await sensitiveAllowed(translate('filesTab.privateFolder'))) navigation.push(routePaths.private);
}
