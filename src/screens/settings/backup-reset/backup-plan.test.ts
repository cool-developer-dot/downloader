import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BACKUP_PLAN_OFF, backupIsDue, changedParts, markOf, marksOf, normalizeBackupPlan } from './backup-plan.ts';

const WEEK = 7 * 24 * 60 * 60 * 1000;

test('a weekly backup is due once a week, and never while it is off', () => {
  assert.equal(backupIsDue({ ...BACKUP_PLAN_OFF, lastRun: 0 }, WEEK * 9), false);
  assert.equal(backupIsDue({ ...BACKUP_PLAN_OFF, weekly: true, lastRun: 1000 }, 1000 + WEEK - 1), false);
  assert.equal(backupIsDue({ ...BACKUP_PLAN_OFF, weekly: true, lastRun: 1000 }, 1000 + WEEK), true);
});

test('only the parts that changed are backed up again', () => {
  const before = { settings: { language: 'en' }, playlists: [], playStats: [{ mediaId: 'a', playCount: 1, lastPlayedAt: null }] };
  const marks = marksOf(before);
  assert.deepEqual(changedParts(before, marks), {});
  const after = { ...before, settings: { language: 'ur' } };
  assert.deepEqual(changedParts(after, marks), { settings: { language: 'ur' } });
  assert.deepEqual(changedParts(before, {}), before);
});

test('a mark depends on the content only', () => {
  assert.equal(markOf({ a: 1 }), markOf({ a: 1 }));
  assert.notEqual(markOf({ a: 1 }), markOf({ a: 2 }));
});

test('a damaged plan reads as off', () => {
  assert.deepEqual(normalizeBackupPlan('x'), BACKUP_PLAN_OFF);
  assert.deepEqual(normalizeBackupPlan({ weekly: 1, marks: { settings: 3 } }), BACKUP_PLAN_OFF);
});
