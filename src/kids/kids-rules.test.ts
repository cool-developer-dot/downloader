import assert from 'node:assert/strict';
import { test } from 'node:test';

import { afterWrongPin, KIDS_OFF, kidsMayOpen, normalizeKids } from './kids-rules.ts';

test('Kids mode is never on without a parental PIN', () => {
  assert.deepEqual(normalizeKids(null), KIDS_OFF);
  assert.equal(normalizeKids({ on: true }).on, false);
  assert.equal(normalizeKids({ on: true, pin: { salt: 'a', hash: 'b' } }).on, true);
  assert.equal(normalizeKids({ on: true, pin: { salt: 'a' } }).on, false);
});

test('five wrong PINs wait 30 s, the next five a minute', () => {
  assert.deepEqual(afterWrongPin({ wrong: 0 }, 1000), { wrong: 1, waitUntil: 0 });
  assert.deepEqual(afterWrongPin({ wrong: 4 }, 1000), { wrong: 5, waitUntil: 31_000 });
  assert.deepEqual(afterWrongPin({ wrong: 9 }, 1000), { wrong: 10, waitUntil: 61_000 });
});

test('only Kids mode and the Player are open to a child', () => {
  assert.equal(kidsMayOpen('/kids'), true);
  assert.equal(kidsMayOpen('/player/abc'), true);
  assert.equal(kidsMayOpen('/settings'), false);
  assert.equal(kidsMayOpen('/library'), false);
});
