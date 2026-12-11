import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { addressForRow, hasSharedTitle, sharedTitles } from './suggestion-rows';

describe('Search suggestions: rows with the same title', () => {
  test('two address rows called "Test HLS Streams" are both marked (tester video 2026-12-11)', () => {
    const shared = sharedTitles([
      { title: 'Test HLS Streams', isAddress: true },
      { title: 'Sample WebM File Download', isAddress: true },
      { title: 'test hls streams ', isAddress: true },
    ]);
    assert.equal(hasSharedTitle(shared, 'Test HLS Streams'), true);
    assert.equal(hasSharedTitle(shared, 'Sample WebM File Download'), false);
  });

  test('a search row with the same words as a page does not mark the page', () => {
    const shared = sharedTitles([
      { title: 'stream video', isAddress: false },
      { title: 'stream video', isAddress: true },
    ]);
    assert.equal(hasSharedTitle(shared, 'stream video'), false);
  });

  test('the address is shown without its scheme or trailing slash', () => {
    assert.equal(addressForRow('https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'), 'test-streams.mux.dev/x36xhzz/x36xhzz.m3u8');
    assert.equal(addressForRow('http://example.org/'), 'example.org');
  });
});
