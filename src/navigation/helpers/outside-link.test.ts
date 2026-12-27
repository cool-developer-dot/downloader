import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { allowedOutsideLink } from './outside-link.ts';

describe('vidorax:// links from outside', () => {
  test('what the notifications, widgets and shortcuts send still opens', () => {
    for (const link of [
      'vidorax://',
      'vidorax:///',
      'vidorax://downloads',
      'vidorax://library',
      'vidorax://paste-link',
      'vidorax://data-usage',
      'vidorax://watched-links',
      'vidorax://downloads/3f2a9c1e-0b7d-4a51-9b1e-5d2f8c7a6b90',
      'vidorax://player/device%3A1234',
      '/downloads',
    ]) {
      assert.equal(allowedOutsideLink(link), link);
    }
    assert.equal(allowedOutsideLink('vidorax://library/'), 'vidorax://library');
  });

  test('no other screen, and no data for a screen', () => {
    for (const link of [
      'vidorax://remote-control',
      'vidorax://app-lock-disable',
      'vidorax://private',
      'vidorax://pdf-viewer?path=/data/x.pdf',
      'vidorax://site-grabber?url=https://evil.example',
      'vidorax://settings?enable=automation',
      'vidorax://downloads/a/b',
      'vidorax://downloads/..',
      'vidorax://player/..%2Fprivate',
      'javascript:alert(1)',
      'intent://x',
    ]) {
      assert.equal(allowedOutsideLink(link), null, link);
    }
    assert.equal(allowedOutsideLink('vidorax://library?x=1#y'), 'vidorax://library');
  });

  test('a link made to freeze the app is dropped at once', () => {
    const started = Date.now();
    for (const n of [100, 400, 100_000]) {
      assert.equal(allowedOutsideLink(`vidorax://player/${'%C3'.repeat(n)}`), null);
      assert.equal(allowedOutsideLink(`vidorax://library?a=${'%C3'.repeat(n)}`), n > 300 ? null : 'vidorax://library');
    }
    assert.ok(Date.now() - started < 500);
  });
});
