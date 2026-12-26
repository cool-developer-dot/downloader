import { memo } from 'react';

import { GuideScreen, useGuideInfo, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';

import { usePlayerRun } from './use-player-run';

/** Guide screen 55 "Recorder & GIF": pictures and clips out of a video. */
export const RecorderScreen = memo(function RecorderScreen() {
  const { t } = useTranslation();
  const { info, sheet: infoSheet } = useGuideInfo();
  const { run, sheet } = usePlayerRun();
  const bindings: GuideBindings<55> = {
    f681: { onPress: info('f681', 'playerGuide.screenRecorder') },
    f676: { onPress: run('f676', 'p12.createGif'), note: t('playerGuide.gifNote') },
    f675: { onPress: run('f675', 'p10.screenshot'), note: t('playerGuide.screenshotNote') },
  };
  return (
    <GuideScreen screen={55} bindings={bindings} testID="player-recorder-screen">
      {infoSheet}
      {sheet}
    </GuideScreen>
  );
});
