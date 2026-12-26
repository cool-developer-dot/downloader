/**
 * One load at a time for a list that can change many times a second (every progress tick of every download reports
 * "the files changed"): a change during a load never throws that load away — its answer is shown, and one more load
 * follows for everything that changed meanwhile, after a short rest. Without this a list with a few downloads running
 * restarted for ever and never showed anything. Pure.
 */
export type CoalescedLoad = {
  /** Loads now, or once more after the load in progress. Resolves when what it asked for has been answered. */
  run(): Promise<void>;
  /** Loads under way are no longer reported (the screen closed, or shows something else); `run` starts afresh. */
  cancel(): void;
};

/** The rest between two loads that follow each other. */
export const RELOAD_REST_MS = 400;

export function createCoalescedLoad<T>(
  load: () => Promise<T>,
  on: { data: (value: T) => void; error: () => void },
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): CoalescedLoad {
  let current: Promise<void> | null = null;
  let next: Promise<void> | null = null;
  let generation = 0;

  const once = async () => {
    const mine = generation;
    try {
      const value = await load();
      if (mine === generation) on.data(value);
    } catch {
      if (mine === generation) on.error();
    }
  };

  const start = (): Promise<void> => {
    const running = once().finally(() => {
      if (current === running) current = null;
    });
    current = running;
    return running;
  };

  return {
    run() {
      if (!current) return next ?? start();
      if (!next) {
        const mine = generation;
        const coming: Promise<void> = current
          .then(() => wait(RELOAD_REST_MS))
          .then(() => {
            if (next === coming) next = null;
            return mine === generation ? start() : undefined;
          });
        next = coming;
      }
      return next;
    },
    cancel() {
      generation += 1;
      current = null;
      next = null;
    },
  };
}
