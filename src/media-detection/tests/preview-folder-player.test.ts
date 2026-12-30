/**
 * Client video 2026-12-30: samplelib.com/sample-mp4.html lists 18 small players whose files live in a folder named
 * `/preview/` (the full files, not teasers). They played, and the bar said "Detecting video" for ever.
 */
import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';

import { generalPageMediaContextStore } from '../general-media/general-page-context';
import { createPipeline, mp4Everywhere, resetPipeline, restoreFetch, stubFetch, type PipelineRig } from './dynamic-detection-pipeline';

const PAGE = 'https://samplelib.com/sample-mp4.html';
const file = (name: string) => `https://samplelib.com/preview/mp4/${name}.mp4`;
const NAMES = ['sample-5s', 'sample-10s-360p', 'sample-15s', 'sample-30s'];

beforeEach(() => stubFetch(mp4Everywhere()));
afterEach(() => {
  restoreFetch();
  resetPipeline();
});

/**
 * The list as a phone draws it: 216 x 122 CSS px players, nothing loaded before a tap (`preload="none"`), each in a card
 * of its own with the site's download link.
 */
function mountList(rig: PipelineRig, link = (name: string) => `https://samplelib.com/mp4/${name}.mp4`) {
  return NAMES.map((name, i) => {
    const card = rig.harness.appendToBody({
      tag: 'div',
      children: [
        {
          tag: 'div',
          children: [
            {
              tag: 'video',
              attrs: {
                src: `/preview/mp4/${name}.mp4`,
                class: 'video-thumbnail',
                controls: '',
                preload: 'none',
                poster: `/preview/mp4/${name}.jpg`,
                controlsList: 'nodownload',
              },
              props: {
                src: file(name), currentSrc: '', networkState: 0, readyState: 0,
                paused: true, muted: false, controls: true, videoWidth: 0, videoHeight: 0,
              },
              rect: { left: 72, top: 60 + i * 236, width: 216, height: 122 },
            },
          ],
        },
        { tag: 'div', children: [{ tag: 'a', attrs: { href: link(name), download: '' }, props: { href: link(name) } }] },
      ],
    });
    return card.querySelector('video')!;
  });
}

function play(rig: PipelineRig, video: ReturnType<typeof mountList>[number], name: string, props: Record<string, unknown> = {}) {
  Object.assign(video, {
    currentSrc: file(name), networkState: 2, readyState: 4, paused: false, videoWidth: 1920, videoHeight: 1080, ...props,
  });
  rig.harness.setIntersection([{ element: video, ratio: 1 }]);
  rig.harness.fireMediaEvent(video, 'play');
  rig.harness.fireMediaEvent(video, 'loadedmetadata');
  rig.tick();
}

test('a small player the user started is offered although its file is in a folder named "preview"', async () => {
  const rig = createPipeline(PAGE);
  const videos = mountList(rig);
  rig.harness.inject();
  rig.tick();
  for (const i of [0, 1]) {
    play(rig, videos[i]!, NAMES[i]!, { videoWidth: 640, videoHeight: 360 });
    const offer = await rig.offer();
    assert.ok(offer.ok, `${NAMES[i]}: ${JSON.stringify(offer)}`);
    assert.equal(offer.url, file(NAMES[i]!));
    Object.assign(videos[i]!, { paused: true });
    rig.harness.fireMediaEvent(videos[i]!, 'pause');
    rig.tick();
  }
});

const originalFile = () => generalPageMediaContextStore.getActive()?.activeVideoOriginalFile;

test('the full file its own card offers is known for each player', () => {
  const rig = createPipeline(PAGE);
  const videos = mountList(rig);
  rig.harness.inject();
  for (const i of [0, 2]) {
    play(rig, videos[i]!, NAMES[i]!);
    assert.equal(originalFile(), `https://samplelib.com/mp4/${NAMES[i]}.mp4`);
    Object.assign(videos[i]!, { paused: true });
    rig.harness.fireMediaEvent(videos[i]!, 'pause');
  }
});

test('a download link to another file, or on another site, is not taken for it', () => {
  for (const link of [
    () => 'https://samplelib.com/mp4/other.mp4',
    (name: string) => `https://ads.example.com/mp4/${name}.mp4`,
    (name: string) => file(name),
  ]) {
    const rig = createPipeline(PAGE);
    const videos = mountList(rig, link);
    rig.harness.inject();
    play(rig, videos[0]!, NAMES[0]!);
    assert.equal(originalFile(), null);
    resetPipeline();
  }
});

test('it is still offered after it was played to its end', async () => {
  const rig = createPipeline(PAGE);
  const videos = mountList(rig);
  rig.harness.inject();
  play(rig, videos[0]!, NAMES[0]!);
  Object.assign(videos[0]!, { paused: true, ended: true });
  rig.harness.fireMediaEvent(videos[0]!, 'pause');
  rig.harness.fireMediaEvent(videos[0]!, 'ended');
  rig.tick();
  const offer = await rig.offer();
  assert.ok(offer.ok, JSON.stringify(offer));
  assert.equal(offer.url, file(NAMES[0]!));
});

test('it is offered when the user watches it without sound', async () => {
  const rig = createPipeline(PAGE);
  const videos = mountList(rig);
  rig.harness.inject();
  play(rig, videos[2]!, NAMES[2]!, { muted: true });
  const offer = await rig.offer();
  assert.ok(offer.ok, JSON.stringify(offer));
  assert.equal(offer.url, file(NAMES[2]!));
});

test('a muted teaser that plays by itself from a "preview" folder is still not offered', async () => {
  const rig = createPipeline('https://videos.example.com/latest');
  const src = 'https://cdn.example.com/preview/123.mp4';
  const video = rig.harness.appendToBody({
    tag: 'video',
    attrs: { src, muted: '', autoplay: '', loop: '' },
    props: { currentSrc: src, networkState: 2, readyState: 4, paused: false, muted: true, videoWidth: 640, videoHeight: 360 },
    rect: { left: 0, top: 60, width: 380, height: 214 },
  });
  rig.harness.inject();
  rig.harness.setIntersection([{ element: video, ratio: 1 }]);
  rig.harness.fireMediaEvent(video, 'play');
  rig.tick();
  const offer = await rig.offer();
  assert.ok(!offer.ok, JSON.stringify(offer));
});
