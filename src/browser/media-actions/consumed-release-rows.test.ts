import assert from 'node:assert/strict';
import { test } from 'node:test';

import { newlyEndedWithoutFile } from './consumed-release-rows';

const running = { status: 'DOWNLOADING', errorCode: null };

test('a download that has just failed, for whatever reason, is reported once', () => {
  // NETWORK: the website stopped answering; the page must offer its video again, not stay silent.
  for (const errorCode of ['NETWORK', 'SOURCE_EXPIRED', 'HTTP_403', 'NO_SPACE', null]) {
    const failed = { status: 'FAILED', errorCode };
    assert.deepEqual(newlyEndedWithoutFile({ a: failed }, { a: running }), ['a']);
    assert.deepEqual(newlyEndedWithoutFile({ a: { ...failed } }, { a: failed }), []);
  }
});

test('a cancelled download is reported, and a retried one that fails again is reported again', () => {
  const failed = { status: 'FAILED', errorCode: 'NETWORK' };
  assert.deepEqual(newlyEndedWithoutFile({ a: { status: 'CANCELLED' } }, { a: running }), ['a']);
  assert.deepEqual(newlyEndedWithoutFile({ a: running }, { a: failed }), []);
  assert.deepEqual(newlyEndedWithoutFile({ a: failed }, { a: running }), ['a']);
});

test('finished, running, unchanged and duplicate downloads are not reported', () => {
  const failed = { status: 'FAILED', errorCode: 'NETWORK' };
  assert.deepEqual(newlyEndedWithoutFile({ a: { status: 'COMPLETED' } }, { a: running }), []);
  assert.deepEqual(newlyEndedWithoutFile({ a: { status: 'FAILED', errorCode: 'DUPLICATE' } }, { a: running }), []);
  assert.deepEqual(newlyEndedWithoutFile({ a: failed, b: running }, { a: failed, b: running }), []);
});
