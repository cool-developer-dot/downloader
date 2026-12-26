import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { DsIcon, DsText, type DsIconName } from '@/design';
import { useTheme } from '@/hooks/use-theme';

/** Where the row sits on the video: its top start corner, just under the top bar (the old lock button's place). */
const ROW_TOP = 64;

export type PlayerQuickAction = {
  id: string;
  /** An icon, or a short text in its place (the speed: "1.5×"). */
  icon?: DsIconName;
  text?: string;
  accessibilityLabel: string;
  /** Drawn filled while on (audio only, subtitles showing). */
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
};

export type PlayerQuickActionsProps = {
  actions: readonly PlayerQuickAction[];
  /** #710 One-Hand Mode: just above the play buttons, low at the same side. */
  oneHand?: boolean;
};

/**
 * The one-tap buttons on the video, along its top start edge under the top bar: lock, mute, audio only, speed and
 * subtitles (the user's Customize controls choices decide lock, mute and speed). Everything else is under ⋮.
 */
export const PlayerQuickActions = memo(function PlayerQuickActions({ actions, oneHand = false }: PlayerQuickActionsProps) {
  const theme = useTheme();
  if (actions.length === 0) {
    return null;
  }
  return (
    <View pointerEvents="box-none" style={[styles.wrap, oneHand ? styles.wrapOneHand : null]} testID="player-quick-actions">
        {actions.map((action) => (
          <Pressable
            key={action.id}
            onPress={action.onPress}
            onLongPress={action.onLongPress}
            disabled={action.disabled}
            accessibilityRole="button"
            accessibilityLabel={action.accessibilityLabel}
            accessibilityState={{ disabled: action.disabled, selected: action.active }}
            hitSlop={6}
            testID={`player-quick-${action.id}`}
            style={({ pressed }) => [
              styles.button,
              action.text ? styles.textButton : null,
              action.active ? { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary } : null,
              { opacity: action.disabled ? 0.4 : pressed ? 0.7 : 1 },
            ]}>
            {action.icon ? <DsIcon name={action.icon} size={20} color="#FFFFFF" /> : null}
            {action.text ? (
              <DsText variant="chipSelected" color="#FFFFFF" numberOfLines={1}>
                {action.text}
              </DsText>
            ) : null}
          </Pressable>
        ))}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: ROW_TOP, start: 12, zIndex: 4, flexDirection: 'row', alignItems: 'center', gap: 10 },
  wrapOneHand: { top: undefined, start: undefined, end: 12, bottom: 76 },
  button: {
    minWidth: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  textButton: { paddingHorizontal: 12 },
});
