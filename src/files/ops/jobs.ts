/**
 * Long file work (copy, move, ZIP, unpack, split…), one job after another (#798): each shows how far it is (#795), can
 * be paused and stopped (#796), and goes on while the user does something else in the app (#799).
 */
import type { Checkpoint } from '@/files/archive/byte-file';
import { createStore } from '@/store/shared/create-store';

export type JobKind = 'copy' | 'move' | 'compress' | 'extract' | 'split' | 'join' | 'picture' | 'check' | 'clean';
export type JobState = 'waiting' | 'running' | 'paused' | 'done' | 'failed' | 'stopped';
export type FileJob = { id: number; kind: JobKind; name: string; done: number; total: number; state: JobState };

export class JobStopped extends Error {
  constructor() {
    super('stopped');
    this.name = 'JobStopped';
  }
}

export const useFileJobs = createStore<{ jobs: FileJob[] }>()(() => ({ jobs: [] }));

const KEEP_FINISHED = 20;
/** The screen gets a turn at least this often. */
const SLICE_MS = 24;

let nextId = 1;
let tail: Promise<void> = Promise.resolve();

const jobOf = (id: number) => useFileJobs.getState().jobs.find((job) => job.id === id);
function change(id: number, next: Partial<FileJob>): void {
  useFileJobs.setState(({ jobs }) => ({ jobs: jobs.map((job) => (job.id === id ? { ...job, ...next } : job)) }));
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const isActive = (job: FileJob) => job.state === 'waiting' || job.state === 'running' || job.state === 'paused';

/**
 * Puts work in the queue. `run` calls its checkpoint with the bytes done so far; the promise is what `run` returned, or
 * it rejects with `JobStopped` when the user stopped it, or with what went wrong.
 */
export function addJob<T>(kind: JobKind, name: string, total: number, run: (step: Checkpoint) => Promise<T>): Promise<T> {
  const id = nextId++;
  useFileJobs.setState(({ jobs }) => {
    const finished = jobs.filter((job) => !isActive(job)).slice(-KEEP_FINISHED);
    return { jobs: [...finished, ...jobs.filter(isActive), { id, kind, name, done: 0, total, state: 'waiting' }] };
  });
  const result = tail.then(async () => {
    if (jobOf(id)?.state === 'stopped') throw new JobStopped();
    if (jobOf(id)?.state === 'waiting') change(id, { state: 'running' });
    let turn = Date.now();
    const step: Checkpoint = async (done) => {
      if (Date.now() - turn >= SLICE_MS) {
        change(id, { done: Math.min(done, total || done) });
        await pause(0);
        turn = Date.now();
      }
      while (jobOf(id)?.state === 'paused') await pause(200);
      if (jobOf(id)?.state === 'stopped') throw new JobStopped();
    };
    await step(0);
    return run(step);
  });
  tail = result.then(
    () => change(id, { state: 'done', done: total }),
    () => {
      if (jobOf(id)?.state !== 'stopped') change(id, { state: 'failed' });
    },
  );
  return result;
}

export function pauseJob(id: number): void {
  if (jobOf(id)?.state === 'running' || jobOf(id)?.state === 'waiting') change(id, { state: 'paused' });
}
export function resumeJob(id: number): void {
  if (jobOf(id)?.state === 'paused') change(id, { state: 'running' });
}
export function stopJob(id: number): void {
  const job = jobOf(id);
  if (job && isActive(job)) change(id, { state: 'stopped' });
}
export const clearFinishedJobs = () => useFileJobs.setState(({ jobs }) => ({ jobs: jobs.filter(isActive) }));
