import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { classifyFalsePositive, isFalsePositive } from './false-positive.filter';

describe('false-positive filter: a link the user pasted is judged by its bytes, not its path', () => {
  const sample = 'https://samplelib.com/lib/preview/mp4/sample-5s.mp4';

  test('a page-found /preview/ video is still taken for a thumbnail', () => {
    assert.equal(classifyFalsePositive({ url: sample, mimeType: 'video/mp4' }), 'non_media_extension');
    assert.equal(isFalsePositive({ url: 'https://x.test/preview/a.mp4', mimeType: 'video/mp4' }), true);
  });

  test('the same URL pasted by the user is not (samplelib sample files live under /preview/)', () => {
    assert.equal(classifyFalsePositive({ url: sample, mimeType: 'video/mp4', userRequested: true }), null);
    assert.equal(isFalsePositive({ url: 'https://x.test/preview/a.mp4', userRequested: true }), false);
  });

  test('a pasted link still cannot be a script, analytics beacon, subtitle or blob', () => {
    assert.equal(isFalsePositive({ url: 'https://x.test/app.js', userRequested: true }), true);
    assert.equal(isFalsePositive({ url: 'https://www.google-analytics.com/a.mp4', userRequested: true }), true);
    assert.equal(isFalsePositive({ url: 'https://x.test/a.vtt', userRequested: true }), true);
    assert.equal(isFalsePositive({ url: 'blob:https://x.test/1', userRequested: true }), true);
  });
});
