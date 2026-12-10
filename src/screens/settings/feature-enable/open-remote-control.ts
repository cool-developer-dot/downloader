import { navigation } from '@/navigation';
import { useRemoteStore } from '@/remote/remote-control';
import { REMOTE_CONTROL_ROUTE } from '@/screens/settings/download-settings/RemoteControlSettingsSection';

import { enableTarget } from './feature-enable';

/** A feature that works through Remote control: its screen, with "turn it on here" while the server is off. */
export function openRemoteControl(): void {
  if (useRemoteStore.getState().status.running) {
    navigation.push(REMOTE_CONTROL_ROUTE);
  } else {
    navigation.push(enableTarget('remoteControl'));
  }
}
