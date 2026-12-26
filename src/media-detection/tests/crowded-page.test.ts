/**
 * A page that names far more files than the app keeps for one page, as Wikimedia Commons' category pages do: 200 videos
 * in several qualities each (tester video, 2026-12-13 23:31). Every file was reported, some of them again and again, and
 * each report kept the app busy: the page scrolled, but the tabs and the bottom bar did not answer.
 */
import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';

import { DETECTION_TIMING } from '../constants/media.constants';
import { useMediaDetectionStore } from '../stores';
import { createPipeline, mp4Everywhere, resetPipeline, restoreFetch, stubFetch, type PipelineRig } from './dynamic-detection-pipeline';
import type { FakeElement } from './page-harness';

const PAGE = 'https://gallery.example.org/wiki/Category:Videos';
const ROW = 200;
const QUALITIES = ['240p', '360p', '480p', '720p'];

beforeEach(() => stubFetch(mp4Everywhere()));
afterEach(() => {
  restoreFetch();
  resetPipeline();
});

const fileOf = (video: number, quality: string) => `https://upload.example.org/transcoded/v${video}/v${video}.${quality}.mp4`;

/** Two thumbnails a row, each naming its files in <source> tags; nothing is loaded. */
function mountGallery(rig: PipelineRig, count: number): FakeElement[] {
  return Array.from({ length: count }, (_, i) =>
    rig.harness.appendToBody({
      tag: 'video',
      attrs: { id: `v${i}`, poster: `https://upload.example.org/${i}.jpg` },
      props: { networkState: 0, paused: true },
      rect: { left: 20 + (i % 2) * 180, top: 100 + Math.floor(i / 2) * ROW, width: 160, height: 90 },
      children: QUALITIES.map((quality) => ({ tag: 'source', attrs: { src: fileOf(i, quality), type: 'video/mp4' } })),
    }),
  );
}

function scrollTo(rig: PipelineRig, videos: FakeElement[], y: number) {
  videos.forEach((video, i) => {
    video.rect = { ...video.rect, top: 100 + Math.floor(i / 2) * ROW - y };
  });
  rig.harness.fireWindowEvent('scroll');
}

/** Lets the page run, hands the app what it posts, and returns the files reported, as "video.quality". */
function run(rig: PipelineRig, ms: number): string[] {
  rig.harness.advance(ms);
  const files = rig.harness.messages
    .flatMap((message) => (message.payload.candidates ?? []) as { url: string }[])
    .map(({ url }) => url.split('/').pop()!.replace('.mp4', ''));
  rig.pump();
  return files;
}

const videosOf = (files: string[]) => [...new Set(files.map((file) => Number(file.slice(1).split('.')[0])))].sort((a, b) => a - b);

test('a crowded page reports the videos near the screen, each file once however often the page changes', () => {
  const rig = createPipeline(PAGE);
  mountGallery(rig, 200);
  rig.harness.inject();
  const files = run(rig, 3000);
  assert.deepEqual(videosOf(files), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(files.length, new Set(files).size);

  for (let i = 0; i < 5; i += 1) {
    rig.harness.appendToBody({ tag: 'div' });
    assert.deepEqual(run(rig, 1000), []);
  }
});

test('scrolling a crowded page reports the videos where it stops, and earlier ones again once the app dropped them', () => {
  const rig = createPipeline(PAGE);
  const videos = mountGallery(rig, 200);
  rig.harness.inject();
  run(rig, 3000);

  // A fling: nothing is reported for the videos it passes.
  for (let y = 0; y <= 10_000; y += 1000) {
    scrollTo(rig, videos, y);
    assert.deepEqual(run(rig, 50), []);
  }
  const there = videosOf(run(rig, 1000));
  assert.equal(there.length, 10);
  assert.ok(there.includes(100) && there.includes(105), `the videos on screen, got ${there.join()}`);

  // Still among the files the app keeps: not reported again.
  scrollTo(rig, videos, 0);
  assert.deepEqual(run(rig, 1000), []);

  for (const y of [4000, 7000]) {
    scrollTo(rig, videos, y);
    run(rig, 1000);
  }
  scrollTo(rig, videos, 0);
  assert.deepEqual(videosOf(run(rig, 1000)), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const kept = useMediaDetectionStore.getState().detectedMedia.map((media) => media.url);
  assert.ok(kept.includes(fileOf(0, '480p')), 'the app has the videos on screen');
});

for (const paused of [false, true]) {
  test(`the video opened on a crowded page is offered (${paused ? 'not started yet' : 'playing'})`, async () => {
    const opened = 'https://upload.example.org/transcoded/crossing.480p.mp4';
    const rig = createPipeline(PAGE);
    mountGallery(rig, 200);
    rig.harness.inject();
    run(rig, 3000);
    // Added at the end of the page, over the thumbnails; no media event says so.
    const player = rig.harness.appendToBody({
      tag: 'video',
      attrs: { src: opened },
      props: { currentSrc: opened, paused, videoWidth: 854, videoHeight: 480, readyState: 4, networkState: 1, duration: 470 },
      rect: { left: 0, top: 0, width: 390, height: 560 },
    });
    rig.harness.setIntersection([{ element: player, ratio: 1 }]);
    assert.deepEqual(run(rig, 3000), ['crossing.480p']);

    const offer = await rig.offer();
    assert.ok(offer.ok, `expected an offer, got ${JSON.stringify(offer)}`);
    assert.equal(offer.url, opened);
  });
}

test('a page whose files all fit reports every one of them at once, on screen or not', () => {
  const rig = createPipeline(PAGE);
  const count = DETECTION_TIMING.maxDetectedPerPage / QUALITIES.length;
  mountGallery(rig, count);
  rig.harness.inject();
  assert.equal(new Set(run(rig, 3000)).size, DETECTION_TIMING.maxDetectedPerPage);
});
