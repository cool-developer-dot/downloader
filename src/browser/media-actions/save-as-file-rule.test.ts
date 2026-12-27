import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { canSaveFailedAsFile } from './save-as-file-rule';

describe('formats guide: a refused video file can still be saved as a file', () => {
  const failed = { status: 'FAILED', errorCode: 'UNSUPPORTED_FORMAT', sourceUrl: 'https://example.com/clip-prores.mov' };

  test('an unsupported single file over http(s)', () => {
    assert.equal(canSaveFailedAsFile(failed), true);
    assert.equal(canSaveFailedAsFile({ ...failed, sourceUrl: 'http://example.com/dl?id=7' }), true);
  });

  test('never a streaming manifest, another failure, a finished download or a non-web link', () => {
    assert.equal(canSaveFailedAsFile({ ...failed, sourceUrl: 'https://example.com/master.m3u8?token=1' }), false);
    assert.equal(canSaveFailedAsFile({ ...failed, sourceUrl: 'https://example.com/manifest.mpd' }), false);
    assert.equal(canSaveFailedAsFile({ ...failed, sourceUrl: 'https://example.com/movie.ism/Manifest?t=1' }), false);
    assert.equal(canSaveFailedAsFile({ ...failed, errorCode: 'DRM_PROTECTED' }), false);
    assert.equal(canSaveFailedAsFile({ ...failed, errorCode: 'NETWORK' }), false);
    assert.equal(canSaveFailedAsFile({ ...failed, status: 'COMPLETED' }), false);
    assert.equal(canSaveFailedAsFile({ ...failed, sourceUrl: 'ftp://example.com/clip.mov' }), false);
    assert.equal(canSaveFailedAsFile({ ...failed, sourceUrl: null }), false);
  });
});
