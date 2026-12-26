/**
 * A gallery page's candidates (Wikimedia Commons: each video in 6 or more qualities) are looked at by some 50 checks
 * each. With an address parsed anew by every check the phone was busy for 25 seconds, and the video that was playing
 * was offered only after it had ended (found on a Galaxy A17, 2026-12-24).
 */
import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';

import { canonicalizeObservedMediaUrl } from '../general-media/playback-media-evidence';
import { useMediaDetectionStore } from '../stores';
import { forgetParsedUrls, parseUrl, resolveHref } from '../utils/parsed-url';
import { normalizeMediaUrl } from '../utils/url';
import { createPipeline, mp4Everywhere, resetPipeline, restoreFetch, stubFetch } from './dynamic-detection-pipeline';

const RealURL = globalThis.URL;
let parses = 0;

beforeEach(() => {
  stubFetch(mp4Everywhere());
  parses = 0;
  globalThis.URL = class extends RealURL {
    constructor(url: string | URL, base?: string | URL) {
      super(url, base);
      parses += 1;
    }
  } as typeof URL;
});
afterEach(() => {
  globalThis.URL = RealURL;
  restoreFetch();
  resetPipeline();
});

test('a gallery of 20 videos in 6 qualities does not parse the same addresses over and over', () => {
  const rig = createPipeline('https://gallery.example.org/wiki/Category:Videos');
  for (let i = 0; i < 20; i += 1) {
    rig.harness.appendToBody({
      tag: 'video',
      attrs: { id: `v${i}`, poster: `https://upload.example.org/${i}.jpg` },
      props: { networkState: 0, paused: true },
      rect: { left: 20, top: 100 + i * 200, width: 160, height: 90 },
      children: [144, 240, 360, 480, 720, 1080].map((height) => ({
        tag: 'source',
        attrs: { src: `https://upload.example.org/transcoded/${i}/video-${i}.${height}p.webm`, type: 'video/webm' },
      })),
    });
  }
  rig.harness.inject();
  parses = 0;
  rig.tick(3000);
  assert.ok(parses > 0, 'the page reported its videos');
  assert.ok(parses < 1500, `expected far fewer than the 10,000 of before, got ${parses}`);
});

test('scrolling a gallery does not parse the addresses of its candidates again', () => {
  const rig = createPipeline('https://gallery.example.org/wiki/Category:Videos');
  const videos = Array.from({ length: 16 }, (_, i) =>
    rig.harness.appendToBody({
      tag: 'video',
      attrs: { id: `v${i}` },
      props: { networkState: 0, paused: true },
      rect: { left: 20, top: 100 + i * 200, width: 160, height: 90 },
      children: [240, 360, 480, 720, 1080].map((height) => ({
        tag: 'source',
        attrs: { src: `https://upload.example.org/transcoded/${i}/video-${i}.${height}p.webm`, type: 'video/webm' },
      })),
    }),
  );
  rig.harness.inject();
  rig.tick(3000);
  rig.selected();
  assert.equal(useMediaDetectionStore.getState().detectedMedia.length, 80);

  parses = 0;
  for (let stop = 1; stop <= 10; stop += 1) {
    videos.forEach((video, i) => {
      video.rect = { ...video.rect, top: 100 + i * 200 - stop * 200 };
    });
    rig.harness.fireWindowEvent('scroll');
    rig.tick(1000);
    rig.selected();
  }
  // Every selection accounts for all 80 candidates; it was over 300 parses for each of the stops.
  assert.ok(parses < 100, `expected next to none, got ${parses}`);
});

test('a shared address stays as it was: the changing helpers work on their own copy', () => {
  const ranged = 'https://cdn.example.org/clip.mp4?sig=a&bytestart=0&byteend=99';
  assert.equal(canonicalizeObservedMediaUrl(ranged), 'https://cdn.example.org/clip.mp4?sig=a');
  assert.equal(parseUrl(ranged).searchParams.get('byteend'), '99');
  assert.equal(canonicalizeObservedMediaUrl(ranged), 'https://cdn.example.org/clip.mp4?sig=a');

  assert.equal(normalizeMediaUrl('https://cdn.example.org/a.mp4?q=1#t=5'), 'https://cdn.example.org/a.mp4?q=1');
  assert.equal(normalizeMediaUrl('https://cdn.example.org/a.mp4#'), 'https://cdn.example.org/a.mp4');
  assert.equal(parseUrl('https://cdn.example.org/a.mp4?q=1#t=5').hash, '#t=5');
});

test('same answers as new URL(), invalid addresses included; nothing is kept after the page is left', () => {
  const page = 'https://a.example.org/wiki/Page';
  for (const url of ['https://b.example.org/x y.mp4', '//c.example.org/v.mp4', '../v.mp4', '?v=2', 'HTTPS://D.example.org']) {
    assert.equal(resolveHref(url, page), new RealURL(url, page).href);
  }
  assert.throws(() => parseUrl('not an address'));
  assert.throws(() => resolveHref('https://', page));

  const first = parseUrl(page);
  assert.equal(parseUrl(page), first);
  forgetParsedUrls();
  assert.notEqual(parseUrl(page), first);
});
