import { Image } from 'expo-image';
import { memo, useState } from 'react';

import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { DsButton, DsText } from '@/design';
import { GuideScreen, guideKey, useGuideSwitches, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { VisualizerBars } from '@/player/engine/VisualizerBars';
import { albumArtUri, saveAlbumArt } from '@/player/extras/album-art';
import { MediaTagsModal } from '@/screens/media-edit/MediaTagsModal';
import { announcePlayer } from '@/screens/player/page/use-player-not-yet';
import type { PlayableItem } from '@/player/extras/browser-media';
import { setPlaybackExtras, usePlaybackExtras } from '@/player/extras/playback-extras';
import { usePlayerSessionHostStore } from '@/player/session-host/player-session-store';
import { useTheme } from '@/hooks/use-theme';

import { LyricsSheet } from './LyricsSheet';
import { usePlayerRun } from './use-player-run';
import { WaveformSheet } from './WaveformSheet';

type Open =
  | { what: 'lyrics' | 'synced'; id: string }
  | { what: 'tags'; id: string; title: string }
  | { what: 'waveform'; id: string }
  | { what: 'art'; id: string; title: string; uri: string | null };

/** The bars of what plays now, under the Visualizer's switch; nothing when nothing plays. */
function PlayingBars() {
  const { colors } = useTheme();
  const player = usePlayerSessionHostStore(({ live }) => (live?.session.isReady ? live.player : null));
  const playing = usePlayerSessionHostStore(({ live }) => live?.session.isPlaying === true);
  return player ? <VisualizerBars player={player} playing={playing} color={colors.primary} style={{ height: 90 }} /> : null;
}

/** Guide screen 50 "Lyrics & tags": the words, the names and the picture that go with a song. */
export const LyricsTagsScreen = memo(function LyricsTagsScreen() {
  const { t } = useTranslation();
  const { withMedia, pick, pickOwn, sheet } = usePlayerRun();
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const titleOf = (item: PlayableItem) => item.title || item.fileName;
  const { visualizer } = usePlaybackExtras();
  const switches = useGuideSwitches({
    xVisualizer: {
      value: visualizer,
      onChange: (on) => setPlaybackExtras({ visualizer: on }),
      text: t('playerGuide.visualizer'),
      extra: visualizer ? <PlayingBars /> : null,
    },
  });
  const bindings: GuideBindings<50> = {
    f639: { onPress: withMedia('f639', 'audio', (id) => setOpen({ what: 'lyrics', id })) },
    f640: { onPress: withMedia('f640', 'audio', (id) => setOpen({ what: 'synced', id })) },
    f638: { onPress: pickOwn('f638', 'any', (item) => setOpen({ what: 'tags', id: item.id, title: titleOf(item) })) },
    f637: {
      onPress: pick('f637', 'audio', (item) => {
        void albumArtUri(item.id)
          .catch(() => null)
          .then((uri) => setOpen({ what: 'art', id: item.id, title: titleOf(item), uri }));
      }),
    },
    f650: { onPress: withMedia('f650', 'audio', (id) => setOpen({ what: 'waveform', id })) },
    xVisualizer: switches.row('xVisualizer'),
  };
  const save = async (id: string, title: string) => {
    try {
      if (await saveAlbumArt(id, title)) announcePlayer(t('common.saved'));
    } catch {
      announcePlayer(t('playerGuide.fileFailed'));
    }
  };
  return (
    <GuideScreen screen={50} bindings={bindings} testID="player-lyrics-tags-screen">
      {sheet}
      {switches.sheet}
      {open?.what === 'waveform' ? <WaveformSheet mediaId={open.id} title={null} onClose={close} /> : null}
      {open?.what === 'lyrics' || open?.what === 'synced' ? <LyricsSheet mediaId={open.id} synced={open.what === 'synced'} onClose={close} /> : null}
      {open?.what === 'tags' ? <MediaTagsModal visible id={open.id} title={open.title} onClose={close} /> : null}
      {open?.what === 'art' ? (
        <SheetFrame
          visible
          title={t(guideKey('f637'))}
          onClose={close}
          testID="album-art-sheet"
          footer={open.uri ? <DsButton label={t('playerGuide.artSave')} fullWidth onPress={() => void save(open.id, open.title)} testID="album-art-save" /> : undefined}>
          {open.uri ? (
            <Image source={{ uri: open.uri }} style={{ width: '100%', aspectRatio: 1, borderRadius: 14 }} contentFit="contain" accessibilityLabel={open.title} />
          ) : null}
          <DsText variant="body" style={{ marginTop: 10 }}>
            {open.uri ? open.title : t('playerGuide.artNone', { title: open.title })}
          </DsText>
        </SheetFrame>
      ) : null}
    </GuideScreen>
  );
});
