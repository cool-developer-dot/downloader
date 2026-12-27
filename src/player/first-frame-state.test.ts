import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { hasNothingToPlay, isSoundOnlyWebm, hasOnlyUndecodableVideo, revealsWithoutFirstFrame } from './first-frame-state.ts';

describe('a file whose video this device cannot decode (F4)', () => {
  it('is unsupported when every video track says so', () => {
    // A kept .mpg/.vob on a phone without an MPEG-2 decoder: ExoPlayer is ready but paints nothing.
    assert.equal(hasOnlyUndecodableVideo([{ isSupported: false }]), true);
    assert.equal(hasOnlyUndecodableVideo([{ isSupported: false }, { isSupported: false }]), true);
  });

  it('plays when any video track decodes, and never guesses without an answer', () => {
    assert.equal(hasOnlyUndecodableVideo([{ isSupported: false }, { isSupported: true }]), false);
    assert.equal(hasOnlyUndecodableVideo([{ isSupported: true }]), false);
    assert.equal(hasOnlyUndecodableVideo([{}]), false, 'iOS reports no support flag');
    assert.equal(hasOnlyUndecodableVideo([]), false, 'no tracks yet (or audio only)');
    assert.equal(hasOnlyUndecodableVideo(null), false);
  });

  it('an audio file is still revealed without a frame', () => {
    assert.equal(revealsWithoutFirstFrame('audio/mpeg'), true);
    assert.equal(revealsWithoutFirstFrame('video/mpeg'), false);
  });
});

describe('a phone file with nothing the player can show or hear (formats guide)', () => {
  const local = { remote: false, videoTracks: [] as unknown[], audioTracks: [] as unknown[] };

  it('is unsupported when a video file has no readable video track (ProRes, DNxHD, FFV1 in MOV/MKV)', () => {
    assert.equal(hasNothingToPlay({ ...local, mimeType: 'video/quicktime' }), true);
    assert.equal(hasNothingToPlay({ ...local, mimeType: 'video/x-matroska', audioTracks: [{}] }), true);
  });

  it('is unsupported when a file of unknown type has no track at all', () => {
    assert.equal(hasNothingToPlay({ ...local, mimeType: null }), true);
  });

  it('never refuses an audio file for an empty list: MP3, FLAC, Opus, OGG and AMR tracks have no id, so none is listed', () => {
    for (const mimeType of ['audio/mpeg', 'audio/flac', 'audio/opus', 'audio/ogg', 'application/ogg', 'audio/amr', ' Audio/MPEG ']) {
      assert.equal(hasNothingToPlay({ ...local, mimeType }), false, mimeType);
    }
  });

  it('plays a WebM that holds only sound', () => {
    assert.equal(hasNothingToPlay({ ...local, mimeType: 'video/webm', audioTracks: [{}] }), false);
    assert.equal(hasNothingToPlay({ ...local, mimeType: 'video/webm' }), true);
    assert.equal(isSoundOnlyWebm({ mimeType: 'video/webm', videoTracks: [{}], audioTracks: [{}] }), false);
  });

  it('plays an audio file with a track, and any file with a video track', () => {
    assert.equal(hasNothingToPlay({ ...local, mimeType: 'audio/mpeg', audioTracks: [{}] }), false);
    assert.equal(hasNothingToPlay({ ...local, mimeType: 'video/mp4', videoTracks: [{}] }), false);
  });

  it('never judges a stream, or tracks it was not told about', () => {
    assert.equal(hasNothingToPlay({ ...local, remote: true, mimeType: 'video/mp4' }), false);
    assert.equal(hasNothingToPlay({ remote: false, mimeType: 'video/mp4', videoTracks: undefined, audioTracks: [] }), false);
  });
});
