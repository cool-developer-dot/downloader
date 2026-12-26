/** Kids mode's rules (guide #688, #690), pure. */

export type KidsFolder = { id: string; name: string };
export type KidsState = {
  on: boolean;
  /** Null: the videos and music of every folder. */
  folder: KidsFolder | null;
  pin: { salt: string; hash: string } | null;
  wrong: number;
  /** After too many wrong PINs, no PIN is checked before this moment. */
  waitUntil: number;
};
export const KIDS_OFF: KidsState = { on: false, folder: null, pin: null, wrong: 0, waitUntil: 0 };

const TRIES = 5;
const WAIT_MS = 30_000;

const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

export function normalizeKids(value: unknown): KidsState {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<KidsState>;
  const pin = typeof raw.pin?.salt === 'string' && typeof raw.pin.hash === 'string' ? { salt: raw.pin.salt, hash: raw.pin.hash } : null;
  const folder = typeof raw.folder?.id === 'string' && typeof raw.folder.name === 'string' ? { id: raw.folder.id, name: raw.folder.name } : null;
  return { on: raw.on === true && pin !== null, folder, pin, wrong: count(raw.wrong), waitUntil: count(raw.waitUntil) };
}

/** Every fifth wrong PIN in a row makes the next try wait, twice as long each time. */
export function afterWrongPin(state: Pick<KidsState, 'wrong'>, now: number): Pick<KidsState, 'wrong' | 'waitUntil'> {
  const wrong = state.wrong + 1;
  return { wrong, waitUntil: wrong % TRIES === 0 ? now + WAIT_MS * 2 ** Math.min(6, wrong / TRIES - 1) : 0 };
}

/** The screens a child can be on: Kids mode's own and the Player. */
export const kidsMayOpen = (pathname: string): boolean => pathname === '/kids' || pathname.startsWith('/player/');
