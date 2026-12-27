import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { bindLanguageReader } from '@/localization/translate';

import { formatDay, formatRelativeDate } from './relative-date';

afterEach(() => bindLanguageReader(() => 'en'));

const NOW = new Date('2026-12-26T12:00:00Z');
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

test('how long ago, in the app language', () => {
  assert.equal(formatRelativeDate(ago(0), NOW), 'Just now');
  assert.equal(formatRelativeDate(ago(5), NOW), '5m ago');
  assert.equal(formatRelativeDate(ago(120), NOW), '2h ago');
  assert.equal(formatRelativeDate(ago(60 * 30), NOW), 'Yesterday');
  assert.equal(formatRelativeDate(ago(60 * 24 * 3), NOW), '3d ago');
  assert.equal(formatRelativeDate(ago(60 * 24 * 20), NOW), 'Dec 6');
  bindLanguageReader(() => 'ur');
  assert.equal(formatRelativeDate(ago(60 * 30), NOW), 'کل');
  assert.equal(formatRelativeDate(ago(5), NOW), '5 منٹ پہلے');
});

test('no time: nothing to show', () => {
  assert.equal(formatRelativeDate('soon', NOW), '');
  assert.equal(formatRelativeDate(null, NOW), '');
  assert.equal(formatDay(''), null);
  assert.equal(formatDay('2026-12-26T12:00:00Z'), 'Dec 26, 2026');
});
