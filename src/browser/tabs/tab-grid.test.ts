import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { dropInOrder, mergeShownOrder, moveInOrder, slotAt, slotOrigin, type GridShape } from './tab-grid';

const LTR: GridShape = { columns: 3, cellWidth: 120, cellHeight: 80, rtl: false };
const RTL: GridShape = { ...LTR, rtl: true };
const order = ['a', 'b', 'c', 'd', 'e'];

describe('slots of the tab grid', () => {
  test('a slot is drawn where a tile on it is found again, in both directions', () => {
    for (const shape of [LTR, RTL]) {
      for (let slot = 0; slot < 10; slot += 1) {
        const { x, y } = slotOrigin(slot, shape);
        assert.equal(slotAt(x, y, shape, 0, 9), slot);
      }
    }
    assert.deepEqual(slotOrigin(4, LTR), { x: 120, y: 80 });
    assert.deepEqual(slotOrigin(0, RTL), { x: 240, y: 0 });
  });

  test('a tile takes the slot it covers most: across, down and diagonally', () => {
    assert.equal(slotAt(59, 0, LTR, 0, 9), 0);
    assert.equal(slotAt(61, 0, LTR, 0, 9), 1);
    assert.equal(slotAt(0, 41, LTR, 0, 9), 3);
    assert.equal(slotAt(230, 85, LTR, 0, 9), 5);
  });

  test('never outside the allowed slots, however far the finger goes', () => {
    assert.equal(slotAt(-500, -500, LTR, 0, 4), 0);
    assert.equal(slotAt(9000, 9000, LTR, 0, 4), 4);
    assert.equal(slotAt(0, 0, LTR, 2, 4), 2, 'an unpinned tab stays after the pinned ones');
    assert.equal(slotAt(0, 0, { ...LTR, cellWidth: 0 }, 1, 4), 1, 'before the grid is measured');
  });
});

describe('the order a drop leaves', () => {
  test('forward, backward, in place, unknown', () => {
    assert.deepEqual(dropInOrder(order, 'a', 3, {}), ['b', 'c', 'd', 'a', 'e']);
    assert.deepEqual(dropInOrder(order, 'e', 1, {}), ['a', 'e', 'b', 'c', 'd']);
    assert.deepEqual(dropInOrder(order, 'c', 2, {}), order);
    assert.deepEqual(dropInOrder(order, 'x', 2, {}), order);
    assert.deepEqual(moveInOrder(order, 'x', 2), order);
  });

  const group = { b: 'g', c: 'g', d: 'g' };

  test('inside its group a tab changes place there', () => {
    assert.deepEqual(dropInOrder(order, 'b', 3, group), ['a', 'c', 'd', 'b', 'e']);
    assert.deepEqual(dropInOrder(order, 'd', 1, group), ['a', 'd', 'b', 'c', 'e']);
  });

  test('taken out of its group, the whole group moves', () => {
    assert.deepEqual(dropInOrder(order, 'c', 0, group), ['b', 'c', 'd', 'a', 'e']);
    assert.deepEqual(dropInOrder(order, 'c', 4, group), ['a', 'e', 'b', 'c', 'd']);
  });

  test('dropped into another group, a tab goes past it instead of splitting it', () => {
    assert.deepEqual(dropInOrder(order, 'a', 1, group), ['b', 'c', 'd', 'a', 'e']);
    assert.deepEqual(dropInOrder(order, 'e', 3, group), ['a', 'e', 'b', 'c', 'd']);
    const two = { a: 'x', b: 'x', d: 'y', e: 'y' };
    assert.deepEqual(dropInOrder(order, 'a', 3, two), ['c', 'd', 'e', 'a', 'b']);
  });

  test('a filtered view reorders its own tabs and leaves the others where they are', () => {
    assert.deepEqual(mergeShownOrder(order, ['e', 'b', 'd']), ['a', 'e', 'c', 'b', 'd']);
    assert.deepEqual(mergeShownOrder(order, order), order);
  });
});
