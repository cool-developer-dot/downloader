/** #957 Operation log (what was copied, moved, deleted…) and #958 File history (when a file was opened). */
import { filesExtras } from '@/files/ui/files-extras';
import { mmkvKeys } from '@/storage/constants';
import { mmkvGetObject, mmkvSetObject } from '@/storage/mmkv';
import { createStore } from '@/store/shared/create-store';

export const LOG_KINDS = ['copy', 'move', 'delete', 'restore', 'rename', 'create', 'compress', 'extract', 'split', 'join', 'edit', 'save', 'send'] as const;
export type LogKind = (typeof LOG_KINDS)[number];
export type LogEntry = { at: number; kind: LogKind; name: string; count: number };
type History = { log: LogEntry[]; opened: Record<string, number[]> };

const MAX_LOG = 300;
const MAX_FILES = 300;
const MAX_OPENED = 20;

export function normalizeHistory(value: unknown): History {
  const raw = (value ?? {}) as { log?: unknown; opened?: unknown };
  const log = (Array.isArray(raw.log) ? (raw.log as Partial<LogEntry>[]) : [])
    .filter((entry) => typeof entry?.at === 'number' && LOG_KINDS.includes(entry.kind as LogKind) && typeof entry.name === 'string')
    .map((entry) => ({ at: entry.at!, kind: entry.kind!, name: entry.name!, count: typeof entry.count === 'number' ? entry.count : 1 }));
  const opened = Object.entries((raw.opened && typeof raw.opened === 'object' ? raw.opened : {}) as Record<string, unknown>)
    .map(([id, times]) => [id, (Array.isArray(times) ? times : []).filter((at): at is number => typeof at === 'number').slice(0, MAX_OPENED)] as const)
    .filter(([, times]) => times.length > 0);
  return { log: log.slice(0, MAX_LOG), opened: Object.fromEntries(opened.slice(-MAX_FILES)) };
}

function read(): History {
  try {
    return normalizeHistory(mmkvGetObject(mmkvKeys.filesHistory));
  } catch {
    return { log: [], opened: {} };
  }
}

export const useFilesHistory = createStore<History>()(() => read());

function write(next: Partial<History>): void {
  const history = normalizeHistory({ ...useFilesHistory.getState(), ...next });
  mmkvSetObject(mmkvKeys.filesHistory, history);
  useFilesHistory.setState(history);
}

export function logOperation(kind: LogKind, name: string, count = 1): void {
  if (count > 0) write({ log: [{ at: Date.now(), kind, name, count }, ...useFilesHistory.getState().log] });
}

/** Nothing is remembered while Hide history (#980) is on. */
export function recordOpened(id: string): void {
  if (filesExtras().hideHistory) return;
  const { [id]: times = [], ...rest } = useFilesHistory.getState().opened;
  write({ opened: { ...rest, [id]: [Date.now(), ...times] } });
}

export const clearLog = () => write({ log: [] });
export const clearOpened = (id?: string) => {
  if (!id) return write({ opened: {} });
  const { [id]: _gone, ...rest } = useFilesHistory.getState().opened;
  return write({ opened: rest });
};
