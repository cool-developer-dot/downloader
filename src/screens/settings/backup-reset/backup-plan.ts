/** The backup's plan (guide #931 Scheduled Backup, #933 Incremental Backup), pure. */
import type { AppBackupSections, SectionName } from '@/backup/backup-format';

export type BackupPlan = { weekly: boolean; onlyChanges: boolean; lastRun: number; marks: Partial<Record<SectionName, string>> };
export const BACKUP_PLAN_OFF: BackupPlan = { weekly: false, onlyChanges: false, lastRun: 0, marks: {} };

const WEEK = 7 * 24 * 60 * 60 * 1000;

export function normalizeBackupPlan(value: unknown): BackupPlan {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<BackupPlan>;
  const marks = raw.marks && typeof raw.marks === 'object' ? Object.fromEntries(Object.entries(raw.marks).filter(([, mark]) => typeof mark === 'string')) : {};
  return { weekly: raw.weekly === true, onlyChanges: raw.onlyChanges === true, lastRun: typeof raw.lastRun === 'number' && raw.lastRun > 0 ? raw.lastRun : 0, marks };
}

export const backupIsDue = (plan: BackupPlan, now: number): boolean => plan.weekly && now - plan.lastRun >= WEEK;

/** A short mark of a part's content: the same content always gives the same mark. */
export function markOf(content: unknown): string {
  const text = JSON.stringify(content) ?? '';
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0;
  return `${text.length}-${hash.toString(16)}`;
}

export function marksOf(sections: AppBackupSections): BackupPlan['marks'] {
  return Object.fromEntries(Object.entries(sections).flatMap(([name, content]) => (content === undefined ? [] : [[name, markOf(content)]])));
}

/** Only the parts that changed since the last backup; Restore leaves a missing part as it is on the phone. */
export function changedParts(sections: AppBackupSections, marks: BackupPlan['marks']): AppBackupSections {
  return Object.fromEntries(Object.entries(sections).filter(([name, content]) => content !== undefined && marks[name as SectionName] !== markOf(content)));
}
