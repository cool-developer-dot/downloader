import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { chipRow } from './chip-row';

const edges = (widths: number[], row: ReturnType<typeof chipRow>) =>
  widths.map((width, index) => [row.centers[index]! - (width * row.scale) / 2, row.centers[index]! + (width * row.scale) / 2] as const);

describe('the label rows of the last welcome page', () => {
  test('labels of different widths stand side by side, centered', () => {
    const widths = [104, 129, 83];
    const row = chipRow(widths, 338, 8);
    const sides = edges(widths, row);
    assert.equal(row.scale, 1);
    assert.equal(sides[0]![0], -sides[2]![1]);
    assert.equal(sides[1]![0] - sides[0]![1], 8);
    assert.equal(sides[2]![0] - sides[1]![1], 8);
  });

  test('a row that is too wide shrinks to the space instead of overlapping or leaving the screen', () => {
    const widths = [150, 180, 120];
    const row = chipRow(widths, 338, 8);
    const sides = edges(widths, row);
    assert.ok(row.scale < 1);
    assert.ok(sides[0]![0] >= -169.001 && sides[2]![1] <= 169.001);
    assert.ok(sides[1]![0] > sides[0]![1] && sides[2]![0] > sides[1]![1]);
  });

  test('nothing to place', () => {
    assert.deepEqual(chipRow([], 338, 8), { centers: [], scale: 1 });
  });
});
