import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { hasFilters, searchFiles, type SearchItem } from './files-search';
import { searchOptionsFromParams, searchParamsOf, searchStateFromParams } from './search-params';

const MB = 1024 * 1024;
const NOW = Date.UTC(2026, 10, 26);

const item = (id: string, sizeBytes: number): SearchItem => ({
  id,
  name: `${id}.mp4`,
  type: 'video',
  sizeBytes,
  date: new Date(NOW).toISOString(),
  folderId: null,
});

describe('Files F9: the search opened from the Storage page', () => {
  test('a link sets the types, "> 100 MB", Old and the sort; anything unknown is ignored', () => {
    assert.deepEqual(searchStateFromParams({ types: 'archive,apk', sort: 'size' }), {
      filters: { types: ['archive', 'apk'] },
      sort: 'size',
    });
    assert.deepEqual(searchStateFromParams({ minMb: '100', old: '6' }), {
      filters: { minBytes: 100 * MB, oldMonths: 6 },
      sort: null,
    });
    assert.deepEqual(searchStateFromParams({ types: 'video,nope', minMb: '-5', old: '5', sort: 'loudest' }), {
      filters: { types: ['video'] },
      sort: null,
    });
    assert.deepEqual(searchStateFromParams({}), { filters: {}, sort: null });
  });

  test('"> 100 MB" keeps only files over 100 MB, and counts as a filter', () => {
    const items = [item('small', 100 * MB), item('big', 100 * MB + 1), item('huge', 2048 * MB)];
    const ids = searchFiles(items, { query: '', filters: { minBytes: 100 * MB }, sort: 'size', now: NOW }).map((hit) => hit.item.id);
    assert.deepEqual(ids, ['huge', 'big']);
    assert.equal(hasFilters({ minBytes: 100 * MB }), true);
    assert.equal(hasFilters({}), false);
  });
});

test('#816: a saved search opens again as it was', () => {
  const filters = {
    types: ['video' as const],
    minBytes: 100 * MB,
    oldMonths: 6 as const,
    size: 'over-1gb' as const,
    date: { from: '2026-01-02T00:00:00', to: '2026-02-03T00:00:00' },
    extension: 'mkv',
    recent: true,
    tagColor: 'red',
  };
  const params = searchParamsOf({ filters, sort: 'size', folder: 'f1', content: true, regex: true });
  assert.deepEqual(searchStateFromParams(params), { filters, sort: 'size' });
  assert.deepEqual(searchOptionsFromParams({ ...params, q: 'trip' }), { query: 'trip', folder: 'f1', content: true, regex: true, open: null });
  // Plain words stay plain words, also when Regex was turned on since.
  assert.deepEqual(searchParamsOf({ filters: {}, sort: 'best', folder: null, content: false, regex: false }), { regex: '0' });
  assert.equal(searchOptionsFromParams({ q: 'trip' }).regex, null);
});

test('#813: a pattern looks in the names only, and a broken one matches nothing', () => {
  const items = [item('trip-01', 5), item('trip-xx', 5), item('other', 5)];
  const found = (query: string) => searchFiles(items, { query, filters: {}, sort: 'name', now: NOW, regex: true }).map((hit) => hit.item.id);
  assert.deepEqual(found('^trip-\\d+'), ['trip-01']);
  assert.deepEqual(found('['), []);
});

test('#814: a file whose text has the words matches after the names', () => {
  const items = [item('notes', 5), item('a-word', 5), item('other', 5)];
  const hits = searchFiles(items, { query: 'word', filters: {}, sort: 'best', now: NOW, contentIds: new Set(['notes']) });
  assert.deepEqual(hits.map((hit) => hit.item.id), ['a-word', 'notes']);
});
