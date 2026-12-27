import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createKeptRows } from './kept-rows';

function setup(first: string[] | null = null) {
  let store = first;
  let clock = 0;
  const state = { reads: 0, changes: 0, answer: ['a', 'b'], release: null as null | (() => void) };
  const kept = createKeptRows<string>({
    read: async () => {
      state.reads += 1;
      const answer = state.answer;
      if (state.release !== null) await new Promise<void>((resolve) => (state.release = resolve));
      return answer;
    },
    saved: { get: () => store, set: (rows) => (store = rows) },
    changed: () => (state.changes += 1),
    now: () => clock,
  });
  return { kept, state, saved: () => store, tick: (ms: number) => (clock += ms) };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('many asks at once read the list once', async () => {
  const { kept, state } = setup();
  const answers = await Promise.all([kept.load(), kept.load(), kept.load()]);
  assert.deepEqual(answers, [['a', 'b'], ['a', 'b'], ['a', 'b']]);
  assert.equal(state.reads, 1);
  await kept.load();
  assert.equal(state.reads, 1);
});

test('an old listing is answered at once, and the lists hear when the new one differs', async () => {
  const { kept, state, saved, tick } = setup(['a']);
  assert.deepEqual(await kept.load(), ['a']);
  await settle();
  assert.equal(state.changes, 1);
  assert.deepEqual(await kept.load(), ['a', 'b']);
  assert.deepEqual(saved(), ['a', 'b']);
  tick(2000);
  await kept.load();
  await settle();
  assert.equal(state.reads, 2);
  assert.equal(state.changes, 1);
});

test('a row deleted while the list is read does not come back', async () => {
  const { kept, state } = setup(['a', 'b']);
  state.release = () => undefined;
  await kept.load();
  kept.keep((row) => row !== 'a');
  state.release();
  await settle();
  assert.deepEqual(kept.current(), ['b']);
  assert.equal(state.changes, 0);
});

test('a failed read keeps what is known, and the next ask tries again', async () => {
  let fail = true;
  let store: string[] | null = ['a'];
  let clock = 0;
  const kept = createKeptRows<string>({
    read: async () => {
      if (fail) throw new Error('no');
      return ['a', 'c'];
    },
    saved: { get: () => store, set: (rows) => (store = rows) },
    changed: () => undefined,
    now: () => clock,
  });
  assert.deepEqual(await kept.load(), ['a']);
  await settle();
  fail = false;
  clock += 1;
  await kept.load();
  await settle();
  assert.deepEqual(kept.current(), ['a', 'c']);
});
