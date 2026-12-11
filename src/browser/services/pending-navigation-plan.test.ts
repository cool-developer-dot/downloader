import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { PENDING_PAGE_WAIT_MS, planPendingNavigation } from './pending-navigation-plan';

const base = { targetExists: true, targetHasController: true, waitedMs: 0 };

describe('a parked address always loads (typed in Search, tester video 2026-12-11)', () => {
  test('its tab has a page: load it there', () => {
    assert.equal(planPendingNavigation(base).kind, 'load-target');
  });

  test('its tab has no page yet: mount it and wait a little', () => {
    assert.equal(planPendingNavigation({ ...base, targetHasController: false, waitedMs: 200 }).kind, 'mount-and-wait');
  });

  test('its tab never brings a page up: open the address in a new tab instead of waiting for good', () => {
    assert.equal(
      planPendingNavigation({ ...base, targetHasController: false, waitedMs: PENDING_PAGE_WAIT_MS }).kind,
      'new-tab',
    );
  });

  test('its tab is gone: a new tab, never dropped and never over the page in front', () => {
    assert.equal(planPendingNavigation({ ...base, targetExists: false }).kind, 'new-tab');
    assert.equal(planPendingNavigation({ ...base, targetExists: false, targetHasController: false }).kind, 'new-tab');
  });
});
