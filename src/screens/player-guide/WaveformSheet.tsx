import { memo, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';

import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { DsButton, DsText } from '@/design';
import { guideKey } from '@/guide';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import { openPlayer } from '@/navigation';
import { secondsAt, useWaveform } from '@/player/extras/waveform';
import { formatPlaybackTime } from '@/player/format-time';
import { usePlayerSessionHostStore } from '@/player/session-host/player-session-store';

const HEIGHT = 120;

/** #650 Waveform: the song's loud and quiet parts; while it plays, a tap jumps there. Rendered only while open. */
export const WaveformSheet = memo(function WaveformSheet({ mediaId, title, onClose }: { mediaId: string; title: string | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const waveform = useWaveform(mediaId);
  const [width, setWidth] = useState(0);
  const controller = usePlayerSessionHostStore(({ live }) => (live?.requestedMediaId === mediaId && live.session.isReady ? live.controller : null));
  const position = usePlayerSessionHostStore(({ live }) => (live?.requestedMediaId === mediaId ? Math.floor(live.session.positionSeconds * 4) / 4 : 0));
  const duration = usePlayerSessionHostStore(({ live }) => (live?.requestedMediaId === mediaId ? (live.session.durationSeconds ?? 0) : 0));
  const name = usePlayerSessionHostStore(({ live }) => (live?.requestedMediaId === mediaId ? live.session.displayName : null)) ?? title;

  const levels = waveform.state === 'ready' ? waveform.levels : [];
  const slot = levels.length > 0 ? width / levels.length : 0;
  const played = duration > 0 ? position / duration : 0;
  return (
    <SheetFrame
      visible
      title={t(guideKey('f650'))}
      onClose={onClose}
      testID="waveform-sheet"
      footer={
        controller ? undefined : (
          <DsButton
            label={t('files.play')}
            fullWidth
            onPress={() => {
              onClose();
              openPlayer(mediaId);
            }}
            testID="waveform-play"
          />
        )
      }>
      <View style={{ gap: 12 }}>
        {name ? (
          <DsText variant="rowTitle" numberOfLines={1}>
            {name}
          </DsText>
        ) : null}
        <Pressable
          disabled={!controller || duration <= 0}
          onPress={(event) => controller?.seekTo(secondsAt(event.nativeEvent.locationX, width, duration))}
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
          accessibilityRole="adjustable"
          accessibilityLabel={t(guideKey('f650'))}
          accessibilityValue={duration > 0 ? { text: `${formatPlaybackTime(position)} / ${formatPlaybackTime(duration)}` } : undefined}
          accessibilityActions={controller ? [{ name: 'increment' }, { name: 'decrement' }] : undefined}
          onAccessibilityAction={(event) => controller?.seekBy(event.nativeEvent.actionName === 'increment' ? 10 : -10)}
          // Time runs from left to right in every language, as on the player's own bar.
          style={{ height: HEIGHT, direction: 'ltr', justifyContent: 'center' }}
          testID="waveform-bars">
          {waveform.state === 'reading' ? (
            <ActivityIndicator color={colors.primary} />
          ) : waveform.state === 'failed' ? (
            <DsText variant="body">{t('playerGuide.waveformFailed')}</DsText>
          ) : width > 0 ? (
            <Svg width={width} height={HEIGHT} pointerEvents="none">
              {levels.map((level, i) => {
                const tall = Math.max(3, level * HEIGHT);
                return (
                  <Rect
                    key={i}
                    x={i * slot + slot * 0.18}
                    y={(HEIGHT - tall) / 2}
                    width={slot * 0.64}
                    height={tall}
                    rx={slot * 0.32}
                    fill={(i + 0.5) / levels.length <= played ? colors.primary : colors.border}
                  />
                );
              })}
            </Svg>
          ) : null}
        </Pressable>
        {duration > 0 ? (
          <View style={{ flexDirection: 'row', direction: 'ltr', justifyContent: 'space-between' }}>
            <DsText variant="rowSub">{formatPlaybackTime(position)}</DsText>
            <DsText variant="rowSub">{formatPlaybackTime(duration)}</DsText>
          </View>
        ) : null}
        {waveform.state === 'ready' ? <DsText variant="rowSub">{t(controller ? 'playerGuide.waveformTap' : 'playerGuide.waveformPlay')}</DsText> : null}
      </View>
    </SheetFrame>
  );
});
