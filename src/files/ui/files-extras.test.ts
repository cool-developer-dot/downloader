import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { archiveKindOf } from '../archive/archive-kind.ts';
import { cleanIsDue } from '../cleanup/find-items.ts';
import { fileIdOfShortcut, shortcutUrlOf } from './file-shortcut.ts';
import { filesExtras, FILES_EXTRAS_DEFAULTS, normalizeFilesExtras, setFilesExtras, setFilesGuest, toggled, withFirst } from './files-extras.ts';

afterEach(() => {
  setFilesGuest(false);
  setFilesExtras(FILES_EXTRAS_DEFAULTS);
});

test('each choice is read on its own; a damaged one is the default', () => {
  assert.deepEqual(normalizeFilesExtras('x'), FILES_EXTRAS_DEFAULTS);
  const read = normalizeFilesExtras({
    dateFormat: 'nope',
    conflict: 'skip',
    columns: ['type', 'size', 'x'],
    tabs: ['a', 'a', '', 3, 'b'],
    overview: 'yes',
    folderLooks: { ok: { viewMode: 'grid', sortKey: 'name', sortDirection: 'asc' }, bad: { viewMode: 'wall' }, none: null },
    savedSearches: [{ name: 'A', query: 'x', params: {} }, { name: 'B', query: 'x', params: null }, null],
  });
  assert.deepEqual([read.dateFormat, read.conflict, read.columns, read.tabs, read.overview], ['auto', 'skip', ['size', 'type'], ['a', 'b'], true]);
  assert.deepEqual(Object.keys(read.folderLooks), ['ok']);
  assert.deepEqual(read.savedSearches.map((search) => search.name), ['A']);
});

test('#982: a guest can only look, and the owner gets their own choices back', () => {
  setFilesExtras({ hideHistory: true, readOnly: false });
  setFilesGuest(true);
  setFilesExtras({ readOnly: false, hideHistory: false });
  assert.deepEqual([filesExtras().readOnly, filesExtras().hideHistory], [true, true]);
  setFilesGuest(true);
  setFilesGuest(false);
  assert.deepEqual([filesExtras().guest, filesExtras().readOnly, filesExtras().hideHistory], [false, false, true]);
});

test('#863: the weekly clean waits its week and its switch', () => {
  const day = 24 * 60 * 60 * 1000;
  assert.equal(cleanIsDue({ scheduledClean: false, lastClean: 0 }, 30 * day), false);
  assert.equal(cleanIsDue({ scheduledClean: true, lastClean: 10 * day }, 16 * day), false);
  assert.equal(cleanIsDue({ scheduledClean: true, lastClean: 10 * day }, 17 * day), true);
});

test('#805: a file shortcut comes back as its file, a site never does', () => {
  assert.equal(fileIdOfShortcut(shortcutUrlOf('local:a b/ö.txt')), 'local:a b/ö.txt');
  assert.equal(fileIdOfShortcut('https://example.com/x'), null);
  assert.equal(fileIdOfShortcut('https://file.vidorax.invalid/%E0%A4%A'), null);
});

test('small helpers', () => {
  assert.deepEqual(withFirst(['a', 'b'], 'b'), ['b', 'a']);
  assert.deepEqual(toggled(['a'], 'a'), []);
  assert.deepEqual(toggled(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(['a.ZIP', 'b.tar.gz', 'c.tar', 'd.rar', 'e'].map(archiveKindOf), ['zip', 'gz', 'tar', 'other', 'other']);
});
