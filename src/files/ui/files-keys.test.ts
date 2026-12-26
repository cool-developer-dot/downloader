import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FILES_COMBOS, filesKeyAction } from './files-keys.ts';

test('every Files shortcut has its own keys', () => {
  assert.equal(new Set(FILES_COMBOS).size, FILES_COMBOS.length);
  for (const combo of FILES_COMBOS) assert.notEqual(filesKeyAction(combo.toUpperCase()), null);
});

test('other keys keep their normal job', () => {
  assert.equal(filesKeyAction('f'), null);
  assert.equal(filesKeyAction('ctrl+t'), null);
});
