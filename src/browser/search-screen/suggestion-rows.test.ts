import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addressForRow } from './suggestion-rows';

test('the address is shown without its scheme or trailing slash', () => {
  assert.equal(addressForRow('https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'), 'test-streams.mux.dev/x36xhzz/x36xhzz.m3u8');
  assert.equal(addressForRow('http://example.org/'), 'example.org');
});
