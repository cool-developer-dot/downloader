import { Linking } from 'react-native';

/** Opens one of Android's own settings pages; when the phone doesn't have it, the next one, and at last VidoraX's page. */
export async function openPhoneSettings(...actions: string[]): Promise<void> {
  for (const action of actions) {
    try {
      await Linking.sendIntent(action);
      return;
    } catch {
      // Not on this phone.
    }
  }
  await Linking.openSettings().catch(() => undefined);
}
