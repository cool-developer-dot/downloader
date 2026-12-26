import { memo, useCallback, useMemo, useState } from 'react';

import { GuideScreen, useGuideInfo, useGuideSwitches, type GuideBindings, type GuideExtra } from '@/guide';
import { useTranslation } from '@/localization';
import { setWatchHistoryPaused, useWatchHistoryPaused } from '@/playback/history-pause-preference';
import { setResumePlayback, useResumePlayback } from '@/playback/resume-preference';
import {
  setAutoPlayNext,
  setNextEpisodePrompt,
  useAutoPlayNext,
  useNextEpisodePrompt,
} from '@/player/auto-next-preference';
import {
  setHeadsetKeySettings,
  useHeadsetKeySettings,
  VOLUME_KEY_MODES,
  type VolumeKeysMode,
} from '@/player/engine/headset-keys';
import { setPlaybackExtras, usePlaybackExtras } from '@/player/extras/playback-extras';
import { setDefaultOrientation, useDefaultOrientation } from '@/player/orientation-default-preference';
import { ORIENTATION_MODES, type OrientationMode } from '@/player/orientation-mode';
import { SEEK_STEP_OPTIONS } from '@/player/seek-step';
import { setSeekStepSeconds, useSeekStepSeconds } from '@/player/seek-step-preference';
import { setFillCutout, setInfoOverlay, useVideoDisplay } from '@/player/video-display-preference';
import { selectBackgroundPlayback, useSettingsStore } from '@/store/settings';

import { ChoiceSheet, type ChoiceOption } from '../browser-settings/ChoiceSheet';

const VOLUME_KEY_LABELS = {
  player: 'playerEngine.keysVolumePlayer',
  seek: 'playerEngine.keysVolumeSeek',
  system: 'playerEngine.keysVolumeSystem',
} as const;

type Sheet = 'orientation' | 'seek' | 'volumeKeys' | null;

/**
 * Guide screen 25, the Player's "Settings" (also Settings → Player): decoder and screen, audio and battery, remote and
 * privacy as the guide places them. The app's other app-wide Player settings, which the guide doesn't place, follow
 * under "Other options"; the ones it places on another screen (Gestures, Sleep & alarm, Music) are only there.
 */
