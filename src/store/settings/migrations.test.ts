import assert from 'node:assert/strict';
import { test } from 'node:test';

import { liveRecordingMigration, tabSleepMigration } from './migrations';
import { initialSettingsState } from './state';

test('live recording is on by default for new installs', () => {
  assert.equal(initialSettingsState.liveRecording, true);
  assert.equal(initialSettingsState.liveRecordingApproved, true);
});

test('settings saved before 1.2.0 are switched on once, then the user choice is kept', () => {
  assert.deepEqual(liveRecordingMigration({ liveRecording: false }), { liveRecording: true, liveRecordingApproved: true });
  assert.deepEqual(liveRecordingMigration({}), { liveRecording: true, liveRecordingApproved: true });
  assert.deepEqual(liveRecordingMigration({ liveRecording: false, liveRecordingApproved: true }), {});
});

test('Sleep unused tabs: on for new installs; an old install moves from the old default once', () => {
  assert.equal(initialSettingsState.tabSleepAfter, '1h');
  assert.equal(initialSettingsState.tabSleepDefaultOn, true);
  assert.deepEqual(tabSleepMigration({}), { tabSleepAfter: '1h', tabSleepDefaultOn: true });
  assert.deepEqual(tabSleepMigration({ tabSleepAfter: 'off' }), { tabSleepAfter: '1h', tabSleepDefaultOn: true });
  // A time the user chose, and an "off" chosen since, stay.
  assert.deepEqual(tabSleepMigration({ tabSleepAfter: '30m' }), { tabSleepDefaultOn: true });
  assert.deepEqual(tabSleepMigration({ tabSleepAfter: 'off', tabSleepDefaultOn: true }), {});
});
