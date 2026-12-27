import { memo } from 'react';
import { Pressable as RNPressable, View } from 'react-native';

import { DsRow, DsText, type DsIconName } from '@/design';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';

import type { GuideControl } from './placement';
import type { GuideBinding } from './types';

/** The TAP pill at the end of a row that does one thing at once (Pause all, Clear, Retry). */
const TapPill = memo(function TapPill() {
  const { colors } = useTheme();
  const { t } = useTranslation();
  return (
    <View style={{ borderRadius: 12, paddingHorizontal: 11, paddingVertical: 4, backgroundColor: colors.accentSoft }}>
      <DsText variant="tabLabel" color="primary" style={{ letterSpacing: 0.4 }}>
        {t('guideUi.tap')}
      </DsText>
    </View>
  );
});

export type GuideRowProps = { label: string; control: GuideControl; binding: GuideBinding; icon?: DsIconName; testID: string };

/** The app's list row for a feature of the guide: `>` (opens), a switch (on / off) or TAP (does it now). Goes in a `DsRowGroup`. */
export const GuideRow = memo(function GuideRow({ label, control, binding, icon, testID }: GuideRowProps) {
  const { t } = useTranslation();
  const id = binding.testID ?? testID;
  if ('onChange' in binding) {
    return (
      // The whole row switches, not only the small switch; TalkBack still reads one switch.
      <RNPressable accessible={false} disabled={binding.disabled} onPress={() => binding.onChange(!binding.value)}>
        <DsRow
          icon={icon}
          title={label}
          subtitle={binding.note}
          disabled={binding.disabled}
          toggle={{ value: binding.value, onValueChange: binding.onChange, accessibilityHint: binding.hint }}
          testID={id}
        />
      </RNPressable>
    );
  }
  return (
    <DsRow
      icon={icon}
      title={label}
      subtitle={binding.note}
      value={binding.value ?? (binding.selected ? t('common.on') : undefined)}
      maxLines={3}
      trailing={control === 'button' ? <TapPill /> : 'chevron'}
      onPress={binding.onPress}
      disabled={binding.disabled}
      accessibilityLabel={[label, binding.value, binding.note].filter(Boolean).join(', ')}
      accessibilityHint={binding.hint}
      testID={id}
    />
  );
});
