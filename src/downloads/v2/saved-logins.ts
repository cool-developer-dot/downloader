/**
 * #487 Saved Credentials: the user name and password of sites with password-protected downloads, saved only when the
 * user says so. They live in the phone's secure store (encrypted by Android's keystore), which backups and exports never
 * read, and are only ever used for downloads from exactly that site (scheme, host and port).
 */

import type { DownloadCredentials } from '@modules/vidorax-media/src/VidoraMedia.types';

import { createStore } from '@/store/shared/create-store';

export type SavedLogin = DownloadCredentials & { origin: string };

export const SAVED_LOGINS_KEY = 'vidorax.savedLogins.v1';
export const MAX_SAVED_LOGINS = 50;

const PORTS: Record<string, string> = { https: '443', ftp: '21', ftps: '990' };

/**
 * The site of an address or link as native code names it (`https://nas.example.com:443`); null when a password may not
 * be sent there. Without a scheme it is https. Not `URL`: React Native's knows no ftp.
 */
export function siteOfAddress(address: string): string | null {
  const text = address.trim();
  const match = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(?:[^@/?#]*@)?(\[[0-9a-f:]+\]|[^:/?#\s@[\]]+)(?::(\d{1,5}))?(?:[/?#].*)?$/i.exec(text);
  const scheme = (match?.[1] ?? 'https').toLowerCase();
  const port = match?.[3] ?? PORTS[scheme];
  if (!match || !PORTS[scheme] || !port || Number(port) < 1 || Number(port) > 65535) return null;
  const host = match[2]!.toLowerCase();
  if (!host.includes('.') && !host.startsWith('[')) return null;
  return `${scheme}://${host}:${Number(port)}`;
}

/** What a row shows: the site without the port everybody uses (`nas.example.com`, `ftp://files.example.com`). */
export function siteLabel(origin: string): string {
  const match = /^([a-z]+):\/\/(.+):(\d+)$/.exec(origin);
  if (!match) return origin;
  const host = PORTS[match[1]!] === match[3] ? match[2]! : `${match[2]}:${match[3]}`;
  return match[1] === 'https' ? host : `${match[1]}://${host}`;
}

export function normalizeSavedLogins(value: unknown): SavedLogin[] {
  if (!Array.isArray(value)) return [];
  const bySite = new Map<string, SavedLogin>();
  for (const item of value as Partial<SavedLogin>[]) {
    const origin = typeof item?.origin === 'string' ? siteOfAddress(item.origin) : null;
    if (origin && typeof item.username === 'string' && item.username && typeof item.password === 'string') {
      bySite.set(origin, { origin, username: item.username, password: item.password });
    }
  }
  return [...bySite.values()].slice(0, MAX_SAVED_LOGINS);
}

/** In memory once read; the newest first. */
export const useSavedLogins = createStore<{ logins: SavedLogin[] }>()(() => ({ logins: [] }));

export type LoginsStorage = { read: () => Promise<string | null>; write: (value: string | null) => Promise<void> };

let storage: LoginsStorage | null = null;
let reading: Promise<void> | null = null;

export function setLoginsStorageForTests(next: LoginsStorage | null): void {
  storage = next;
  reading = null;
  useSavedLogins.setState({ logins: [] });
}

async function secure(): Promise<LoginsStorage> {
  if (storage) return storage;
  const SecureStore = await import('expo-secure-store');
  return {
    read: () => SecureStore.getItemAsync(SAVED_LOGINS_KEY),
    write: (value) => (value === null ? SecureStore.deleteItemAsync(SAVED_LOGINS_KEY) : SecureStore.setItemAsync(SAVED_LOGINS_KEY, value)),
  };
}

/** Reads them once. Never rejects: an unreadable store has no logins. */
export function readSavedLogins(): Promise<void> {
  reading ??= (async () => {
    try {
      const raw = await (await secure()).read();
      if (raw) useSavedLogins.setState({ logins: normalizeSavedLogins(JSON.parse(raw)) });
    } catch {
      // Another phone's key after a restore, or damaged: the user saves them again.
    }
  })();
  return reading;
}

async function write(logins: SavedLogin[]): Promise<boolean> {
  try {
    await (await secure()).write(logins.length > 0 ? JSON.stringify(logins) : null);
    useSavedLogins.setState({ logins });
    return true;
  } catch {
    return false;
  }
}

/** Saves the login of a site, in place of the one it had. */
export async function saveLogin(address: string, { username, password }: DownloadCredentials): Promise<boolean> {
  const origin = siteOfAddress(address);
  if (!origin) return false;
  await readSavedLogins();
  const others = useSavedLogins.getState().logins.filter((login) => login.origin !== origin);
  return write([{ origin, username, password }, ...others].slice(0, MAX_SAVED_LOGINS));
}

export async function deleteLogin(origin: string): Promise<boolean> {
  await readSavedLogins();
  return write(useSavedLogins.getState().logins.filter((login) => login.origin !== origin));
}

export async function savedLoginFor(address: string): Promise<DownloadCredentials | null> {
  const origin = siteOfAddress(address);
  if (!origin) return null;
  await readSavedLogins();
  const login = useSavedLogins.getState().logins.find((entry) => entry.origin === origin);
  return login ? { username: login.username, password: login.password } : null;
}
