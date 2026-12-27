import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { DownloadItem } from '@/api/types';

import { selectDownloadRow } from './selectors';

const row = (id: string, title: string) => ({ id, title }) as DownloadItem;

test('a video the Downloads list does not show is still found (Watch History, Share, Save, Details)', () => {
  // A trimmed or merged copy, or anything a filter hides: only the engine's rows have it.
  const state = { engineRowsById: { cut: row('cut', 'Beach (trimmed)') }, itemsById: {} };
  assert.equal(selectDownloadRow(state, 'cut')?.title, 'Beach (trimmed)');
  assert.equal(selectDownloadRow(state, 'gone'), undefined);
});

test('the engine row wins over the list, and an old catalog row is still found', () => {
  const state = {
    engineRowsById: { a: row('a', 'new') },
    itemsById: { a: row('a', 'old'), b: row('b', 'catalog') },
  };
  assert.equal(selectDownloadRow(state, 'a')?.title, 'new');
  assert.equal(selectDownloadRow(state, 'b')?.title, 'catalog');
});
