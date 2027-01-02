import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { buildV2EnqueueRequest } from '@/downloads/v2/enqueue-request';
import { PAGE_URL, qualityOption, requestContext } from '@/downloads/v2/test-fixtures';

import { audioSourceOption, withExtractedAudio } from './extracted-audio';
import { selectDefaultQualityOption } from './normalize';
import type { DownloadQualityOption } from './types';

/** The client's Dailymotion video: three qualities, each with its sound inside. */
function hls(height: number, overrides: Partial<DownloadQualityOption> = {}): DownloadQualityOption {
  return qualityOption({
    id: `hls-${height}`,
    label: `${height}p`,
    sourceUrl: `https://cdn.example/v/${height}/index.m3u8`,
    width: Math.round((height * 16) / 9),
    height,
    streamType: 'HLS',
    isHls: true,
    isProgressive: false,
    container: 'hls',
    mimeType: 'application/vnd.apple.mpegurl',
    hasAudio: null,
    ...overrides,
  });
}

function request(option: DownloadQualityOption) {
  const decision = buildV2EnqueueRequest({ option, title: 'Talk', pageUrl: PAGE_URL, thumbnailUrl: null, requestContext: requestContext() });
  assert.ok(decision.ok, JSON.stringify(decision));
  return decision.request;
}

const DAILYMOTION = [hls(720), hls(480), hls(288)];

describe('Audio only of a video', () => {
  test('a stream with its sound inside gets an audio row, never the default', () => {
    const options = withExtractedAudio(DAILYMOTION);
    const audio = options.filter((option) => option.isAudioOnly);
    assert.equal(audio.length, 1);
    assert.equal(audio[0]?.sourceUrl, 'https://cdn.example/v/480/index.m3u8');
    assert.equal(audio[0]?.estimatedFileSize, null);
    assert.equal(selectDefaultQualityOption(options)?.id, 'hls-720');
  });

  test('takes the smallest quality from 480p up, by the short side, else the largest', () => {
    assert.equal(audioSourceOption([hls(1080), hls(720), hls(360)])?.id, 'hls-720');
    assert.equal(audioSourceOption([hls(360), hls(240)])?.id, 'hls-360');
    const upright = [hls(1280, { width: 720 }), hls(640, { width: 360 })];
    assert.equal(audioSourceOption(upright)?.id, 'hls-1280');
  });

  test('a quality with its own audio file wins: only that file is downloaded', () => {
    const split = qualityOption({ id: 'split', audioSourceUrl: 'https://cdn.example/a.m4a', hasAudio: false });
    assert.equal(audioSourceOption([hls(480), split])?.id, 'split');
    const sent = request(withExtractedAudio([split]).at(-1)!);
    assert.equal(sent.kind, 'split');
    assert.deepEqual(sent.variant, { audioOnly: true });
  });

  test('nothing is added for a live stream, a silent video or an offer with its own audio', () => {
    const own = qualityOption({ id: 'song', isAudioOnly: true });
    for (const options of [[hls(720, { isLive: true })], [qualityOption({ hasAudio: false })], [hls(720), own], []]) {
      assert.equal(withExtractedAudio(options), options);
    }
  });

  test('the engine is asked for the sound of that stream, and the video request stays as it was', () => {
    const audio = request(withExtractedAudio(DAILYMOTION).at(-1)!);
    assert.equal(audio.kind, 'hls');
    assert.deepEqual(audio.variant, { maxHeight: 480, audioOnly: true });
    assert.deepEqual(request(DAILYMOTION[1]!).variant, { maxHeight: 480 });
  });

  test('a plain video file works the same way', () => {
    const audio = request(withExtractedAudio([qualityOption()]).at(-1)!);
    assert.equal(audio.kind, 'progressive');
    assert.deepEqual(audio.variant, { audioOnly: true });
    assert.equal(request(qualityOption()).variant, undefined);
  });
});
