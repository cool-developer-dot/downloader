import { memo, useState } from 'react';

import { GuideScreen, useGuideInfo, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { FormSnippetsSheet } from '@/screens/settings/browser-settings/ShareSettingsSection';

/**
 * Guide screen 7 "Passwords & autofill". VidoraX never stores website passwords (a deliberate choice, see the browser
 * feature list): the phone's own password manager fills and saves sign-ins in VidoraX's pages through Android
 * autofill, so those entries say who does it. Address, contact and quick form fill open B22's form snippets (#274).
 */
export const BrowserPasswordsScreen = memo(function BrowserPasswordsScreen() {
  const { t } = useTranslation();
  const [snippets, setSnippets] = useState(false);
  const { info, sheet } = useGuideInfo();
  const phone = (id: string) => ({ onPress: info(id, 'guideInfo.phoneManager'), value: t('guideInfo.phoneManagerValue') });
  const fill = { onPress: () => setSnippets(true) };

  const bindings: GuideBindings<7> = {
    f139: phone('f139'),
    f142: phone('f142'),
    f138: phone('f138'),
    f140: phone('f140'),
    f141: phone('f141'),
    xPasswordCheckup: phone('xPasswordCheckup'),
    f143: phone('f143'),
    f150: { onPress: info('f150', 'guideInfo.neverSave') },
    f145: fill,
    f147: fill,
    xPaymentAutofill: { onPress: info('xPaymentAutofill', 'guideInfo.payment'), value: t('guideInfo.phoneManagerValue') },
    f274: fill,
  };

  return (
    <GuideScreen screen={7} bindings={bindings} testID="browser-passwords-screen">
      <FormSnippetsSheet visible={snippets} onClose={() => setSnippets(false)} />
      {sheet}
    </GuideScreen>
  );
});
