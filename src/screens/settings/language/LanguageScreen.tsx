import { memo, useMemo, useState } from 'react';

import { resetTranslateNever } from '@/browser/language/translate-offer.service';
import type { ActionSheetItem } from '@/components/bottom-sheets/ActionSheet';
import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import { getEnabledLanguages } from '@/constants/languages';
import { GuideScreen, useGuideInfo, useGuideSwitches, type GuideBindings } from '@/guide';
import { languageNameKey, resolveLanguage, useTranslation } from '@/localization';
import { announce } from '@/screens/files/announce';
import { updateLanguagePreference } from '@/services/auth/settings.service';
import { useSettingsStore } from '@/store/settings';

/** Guide screen 63 "Language": VidoraX's language, noticing the language of web pages, Urdu file names and the layout. */
export const LanguageScreen = memo(function LanguageScreen() {
  const { t, rtl, language } = useTranslation();
  const [listOpen, setListOpen] = useState(false);
  const { info, sheet } = useGuideInfo();
  const update = useSettingsStore((s) => s.updateSetting);
  const switches = useGuideSwitches({
    f263: {
      value: useSettingsStore((s) => s.offerTranslate !== false),
      onChange: (next) => update('offerTranslate', next),
      text: t('settingsGuide.languageDetection'),
    },
  });
  const languages = useMemo<ActionSheetItem[]>(
    () =>
      getEnabledLanguages().map((entry) => ({
        id: entry.code,
        label: `${t(languageNameKey(resolveLanguage(entry.code)))} · ${entry.nativeLabel}`,
        icon: 'translate' as const,
        selected: entry.code === language,
        onPress: () => {
          setListOpen(false);
          void updateLanguagePreference(entry.code);
        },
      })),
    [language, t],
  );

  const bindings: GuideBindings<63> = {
    xLanguageList: { onPress: () => setListOpen(true), value: t(languageNameKey(language)) },
    f263: switches.row('f263'),
    f493: { onPress: info('f493', 'settingsGuide.urduNames'), value: t('common.on') },
    xRtlLayout: {
      onPress: info('xRtlLayout', 'settingsGuide.rtlLayout', { label: 'settingsGuide.chooseLanguage', run: () => setListOpen(true) }),
      value: rtl.isRtl ? t('common.on') : t('common.off'),
    },
  };
  return (
    <GuideScreen
      screen={63}
      bindings={bindings}
      testID="language-screen"
      other={[
        {
          id: 'language-translate-reset',
          label: t('browserAnnotate.translateReset'),
          onPress: () => {
            resetTranslateNever();
            announce(t('browserAnnotate.translateResetDone'));
          },
        },
      ]}>
      {switches.sheet}
      {sheet}
      <ActionSheetModal
        visible={listOpen}
        onClose={() => setListOpen(false)}
        title={t('settings.languageSheetTitle')}
        subtitle={t('settings.languageSheetSubtitle')}
        actions={languages}
        cancelLabel={t('common.cancel')}
        testID="language-sheet"
      />
    </GuideScreen>
  );
});
