import assert from 'node:assert/strict';
import { test } from 'node:test';

import { closeScreensOverBrowserPage, isBrowserPagePath, registerBrowserPage } from './browser-page.ts';

test('the Browser page, not its other screens', () => {
  for (const path of ['/browser', '/browser/', '/browser?a=1', { pathname: '/browser' }]) assert.equal(isBrowserPagePath(path), true);
  for (const path of ['/browser/history', '/downloads', '/browsers', null, undefined, {}]) assert.equal(isBrowserPagePath(path), false);
});

test('going to the Browser page closes what lies over it; going anywhere else does not', () => {
  let closed = 0;
  const forget = registerBrowserPage(() => (closed += 1));
  closeScreensOverBrowserPage('/browser/history');
  closeScreensOverBrowserPage('/settings');
  assert.equal(closed, 0);
  closeScreensOverBrowserPage('/browser');
  assert.equal(closed, 1);
  forget();
  closeScreensOverBrowserPage('/browser');
  assert.equal(closed, 1, 'the page is gone');
});

test('a clean-up of an older page never forgets the newer one, and a failing close stops nothing', () => {
  const forgetOld = registerBrowserPage(() => undefined);
  let closed = 0;
  const forgetNew = registerBrowserPage(() => (closed += 1));
  forgetOld();
  closeScreensOverBrowserPage('/browser');
  assert.equal(closed, 1);
  forgetNew();
  const forget = registerBrowserPage(() => {
    throw new Error('gone');
  });
  assert.doesNotThrow(() => closeScreensOverBrowserPage('/browser'));
  forget();
});
