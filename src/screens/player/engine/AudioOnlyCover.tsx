import { Image } from 'expo-image';
import type { VideoPlayer } from 'expo-video';
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { DsIcon, DsText } from '@/design';
import { useTranslation } from '@/localization';
import { VisualizerBars } from '@/player/engine/VisualizerBars';
import { useAlbumArt } from '@/player/extras/album-art';

export type AudioOnlyCoverProps = {
  visible: boolean;
  title: string;
  /** The song playing (it has no picture of its own): its album art shows, and nothing about the picture being off. */
  songId?: string | null;
  /** Without words and icon: on the small card the controls lie where they are. */
  quiet?: boolean;
  /** The player whose sound moves the bars, with the guide's Visualizer on; faint while the controls lie over them. */
  bars?: { player: VideoPlayer; playing: boolean; faint: boolean } | null;
};

/**
 * P17 #574: what the picture's place shows while Audio Only Mode is on — the video's title and how to get the picture
 * back — or while a song plays. Touches pass through, so the Player's taps and gestures keep working.
 */
export const AudioOnlyCover = memo(function AudioOnlyCover({ visible, title, songId = null, quiet = false, bars = null }: AudioOnlyCoverProps) {
  const { t } = useTranslation();
  const art = useAlbumArt(visible ? songId : null);
  if (!visible) {
    return null;
  }
  const note = songId ? null : t('playerEngine.audioOnlyCoverSub');
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.cover]}
      accessible
      accessibilityLabel={[songId ? null : t('playerEngine.audioOnlyCover'), title, note].filter(Boolean).join('. ')}
      testID="player-audio-only-cover">
      {art ? <Image source={{ uri: art }} style={StyleSheet.absoluteFill} contentFit="contain" /> : null}
      {quiet || art ? null : (
        <>
          <DsIcon name="music" size={44} color="#FFFFFF" />
          <DsText variant="cardTitle" color="#FFFFFF" align="center" numberOfLines={2} style={styles.title}>
            {title}
          </DsText>
          {note ? (
            <DsText variant="rowSub" color="rgba(255,255,255,0.78)" align="center" style={styles.sub}>
              {note}
            </DsText>
          ) : null}
        </>
      )}
      {bars ? <VisualizerBars player={bars.player} playing={bars.playing} color="rgba(255,255,255,0.85)" style={[styles.bars, bars.faint && styles.faint]} /> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  cover: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#101014',
    paddingHorizontal: 24,
  },
  bars: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 0,
    height: '27%',
  },
  faint: {
    opacity: 0.22,
  },
  title: {
    marginTop: 12,
  },
  sub: {
    marginTop: 6,
  },
});
