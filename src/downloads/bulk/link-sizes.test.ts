import assert from 'node:assert/strict';
import test from 'node:test';

import { contentLength, estimateLinkSizes, MAX_ESTIMATED_LINKS } from './link-sizes';

const signal = () => new AbortController().signal;

test('contentLength takes only a whole positive number', () => {
  assert.equal(contentLength('1048576'), 1048576);
  assert.equal(contentLength(' 12 '), 12);
  for (const bad of [null, undefined, '', '0', '-5', '1.5', '12, 12', 'abc', '99999999999999999999']) {
    assert.equal(contentLength(bad), null, String(bad));
  }
});

test('the estimate adds up the known sizes and says how many were known', async () => {
  const sizes: Record<string, number | null> = { a: 100, b: null, c: 50 };
  assert.deepEqual(await estimateLinkSizes(['a', 'b', 'c'], signal(), async (url) => sizes[url] ?? null), { bytes: 150, known: 2, asked: 3 });
});

test('a server that fails counts as unknown and never stops the rest', async () => {
  const result = await estimateLinkSizes(['bad', 'ok'], signal(), async (url) => {
    if (url === 'bad') throw new Error('offline');
    return 7;
  });
  assert.deepEqual(result, { bytes: 7, known: 1, asked: 2 });
});

test('no more than four links are asked at once, and long lists are capped', async () => {
  let open = 0;
  let most = 0;
  const urls = Array.from({ length: MAX_ESTIMATED_LINKS + 20 }, (_, i) => String(i));
  const result = await estimateLinkSizes(urls, signal(), async () => {
    open += 1;
    most = Math.max(most, open);
    await new Promise((resolve) => setTimeout(resolve, 0));
    open -= 1;
    return 1;
  });
  assert.equal(most, 4);
  assert.deepEqual(result, { bytes: MAX_ESTIMATED_LINKS, known: MAX_ESTIMATED_LINKS, asked: MAX_ESTIMATED_LINKS });
});

test('leaving the screen stops asking', async () => {
  const controller = new AbortController();
  let asked = 0;
  await estimateLinkSizes(['1', '2', '3', '4', '5', '6', '7', '8', '9'], controller.signal, async () => {
    asked += 1;
    controller.abort();
    return 1;
  });
  assert.ok(asked <= 4);
});
