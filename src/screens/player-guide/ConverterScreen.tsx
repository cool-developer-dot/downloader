import { memo } from 'react';

import { GuideScreen, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';

import { usePlayerRun } from './use-player-run';

/** Guide screen 54 "Converter": each makes a new file; the original stays. */
export const ConverterScreen = memo(function ConverterScreen() {
  const { t } = useTranslation();
  const { run, sheet } = usePlayerRun();
  const bindings: GuideBindings<54> = {
    f680: { onPress: run('f680', 'p10.compress'), note: t('playerGuide.compressNote') },
    f678: { onPress: run('f678', 'p10.extractAudio'), note: t('playerGuide.extractNote') },
    f684: { onPress: run('f684', 'p12.changeSpeed'), note: t('playerGuide.changeSpeedNote') },
    f683: { onPress: run('f683', 'p12.watermark'), note: t('playerGuide.watermarkNote') },
  };
  return (
    <GuideScreen screen={54} bindings={bindings} testID="player-converter-screen">
      {sheet}
    </GuideScreen>
  );
});
