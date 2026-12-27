/**
 * Files F11 · design 62: "Back up now" and "Send to device", on the existing backup service (no format change: the file
 * is `collectAppBackup` + `appBackupJson`, exactly what Export writes).
 *
 * - Back up now saves to the folder chosen last time; the first time (or when Android no longer lets VidoraX write
 *   there) it asks with Android's folder picker. What it wrote is remembered on this phone only.
 * - Send to device shares the newest backup through the share sheet (a fresh one when none can be read).
 */

import { Directory, File } from 'expo-file-system';
// A namespace import: Share is read only when the share sheet is actually used.
import * as ReactNative from 'react-native';

import { appBackupJson, type AppBackupSections, type SectionName } from '@/backup/backup-format';
import { collectAppBackup } from '@/backup/backup.service';
import { isRemovableTree } from '@/files/folder-access/folder-access-model';
import { withExpectedSystemScreen } from '@/security/app-lock/expected-system-screen';
import { mmkvKeys } from '@/storage/constants';
import { mmkvGetObject, mmkvSetObject } from '@/storage/mmkv';
import { createStore } from '@/store/shared/create-store';
import { exportFileName, exportTextFile, type TextExportResult } from '@/utils/text-file-export';
import { isCancelError, MAX_SHARE_CHARS } from '@/utils/text-file-export-core';

import { backupIsDue, changedParts, marksOf, normalizeBackupPlan, type BackupPlan } from './backup-plan';
import { utf8Bytes, type LastBackup } from './backup-screen-model';

export type LastBackupRecord = LastBackup & { folderUri: string | null; fileUri: string | null };

function readRecord(): LastBackupRecord | null {
  const raw = mmkvGetObject<Partial<LastBackupRecord>>(mmkvKeys.filesLastBackup);
  if (!raw || typeof raw.at !== 'string' || typeof raw.bytes !== 'number') return null;
  return {
    at: raw.at,
    bytes: raw.bytes,
    folderUri: typeof raw.folderUri === 'string' ? raw.folderUri : null,
    fileUri: typeof raw.fileUri === 'string' ? raw.fileUri : null,
  };
}

/** This phone's last backup (the Last backup card). */
export const useLastBackupStore = createStore<{ last: LastBackupRecord | null }>()(() => ({ last: readRecord() }));

function remember(record: LastBackupRecord): void {
  mmkvSetObject(mmkvKeys.filesLastBackup, record);
  useLastBackupStore.setState({ last: record });
}

/** The weekly and changes-only choices, and what the last backup held. */
export const useBackupPlan = createStore<BackupPlan>()(() => normalizeBackupPlan(mmkvGetObject(mmkvKeys.backupPlan)));
export function setBackupPlan(change: Partial<BackupPlan>): void {
  const next = { ...useBackupPlan.getState(), ...change };
  mmkvSetObject(mmkvKeys.backupPlan, next);
  useBackupPlan.setState(next);
}

type BuiltBackup = { fileName: string; json: string; marks: BackupPlan['marks'] };
async function buildBackup(now: Date): Promise<BuiltBackup> {
  const sections = await collectAppBackup(now);
  return { fileName: exportFileName('all-data', 'json', now), json: appBackupJson(sections, now), marks: marksOf(sections) };
}

/** #933: a file with only the parts that changed since the last backup; null when nothing did. */
async function buildChanges(now: Date): Promise<BuiltBackup | null> {
  const sections = await collectAppBackup(now);
  const changed = changedParts(sections, useBackupPlan.getState().marks);
  if (Object.keys(changed).length === 0) return null;
  return { fileName: exportFileName('changes', 'json', now), json: appBackupJson(changed, now), marks: marksOf(sections) };
}

const pickDirectory = () => withExpectedSystemScreen(() => Directory.pickDirectoryAsync());

/**
 * A file into the backup folder. The folder is asked for the first time, and again when Android no longer lets
 * VidoraX write there; `quiet` (the weekly backup) never asks. `elsewhere` asks every time and is not remembered.
 */
