import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { AppState, Keyboard, type TextInput } from 'react-native';

import { openKeyboard } from './open-keyboard';

/**
 * Opens the keyboard for a field inside a `Modal` while `active` (see `openKeyboard`).
 *
 * Returns a function that ends the attempts; call it when the user starts typing (a hardware keyboard), because asking
 * again selects the text of a `selectTextOnFocus` field.
 */
export function useKeyboardOnOpen(inputRef: RefObject<TextInput | null>, active: boolean): () => void {
  const stopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!active) return undefined;
    const stop = openKeyboard({
      field: () => inputRef.current,
      isKeyboardVisible: () => Keyboard.isVisible(),
      onWindowChange: (listener) => {
        const subscription = AppState.addEventListener('blur', listener);
        return () => subscription.remove();
      },
      onKeyboardShown: (listener) => {
        const subscription = Keyboard.addListener('keyboardDidShow', listener);
        return () => subscription.remove();
      },
    });
    stopRef.current = stop;
    return () => {
      stop();
      stopRef.current = null;
    };
  }, [active, inputRef]);

  return useCallback(() => stopRef.current?.(), []);
}
