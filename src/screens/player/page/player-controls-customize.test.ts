/**
 * P8 #692 Customize Controls on the Player: with nothing saved, full screen draws exactly what it drew before P8; stored
 * ids and groups from other versions are handled.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { moveControl, setControlShown, withGroupLayout, type ControlsLayout } from '../../../player/controls-layout.ts';

import {
  CONTROL_GROUPS,
  CONTROL_GROUP_REORDERS,
  arrangedGroup,
  availableControls,
  fullscreenDockButtons,
  fullscreenTopButtons,
  fullscreenVideoButtons,
} from './player-controls-customize.ts';

const NOTHING: ControlsLayout = {};

describe('customize controls: nothing saved is today\'s Player', () => {
  it('draws the full-screen buttons as before', () => {
    assert.deepEqual(fullscreenTopButtons(NOTHING), ['orientation', 'fullscreen']);
    assert.deepEqual(fullscreenVideoButtons(NOTHING), { skipButtons: true, previousNext: true, lock: true });
    assert.deepEqual(fullscreenDockButtons(NOTHING), ['mute', 'speed']);
  });

  it('lists the groups in the sheet\'s order; the fixed places only show or hide', () => {
    assert.deepEqual([...CONTROL_GROUPS], ['fullscreenTop', 'fullscreenVideo', 'fullscreenDock']);
    assert.deepEqual(
      CONTROL_GROUPS.filter((group) => !CONTROL_GROUP_REORDERS[group]),
      ['fullscreenVideo'],
    );
  });
});

describe('customize controls: full screen', () => {
  it('reorders and hides the top bar\'s and the bottom bar\'s buttons', () => {
    const top = moveControl(availableControls('fullscreenTop'), undefined, 'fullscreen', -1)!;
    const dock = setControlShown(availableControls('fullscreenDock'), moveControl(availableControls('fullscreenDock'), undefined, 'speed', -1), 'mute', false);
    const layout = withGroupLayout(withGroupLayout(NOTHING, 'fullscreenTop', top), 'fullscreenDock', dock);
    assert.deepEqual(fullscreenTopButtons(layout), ['fullscreen', 'orientation']);
    assert.deepEqual(fullscreenDockButtons(layout), ['speed']);
    assert.deepEqual(arrangedGroup(layout, 'fullscreenDock'), ['speed', 'mute']);
  });

  it('hides the buttons on the video one by one', () => {
    const available = availableControls('fullscreenVideo');
    let group = setControlShown(available, undefined, 'skipButtons', false);
    assert.deepEqual(fullscreenVideoButtons(withGroupLayout(NOTHING, 'fullscreenVideo', group)), {
      skipButtons: false,
      previousNext: true,
      lock: true,
    });
    group = setControlShown(available, group, 'lock', false);
    group = setControlShown(available, group, 'previousNext', false);
    assert.deepEqual(fullscreenVideoButtons(withGroupLayout(NOTHING, 'fullscreenVideo', group)), {
      skipButtons: false,
      previousNext: false,
      lock: false,
    });
  });

  it('drops a stored button that no longer exists and adds a new one at its default place', () => {
    const layout: ControlsLayout = {
      pageChips: { order: ['lock', 'speed'], hidden: ['lock'] },
      fullscreenDock: { order: ['brightness', 'speed'], hidden: ['brightness'] },
    };
    assert.deepEqual(fullscreenDockButtons(layout), ['mute', 'speed']);
    assert.deepEqual(arrangedGroup(layout, 'fullscreenDock'), ['mute', 'speed']);
  });

  it('is back to today\'s Player after Reset (nothing saved)', () => {
    const layout = withGroupLayout(NOTHING, 'fullscreenTop', setControlShown(availableControls('fullscreenTop'), undefined, 'orientation', false));
    assert.deepEqual(fullscreenTopButtons(layout), ['fullscreen']);
    const reset: ControlsLayout = {};
    assert.deepEqual(fullscreenTopButtons(reset), ['orientation', 'fullscreen']);
  });
});
