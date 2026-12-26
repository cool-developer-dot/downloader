import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { opensInTabsBelow, setTabsInFront } from './tabs-in-front.ts';

afterEach(() => setTabsInFront(true));

test('with the tabs in front, every screen opens the usual way', () => {
  assert.equal(opensInTabsBelow('/settings/security'), false);
});

test('from a screen over the tabs, a tab screen opens in the tabs below', () => {
  setTabsInFront(false);
  assert.equal(opensInTabsBelow('/settings/security'), true);
  assert.equal(opensInTabsBelow('/files/two-folders?left=a'), true);
  assert.equal(opensInTabsBelow({ pathname: '/downloads/history', params: { a: '1' } }), true);
});

test('other screens over the tabs are pushed as before', () => {
  setTabsInFront(false);
  assert.equal(opensInTabsBelow('/player/settings'), false);
  assert.equal(opensInTabsBelow('/app-lock-setup'), false);
  assert.equal(opensInTabsBelow('/files-of-old'), false);
  assert.equal(opensInTabsBelow(null), false);
});
