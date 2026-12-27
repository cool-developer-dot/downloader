import { memo } from 'react';
import { View } from 'react-native';

import { Text } from '@/components/base/Text';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';

/** The code on two lines, cut between its groups: one long line wrapped in the middle of one. */
function codeLines(code: string): string {
  const groups = code.split('-');
  const half = Math.ceil(groups.length / 2);
  return groups.length < 5 ? code : `${groups.slice(0, half).join('-')}-\n${groups.slice(half).join('-')}`;
}

/** A new recovery code, to be written down or copied. */
export const RecoveryCodeBox = memo(function RecoveryCodeBox({ code, testID }: { code: string; testID: string }) {
  const theme = useTheme();
  const { t } = useTranslation();
  return (
    <View
      accessible
      accessibilityLabel={t('appLock.recoveryCodeA11y')}
      style={{
        padding: 20,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface,
      }}>
      <Text variant="subtitle" align="center" style={{ letterSpacing: 1.5 }} testID={testID}>
        {codeLines(code)}
      </Text>
    </View>
  );
});
