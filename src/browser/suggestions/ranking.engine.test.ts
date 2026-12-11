import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { rankSuggestions } from './ranking.engine';
import type { RankableCandidate } from './types';

const URL = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';

function candidate(overrides: Partial<RankableCandidate>): RankableCandidate {
  return {
    id: overrides.id ?? `${overrides.kind}-${overrides.url ?? URL}`,
    kind: 'history',
    source: 'history',
    title: 'Test HLS Streams',
    subtitle: 'test-streams.mux.dev',
    url: URL,
    hostname: 'test-streams.mux.dev',
    faviconUrl: null,
    ...overrides,
  };
}

describe('rankSuggestions: one row per address (tester video 2026-12-11, "Test HLS Streams" twice)', () => {
  test('a page in history that outranks its own bookmark shows once', () => {
    const rows = rankSuggestions(
      [
        candidate({ kind: 'history', source: 'history', visitCount: 50, exactTitle: true, titleStartsWith: true }),
        candidate({ kind: 'bookmark', source: 'bookmarks' }),
      ],
      'test',
      10,
    );
    assert.equal(rows.filter((row) => row.url === URL).length, 1);
  });

  test('a bookmark that outranks its history entry still shows once, as the bookmark', () => {
    const rows = rankSuggestions(
      [
        candidate({ kind: 'bookmark', source: 'bookmarks', exactTitle: true, titleStartsWith: true }),
        candidate({ kind: 'history', source: 'history' }),
      ],
      'test',
      10,
    );
    const matching = rows.filter((row) => row.url === URL);
    assert.equal(matching.length, 1);
    assert.equal(matching[0]?.kind, 'bookmark');
  });

  test('two different pages that share a title both stay', () => {
    const rows = rankSuggestions(
      [
        candidate({ kind: 'history', source: 'history' }),
        candidate({ kind: 'history', source: 'history', url: 'https://test-streams.mux.dev/test_001/stream.m3u8' }),
      ],
      'test',
      10,
    );
    assert.equal(rows.length, 2);
  });

  test('a search with the same words as a page is not merged with it', () => {
    const rows = rankSuggestions(
      [
        candidate({ kind: 'history', source: 'history' }),
        candidate({ kind: 'search', source: 'search', url: URL }),
      ],
      'test',
      10,
    );
    assert.equal(rows.length, 2);
  });
});
