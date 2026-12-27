import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cleanWatermark, watermarkAvailability, watermarkRequest, WATERMARK_MAX_TEXT, type WatermarkChoice } from './watermark-plan.ts';

const choice: WatermarkChoice = { text: '  © My\nchannel ', image: null, place: 'topLeft', size: 'large' };
const video = {
  id: 'v',
  mimeType: 'video/mp4',
  container: 'mp4',
  videoCodec: 'video/avc',
  audioCodec: 'audio/mp4a-latm',
  hasAudio: true,
  durationMs: 9_000,
  width: 1920,
  height: 1080,
} as Parameters<typeof watermarkRequest>[0];

test('#683: the words are cleaned and cut by letters', () => {
  assert.equal(cleanWatermark(choice.text), '© My channel');
  assert.equal(Array.from(cleanWatermark('😀'.repeat(80))).length, WATERMARK_MAX_TEXT);
});

test('#683: only a video with a length, and only with words', () => {
  assert.equal(watermarkAvailability(video, choice), 'ok');
  assert.equal(watermarkAvailability(video, { ...choice, text: ' \n' }), 'no-text');
  assert.equal(watermarkAvailability({ ...video, durationMs: null }, choice), 'no-duration');
  assert.equal(watermarkAvailability({ ...video, mimeType: 'audio/mpeg' }, choice), 'audio-source');
});

test('#683: the picture is encoded again, AAC sound is copied, other sound becomes AAC', () => {
  const request = watermarkRequest(video, choice, 'Beach (watermark)');
  assert.deepEqual([request.kind, request.video, request.audio, request.watermarkText, request.watermarkPlace, request.watermarkSize], ['watermark', 'h264', 'copy', '© My channel', 'topLeft', 'large']);
  assert.equal(watermarkRequest({ ...video, audioCodec: 'audio/opus' }, choice, 'x').audio, 'aac');
  assert.equal(watermarkRequest({ ...video, hasAudio: false }, choice, 'x').audio, 'drop');
});

test('#683: a logo stands in place of the words', () => {
  const logo = { ...choice, text: '', image: 'content://media/7' };
  assert.equal(watermarkAvailability(video, logo), 'ok');
  const request = watermarkRequest(video, { ...logo, text: 'left over' }, 'x');
  assert.deepEqual([request.watermarkText, request.watermarkImage], [null, 'content://media/7']);
});