async function writeToFolder(fileName: string, text: string, where?: 'quiet' | 'elsewhere'): Promise<{ directory: Directory; file: File } | 'cancelled' | 'failed'> {
  const write = (directory: Directory) => {
    const file = directory.createFile(fileName, 'application/json');
    file.write(text);
    return { directory, file };
  };
  const known = where === 'elsewhere' ? null : (useLastBackupStore.getState().last?.folderUri ?? null);
  if (known) {
    try {
      return write(new Directory(known));
    } catch {
      // Not there any more: ask again.
    }
  }
  if (where === 'quiet') return 'failed';
  let directory: Directory;
  try {
    directory = await pickDirectory();
  } catch (error) {
    return isCancelError(error) ? 'cancelled' : 'failed';
  }
  try {
    return write(directory);
  } catch {
    return 'failed';
  }
}

export type BackUpResult = 'saved' | 'unchanged' | 'cancelled' | 'failed';

export async function backUpNow({ onlyChanges = false, quiet = false } = {}): Promise<BackUpResult> {
  const now = new Date();
  let backup: BuiltBackup | null;
  try {
    // The first backup is always a full one: there is nothing to compare with.
    backup = onlyChanges && useLastBackupStore.getState().last ? await buildChanges(now) : await buildBackup(now);
  } catch {
    return 'failed';
  }
  if (!backup) {
    setBackupPlan({ lastRun: now.getTime() });
    return 'unchanged';
  }
  const saved = await writeToFolder(backup.fileName, backup.json, quiet ? 'quiet' : undefined);
  if (typeof saved === 'string') return saved;
  remember({ at: now.toISOString(), bytes: utf8Bytes(backup.json), folderUri: saved.directory.uri, fileUri: saved.file.uri });
  setBackupPlan({ lastRun: now.getTime(), marks: backup.marks });
  return 'saved';
}

/** #931: once a week, when VidoraX is opened, into the folder of the last backup. */
export async function runScheduledBackup(now = Date.now()): Promise<void> {
  const plan = useBackupPlan.getState();
  if (backupIsDue(plan, now)) await backUpNow({ onlyChanges: plan.onlyChanges, quiet: true });
}

/** #934 Backup to SD: a full copy in a folder chosen every time; `phone` when that folder is not on a card. */
export async function backUpToCard(): Promise<'saved' | 'phone' | 'cancelled' | 'failed'> {
  try {
    const backup = await buildBackup(new Date());
    const saved = await writeToFolder(backup.fileName, backup.json, 'elsewhere');
    if (typeof saved === 'string') return saved;
    return isRemovableTree(saved.directory.uri) ? 'saved' : 'phone';
  } catch {
    return 'failed';
  }
}

/** #462 Backup Queue: the unfinished downloads, next to the last backup. */
export async function backUpQueue(json: string): Promise<'saved' | 'cancelled' | 'failed'> {
  const now = new Date();
  const saved = await writeToFolder(exportFileName('download-queue', 'json', now), json);
  return typeof saved === 'string' ? saved : 'saved';
}

/** One part of the backup as its own file (#936 the File Manager's, #700 the Player's); Restore reads it like any other. */
export async function saveBackupParts(names: readonly SectionName[], fileName: string, shareTitle: string): Promise<TextExportResult> {
  const now = new Date();
  const all = await collectAppBackup(now);
  const parts = Object.fromEntries(names.map((name) => [name, all[name]])) as AppBackupSections;
  return exportTextFile({ fileName: exportFileName(fileName, 'json', now), mimeType: 'application/json', content: appBackupJson(parts, now), shareTitle });
}

/** Cross-device sync: a whole backup through Android's share sheet; the other phone reads it with Restore. */
export async function shareNewestBackup(title: string): Promise<'shared' | 'shared-without-history' | 'dismissed' | 'too-large' | 'failed'> {
  let text: string;
  let withoutHistory = false;
  try {
    // Made now: always the whole backup, even when the last one saved held only the changes.
    const now = new Date();
    const sections = await collectAppBackup(now);
    text = appBackupJson(sections, now);
    if (text.length > MAX_SHARE_CHARS && sections.browser) {
      // Shared as text, which Android limits: the browser's history is by far the longest part.
      text = appBackupJson({ ...sections, browser: sections.browser.map((profile) => ({ ...profile, history: [] })) }, now);
      withoutHistory = true;
    }
  } catch {
    return 'failed';
  }
  if (text.length > MAX_SHARE_CHARS) return 'too-large';
  try {
    const { Share } = ReactNative;
    const result = await withExpectedSystemScreen(() => Share.share({ message: text, title }, { dialogTitle: title }));
    if (result.action === Share.dismissedAction) return 'dismissed';
    return withoutHistory ? 'shared-without-history' : 'shared';
  } catch {
    return 'failed';
  }
}
