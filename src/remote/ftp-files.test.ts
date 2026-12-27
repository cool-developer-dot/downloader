import assert from 'node:assert/strict';
import test from 'node:test';

import { ftpEntries, ftpFolders } from './ftp-files';

const folders = [
  { id: 'a', name: 'Movies', parentId: null },
  { id: 'b', name: 'Old/new', parentId: 'a' },
  { id: 'c', name: 'Family', parentId: null },
  { id: 'd', name: 'Inside', parentId: 'c' },
];
const file = (id: string, folderId: string | null) => ({ id, folderId, name: `${id}.mp4`, size: 5, modifiedAt: 7 });

test('folders keep their place, and a locked one is left out with everything under it', () => {
  assert.deepEqual([...ftpFolders(folders, new Set(['c']))], [['a', 'Movies'], ['b', 'Movies/Old_new']]);
  // A folder that is its own parent (a broken backup) ends.
  assert.deepEqual([...ftpFolders([{ id: 'x', name: 'X', parentId: 'x' }], new Set())], [['x', 'X']]);
});

test('files of a locked folder and files that are gone are not shown', () => {
  const entries = ftpEntries([file('1', null), file('2', 'b'), file('3', 'd'), file('4', 'a')], ftpFolders(folders, new Set(['c'])), (id) =>
    id === '4' ? null : { uri: `/files/${id}` },
  );
  assert.deepEqual(entries, [
    { folder: '', name: '1.mp4', size: 5, modifiedAt: 7, uri: '/files/1' },
    { folder: 'Movies/Old_new', name: '2.mp4', size: 5, modifiedAt: 7, uri: '/files/2' },
  ]);
});

test('of files with one name the oldest comes first, so a new one never takes its name', () => {
  const clip = (id: string, modifiedAt: number) => ({ id, folderId: null, name: 'clip.mp4', size: 5, modifiedAt });
  const order = (files: ReturnType<typeof clip>[]) => ftpEntries(files, new Map(), (id) => ({ uri: id })).map((entry) => entry.uri);
  assert.deepEqual(order([clip('new', 9), clip('b', 2), clip('a', 2)]), ['a', 'b', 'new']);
});
