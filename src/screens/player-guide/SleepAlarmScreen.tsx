import { memo, useState } from 'react';

import { GuideScreen, useGuideSwitches, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { navigation } from '@/navigation';
import { isDeviceMediaId } from '@/player/device-media';
import { setHeadsetKeySettings, useHeadsetKeySettings } from '@/player/engine/headset-keys';
import { formatDuration, sleepMinutesLeft, useSleepTimer } from '@/player/engine/sleep-limits';
import { formatAlarmTime, useMusicAlarm } from '@/player/extras/music-alarm';
import { SleepTimerSheet } from '@/screens/player/engine/SleepLimitSheets';
import { announcePlayer } from '@/screens/player/page/use-player-not-yet';
import { openPhoneSettings } from '@/utils/phone-settings';

import { MusicAlarmSheet } from './MusicAlarmSheet';
import { trimHref } from './trim-href';
import { usePlayerRun } from './use-player-run';

/** Guide screen 51 "Sleep & alarm": when the player stops, when music wakes the user, and what a headset does. */
export const SleepAlarmScreen = memo(function SleepAlarmScreen() {
  const { t } = useTranslation();
  const keys = useHeadsetKeySettings();
  const timer = useSleepTimer();
  const alarm = useMusicAlarm();
  const { pick, pickOwn, sheet: pickSheet } = usePlayerRun();
  const [open, setOpen] = useState<'sleep' | 'alarm' | null>(null);
  const close = () => setOpen(null);
  const switches = useGuideSwitches({
    f661: { value: keys.headsetButtons, onChange: (headsetButtons) => setHeadsetKeySettings({ headsetButtons }), text: t('playerEngine.keysHeadsetSub') },
  });
  const left = sleepMinutesLeft(timer);

  // Android lets only its own settings (or the user) choose the ringtone: the song goes to the phone, then that page opens.
  const makeRingtone = pick('f653', 'audio', (item) => {
    void (async () => {
      // A song the browser downloaded is in the phone's own folders already.
      if (!isDeviceMediaId(item.id)) {
        const { saveCompletedFileToDevice } = await import('@/downloads/completed-file/export/export-service');
        const saved = await saveCompletedFileToDevice(item.id).catch(() => null);
        if (!saved?.ok) {
          announcePlayer(t('playerGuide.ringtoneFailed'));
          return;
        }
      }
      announcePlayer(t('playerGuide.ringtoneSaved', { title: item.title || item.fileName }));
      await openPhoneSettings('android.settings.SOUND_SETTINGS');
    })();
  });

  const bindings: GuideBindings<51> = {
    f644: {
      onPress: () => setOpen('sleep'),
      value: timer.mode === 'off' ? t('common.off') : left != null ? formatDuration(t, left) : t('common.on'),
    },
    xMusicAlarm: { onPress: () => setOpen('alarm'), value: alarm ? formatAlarmTime(alarm) : t('common.off') },
    f652: { onPress: pickOwn('f652', 'audio', (item) => navigation.push(trimHref(item.id))) },
    f653: { onPress: makeRingtone, note: t('playerGuide.ringtone') },
    f661: switches.row('f661'),
    f560: { value: keys.pauseOnUnplug, onChange: (pauseOnUnplug) => setHeadsetKeySettings({ pauseOnUnplug }), note: t('playerEngine.keysUnplug') },
  };
  return (
    <GuideScreen screen={51} bindings={bindings} testID="player-sleep-alarm-screen">
      {switches.sheet}
      {pickSheet}
      <SleepTimerSheet visible={open === 'sleep'} onClose={close} />
      {open === 'alarm' ? <MusicAlarmSheet onClose={close} /> : null}
    </GuideScreen>
  );
});
