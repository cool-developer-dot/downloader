/**
 * A page with a video box per thumbnail whose opened video plays in a player added at the end of the page, as
 * Wikimedia Commons' category pages do (tester video, 2026-12-13): with 12 or more thumbnails the player was past the
 * videos tracked, a thumbnail was "the current video", and the bar ended on "This video can't be downloaded".
 */
import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';

import { generalPageMediaContextStore } from '../general-media/general-page-context';
import { createPipeline, mp4Everywhere, resetPipeline, restoreFetch, stubFetch, type PipelineRig } from './dynamic-detection-pipeline';

const PAGE = 'https://gallery.example.org/wiki/Category:Videos';
const OPENED = 'https://upload.example.org/transcoded/crossing.480p.mp4';

beforeEach(() => stubFetch(mp4Everywhere()));
afterEach(() => {
  restoreFetch();
  resetPipeline();
});

function mountThumbnails(rig: PipelineRig, count: number) {
  const thumbnails = Array.from({ length: count }, (_, i) =>
    rig.harness.appendToBody({
      tag: 'video',
      attrs: { id: `player_${i}_placeholder`, disabled: '', poster: `https://upload.example.org/${i}.jpg` },
      props: { networkState: 0, paused: true },
      rect: { left: 20 + (i % 2) * 180, top: 100 + Math.floor(i / 2) * 200, width: 160, height: 90 },
    }),
  );
  rig.harness.setIntersection(thumbnails.map((element, i) => ({ element, ratio: i < 6 ? 1 : 0 })));
  return thumbnails;
}

function openPlayer(rig: PipelineRig, paused: boolean) {
  const video = rig.harness.appendToBody({
    tag: 'video',
    attrs: { src: OPENED },
    props: { currentSrc: OPENED, paused, videoWidth: 854, videoHeight: 480, readyState: 4, networkState: 1, duration: 470 },
    rect: { left: 0, top: 0, width: 390, height: 560 },
  });
  rig.harness.setIntersection([{ element: video, ratio: 1 }]);
  rig.harness.fireMediaEvent(video, 'loadedmetadata');
  if (!paused) rig.harness.fireMediaEvent(video, 'play');
  return video;
}

for (const count of [5, 12, 40, 500]) {
  for (const paused of [false, true]) {
    test(`the opened video is offered on a page of ${count} thumbnails (${paused ? 'not started yet' : 'playing'})`, async () => {
      const rig = createPipeline(PAGE);
      mountThumbnails(rig, count);
      rig.harness.inject();
      rig.tick(3000);
      openPlayer(rig, paused);
      rig.tick(3000);

      assert.equal(generalPageMediaContextStore.get('tab-1')?.activeVideoCurrentSrc, OPENED);
      const offer = await rig.offer();
      assert.ok(offer.ok, `expected an offer, got ${JSON.stringify(offer)}`);
      assert.equal(offer.url, OPENED);
    });
  }
}

test('a large box with no video in it gives way to a smaller player that has one', () => {
  const rig = createPipeline(PAGE);
  const box = rig.harness.appendToBody({
    tag: 'video',
    props: { networkState: 0, paused: true },
    rect: { left: 0, top: 290, width: 390, height: 220 },
  });
  const player = rig.harness.appendToBody({
    tag: 'video',
    attrs: { src: OPENED },
    props: { currentSrc: OPENED, paused: true, videoWidth: 854, videoHeight: 480, networkState: 1 },
    rect: { left: 0, top: 520, width: 390, height: 220 },
  });
  rig.harness.inject();
  rig.harness.setIntersection([
    { element: box, ratio: 1 },
    { element: player, ratio: 1 },
  ]);
  rig.tick(3000);
  assert.equal(generalPageMediaContextStore.get('tab-1')?.activeVideoCurrentSrc, OPENED);
});
