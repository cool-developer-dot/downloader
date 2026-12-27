/**
 * #913 Intruder Selfie: a photo with the front camera when someone types a wrong App Lock PIN (the lock screen, the
 * Private Folder, a locked folder). Off until the user turns it on; the photos stay in VidoraX's own folder on the phone.
 */

import { PermissionsAndroid } from 'react-native';
import { persist } from 'zustand/middleware';

import { getVidoraMedia, isVidoraMediaAvailable } from '@modules/vidorax-media';

import { createStore } from '@/store/shared/create-store';
import { createPersistStorage } from '@/store/shared/persist-storage';

import { onWrongPin } from './app-lock.service';
import { withExpectedSystemScreen } from './expected-system-screen';

export type WrongPinPhoto = { uri: string; takenAt: number };

export const useWrongPinPhotoPrefs = createStore<{ enabled: boolean }>()(
  persist(() => ({ enabled: false }), {
    name: 'vidorax.wrongPinPhoto.v1',
    storage: createPersistStorage<{ enabled: boolean }>(),
    merge: (persisted) => ({ enabled: (persisted as { enabled?: unknown } | null)?.enabled === true }),
  }),
);

const media = () => (isVidoraMediaAvailable() ? getVidoraMedia() : null);
const camera = () => PermissionsAndroid.PERMISSIONS.CAMERA;

export const cameraAllowed = (): Promise<boolean> => PermissionsAndroid.check(camera()).catch(() => false);

/** Turns it on once Android allows the camera; false when it was refused. */
export async function turnOnWrongPinPhotos(): Promise<boolean> {
  const answer = await withExpectedSystemScreen(() => PermissionsAndroid.request(camera())).catch(() => null);
  const enabled = answer === PermissionsAndroid.RESULTS.GRANTED;
  useWrongPinPhotoPrefs.setState({ enabled });
  return enabled;
}

export const turnOffWrongPinPhotos = () => useWrongPinPhotoPrefs.setState({ enabled: false });

export const listWrongPinPhotos = async (): Promise<WrongPinPhoto[]> => (await media()?.listWrongPinPhotos?.().catch(() => [])) ?? [];

export const deleteWrongPinPhotos = async (takenAt: number | null): Promise<void> => {
  await media()?.deleteWrongPinPhotos?.(takenAt);
};

/** Once per start of the app, before the lock screen can take a PIN. */
export function ensureWrongPinPhotos(): void {
  onWrongPin(() => {
    if (useWrongPinPhotoPrefs.getState().enabled) void media()?.takeWrongPinPhoto?.().catch(() => false);
  });
}
