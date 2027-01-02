/** The full-screen seek bar was pushed off the bottom of a sideways screen (client's video, 2 January 2027). */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { PLAYER_DOCK_BOTTOM, PLAYER_DOCK_HEIGHT, PLAYER_STAGE_STYLE, stageBottomInsets } from './stage-layout';

describe('player stage', () => {
  it('can shrink: the card height it had on the page must not stay as its smallest height', () => {
    assert.equal(PLAYER_STAGE_STYLE.flexGrow, 1);
    assert.equal(PLAYER_STAGE_STYLE.flexShrink, 1);
    assert.equal(PLAYER_STAGE_STYLE.flexBasis, 0);
    // `flex: 1` alone means flexShrink 0 in React Native.
    assert.equal('flex' in PLAYER_STAGE_STYLE, false);
  });

  it('moves nothing while the seek bar is hidden', () => {
    assert.deepEqual(stageBottomInsets({ dockVisible: false, dockHeight: 88, oneHand: true }), { controls: null, overlays: null });
  });

  it('keeps subtitles and cards above the seek bar, and the buttons too in one-hand mode', () => {
    assert.deepEqual(stageBottomInsets({ dockVisible: true, dockHeight: 110, oneHand: false }), { controls: null, overlays: 110 });
    assert.deepEqual(stageBottomInsets({ dockVisible: true, dockHeight: 110, oneHand: true }), { controls: 110, overlays: 110 });
  });

  it('keeps the bar touch area above the 48 dp home-gesture strip of a sideways phone', () => {
    assert.ok(PLAYER_DOCK_BOTTOM + 16 + 8 >= 48);
  });

  it('uses the usual height until the seek bar is measured', () => {
    for (const dockHeight of [0, -1, Number.NaN]) {
      assert.equal(stageBottomInsets({ dockVisible: true, dockHeight, oneHand: false }).overlays, PLAYER_DOCK_HEIGHT);
    }
  });
});
