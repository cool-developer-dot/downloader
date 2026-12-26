/** The Modal's window normally has the focus by then; used when Android never reports the change. */
export const WINDOW_FOCUS_FALLBACK_MS = 200;
/** After the window change, so Android already serves the Modal's field to the keyboard. */
export const AFTER_WINDOW_FOCUS_MS = 40;
/** Longer than the keyboard needs to open, so one on its way up is not asked for twice. */
export const KEYBOARD_CHECK_MS = 450;
export const MAX_ATTEMPTS = 4;

export type KeyboardField = { isFocused: () => boolean; focus: () => void; blur: () => void };

export type OpenKeyboardDeps = {
  field: () => KeyboardField | null;
  isKeyboardVisible: () => boolean;
  /** The Modal's window got the focus (the app's own window lost it). Returns the unsubscribe. */
  onWindowChange: (listener: () => void) => () => void;
  onKeyboardShown: (listener: () => void) => () => void;
};

/**
 * Focuses a field in a Modal that is just opening and makes sure the keyboard follows. Android drops a request for the
 * keyboard made before the Modal's window has the focus, and React Native's `focus()` does nothing for a field that is
 * already focused, so the field is blurred and focused again until the keyboard is up. Returns the function that ends
 * the attempts.
 */
export function openKeyboard(deps: OpenKeyboardDeps): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let attempts = 0;
  let done = false;
  const unsubscribe: (() => void)[] = [];

  const stop = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    unsubscribe.forEach((off) => off());
  };

  const attempt = () => {
    const field = deps.field();
    if (field) {
      if (field.isFocused()) {
        if (deps.isKeyboardVisible()) {
          stop();
          return;
        }
        field.blur();
      }
      field.focus();
    }
    attempts += 1;
    if (attempts < MAX_ATTEMPTS) schedule(KEYBOARD_CHECK_MS);
    else stop();
  };

  const schedule = (delay: number) => {
    clearTimeout(timer);
    timer = setTimeout(attempt, delay);
  };

  unsubscribe.push(
    deps.onWindowChange(() => {
      if (!done && attempts === 0) schedule(AFTER_WINDOW_FOCUS_MS);
    }),
    deps.onKeyboardShown(stop),
  );
  schedule(WINDOW_FOCUS_FALLBACK_MS);
  return stop;
}
