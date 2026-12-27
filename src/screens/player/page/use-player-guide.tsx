import { useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

import { DsButton, DsRow, DsRowGroup, DsText } from '@/design';
import { guideKey, useGuideInfo, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { formatPlaybackRateChip, formatPlaybackTime } from '@/player';
import { setSpeedSettings, useSpeedSettings } from '@/player/engine/speed-settings';
import { useFileTags } from '@/player/extras/media-file-tags';
import { videoNotes } from '@/player/extras/media-text-store';
import {
  INTRO_SECONDS,
  PICTURE_MAX,
  PICTURE_MIN,
  setPlaybackExtras,
  usePlaybackExtras,
  VIDEO_FILTERS,
  type VideoFilterId,
} from '@/player/extras/playback-extras';
import type { MirrorMode, VideoFit } from '@/player/video-display';
import { mirrorModeLabel, videoFitLabel } from '@/player/video-display-labels';
import { SliderSheet } from '@/screens/player-guide/SliderSheet';

import { EngineChoiceSheet } from '../engine/EngineChoiceSheet';
import { EngineSlider } from '../engine/EngineSlider';
import { PlayerSheetFrame } from './PlayerSheetFrame';
import { announcePlayer } from './use-player-not-yet';
import { VideoNotesModal } from './VideoNotesModal';

const SLOW_MOTION_RATE = 0.5;
/** The picture's colours are changed with Android's RenderEffect, which older phones don't have. */
const CAN_FILTER = Platform.OS === 'android' && Number(Platform.Version) >= 31;

const FILTER_LABELS = {
  none: 'playerGuide.filterNone',
  vivid: 'playerGuide.filterVivid',
  warm: 'playerGuide.filterWarm',
  cool: 'playerGuide.filterCool',
  mono: 'playerGuide.filterMono',
  sepia: 'playerGuide.filterSepia',
} as const satisfies Record<VideoFilterId, string>;

export type PlayerGuideInput = {
  mediaId: string | null;
  title: string | null;
  /** The video takes commands (loaded, no error). */
  ready: boolean;
  playbackRate: number;
  seekStepSeconds: number;
  display: { fit: VideoFit; mirror: MirrorMode; infoOverlay: boolean };
  audioOnly: boolean;
  floatingSupported: boolean;
  autoPlayNext: boolean;
  nextEpisodePrompt: boolean;
  abLabel: string;
  /** How much of the A-B loop is set: a loop can be saved once both points are. */
  abPoints: { a: number | null; b: number | null };
  bookmarks: { available: boolean; count: number };
  actions: {
    openAspectRatio: () => void;
    setAudioOnly: (on: boolean) => void;
    openFloatingWindow: () => void;
    stop: () => void;
    openSeekInterval: () => void;
    openFrameByFrame: () => void;
    openJumpToTime: () => void;
    setAutoPlayNext: (on: boolean) => void;
    openSpeed: () => void;
    setRate: (rate: number) => void;
    abRepeat: () => void;
    openAbRepeat: () => void;
    nameLoop: () => void;
    setFit: (fit: VideoFit) => void;
    openMirrorFlip: () => void;
    setInfoOverlay: (on: boolean) => void;
    openBookmarks: () => void;
    seekTo: (seconds: number) => void;
    setNextEpisodePrompt: (on: boolean) => void;
    openCustomizeControls: () => void;
  };
};

type Sheet = 'colours' | 'filter' | 'blueLight' | 'chapters' | 'notes' | 'intro' | null;

/**
 * Guide screen 19 "Video": what each of its buttons and chips does on the video that plays. The Player's own sheets
 * are opened through `actions`; the ones only this screen has (colours, filters, chapters, notes, the intro's length)
 * are `sheets`, to be rendered once.
 */
export function usePlayerGuide(input: PlayerGuideInput): { bindings: GuideBindings<19>; sheets: ReactNode; sheetOpen: boolean } {
  const { t } = useTranslation();
  const { mediaId, ready, playbackRate, display, abPoints, bookmarks, actions } = input;
  const extras = usePlaybackExtras();
  const speed = useSpeedSettings();
  const note = videoNotes.useText(mediaId);
  const [sheet, setSheet] = useState<Sheet>(null);
  const close = () => setSheet(null);
  const { info, sheet: infoSheet } = useGuideInfo();
  const chapters = useFileTags(sheet === 'chapters' ? mediaId : null)?.chapters ?? [];

  const rateIs = (rate: number) => Math.abs(playbackRate - rate) < 1e-6;
  const switchRate = (rate: number) => () => actions.setRate(rateIs(rate) ? 1 : rate);
  const switchFit = (fit: VideoFit) => () => actions.setFit(display.fit === fit ? 'fit' : fit);
  const coloured = extras.contrast !== 100 || extras.saturation !== 100;
  const percent = (n: number) => t('playerEngine.percent', { n });
  const loopSet = abPoints.a != null && abPoints.b != null;

  const bindings: GuideBindings<19> = {
    f564: { onPress: actions.openAspectRatio, value: videoFitLabel(t, display.fit) },
    f574: { onPress: () => actions.setAudioOnly(!input.audioOnly), selected: input.audioOnly, disabled: !ready },
    f697: { onPress: actions.openFloatingWindow, disabled: !ready || !input.floatingSupported },

    f520: { onPress: actions.stop, disabled: !ready },
    f527: { onPress: actions.openSeekInterval, value: t('videoPlayer.seekIntervalOption', { seconds: input.seekStepSeconds }) },
    f531: { onPress: actions.openFrameByFrame, disabled: !ready },
    f532: { onPress: actions.openJumpToTime, disabled: !ready },
    f534: { value: input.autoPlayNext, onChange: actions.setAutoPlayNext },
    f537: { onPress: actions.openSpeed, value: formatPlaybackRateChip(playbackRate), selected: !rateIs(1) },
    f538: { onPress: () => setSpeedSettings({ pitchCorrection: !speed.pitchCorrection }), selected: speed.pitchCorrection },
    f541: { onPress: actions.abRepeat, value: input.abLabel, selected: loopSet, disabled: !ready },
    f543: { onPress: switchRate(SLOW_MOTION_RATE), selected: rateIs(SLOW_MOTION_RATE), disabled: !ready },
    f544: {
      onPress: switchRate(speed.shortcutRate),
      value: formatPlaybackRateChip(speed.shortcutRate),
      selected: rateIs(speed.shortcutRate),
      disabled: !ready,
    },
    f722: {
      onPress: () => {
        if (loopSet) {
          actions.nameLoop();
        } else {
          announcePlayer(t('playerGuide.abFirst'));
          actions.openAbRepeat();
        }
      },
      disabled: !ready,
    },

    f565: { onPress: switchFit('crop'), selected: display.fit === 'crop' },
    f566: { onPress: switchFit('stretch'), selected: display.fit === 'stretch' },
    f571: { onPress: CAN_FILTER ? () => setSheet('colours') : info('f571', 'playerGuide.pictureNeedsAndroid12'), selected: coloured },
    f572: {
      onPress: CAN_FILTER ? () => setSheet('filter') : info('f572', 'playerGuide.pictureNeedsAndroid12'),
      value: t(FILTER_LABELS[extras.filter]),
      selected: extras.filter !== 'none',
    },
    f573: { onPress: actions.openMirrorFlip, value: mirrorModeLabel(t, display.mirror), selected: display.mirror !== 'none' },
    f723: { onPress: () => setSheet('blueLight'), value: percent(extras.blueLight), selected: extras.blueLight > 0 },
    f721: { onPress: () => actions.setInfoOverlay(!display.infoOverlay), selected: display.infoOverlay },

    f739: { onPress: info('f739', 'playerGuide.splitScreen') },
    f705: { onPress: actions.openBookmarks, value: String(bookmarks.count), disabled: !ready || !bookmarks.available },
    f706: { onPress: () => setSheet('chapters'), disabled: !ready },
    f727: { onPress: () => setSheet('notes'), selected: note.length > 0, disabled: !mediaId },
    f733: { onPress: () => actions.setNextEpisodePrompt(!input.nextEpisodePrompt), selected: input.nextEpisodePrompt },
    f734: {
      value: extras.skipIntro,
      onChange: (skipIntro) => {
        setPlaybackExtras({ skipIntro });
        if (skipIntro) setSheet('intro');
      },
    },
    f692: { onPress: actions.openCustomizeControls },
  };

  const sheets = (
    <>
      {infoSheet}
      <PlayerSheetFrame visible={sheet === 'colours'} title={t(guideKey('f571'))} subtitle={t('playerGuide.pictureHint')} onClose={close} testID="player-colours-sheet">
        <EngineSlider
          label={t('playerGuide.pictureContrast')}
          value={extras.contrast}
          min={PICTURE_MIN}
          max={PICTURE_MAX}
          step={5}
          origin={100}
          format={percent}
          onCommit={(contrast) => setPlaybackExtras({ contrast })}
          testID="player-contrast"
        />
        <EngineSlider
          label={t('playerGuide.pictureSaturation')}
          value={extras.saturation}
          min={PICTURE_MIN}
          max={PICTURE_MAX}
          step={5}
          origin={100}
          format={percent}
          onCommit={(saturation) => setPlaybackExtras({ saturation })}
          testID="player-saturation"
        />
        <DsButton
          label={t('playerGuide.pictureNormal')}
          variant="secondary"
          fullWidth
          disabled={!coloured}
          onPress={() => setPlaybackExtras({ contrast: 100, saturation: 100 })}
          testID="player-colours-normal"
        />
      </PlayerSheetFrame>
      <EngineChoiceSheet
        visible={sheet === 'filter'}
        title={t(guideKey('f572'))}
        subtitle={t('playerGuide.pictureHint')}
        choices={VIDEO_FILTERS.map((value) => ({ value, label: t(FILTER_LABELS[value]) }))}
        selected={extras.filter}
        onSelect={(filter) => {
          setPlaybackExtras({ filter });
          close();
        }}
        onClose={close}
        testID="player-filter-sheet"
      />
      <SliderSheet
        visible={sheet === 'blueLight'}
        featureId="f723"
        text={t('playerGuide.blueLight')}
        value={extras.blueLight}
        min={0}
        max={100}
        step={10}
        format={(n) => (n === 0 ? t('common.off') : percent(n))}
        onCommit={(blueLight) => setPlaybackExtras({ blueLight })}
        onClose={close}
      />
      <PlayerSheetFrame visible={sheet === 'chapters'} title={t(guideKey('f706'))} subtitle={input.title ?? undefined} onClose={close} testID="player-chapters-sheet">
        {chapters.length === 0 ? (
          <DsText variant="rowSub">{t('playerGuide.chaptersNone')}</DsText>
        ) : (
          <DsRowGroup>
            {chapters.map((chapter, index) => (
              <DsRow
                key={`${index}-${chapter.startSeconds}`}
                title={chapter.title}
                value={formatPlaybackTime(chapter.startSeconds)}
                trailing="none"
                onPress={() => {
                  close();
                  actions.seekTo(chapter.startSeconds);
                }}
                testID={`player-chapter-${index}`}
              />
            ))}
          </DsRowGroup>
        )}
      </PlayerSheetFrame>
      <VideoNotesModal
        visible={sheet === 'notes'}
        initialText={note}
        maxLength={videoNotes.maxLength}
        onSave={(text) => {
          if (mediaId) videoNotes.set(mediaId, text);
          close();
          announcePlayer(t(text.trim() ? 'playerGuide.notesSaved' : 'playerGuide.notesCleared'));
        }}
        onClose={close}
      />
      <EngineChoiceSheet
        visible={sheet === 'intro'}
        title={t('playerGuide.introLength')}
        subtitle={t('playerGuide.introLengthHint')}
        choices={INTRO_SECONDS.map((value) => ({ value, label: t('playerGuide.seconds', { n: value }) }))}
        selected={extras.introSeconds}
        onSelect={(introSeconds) => {
          setPlaybackExtras({ introSeconds });
          close();
        }}
        onClose={close}
        testID="player-intro-sheet"
      />
    </>
  );
  return { bindings, sheets, sheetOpen: sheet != null };
}
