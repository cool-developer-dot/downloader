import { memo, type ReactNode } from 'react';

import type { GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { selectSettingsView, useSettingsStore } from '@/store/settings';

import { SetupPage } from './SetupPage';

/** Guide screen 31 "Welcome": Beginner Mode (only the everyday options show) or Advanced Mode (everything). */
export const WelcomePage = memo(function WelcomePage({ footer }: { footer?: ReactNode }) {
  const { t } = useTranslation();
  const beginner = useSettingsStore(selectSettingsView) === 'simple';
  const choose = (view: 'simple' | 'advanced') => useSettingsStore.getState().updateSetting('settingsView', view);
  const bindings: GuideBindings<31> = {
    f516: { value: beginner, onChange: (on) => choose(on ? 'simple' : 'advanced'), note: t('settingsGuide.beginner') },
    f517: { onPress: () => choose('advanced'), selected: !beginner, note: t('settingsGuide.advanced') },
  };
  return <SetupPage screen={31} subtitle={t('settingsGuide.modeText')} bindings={bindings} footer={footer} testID="onboarding-welcome" />;
});
