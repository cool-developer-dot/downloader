import assert from 'node:assert/strict';
import { test } from 'node:test';

import { emptyFolders, hashDistance, similarGroups } from './find-items';

const folder = (id: string, parentId: string | null = null) => ({ id, parentId });

test('#820: a folder is empty only when the folders in it are too; the deepest comes first', () => {
  const folders = [folder('a'), folder('a1', 'a'), folder('a2', 'a1'), folder('b'), folder('b1', 'b'), folder('c')];
  const empty = emptyFolders(folders, [{ folderId: 'b1' }, { folderId: null }]);
  assert.deepEqual(empty.map((entry) => entry.id), ['a2', 'a1', 'a', 'c']);
});

test('#821: pictures a few bits apart are one group; others are not listed', () => {
  assert.equal(hashDistance('ff00', 'ff01'), 1);
  assert.equal(hashDistance('ff', 'ff00'), 64);
  const groups = similarGroups([
    { hash: 'ffff0000ffff0000', item: 'a' },
    { hash: '1234567812345678', item: 'b' },
    { hash: 'ffff0000ffff0003', item: 'a-small' },
  ]);
  assert.deepEqual(groups.map((group) => group.items), [['a', 'a-small']]);
});

test('#821: the same shapes in another colour are not the same picture', () => {
  const groups = similarGroups([
    { hash: 'ffff0000ffff0000:30c040', item: 'green' },
    { hash: 'ffff0000ffff0001:2060d0', item: 'blue' },
    { hash: 'ffff0000ffff0000:36b848', item: 'green-jpeg' },
  ]);
  assert.deepEqual(groups.map((group) => group.items), [['green', 'green-jpeg']]);
});
