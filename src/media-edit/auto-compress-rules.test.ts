import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { autoCompressNext, autoCompressShouldAnnounce, isEditOutputTitle } from './auto-compress-rules';

describe('Live & Convert → Compress after download', () => {
  test('another edit running: the download waits its turn; anything else ends its turn', () => {
    assert.equal(autoCompressNext({ kind: 'busy' }), 'retry');
    assert.equal(autoCompressNext({ kind: 'missing' }), 'done');
    assert.equal(autoCompressNext({ kind: 'no-space' }), 'done');
    assert.equal(autoCompressNext({ kind: 'finished', state: { phase: 'done', sourceId: 'a', kind: 'compress', itemId: 'b' } }), 'done');
  });

  test('a finished copy and a full phone are said; "not possible" (audio, already small) is quiet', () => {
    assert.equal(autoCompressShouldAnnounce({ kind: 'finished', state: { phase: 'done', sourceId: 'a', kind: 'compress', itemId: 'b' } }), true);
    assert.equal(autoCompressShouldAnnounce({ kind: 'no-space' }), true);
    assert.equal(autoCompressShouldAnnounce({ kind: 'not-possible', reason: 'audio-source' }), false);
    assert.equal(autoCompressShouldAnnounce({ kind: 'missing' }), false);
  });

  test('the compressed copy is never compressed again', () => {
    assert.equal(isEditOutputTitle('Trip to Murree (compressed)', 'compressed'), true);
    assert.equal(isEditOutputTitle('Trip (Compressed) ', 'compressed'), true);
    assert.equal(isEditOutputTitle('Trip to Murree', 'compressed'), false);
    assert.equal(isEditOutputTitle(null, 'compressed'), false);
  });
});
