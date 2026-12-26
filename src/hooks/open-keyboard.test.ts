import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

import { AFTER_WINDOW_FOCUS_MS, KEYBOARD_CHECK_MS, MAX_ATTEMPTS, openKeyboard, WINDOW_FOCUS_FALLBACK_MS } from './open-keyboard';

/** A phone whose Modal window gets the focus only when `window()` is called; focus() before that opens nothing. */
function phone() {
  const state = { focused: false, keyboard: false, windowReady: false, focusCalls: 0 };
  const windowListeners = new Set<() => void>();
  const shownListeners = new Set<() => void>();
  const stop = openKeyboard({
    field: () => ({
      isFocused: () => state.focused,
      blur: () => {
        state.focused = false;
      },
      focus: () => {
        if (state.focused) return;
        state.focused = true;
        state.focusCalls += 1;
        if (state.windowReady) {
          state.keyboard = true;
          [...shownListeners].forEach((listener) => listener());
        }
      },
    }),
    isKeyboardVisible: () => state.keyboard,
    onWindowChange: (listener) => {
      windowListeners.add(listener);
      return () => windowListeners.delete(listener);
    },
    onKeyboardShown: (listener) => {
      shownListeners.add(listener);
      return () => shownListeners.delete(listener);
    },
  });
  return {
    state,
    stop,
    window: () => {
      state.windowReady = true;
      [...windowListeners].forEach((listener) => listener());
    },
    listeners: () => windowListeners.size + shownListeners.size,
  };
}

function withTimers(run: () => void) {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    run();
  } finally {
    mock.timers.reset();
  }
}

test('the keyboard is asked for once, right after the window has the focus', () =>
  withTimers(() => {
    const p = phone();
    mock.timers.tick(60);
    assert.equal(p.state.focusCalls, 0);
    p.window();
    mock.timers.tick(AFTER_WINDOW_FOCUS_MS);
    assert.equal(p.state.keyboard, true);
    mock.timers.tick(5000);
    assert.equal(p.state.focusCalls, 1);
    assert.equal(p.listeners(), 0);
  }));

test('a request Android dropped is repeated, although the field already counts as focused', () =>
  withTimers(() => {
    const p = phone();
    mock.timers.tick(WINDOW_FOCUS_FALLBACK_MS);
    assert.deepEqual([p.state.focused, p.state.keyboard], [true, false]);
    p.state.windowReady = true;
    mock.timers.tick(KEYBOARD_CHECK_MS);
    assert.equal(p.state.keyboard, true);
  }));

test('it gives up after a few attempts (hardware keyboard) and leaves the field focused', () =>
  withTimers(() => {
    const p = phone();
    mock.timers.tick(10_000);
    mock.timers.tick(10_000);
    for (let i = 0; i < MAX_ATTEMPTS; i += 1) mock.timers.tick(KEYBOARD_CHECK_MS);
    assert.equal(p.state.focusCalls, MAX_ATTEMPTS);
    assert.equal(p.state.focused, true);
    assert.equal(p.listeners(), 0);
  }));

test('typing or closing the editor ends the attempts', () =>
  withTimers(() => {
    const p = phone();
    mock.timers.tick(WINDOW_FOCUS_FALLBACK_MS);
    p.stop();
    mock.timers.tick(10_000);
    assert.equal(p.state.focusCalls, 1);
    assert.equal(p.listeners(), 0);
  }));
