import { memo } from 'react';

import { GuideScreen, useGuideInfo, type GuideBindings } from '@/guide';
import { navigation } from '@/navigation';
import { openPhoneSettings } from '@/utils/phone-settings';

import { trimHref } from './trim-href';
import { usePlayerRun } from './use-player-run';

/** Guide screen 24 "Video tools": every tool works on the video that is playing, or on the one picked first. */
export const VideoToolsScreen = memo(function VideoToolsScreen() {
  const { info, sheet: infoSheet } = useGuideInfo();
  const { run, withMedia, sheet } = usePlayerRun();
  const bindings: GuideBindings<24> = {
    xTrim: { onPress: withMedia('xTrim', 'video', (id) => navigation.push(trimHref(id)), true) },
    xMerge: { onPress: run('xMerge', 'p12.mergeVideos') },
    xCompress: { onPress: run('xCompress', 'p10.compress') },
    xConvert: { onPress: run('xConvert', 'p10.converter') },
    xExtractAudio: { onPress: run('xExtractAudio', 'p10.extractAudio') },
    xChangeSpeed: { onPress: run('xChangeSpeed', 'p12.changeSpeed') },
    xWatermark: { onPress: run('xWatermark', 'p12.watermark') },
    xScreenshot: { onPress: run('xScreenshot', 'p10.screenshot') },
    xScreenRec: { onPress: info('xScreenRec', 'playerGuide.screenRecorder') },
    xGif: { onPress: run('xGif', 'p12.createGif') },
    xChromecast: { onPress: run('xChromecast', 'cast') },
    xMirroring: {
      onPress: info('xMirroring', 'playerGuide.mirroring', {
        label: 'playerGuide.openCast',
        run: () => void openPhoneSettings('android.settings.CAST_SETTINGS', 'android.settings.WIFI_DISPLAY_SETTINGS'),
      }),
    },
  };
  return (
    <GuideScreen screen={24} bindings={bindings} testID="player-video-tools-screen">
      {infoSheet}
      {sheet}
    </GuideScreen>
  );
});
