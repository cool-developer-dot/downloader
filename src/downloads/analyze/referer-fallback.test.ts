import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { brandSiteAttempts, refererAttempts } from './referer-fallback';

describe('refererAttempts', () => {
  it('tries the link\'s own origin, then the page it came from', () => {
    assert.deepEqual(refererAttempts('https://cdn.example.com/v.mp4', 'https://example.com/watch?id=1#t'), [
      { referer: 'https://cdn.example.com/', origin: 'https://cdn.example.com' },
      { referer: 'https://example.com/watch?id=1', origin: 'https://example.com' },
    ]);
  });

  it('then the company site a shared CDN host is named after (bitmovin-a.akamaihd.net → bitmovin.com)', () => {
    const url = 'https://bitmovin-a.akamaihd.net/content/MI201109210084_1/mpds/f08e80da.mpd';
    assert.deepEqual(refererAttempts(url).map((a) => a.referer), [
      'https://bitmovin-a.akamaihd.net/',
      'https://bitmovin.com/',
      'https://www.bitmovin.com/',
    ]);
    assert.equal(refererAttempts(url)[1]!.origin, 'https://bitmovin.com');
  });

  it('names no company for a host that is not a shared CDN, or a CDN name that is no company', () => {
    assert.deepEqual(brandSiteAttempts('https://dash.akamaized.net/a.mpd').map((a) => a.referer), ['https://dash.com/', 'https://www.dash.com/']);
    assert.deepEqual(brandSiteAttempts('https://media.example.com/a.mp4'), []);
    assert.deepEqual(brandSiteAttempts('https://d1x2y3z4abcd.cloudfront.net/a.mp4'), []);
    assert.deepEqual(brandSiteAttempts('https://dailymotion-vh.akamaihd.net/a.mp4').map((a) => a.origin)[0], 'https://dailymotion.com');
    assert.deepEqual(brandSiteAttempts('https://cdn.akamaized.net/a.mp4'), []);
    assert.deepEqual(brandSiteAttempts('not a url'), []);
  });
});
