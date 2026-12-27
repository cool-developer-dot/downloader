import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { BatchLinkResult } from '@/browser/media-actions/batch-add.service';

import { createBatchSession } from './batch-session';

const result = (url: string, outcome: BatchLinkResult['outcome'] = 'added'): BatchLinkResult => ({ url, outcome, detail: '', title: null, downloadId: null });
const links = (...urls: string[]) => urls.map((url) => ({ url, mirrors: [] }));

test('a run goes on after its screen closed, and the next screen finds the results', async () => {
  const session = createBatchSession();
  session.open('a\nb');
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const run = session.start(links('a', 'b'), async ({ url }) => (await gate, result(url)));
  session.close();
  assert.equal(session.store.getState().running, true);
  release();
  await run;
  session.open(null);
  assert.deepEqual(session.store.getState().rows.map((row) => row.result?.outcome), ['added', 'added']);
  session.close();
  assert.deepEqual(session.store.getState().rows, []);
  assert.equal(session.store.getState().text, '');
});

test('new links during a run join the list; otherwise they replace it', async () => {
  const session = createBatchSession();
  session.open('a');
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const run = session.start(links('a'), async ({ url }) => (await gate, result(url)));
  session.open('b');
  assert.equal(session.store.getState().text, 'a\nb');
  release();
  await run;
  session.open('c');
  assert.equal(session.store.getState().text, 'c');
  assert.deepEqual(session.store.getState().rows, []);
});

test('a second run leaves what was added alone and checks the rest', async () => {
  const session = createBatchSession();
  session.open('a\nb');
  await session.start(links('a', 'b'), async ({ url }) => result(url, url === 'a' ? 'added' : 'needs-review'));
  const checked: string[] = [];
  await session.start(links('a', 'b'), async ({ url }) => (checked.push(url), result(url)));
  assert.deepEqual(checked, ['b']);
  assert.deepEqual(session.store.getState().rows.map((row) => row.url), ['a', 'b']);
});

test('Stop leaves the link being checked and the ones after it waiting; a failed check needs review', async () => {
  const session = createBatchSession();
  await session.start(links('a', 'b', 'c'), async ({ url }) => {
    if (url === 'a') throw new Error('no answer');
    session.stop();
    return result(url, 'needs-review');
  });
  assert.deepEqual(session.store.getState().rows.map((row) => [row.status, row.result?.detail || null]), [['done', 'ERROR'], ['pending', null], ['pending', null]]);
  assert.equal(session.store.getState().running, false);
});
