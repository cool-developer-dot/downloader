import { requireNativeView } from 'expo';
import type { VideoPlayer } from 'expo-video';
import { memo, type ComponentType } from 'react';
import { processColor, type StyleProp, type ViewStyle } from 'react-native';

import { getVidoraPlayer } from '@modules/vidorax-media';

type NativeProps = { player: VideoPlayer; playing: boolean; barColor: number; style?: StyleProp<ViewStyle>; pointerEvents?: 'none' };

/** VisualizerView.kt; null without the native module. */
const NativeVisualizer: ComponentType<NativeProps> | null = getVidoraPlayer() ? requireNativeView<NativeProps>('VidoraPlayer') : null;

/** The guide's Visualizer: bars that move with the player's sound. Decoration only, so screen readers skip it. */
export const VisualizerBars = memo(function VisualizerBars({ player, playing, color, style }: { player: VideoPlayer; playing: boolean; color: string; style?: StyleProp<ViewStyle> }) {
  if (!NativeVisualizer) return null;
  return <NativeVisualizer player={player} playing={playing} barColor={processColor(color) as number} style={style} pointerEvents="none" />;
});
