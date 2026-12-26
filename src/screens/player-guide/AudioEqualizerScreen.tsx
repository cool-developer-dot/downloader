import { memo, useState } from 'react';

import { GuideScreen, guideKey, useGuideInfo, useGuideSwitches, type GuideBindings } from '@/guide';
import { useTranslation, type TranslationKey } from '@/localization';
import { isBuiltInPreset, resetAudioEffects, setAudioEffects, useAudioEffects } from '@/player/engine/audio-effects';
import { HEADPHONE_PROFILES, HEADPHONE_SOUNDS, headphoneProfileOf, type HeadphoneProfile } from '@/player/extras/headphone-profiles';
import { FADE_SECONDS, setPlaybackExtras, usePlaybackExtras } from '@/player/extras/playback-extras';
import { EffectsSection, PRESET_LABELS, PresetNameModal } from '@/screens/player/engine/EffectsSection';
import { EngineChoiceSheet } from '@/screens/player/engine/EngineChoiceSheet';
import { PlayerSheetFrame } from '@/screens/player/page/PlayerSheetFrame';
import { openPhoneSettings } from '@/utils/phone-settings';

import { SliderSheet } from './SliderSheet';
import { usePlayerRun } from './use-player-run';

type Open = 'f549' | 'f550' | 'f729' | 'f551' | 'f552' | 'f555' | 'f556' | 'f559' | 'f717';

const PROFILE_LABELS: Record<HeadphoneProfile, TranslationKey> = {
  off: 'common.off',
  earbuds: 'playerGuide.profileEarbuds',
  overEar: 'playerGuide.profileOverEar',
  speaker: 'playerGuide.profileSpeaker',
};

const BLUETOOTH = 'android.settings.BLUETOOTH_SETTINGS';

