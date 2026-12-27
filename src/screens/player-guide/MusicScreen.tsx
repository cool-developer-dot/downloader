import { memo } from 'react';

import { GuideHeading, GuideScreen, useGuideSwitches, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { openPlayer } from '@/navigation';
import { setHeadsetKeySettings, useHeadsetKeySettings } from '@/player/engine/headset-keys';
import { setSpeedSettings, useSpeedSettings } from '@/player/engine/speed-settings';
import { setPlaybackExtras, usePlaybackExtras } from '@/player/extras/playback-extras';
import { useLibraryMedia } from '@/player/extras/use-library-media';

import { MediaRows } from './MediaRows';
import { usePlayerRun } from './use-player-run';

/** Guide screen 23 "Music": the songs, and how songs, podcasts and audiobooks play. */
export const MusicScreen = memo(function MusicScreen() {
  const { t } = useTranslation();
  const { items } = useLibraryMedia('audio');
  const extras = usePlaybackExtras();
  const speed = useSpeedSettings();
  const { showOnLockScreen } = useHeadsetKeySettings();
  const { run, sheet } = usePlayerRun();
  const switches = useGuideSwitches({
    f654: { value: extras.audiobookMode, onChange: (audiobookMode) => setPlaybackExtras({ audiobookMode }), text: t('playerGuide.audiobookMode') },
    f736: { value: speed.rememberPerVideo, onChange: (rememberPerVideo) => setSpeedSettings({ rememberPerVideo }), text: t('playerGuide.perBookSpeed') },
  });
  const bindings: GuideBindings<23> = {
    f642: { value: extras.gapless, onChange: (gapless) => setPlaybackExtras({ gapless }) },
    f654: switches.row('f654'),
    f655: { onPress: run('f655', 'p9.bookmarks', 'audio') },
    f736: switches.row('f736'),
    f703: { value: showOnLockScreen, onChange: (on) => setHeadsetKeySettings({ showOnLockScreen: on }) },
  };
  return (
    <GuideScreen
      screen={23}
      bindings={bindings}
      before={
        <>
          <GuideHeading>{t('playerGuide.songs')}</GuideHeading>
          <MediaRows
            items={items}
            empty={t('playerDesign.emptyAudio')}
            onPress={(item) => openPlayer(item.id, items?.map((entry) => entry.id))}
            testID="music-songs"
          />
        </>
      }
      testID="player-music-screen">
      {switches.sheet}
      {sheet}
    </GuideScreen>
  );
});
