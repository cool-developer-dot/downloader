import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DUPLICATE_LOAD_MS, shouldSkipLoad, sourceToLoad, type LoadRequest } from './chrome-load.ts';

const results = 'https://www.google.com/search?q=lahore';

test('searching the same words again changes the page view’s address, and is still the same page', () => {
  const again = sourceToLoad(results, results);
  assert.notEqual(again, results);
  assert.equal(new URL(again).href, results);
  // A third and a fourth time as well.
  assert.notEqual(sourceToLoad(again, results), again);
  assert.equal(sourceToLoad(results, 'https://example.com/'), 'https://example.com/');
});

const asked: LoadRequest = { sameDocument: true, hasError: false, requested: true, sinceSameLoadMs: null };

test('what the user asks for loads, also when the tab shows that address already', () => {
  assert.equal(shouldSkipLoad(asked), false);
  assert.equal(shouldSkipLoad({ ...asked, sinceSameLoadMs: DUPLICATE_LOAD_MS }), false);
  assert.equal(shouldSkipLoad({ ...asked, sameDocument: false, sinceSameLoadMs: 0 }), false);
});

test('a double tap loads once; Retry on a failed page always loads', () => {
  assert.equal(shouldSkipLoad({ ...asked, sinceSameLoadMs: 120 }), true);
  assert.equal(shouldSkipLoad({ ...asked, hasError: true, sinceSameLoadMs: 120 }), false);
});

test('the browser’s own redirect to the page already shown stays skipped, so it can’t loop', () => {
  assert.equal(shouldSkipLoad({ ...asked, requested: false }), true);
  assert.equal(shouldSkipLoad({ ...asked, requested: false, sameDocument: false }), false);
});
