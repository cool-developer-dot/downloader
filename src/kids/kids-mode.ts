/**
 * Guide #688 Kids Mode and #690 Parental PIN. In Kids mode VidoraX shows one screen, the videos and music of the folder
 * the parent chose (or of every folder), and nothing else until the parental PIN is typed. Only the PIN's salted hash
 * is kept, like App Lock's, and never in a backup.
 */
import { derivePinVerifier, generateSaltHex, verifiersEqual } from '@/security/app-lock/app-lock.crypto';
import { mmkvKeys } from '@/storage/constants';
import { mmkvGetObject, mmkvSetObject } from '@/storage/mmkv';
import { createStore } from '@/store/shared/create-store';

import { afterWrongPin, KIDS_OFF, normalizeKids, type KidsFolder, type KidsState } from './kids-rules';

export { kidsMayOpen, type KidsFolder } from './kids-rules';

function read(): KidsState {
  try {
    return normalizeKids(mmkvGetObject(mmkvKeys.kidsMode));
  } catch {
    return KIDS_OFF;
  }
}
const useStore = createStore<KidsState>()(() => read());
function write(change: Partial<KidsState>): void {
  const next = { ...useStore.getState(), ...change };
  mmkvSetObject(mmkvKeys.kidsMode, next);
  useStore.setState(next);
}

export const useKidsMode = <T>(select: (state: KidsState) => T): T => useStore(select);
export const hasParentalPin = (): boolean => useStore.getState().pin !== null;

export async function setParentalPin(pin: string): Promise<void> {
  const salt = await generateSaltHex();
  write({ pin: { salt, hash: await derivePinVerifier(salt, pin) }, wrong: 0, waitUntil: 0 });
}
/** Without a PIN Kids mode could not be left by the parent only, so both go together. */
export const removeParentalPin = () => write({ pin: null, on: false, wrong: 0, waitUntil: 0 });

export async function checkParentalPin(pin: string, now = Date.now()): Promise<'ok' | 'wrong' | 'wait'> {
  const state = useStore.getState();
  if (!state.pin) return 'ok';
  if (now < state.waitUntil) return 'wait';
  if (verifiersEqual(await derivePinVerifier(state.pin.salt, pin), state.pin.hash)) {
    write({ wrong: 0, waitUntil: 0 });
    return 'ok';
  }
  write(afterWrongPin(state, now));
  return 'wrong';
}

export const startKidsMode = (folder: KidsFolder | null) => write({ on: true, folder });
export const stopKidsMode = () => write({ on: false });
