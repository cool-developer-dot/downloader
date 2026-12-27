/**
 * Whether someone came to VidoraX for something certain: a shared link, a file, a widget or a shortcut. The places that
 * receive those say so here, and no ad gets in the way of it.
 */
let last = 0;

export function noteArrival(now = Date.now()): void {
  last = now;
}

export const arrivedSince = (time: number): boolean => last >= time;
