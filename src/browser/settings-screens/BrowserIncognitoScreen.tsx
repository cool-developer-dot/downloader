import { memo, useCallback, useMemo, useState } from 'react';

import { useUserScripts } from '@/browser/devtools/devtools.service';
import { openIncognitoTab } from '@/browser/incognito/incognito.service';
import {
  INCOGNITO_SEARCH_ENGINES,
  normalizeIncognitoSearchEngine,
  searchEngineFor,
  type IncognitoSearchEngine,
} from '@/browser/incognito/incognito-settings';
import { normalizeSearchEngineId, SEARCH_ENGINES } from '@/browser/search/search-engines';
import { GuideScreen, useGuideInfo, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { ChoiceSheet, type ChoiceOption } from '@/screens/settings/browser-settings/ChoiceSheet';
import { UserScriptsSheet } from '@/screens/settings/browser-settings/DeveloperSettingsSection';
import { useAppLockStore } from '@/security/app-lock/app-lock.store';
import { useSettingsStore } from '@/store/settings';

import { notify } from './not-available';

/** Guide screen 6 "Incognito", over B11 (incognito tabs, FLAG_SECURE, wipe on close, its search engine) and App Lock. */
export const BrowserIncognitoScreen = memo(function BrowserIncognitoScreen() {
  const { t } = useTranslation();
  const scripts = useUserScripts();
  const allowedScripts = scripts.filter((script) => script.enabled && script.allowIncognito).length;
  const update = useSettingsStore((s) => s.updateSetting);
  const normalEngine = normalizeSearchEngineId(useSettingsStore((s) => s.searchEngine));
  const incognitoEngine = normalizeIncognitoSearchEngine(useSettingsStore((s) => s.incognitoSearchEngine));
  const appLockOn = useAppLockStore((s) => s.isEnabled);
  const [sheet, setSheet] = useState<'engine' | 'scripts' | null>(null);
  const close = useCallback(() => setSheet(null), []);
  const { info, sheet: infoSheet } = useGuideInfo();

  const newTab = async () => {
    const outcome = await openIncognitoTab();
    if (outcome === 'opened') navigation.returnToBrowser();
  };
  const options = useMemo(
    (): ChoiceOption<IncognitoSearchEngine>[] =>
      INCOGNITO_SEARCH_ENGINES.map((value) => ({
        value,
        label: value === 'same' ? t('browserIncognito.searchEngineSame') : SEARCH_ENGINES[value].name,
      })),
    [t],
  );
  const alwaysOn = () => notify(t('lightIncognito.alwaysOn'));

  const bindings: GuideBindings<6> = {
    f104: { onPress: () => void newTab(), testID: 'browser-incognito-new-tab' },
    f105: {
      onPress: () => navigation.push(appLockOn ? routePaths.appLockDisable : routePaths.appLockSetup),
      selected: appLockOn,
      hint: t('lightIncognito.lockOnA11y'),
      testID: 'browser-incognito-lock',
    },
    f106: { value: true, onChange: alwaysOn, note: t('lightIncognito.alwaysOn') },
    f109: { value: true, onChange: alwaysOn, note: t('lightIncognito.alwaysOn') },
    f107: { onPress: info('f107', 'guideInfo.incognitoNotice'), value: t('common.on') },
    f108: { onPress: info('f108', 'guideInfo.incognitoTheme'), value: t('guideInfo.incognitoThemeValue') },
    f111: { onPress: () => setSheet('engine'), value: SEARCH_ENGINES[searchEngineFor(normalEngine, incognitoEngine, true)].name, testID: 'browser-incognito-search' },
    xExtensionsInIncognito: {
      onPress: () => setSheet('scripts'),
      note: t('lightIncognito.extensionsSub', { allowed: allowedScripts, total: scripts.length }),
      testID: 'browser-incognito-extensions',
    },
  };

  return (
    <GuideScreen screen={6} bindings={bindings} subtitle={t('lightIncognito.subtitle')} testID="browser-incognito-screen">
      <ChoiceSheet
        visible={sheet === 'engine'}
        title={t('browserIncognito.searchEngine')}
        options={options}
        value={incognitoEngine}
        onSelect={(next) => update('incognitoSearchEngine', next)}
        onClose={close}
        testID="browser-incognito-search-sheet"
      />
      <UserScriptsSheet visible={sheet === 'scripts'} onClose={close} />
      {infoSheet}
    </GuideScreen>
  );
});
