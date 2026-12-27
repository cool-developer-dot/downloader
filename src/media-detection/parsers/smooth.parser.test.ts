import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { classifyMediaUrl } from '../direct-analyzer/media-url';
import { classifyGeneralNetworkResource, nativeNetworkPrefilter } from '../general-media/general-network-resource';
import { classifyFalsePositive, isLikelyMediaSegment } from '../services/false-positive.filter';
import { isDashManifestUrl, isDashMimeType } from './dash.parser';
import { parseProgressiveMediaUrl } from './progressive.parser';
import { isSmoothFragmentUrl, isSmoothManifestUrl, smoothManifestUrl } from './smooth.parser';

const MANIFEST = 'https://demo.example/video/tears-of-steel/tears-of-steel.ism/Manifest';
const FRAGMENT = 'https://demo.example/vod/tears-of-steel.ism/QualityLevels(401000)/Fragments(video=0)';

describe('Smooth Streaming links', () => {
  test('a manifest is one by its path, with or without its manifest name, live or not', () => {
    for (const url of [MANIFEST, `${MANIFEST}?token=1`, 'https://a.test/x.ism/manifest', 'https://a.test/x.isml/Manifest', 'https://a.test/x.ism', 'https://a.test/x.ism/']) {
      assert.equal(isSmoothManifestUrl(url), true, url);
      assert.equal(isDashManifestUrl(url), true, url);
    }
    // The same presentation in another format is that format's.
    for (const url of ['https://a.test/x.ism/.m3u8', 'https://a.test/x.ism/Manifest(format=m3u8-aapl)', 'https://a.test/x.ism/x.mp4', 'https://a.test/prism', 'https://a.test/?v=x.ism', FRAGMENT]) {
      assert.equal(isSmoothManifestUrl(url), false, url);
    }
    assert.equal(isDashMimeType('application/vnd.ms-sstr+xml; charset=utf-8'), true);
  });

  test('a link to the presentation alone is read through its manifest', () => {
    assert.equal(smoothManifestUrl('https://a.test/x.ism'), 'https://a.test/x.ism/Manifest');
    assert.equal(smoothManifestUrl('https://a.test/live.isml/?t=1#f'), 'https://a.test/live.isml/Manifest?t=1#f');
    for (const url of [MANIFEST, 'https://a.test/x.mpd', 'https://a.test/?v=x.ism', 'not a url.ism']) {
      assert.equal(smoothManifestUrl(url), url, url);
    }
  });

  test('its pieces are never a video of their own', () => {
    for (const url of [FRAGMENT, FRAGMENT.replace('(video=0)', '%28video%3D0%29'), FRAGMENT.replace('Fragments', 'FragmentInfo')]) {
      assert.equal(isSmoothFragmentUrl(url), true, url);
      assert.equal(isLikelyMediaSegment(url), true, url);
      assert.equal(classifyMediaUrl(url), null, url);
      assert.equal(nativeNetworkPrefilter({ url, isForMainFrame: false, hasRange: true, accept: '*/*' }).observe, false, url);
      assert.equal(classifyGeneralNetworkResource({ url, isForMainFrame: false, hasRange: true }).acceptForIngest, false, url);
    }
  });

  test('the browser takes a manifest as a stream, though its type is plain XML and whatever folder holds it', () => {
    for (const url of [MANIFEST, 'https://a.test/chunk/fragments/x.ism/Manifest']) {
      assert.equal(nativeNetworkPrefilter({ url, isForMainFrame: false, accept: '*/*' }).observe, true, url);
      assert.equal(classifyGeneralNetworkResource({ url }).family, 'dash', url);
      assert.equal(classifyFalsePositive({ url, mimeType: 'text/xml' }), null, url);
      const candidate = parseProgressiveMediaUrl({ url, pageUrl: 'https://a.test/watch', mimeType: null, detectionSource: 'native_network' });
      assert.deepEqual([candidate?.streamProtocol, candidate?.streamType], ['dash', 'DASH'], url);
    }
    assert.deepEqual(classifyMediaUrl(MANIFEST), { kind: 'dash', strength: 'strong' });
    assert.equal(classifyFalsePositive({ url: 'https://a.test/feed', mimeType: 'text/xml' }), 'blocked_mime');
    assert.equal(classifyFalsePositive({ url: 'https://a.test/a/manifest.mpd', mimeType: 'text/xml' }), null, 'a DASH manifest sent as text/xml');
  });
});
