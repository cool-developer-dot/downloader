import assert from 'node:assert/strict';
import { test } from 'node:test';

import { gaplessNextId, queueRunsOn, type GaplessInput } from './gapless.ts';

const songs = new Set(['a', 'b', 'c']);
const near: GaplessInput = {
  enabled: true,
  isSong: (id) => songs.has(id),
  mediaId: 'a',
  isReady: true,
  positionSeconds: 170,
  durationSeconds: 180,
  queue: ['a', 'b', 'film', 'c'],
  endAction: 'stop',
  held: false,
};

test('#642: the next song waits shortly before the end', () => {
  assert.equal(gaplessNextId(near), 'b');
  assert.equal(gaplessNextId({ ...near, positionSeconds: 100 }), null);
  assert.equal(gaplessNextId({ ...near, durationSeconds: null }), null);
  assert.equal(gaplessNextId({ ...near, isReady: false }), null);
  assert.equal(gaplessNextId({ ...near, enabled: false }), null);
});

test('#642: a video, the end of the queue, and a song alone take the usual way', () => {
  assert.equal(gaplessNextId({ ...near, mediaId: 'b' }), null);
  assert.equal(gaplessNextId({ ...near, mediaId: 'film' }), null);
  assert.equal(gaplessNextId({ ...near, mediaId: 'c' }), null);
  assert.equal(gaplessNextId({ ...near, queue: ['a'] }), null);
  assert.equal(gaplessNextId({ ...near, queue: [] }), null);
});

test('#642: Repeat all goes from the last song to the first, Repeat one stays', () => {
  assert.equal(gaplessNextId({ ...near, mediaId: 'c', endAction: 'repeatAll' }), 'a');
  assert.equal(gaplessNextId({ ...near, endAction: 'repeatOne' }), null);
  assert.equal(gaplessNextId({ ...near, queue: ['a'], endAction: 'repeatAll' }), null);
});

test('#642: an A-B loop, a cancelled "up next" or the sleep timer hold it back', () => {
  assert.equal(gaplessNextId({ ...near, held: true }), null);
});

test('#642: with gapless on, only a queue of songs runs on by itself', () => {
  assert.equal(queueRunsOn(true, ['a', 'b'], 'a'), true);
  assert.equal(queueRunsOn(true, ['a'], 'a'), false);
  assert.equal(queueRunsOn(true, ['a', 'b'], 'x'), false);
  assert.equal(queueRunsOn(false, ['a', 'b'], 'a'), false);
});
