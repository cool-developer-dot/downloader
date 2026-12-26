/**
 * P1 — screen 19, the Video player page: the card's size and the strings.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { videoPlayerEn } from '../../../localization/catalogs/videoPlayer.en.ts';
import { videoPlayerUr } from '../../../localization/catalogs/videoPlayer.ur.ts';

import { CARD_DESIGN_RATIO, playerCardSize } from './card-size.ts';

describe('video card size', () => {
  it('is the design card (326 × 169) on the design screen when the picture is unknown or wide', () => {
    assert.deepEqual(playerCardSize(326, null), { width: 326, height: 169 });
    assert.deepEqual(playerCardSize(326, { width: 2400, height: 1000 }), { width: 326, height: 169 });
    assert.equal(CARD_DESIGN_RATIO, 169 / 326);
  });

  it('grows to fit a 16:9 picture without bars, and stops at a square for portrait video', () => {
    assert.deepEqual(playerCardSize(326, { width: 1920, height: 1080 }), { width: 326, height: 183 });
    assert.deepEqual(playerCardSize(326, { width: 1080, height: 1920 }), { width: 326, height: 326 });
  });

  it('copes with nothing to draw in', () => {
    assert.deepEqual(playerCardSize(0, { width: 1920, height: 1080 }), { width: 0, height: 0 });
    assert.deepEqual(playerCardSize(-20, null), { width: 0, height: 0 });
    assert.deepEqual(playerCardSize(326, { width: 0, height: 0 }), { width: 326, height: 169 });
  });
});

describe('Player strings', () => {
  it('has every English string in Urdu, with the same placeholders', () => {
    const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    const english = videoPlayerEn as Record<string, string>;
    const urdu = videoPlayerUr as Record<string, string>;
    assert.deepEqual(Object.keys(urdu).sort(), Object.keys(english).sort());
    for (const [key, text] of Object.entries(english)) {
      assert.ok(urdu[key]?.trim(), `${key} is empty in Urdu`);
      assert.notEqual(urdu[key], text, `${key} is not translated`);
      assert.deepEqual(placeholders(urdu[key]!), placeholders(text), key);
    }
  });
});
