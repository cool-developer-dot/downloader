import assert from 'node:assert/strict';
import { test } from 'node:test';

import { reasonForReadFile } from '@/downloads/analyze/analyze-url';

import { plainLinkOutcome, unsupportedReasonCopy } from './format';

test('a link to a picture, a PDF or a rare video is a file the phone saves as it is', () => {
  for (const reason of [null, 'UNSUPPORTED_FORMAT', 'NO_MEDIA', 'ANALYSIS_FAILED'] as const) assert.equal(plainLinkOutcome(reason), 'file');
});

test('a dead, refused, unreachable, protected or live link is never "File found": its error page would be saved', () => {
  for (const reason of ['NOT_FOUND', 'ACCESS_DENIED', 'NETWORK_ERROR', 'DRM_PROTECTED', 'ENCRYPTED_MEDIA', 'LIVE_STREAM', 'UNSUPPORTED_STREAM', 'INSECURE_SOURCE', 'INVALID_URL'] as const) {
    assert.equal(plainLinkOutcome(reason), 'failed', reason);
    assert.ok(unsupportedReasonCopy(reason).length > 10);
  }
  assert.match(unsupportedReasonCopy('NOT_FOUND'), /dead or has expired/);
});

test('a PDF the video engine could not read is a file, not an unreachable link', () => {
  assert.equal(plainLinkOutcome(reasonForReadFile('unknown', 'NETWORK_ERROR')), 'file');
  assert.equal(plainLinkOutcome(reasonForReadFile('media', 'NETWORK_ERROR')), 'file');
  // A stream's playlist is never saved as a file, and a protected file stays refused.
  assert.equal(plainLinkOutcome(reasonForReadFile('hls', 'NETWORK_ERROR')), 'failed');
  assert.equal(plainLinkOutcome(reasonForReadFile('media', 'DRM_PROTECTED')), 'failed');
});

test('a picture, font, subtitle or code link is saved as a file; a stream that cannot be saved never is', () => {
  // The engine's verifier calls each of these a "segment resource": not a whole video.
  assert.equal(plainLinkOutcome(reasonForReadFile('unknown', 'UNSUPPORTED_STREAM')), 'file');
  assert.equal(plainLinkOutcome(reasonForReadFile('media', 'UNSUPPORTED_STREAM')), 'file');
  // A manifest saved as a file would be a page of XML, not a video.
  for (const reason of ['UNSUPPORTED_STREAM', 'UNSUPPORTED_FORMAT', 'NO_MEDIA', 'ANALYSIS_FAILED', 'NETWORK_ERROR'] as const) {
    assert.equal(plainLinkOutcome(reasonForReadFile('dash', reason)), 'failed', reason);
  }
  assert.equal(reasonForReadFile('dash', 'DRM_PROTECTED'), 'DRM_PROTECTED');
  // A music playlist in .m3u is kept as the small file it is.
  assert.equal(plainLinkOutcome(reasonForReadFile('hls', 'UNSUPPORTED_FORMAT')), 'file');
  assert.equal(plainLinkOutcome(reasonForReadFile('hls', 'UNSUPPORTED_STREAM')), 'failed');
});
