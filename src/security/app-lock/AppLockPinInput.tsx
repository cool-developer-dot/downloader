import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from 'react';
import {
  AppState,
  Keyboard,
  Pressable,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { Text } from '@/components/base/Text';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';

import { APP_LOCK_PIN_LENGTH } from './app-lock.constants';

export type AppLockPinInputHandle = {
  /** Focus the PIN field and open the keyboard, also when the field is focused but the keyboard was closed. */
  showKeyboard: () => void;
};

export type AppLockPinInputProps = {
  value: string;
  onChange: (next: string) => void;
  onComplete?: (pin: string) => void;
  disabled?: boolean;
  error?: string | null;
  accessibilityLabel: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  autoFocus?: boolean;
  ref?: Ref<AppLockPinInputHandle>;
};

/** How long to wait before checking that the keyboard really opened. */
const KEYBOARD_CHECK_MS = 450;
/** Extra tries when the keyboard did not open (window busy: splash, fingerprint prompt, shade closing). */
const OPEN_RETRIES = 2;
/** The "tap to type" link waits this long so it does not flash while the keyboard is still opening. */
const HINT_DELAY_MS = 700;

/**
 * 4-digit obscured PIN entry. PIN stays in local controlled state only.
 *
 * The keyboard must always be one tap away. React Native's `focus()` does nothing for a field it already counts as
 * focused, so once the keyboard closed (Back, or a fingerprint prompt / splash took the window when the field got
 * focus) a tap could never bring it back. `showKeyboard` blurs and refocuses in that case, checks that the keyboard
 * opened and retries, and the keyboard reopens by itself when the window gets focus back (prompt or shade closed).
 */
export const AppLockPinInput = memo(function AppLockPinInput({
  value,
  onChange,
  onComplete,
  disabled = false,
  error,
  accessibilityLabel,
  testID = 'app-lock-pin-input',
  style,
  autoFocus = true,
  ref,
}: AppLockPinInputProps) {
  const theme = useTheme();
  const { t } = useTranslation();
  const inputRef = useRef<TextInput>(null);
  const completedRef = useRef<string | null>(null);
  const disabledRef = useRef(disabled);
  const windowFocusedRef = useRef(true);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [keyboardShown, setKeyboardShown] = useState(() => Keyboard.isVisible());
  const [hintArmed, setHintArmed] = useState(false);

  // Declared first so the effects below see the current value.
  useEffect(() => {
    disabledRef.current = disabled;
  }, [disabled]);

  const clearRetry = useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const openKeyboard = useCallback(
    (retriesLeft: number) => {
      clearRetry();
      const input = inputRef.current;
      if (!input || disabledRef.current) {
        return;
      }
      if (input.isFocused()) {
        if (Keyboard.isVisible()) {
          return;
        }
        // Focused but no keyboard: focus() alone is a no-op here, so drop focus first.
        input.blur();
      }
      input.focus();
      if (retriesLeft <= 0) {
        return;
      }
      retryTimerRef.current = setTimeout(() => {
        retryTimerRef.current = null;
        if (
          !Keyboard.isVisible() &&
          windowFocusedRef.current &&
          !disabledRef.current &&
          inputRef.current?.isFocused()
        ) {
          openKeyboard(retriesLeft - 1);
        }
      }, KEYBOARD_CHECK_MS);
    },
    [clearRetry],
  );

  const showKeyboard = useCallback(() => openKeyboard(OPEN_RETRIES), [openKeyboard]);

  useImperativeHandle(ref, () => ({ showKeyboard }), [showKeyboard]);

  useEffect(() => clearRetry, [clearRetry]);

  useEffect(() => {
    if (autoFocus && !disabled) {
      const id = setTimeout(showKeyboard, 80);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [autoFocus, disabled, showKeyboard]);

  // A fingerprint prompt, the notification shade or a system dialog takes the window; Android does not reopen the
  // keyboard when it comes back. Reopen it for the field that still holds focus (hidden screens lose focus natively).
  useEffect(() => {
    const onBlur = AppState.addEventListener('blur', () => {
      windowFocusedRef.current = false;
      clearRetry();
    });
    const onFocus = AppState.addEventListener('focus', () => {
      windowFocusedRef.current = true;
      if (!disabledRef.current && inputRef.current?.isFocused()) {
        setTimeout(showKeyboard, 120);
      }
    });
    return () => {
      onBlur.remove();
      onFocus.remove();
    };
  }, [clearRetry, showKeyboard]);

  useEffect(() => {
    const onShow = Keyboard.addListener('keyboardDidShow', () => {
      setKeyboardShown(true);
      setHintArmed(false);
    });
    const onHide = Keyboard.addListener('keyboardDidHide', () => setKeyboardShown(false));
    return () => {
      onShow.remove();
      onHide.remove();
    };
  }, []);

  useEffect(() => {
    if (keyboardShown || disabled) {
      return undefined;
    }
    const id = setTimeout(() => setHintArmed(true), HINT_DELAY_MS);
    return () => clearTimeout(id);
  }, [keyboardShown, disabled]);

  useEffect(() => {
    if (value.length === APP_LOCK_PIN_LENGTH && onComplete) {
      if (completedRef.current === value) {
        return;
      }
      completedRef.current = value;
      onComplete(value);
    } else if (value.length < APP_LOCK_PIN_LENGTH) {
      completedRef.current = null;
    }
  }, [value, onComplete]);

  const handleChange = useCallback(
    (raw: string) => {
      if (disabled) {
        return;
      }
      const digits = raw.replace(/\D/g, '').slice(0, APP_LOCK_PIN_LENGTH);
      onChange(digits);
    },
    [disabled, onChange],
  );

  const showHint = hintArmed && !keyboardShown && !disabled;

  return (
    <View style={style} testID={testID}>
      <Pressable
        onPress={showKeyboard}
        disabled={disabled}
        accessibilityRole="none"
        hitSlop={{ top: 16, bottom: 16 }}
        style={{
          flexDirection: 'row',
          justifyContent: 'center',
          alignItems: 'center',
          alignSelf: 'stretch',
          minHeight: 48,
          gap: 14,
        }}
        testID={`${testID}-dots`}>
        {Array.from({ length: APP_LOCK_PIN_LENGTH }).map((_, index) => {
          const filled = index < value.length;
          return (
            <View
              key={`dot-${index}`}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                width: 18,
                height: 18,
                borderRadius: 9,
                borderWidth: 2,
                // The same circles as Private's PIN: the card border color all but vanished on the dark theme.
                borderColor: error ? theme.colors.error : theme.colors.primary,
                backgroundColor: filled
                  ? error
                    ? theme.colors.error
                    : theme.colors.primary
                  : 'transparent',
              }}
            />
          );
        })}
      </Pressable>

      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={handleChange}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="off"
        importantForAutofill="no"
        secureTextEntry
        maxLength={APP_LOCK_PIN_LENGTH}
        // Stays editable while disabled (handleChange ignores input then): a non-editable field drops focus, Android
        // closes the keyboard and hands focus to whatever is behind (the browser page under the lock screen), so after
        // every wrong PIN the keyboard was gone.
        caretHidden
        contextMenuHidden
        style={{
          position: 'absolute',
          opacity: 0.01,
          height: 1,
          width: 1,
        }}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={`${value.length} of ${APP_LOCK_PIN_LENGTH} digits entered`}
        testID={`${testID}-field`}
      />

      {error ? (
        <Text
          variant="caption"
          color="error"
          align="center"
          style={{ marginTop: 10 }}
          accessibilityLiveRegion="polite"
          testID={`${testID}-error`}>
          {error}
        </Text>
      ) : null}

      {showHint ? (
        <Pressable
          onPress={showKeyboard}
          accessibilityRole="button"
          accessibilityLabel={t('appLock.showKeyboard')}
          style={{ marginTop: 12, paddingVertical: 10, alignSelf: 'center' }}
          testID={`${testID}-show-keyboard`}>
          <Text variant="body" align="center" color="primary">
            {t('appLock.showKeyboard')}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
});
