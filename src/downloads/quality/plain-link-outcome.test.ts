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