/** Guide screen 22 "Audio & equalizer": the sound of everything the Player plays; track and delay belong to one file. */
export const AudioEqualizerScreen = memo(function AudioEqualizerScreen() {
  const { t } = useTranslation();
  const fx = useAudioEffects();
  const extras = usePlaybackExtras();
  const { info, sheet: infoSheet } = useGuideInfo();
  const { run, sheet: pickSheet } = usePlayerRun();
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const show = (id: Open) => () => setOpen(id);
  const percent = (n: number) => (n === 0 ? t('common.off') : t('playerEngine.percent', { n }));
  const balance = (n: number) =>
    n === 0 ? t('playerEngine.balanceCentre') : n < 0 ? t('playerEngine.balanceLeft', { n: -n }) : t('playerEngine.balanceRight', { n });
  const fade = (seconds: number) => (seconds === 0 ? t('common.off') : t('playerGuide.seconds', { n: seconds }));
  const profile = headphoneProfileOf(fx);
  const preset = isBuiltInPreset(fx.preset)
    ? t(PRESET_LABELS[fx.preset])
    : (fx.userPresets.find((entry) => fx.preset === `user:${entry.id}`)?.name ?? t('playerEngine.eqPresetCustom'));
  const switches = useGuideSwitches({
    f646: { value: extras.replayGain, onChange: (replayGain) => setPlaybackExtras({ replayGain }), text: t('playerGuide.replayGain') },
  });

  const bindings: GuideBindings<22> = {
    f549: { onPress: show('f549'), selected: fx.eqEnabled },
    f550: { onPress: show('f550'), value: fx.eqEnabled ? preset : t('common.off') },
    f729: { onPress: show('f729') },
    f551: { onPress: show('f551'), value: percent(fx.bassBoost), selected: fx.bassBoost > 0 },
    f552: { onPress: show('f552'), value: percent(fx.virtualizer), selected: fx.virtualizer > 0 },
    f553: { onPress: run('f553', 'p17.audioTrack', 'any') },
    f554: { onPress: run('f554', 'p17.audioDelay') },
    f555: { onPress: show('f555'), value: t(fx.mono ? 'playerEngine.mono' : 'playerGuide.stereo') },
    f556: { onPress: show('f556'), value: balance(fx.balance) },
    f557: { value: fx.nightMode, onChange: (nightMode) => setAudioEffects({ nightMode }), note: t('playerEngine.nightModeSub') },
    f558: { value: fx.normalize, onChange: (normalize) => setAudioEffects({ normalize }), note: t('playerEngine.normalizeSub') },
    f559: { onPress: show('f559'), value: fade(extras.fadeSeconds) },
    f646: switches.row('f646'),
    f561: { onPress: info('f561', 'playerGuide.bluetooth', { label: 'playerGuide.openBluetooth', run: () => void openPhoneSettings(BLUETOOTH) }) },
    f717: { onPress: show('f717'), value: profile ? t(PROFILE_LABELS[profile]) : t('playerEngine.eqPresetCustom') },
    f718: {
      onPress: info('f718', 'playerGuide.outputDevice', {
        label: 'playerGuide.openOutput',
        run: () => void openPhoneSettings('com.android.settings.panel.action.MEDIA_OUTPUT', 'android.settings.panel.action.VOLUME', BLUETOOTH),
      }),
    },
    f716: { onPress: info('f716', 'playerGuide.safeVolume'), value: t('guideInfo.alwaysOn') },
  };

  return (
    <GuideScreen
      screen={22}
      bindings={bindings}
      other={[{ id: 'audio-reset', label: t('playerEngine.effectsReset'), control: 'button', onPress: resetAudioEffects }]}
      testID="player-audio-screen">
      {infoSheet}
      {pickSheet}
      {switches.sheet}
      <PlayerSheetFrame visible={open === 'f549' || open === 'f550'} title={t(guideKey(open === 'f550' ? 'f550' : 'f549'))} onClose={close} testID="audio-equalizer-sheet">
        <EffectsSection info={null} only={open === 'f550' ? 'presets' : 'bands'} />
      </PlayerSheetFrame>
      {open === 'f729' ? <PresetNameModal onClose={close} /> : null}
      <SliderSheet visible={open === 'f551'} featureId="f551" text={t('playerGuide.bassBoost')} value={fx.bassBoost} min={0} max={100} step={5} format={percent} onCommit={(bassBoost) => setAudioEffects({ bassBoost })} onClose={close} />
      <SliderSheet visible={open === 'f552'} featureId="f552" text={t('playerGuide.virtualizer')} value={fx.virtualizer} min={0} max={100} step={5} format={percent} onCommit={(virtualizer) => setAudioEffects({ virtualizer })} onClose={close} />
      <SliderSheet visible={open === 'f556'} featureId="f556" text={t('playerGuide.balance')} value={fx.balance} min={-100} max={100} step={10} origin={0} format={balance} onCommit={(next) => setAudioEffects({ balance: next })} onClose={close} />
      <EngineChoiceSheet
        visible={open === 'f555'}
        title={t(guideKey('f555'))}
        choices={[
          { value: 'stereo', label: t('playerGuide.stereo'), subtitle: t('playerGuide.stereoSub') },
          { value: 'mono', label: t('playerEngine.mono'), subtitle: t('playerEngine.monoSub') },
        ]}
        selected={fx.mono ? 'mono' : 'stereo'}
        onSelect={(value) => {
          setAudioEffects({ mono: value === 'mono' });
          close();
        }}
        onClose={close}
        testID="audio-mono-sheet"
      />
      <EngineChoiceSheet
        visible={open === 'f559'}
        title={t(guideKey('f559'))}
        subtitle={t('playerGuide.fade')}
        choices={FADE_SECONDS.map((value) => ({ value: value as number, label: fade(value) }))}
        selected={extras.fadeSeconds}
        onSelect={(fadeSeconds) => {
          setPlaybackExtras({ fadeSeconds });
          close();
        }}
        onClose={close}
        testID="audio-fade-sheet"
      />
      <EngineChoiceSheet
        visible={open === 'f717'}
        title={t(guideKey('f717'))}
        subtitle={t('playerGuide.headphoneProfile')}
        choices={HEADPHONE_PROFILES.map((value) => ({ value, label: t(PROFILE_LABELS[value]) }))}
        selected={profile}
        onSelect={(value) => {
          setAudioEffects({ ...HEADPHONE_SOUNDS[value], gains: [...HEADPHONE_SOUNDS[value].gains] });
          close();
        }}
        onClose={close}
        testID="audio-profile-sheet"
      />
    </GuideScreen>
  );
});
