import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compareWith } from './compare-folders';

test('#955: same name and size is the same file; another size is different; the rest is only here', () => {
  const file = (id: string, name: string, bytes: number) => ({ id, name, bytes });
  const result = compareWith([file('1', 'A.mp4', 10), file('2', 'b.mp4', 10), file('3', 'c.mp4', 1)], [file('x', 'a.MP4', 10), file('y', 'b.mp4', 11)]);
  assert.deepEqual([...result], [['1', 'same'], ['2', 'different'], ['3', 'only-here']]);
});
