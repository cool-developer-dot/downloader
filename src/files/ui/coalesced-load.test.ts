import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createCoalescedLoad } from './coalesced-load';

const noWait = () => Promise.resolve();

describe('createCoalescedLoad', () => {
  test('changes during a load never stop it from being shown; one more load follows for all of them', async () => {
    let loads = 0;
    const release: (() => void)[] = [];
    const shown: number[] = [];
    const list = createCoalescedLoad(
      () =>
        new Promise<number>((resolve) => {
          const n = ++loads;
          release.push(() => resolve(n));
        }),
      { data: (value) => shown.push(value), error: () => assert.fail('no error expected') },
      noWait,
    );
    void list.run();
    const later = [list.run(), list.run(), list.run()];
    assert.equal(loads, 1, 'one load at a time');
    release[0]!();
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(shown, [1], 'the first answer is shown although the files changed meanwhile');
    assert.equal(loads, 2, 'three changes, one more load');
    release[1]!();
    await Promise.all(later);
    assert.deepEqual(shown, [1, 2]);
  });

  test('a cancelled load reports nothing, and a failed one can be tried again', async () => {
    const seen: string[] = [];
    let fail = true;
    const list = createCoalescedLoad(async () => {
      if (fail) throw new Error('x');
      return 'ok';
    }, { data: (value) => seen.push(value), error: () => seen.push('error') }, noWait);
    await list.run();
    fail = false;
    await list.run();
    const dropped = list.run();
    list.cancel();
    await dropped;
    assert.deepEqual(seen, ['error', 'ok']);
    await list.run();
    assert.deepEqual(seen, ['error', 'ok', 'ok'], 'the screen came back');
  });

  test('a run asked for while the list rests joins the load that is coming', async () => {
    let loads = 0;
    const list = createCoalescedLoad(async () => ++loads, { data: () => undefined, error: () => undefined }, noWait);
    await Promise.all([list.run(), list.run(), list.run()]);
    assert.equal(loads, 2);
  });
});
