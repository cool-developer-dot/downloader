import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nextFailureThrottle, resolveAttemptPolicy } from './app-lock-throttle.ts';

const delay = (channel: 'pin' | 'recovery', attempt: number) =>
  nextFailureThrottle({ channel, previousAttempts: attempt - 1, now: 0 }).delayMs / 1000;

test('wrong PINs: four free, then longer and longer waits', () => {
  assert.deepEqual([1, 4, 5, 6, 7, 9, 10, 11, 500].map((n) => delay('pin', n)), [0, 0, 10, 20, 30, 30, 300, 300, 300]);
});

test('the recovery code never waits longer than 30 seconds', () => {
  assert.deepEqual([4, 5, 6, 7, 10, 500].map((n) => delay('recovery', n)), [0, 10, 20, 30, 30, 30]);
});

test('nothing is checked while the wait runs', () => {
  const policy = (now: number) => resolveAttemptPolicy({ channel: 'pin', failedAttempts: 10, now, retryAfter: 300_000 });
  assert.equal(policy(299_999).blocked, true);
  assert.equal(policy(300_000).blocked, false);
});
