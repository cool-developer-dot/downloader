import { memo } from 'react';
import { View } from 'react-native';

import { DsHeader } from '@/design';
import { GuideMenuButton } from '@/guide';
import { useTranslation } from '@/localization';

export type SettingsHeaderProps = {
  testID?: string;
};

export const SettingsHeader = memo(function SettingsHeader({ testID = 'settings-header' }: SettingsHeaderProps) {
  const { t } = useTranslation();
  return (
    <View style={{ paddingBottom: 16 }}>
      <DsHeader title={t('settings.screenTitle')} subtitle={t('settings.screenSubtitle')} action={<GuideMenuButton screen={30} />} testID={testID} />
    </View>
  );
});
