import { memo, useState } from 'react';

import { GuideScreen, guideKey, useGuideInfo, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { setSubtitleAutoDetect, useSubtitleAutoDetect } from '@/player/subtitles/subtitle-preference';
import { resetSubtitleStyle, setSubtitleStyle, useSubtitleStyle } from '@/player/subtitles/subtitle-style-preference';
import { SubtitleStyleSheet, subtitleStyleValue, type SubtitleStylePart } from '@/screens/player/page/SubtitleStyleSheet';

import { SubtitleEditorSheet } from './SubtitleEditorSheet';
import { usePlayerRun } from './use-player-run';

const PART_IDS = { size: 'f592', color: 'f593', font: 'f594', edge: 'f595', position: 'f596' } as const;

/**
 * Guide screen 21 "Subtitles". The style and auto detect are app-wide and set here; the tracks, their encoding and
 * their timing belong to one video, so those rows open it in the Player with the right sheet up.
 */
export const SubtitlesScreen = memo(function SubtitlesScreen() {
  const { t } = useTranslation();
  const autoDetect = useSubtitleAutoDetect();
  const style = useSubtitleStyle();
  const { info, sheet: infoSheet } = useGuideInfo();
  const { run, withMedia, sheet: pickSheet } = usePlayerRun();
  const [part, setPart] = useState<SubtitleStylePart | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const styleRow = (which: SubtitleStylePart) => ({ onPress: () => setPart(which), value: subtitleStyleValue(t, style, which) });

  const bindings: GuideBindings<21> = {
    f589: { onPress: run('f589', 'p3.load') },
    f602: { onPress: run('f602', 'p3.off') },
    f590: { value: autoDetect, onChange: setSubtitleAutoDetect, note: t('playerGuide.autoDetect') },
    f598: { onPress: run('f598', 'p3.track') },
    f599: { onPress: run('f599', 'p4.second') },
    f603: { onPress: info('f603', 'playerGuide.subtitleFormats'), value: 'SRT, VTT, ASS' },
    f601: { onPress: run('f601', 'p3.encoding') },
    f592: styleRow('size'),
    f593: styleRow('color'),
    f594: styleRow('font'),
    f595: styleRow('edge'),
    f596: styleRow('position'),
    f597: { onPress: run('f597', 'p3.sync') },
    f600: { onPress: info('f600', 'playerGuide.rtlSubtitles'), value: t('guideInfo.alwaysOn') },
    f604: { onPress: withMedia('f604', 'video', setEditing, true) },
  };

  return (
    <GuideScreen
      screen={21}
      bindings={bindings}
      other={[{ id: 'subtitles-reset', label: t('videoPlayer.subtitleStyleReset'), control: 'button', onPress: resetSubtitleStyle }]}
      testID="player-subtitles-screen">
      {infoSheet}
      {pickSheet}
      <SubtitleStyleSheet
        visible={part != null}
        only={part ?? undefined}
        title={part ? t(guideKey(PART_IDS[part])) : undefined}
        style={style}
        showSecond={part === 'position'}
        onChange={setSubtitleStyle}
        onReset={resetSubtitleStyle}
        onClose={() => setPart(null)}
      />
      {editing ? <SubtitleEditorSheet mediaId={editing} onClose={() => setEditing(null)} /> : null}
    </GuideScreen>
  );
});
