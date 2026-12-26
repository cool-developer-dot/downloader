import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isBlock, stampBlock } from './card-pattern';

const base = () => Uint8Array.from({ length: 16_384 }, (_, at) => (at * 31) & 0xff);

test('#970: a block is only itself: another one, a changed one and a cut one are told apart', () => {
  const block = stampBlock(base(), 70_000).slice();
  assert.equal(isBlock(block, base(), 70_000), true);
  assert.equal(isBlock(block, base(), 70_001), false);
  assert.equal(isBlock(block.subarray(0, 8192), base(), 70_000), false);
  const zeros = new Uint8Array(16_384);
  assert.equal(isBlock(zeros, base(), 0), false);
});