export const PlayerSettingsScreen = memo(function PlayerSettingsScreen() {
  const { t } = useTranslation();
  const [sheet, setSheet] = useState<Sheet>(null);
  const close = useCallback(() => setSheet(null), []);

  const resume = useResumePlayback();
  const orientation = useDefaultOrientation();
  const seekStep = useSeekStepSeconds();
  const background = useSettingsStore(selectBackgroundPlayback);
  const keys = useHeadsetKeySettings();
  const extras = usePlaybackExtras();
  const display = useVideoDisplay(null);
  const historyPaused = useWatchHistoryPaused();
  const autoNext = useAutoPlayNext();
  const nextEpisode = useNextEpisodePrompt();

  const orientationOptions = useMemo(
    (): ChoiceOption<OrientationMode>[] =>
      ORIENTATION_MODES.map((mode) => ({ value: mode, label: t(`player.orientation.${mode}`) })),
    [t],
  );
  const seekOptions = useMemo(
    (): ChoiceOption<string>[] =>
      SEEK_STEP_OPTIONS.map((seconds) => ({
        value: String(seconds),
        label: t('videoPlayer.seekIntervalOption', { seconds }),
      })),
    [t],
  );
  const volumeOptions = useMemo(
    (): ChoiceOption<VolumeKeysMode>[] =>
      VOLUME_KEY_MODES.map((mode) => ({ value: mode, label: t(VOLUME_KEY_LABELS[mode]) })),
    [t],
  );

  const { info, sheet: infoSheet } = useGuideInfo();
  const always = t('guideInfo.alwaysOn');
  const switches = useGuideSwitches({
    f576: { value: display.fillCutout, onChange: setFillCutout, text: t('playerGuide.notch') },
    f701: { value: keys.remoteKeys, onChange: (remoteKeys) => setHeadsetKeySettings({ remoteKeys }), text: t('playerGuide.remoteKeys') },
  });
  const bindings: GuideBindings<25> = {
    f608: { onPress: info('f608', 'playerGuide.decoderHw'), value: always },
    f610: { value: true, onChange: () => undefined, disabled: true, note: t('playerGuide.decoderAuto') },
    f738: { onPress: info('f738', 'playerGuide.decoderFallback'), value: always },
    f576: switches.row('f576'),
    f578: { onPress: info('f578', 'playerGuide.foldable'), value: always },
    f579: { onPress: info('f579', 'playerGuide.tvMode') },
    f662: { value: extras.skipCorrupt, onChange: (skipCorrupt) => setPlaybackExtras({ skipCorrupt }), note: t('playerGuide.skipCorrupt') },
    f699: { value: extras.batterySaver, onChange: (batterySaver) => setPlaybackExtras({ batterySaver }), note: t('playerGuide.batterySaver') },
    f701: switches.row('f701'),
    f704: { value: true, onChange: () => undefined, disabled: true, note: t('playerGuide.analytics') },
    f687: { value: historyPaused, onChange: setWatchHistoryPaused, note: t('libraryStats.disableHistoryHint'), testID: 'player-settings-history' },
  };
  const other: GuideExtra[] = [
    { id: 'player-settings-resume', label: t('playerDesign.resumePlayback'), note: t('playerDesign.resumePlaybackSub'), value: resume, onChange: setResumePlayback },
    { id: 'player-settings-orientation', label: t('playerDesign.defaultOrientation'), value: t(`player.orientation.${orientation}`), onPress: () => setSheet('orientation') },
    { id: 'player-settings-seek', label: t('videoPlayer.seekInterval'), value: t('videoPlayer.seekIntervalOption', { seconds: seekStep }), onPress: () => setSheet('seek') },
    {
      id: 'player-settings-background',
      label: t('playerDesign.backgroundPlay'),
      note: t('settings.backgroundPlaybackHint'),
      value: background,
      onChange: (on) => useSettingsStore.getState().updateSetting('backgroundPlayback', on),
    },
    { id: 'player-settings-volume-keys', label: t('playerDesign.volumeKeys'), value: t(VOLUME_KEY_LABELS[keys.volumeKeys]), onPress: () => setSheet('volumeKeys') },
    { id: 'player-settings-info', label: t('videoPlayer.infoOverlay'), value: display.infoOverlay, onChange: setInfoOverlay },
    { id: 'player-settings-auto-next', label: t('videoPlayer.upNextSubtitle'), value: autoNext, onChange: setAutoPlayNext },
    { id: 'player-settings-next-episode', label: t('videoPlayer.nextEpisodePrompt'), value: nextEpisode, onChange: setNextEpisodePrompt },
  ];

  return (
    <GuideScreen screen={25} bindings={bindings} other={other} testID="player-settings-screen">
      {infoSheet}
      {switches.sheet}
      <ChoiceSheet
        visible={sheet === 'orientation'}
        title={t('playerDesign.defaultOrientation')}
        options={orientationOptions}
        value={orientation}
        onSelect={(mode) => {
          setDefaultOrientation(mode);
          close();
        }}
        onClose={close}
        testID="player-settings-orientation-sheet"
      />
      <ChoiceSheet
        visible={sheet === 'seek'}
        title={t('videoPlayer.seekInterval')}
        options={seekOptions}
        value={String(seekStep)}
        onSelect={(value) => {
          setSeekStepSeconds(Number(value));
          close();
        }}
        onClose={close}
        testID="player-settings-seek-sheet"
      />
      <ChoiceSheet
        visible={sheet === 'volumeKeys'}
        title={t('playerDesign.volumeKeys')}
        options={volumeOptions}
        value={keys.volumeKeys}
        onSelect={(mode) => {
          setHeadsetKeySettings({ volumeKeys: mode });
          close();
        }}
        onClose={close}
        testID="player-settings-volume-sheet"
      />
    </GuideScreen>
  );
});
