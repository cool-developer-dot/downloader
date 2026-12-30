import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { classifyFalsePositive, isFalsePositive } from './false-positive.filter';

describe('false-positive filter: a link the user pasted is judged by its bytes, not its path', () => {
  const sample = 'https://samplelib.com/lib/preview/mp4/sample-5s.mp4';

  test('a video file in a /preview/ folder is let through: the player that shows it decides (samplelib)', () => {
    assert.equal(classifyFalsePositive({ url: sample, mimeType: 'video/mp4' }), null);
    assert.equal(isFalsePositive({ url: 'https://x.test/preview/a.webm' }), false);
    assert.equal(isFalsePositive({ url: 'https://x.test/thumbnail/clip-720p.mp4?token=1' }), false);
  });

  test('a file named as a preview, a picture, or a sized-down copy is still taken for a thumbnail', () => {
    for (const url of [
      'https://x.test/v/123/preview.mp4',
      'https://x.test/v/clip_preview.mp4',
      'https://x.test/preview/thumb-12.webm',
      'https://x.test/preview/a.jpg',
      'https://x.test/preview/a.mp4?width=320',
      'https://x.test/preview/12345',
    ]) {
      assert.equal(classifyFalsePositive({ url }), 'non_media_extension', url);
    }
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
