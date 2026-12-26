import { memo, useState } from 'react';

import { GuideScreen, useGuideSwitches, type GuideBindings, type GuideExtra } from '@/guide';
import { useTranslation } from '@/localization';
import { setAudioEffects, useAudioEffects } from '@/player/engine/audio-effects';
import { setHeadsetKeySettings, useHeadsetKeySettings } from '@/player/engine/headset-keys';
import { setPlaybackExtras, usePlaybackExtras } from '@/player/extras/playback-extras';
import type { SwitchableGesture } from '@/player/gesture-settings';
import { gestureSensitivityLabel } from '@/player/gesture-settings-labels';
import { resetGestureSettings, setGestureOn, setGestureSensitivity, setGesturesEnabled, useGestureSettings } from '@/player/gesture-settings-preference';
import { GestureSensitivitySheet } from '@/screens/player/page/GestureSheets';

import { SliderSheet } from './SliderSheet';

/** Guide screen 20 "Gestures": what a finger does on the video, and the sound and screen while it plays. App-wide. */
export const GesturesScreen = memo(function GesturesScreen() {
  const { t } = useTranslation();
  const gestures = useGestureSettings();
  const extras = usePlaybackExtras();
  const keys = useHeadsetKeySettings();
  const { volumeBoost } = useAudioEffects();
  const [open, setOpen] = useState<'sensitivity' | 'boost' | null>(null);
  const close = () => setOpen(null);

  const gesture = (id: SwitchableGesture, text: string) => ({
    value: gestures.enabled && gestures[id],
    onChange: (on: boolean) => setGestureOn(id, on),
    text: gestures.enabled ? text : t('playerGuide.gesturesAreOff'),
    disabled: !gestures.enabled,
  });
  const switches = useGuideSwitches({
    f582: gesture('swipeSeek', t('playerGuide.swipeSeek')),
    f585: gesture('twoFingerTap', t('playerGuide.twoFingerTap')),
    f545: gesture('longPress', t('playerGuide.longPress')),
    f710: { value: extras.oneHand, onChange: (oneHand) => setPlaybackExtras({ oneHand }), text: t('playerGuide.oneHand') },
  });

  const boost = volumeBoost <= 100 ? t('playerEngine.volumeBoostOff') : t('playerEngine.percent', { n: volumeBoost });
  const bindings: GuideBindings<20> = {
    f582: switches.row('f582'),
    f585: switches.row('f585'),
    f545: switches.row('f545'),
    f586: { onPress: () => setOpen('sensitivity'), value: gestureSensitivityLabel(t, gestures.sensitivity) },
    f587: { value: !gestures.enabled, onChange: (off) => setGesturesEnabled(!off), note: t('playerGuide.disableGestures') },
    f548: { onPress: () => setOpen('boost'), value: boost },
    f575: { value: extras.keepScreenOn, onChange: (keepScreenOn) => setPlaybackExtras({ keepScreenOn }) },
    f562: {
      value: keys.volumeKeys !== 'system',
      onChange: (on) => setHeadsetKeySettings({ volumeKeys: on ? 'player' : 'system' }),
      note: t('playerGuide.hardwareKeys'),
    },
    f710: switches.row('f710'),
  };
  const other: GuideExtra[] = (
    [
      ['brightness', 'videoPlayer.gestureBrightness'],
      ['volume', 'videoPlayer.gestureVolume'],
      ['doubleTap', 'videoPlayer.gestureDoubleTap'],
      ['pinchZoom', 'videoPlayer.gesturePinchZoom'],
    ] as const
  ).map(([id, label]) => ({
    id: `gestures-${id}`,
    label: t(label),
    value: gestures.enabled && gestures[id],
    onChange: (on: boolean) => setGestureOn(id, on),
    disabled: !gestures.enabled,
  }));
  other.push({ id: 'gestures-reset', label: t('videoPlayer.gesturesReset'), control: 'button', onPress: resetGestureSettings });

  return (
    <GuideScreen screen={20} bindings={bindings} other={other} testID="player-gestures-screen">
      {switches.sheet}
      <GestureSensitivitySheet
        visible={open === 'sensitivity'}
        selected={gestures.sensitivity}
        onSelect={(sensitivity) => {
          setGestureSensitivity(sensitivity);
          close();
        }}
        onClose={close}
      />
      <SliderSheet
        visible={open === 'boost'}
        featureId="f548"
        text={t('playerGuide.volumeBoost')}
        value={volumeBoost}
        min={100}
        max={200}
        step={10}
        format={(n) => (n <= 100 ? t('playerEngine.volumeBoostOff') : t('playerEngine.percent', { n }))}
        onCommit={(n) => setAudioEffects({ volumeBoost: n })}
        onClose={close}
      />
    </GuideScreen>
  );
});
