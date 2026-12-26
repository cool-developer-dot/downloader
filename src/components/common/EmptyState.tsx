import { memo } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/base/Icon';
import { Button } from '@/components/buttons/Button';
import { DsText } from '@/design/DsText';
import { useTheme } from '@/hooks/use-theme';

export type EmptyStateProps = {
  icon?: IconName;
  title: string;
  description?: string;
  actionLabel?: string;
  onActionPress?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

/** An empty list: an icon on a soft tile, what is missing, and what to do about it. */
export const EmptyState = memo(function EmptyState({ icon = 'inbox-outline', title, description, actionLabel, onActionPress, style, testID }: EmptyStateProps) {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={[{ alignItems: 'center', paddingVertical: 32, paddingHorizontal: 24, gap: 10 }, style]}>
      <View style={{ width: 56, height: 56, borderRadius: 16, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={26} color="primary" />
      </View>
      <DsText variant="cardTitle" align="center" accessibilityRole="header" style={{ marginTop: 6 }}>
        {title}
      </DsText>
      {description ? (
        <DsText variant="body" align="center" style={{ maxWidth: 300 }}>
          {description}
        </DsText>
      ) : null}
      {actionLabel && onActionPress ? <Button title={actionLabel} onPress={onActionPress} variant="primary" style={{ alignSelf: 'center', marginTop: 14 }} /> : null}
    </View>
  );
});
