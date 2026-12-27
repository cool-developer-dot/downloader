import { Image } from 'expo-image';
import { memo, useEffect, useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { DsIconButton, DsText } from '@/design';
import { fileOnPhone } from '@/files/ops/bytes';
import { fileLabel } from '@/files/ui/file-fields';
import { fileExtension } from '@/files/ui/file-types';
import type { FileEntry } from '@/files/ui/files-index';
import { useTranslation } from '@/localization';

const MAX_ZOOM = 6;
const SLIDE_MS = 4000;
/** Behind a drawing (SVG): most have no background of their own, and black lines would vanish on the black page. */
const DRAWING_BACKDROP = '#8E8E93';

/** #864 Image viewer, #876 Zoom (pinch, double tap), #865 Slideshow: a swipe steps through the pictures of the list. */
export const ImageViewer = memo(function ImageViewer({ files, start, slideshow, onShow }: { files: readonly FileEntry[]; start: string; slideshow: boolean; onShow: (file: FileEntry) => void }) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(() => Math.max(0, files.findIndex((file) => file.id === start)));
  const [playing, setPlaying] = useState(slideshow);
  const file = files[index] ?? files[0]!;
  const many = files.length > 1;

  const go = (steps: number) => {
    const next = (index + steps + files.length) % files.length;
    setIndex(next);
    onShow(files[next]!);
  };
  useEffect(() => {
    if (!playing || files.length < 2) return undefined;
    const timer = setTimeout(() => {
      const next = (index + 1) % files.length;
      setIndex(next);
      onShow(files[next]!);
    }, SLIDE_MS);
    return () => clearTimeout(timer);
  }, [files, index, onShow, playing]);

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }} testID="files-image-viewer">
      <ZoomPicture key={file.id} file={file} onStep={many ? go : undefined} />
      {many ? (
        <View style={{ position: 'absolute', bottom: 16, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 14 }}>
          <DsIconButton icon="skip-back" accessibilityLabel={t('filesGuide.imagePrevious')} onPress={() => go(-1)} testID="files-image-previous" />
          <DsIconButton
            icon={playing ? 'pause' : 'play'}
            accessibilityLabel={playing ? t('filesGuide.slideshowStop') : t('filesGuide.slideshowStart')}
            onPress={() => setPlaying(!playing)}
            testID="files-image-slideshow"
          />
          <DsText variant="chip" color="textOnPrimary">{`${index + 1} / ${files.length}`}</DsText>
          <DsIconButton icon="skip-forward" accessibilityLabel={t('filesGuide.imageNext')} onPress={() => go(1)} testID="files-image-next" />
        </View>
      ) : null}
    </View>
  );
});

function ZoomPicture({ file, onStep }: { file: FileEntry; onStep?: (steps: number) => void }) {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const drawing = fileExtension(fileLabel(file)) === 'svg';
  const scale = useSharedValue(1);
  const from = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const fromX = useSharedValue(0);
  const fromY = useSharedValue(0);

  useEffect(() => {
    let live = true;
    void fileOnPhone(file).then(
      (found) => live && setUri(found.uri),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [file]);

  const gesture = useMemo(() => {
    const settle = () => {
      'worklet';
      const reachX = ((scale.get() - 1) * width) / 2;
      const reachY = ((scale.get() - 1) * height) / 2;
      x.set(withTiming(Math.min(reachX, Math.max(-reachX, x.get()))));
      y.set(withTiming(Math.min(reachY, Math.max(-reachY, y.get()))));
    };
    const pinch = Gesture.Pinch()
      .onStart(() => {
        from.set(scale.get());
      })
      .onUpdate((event) => {
        scale.set(Math.min(MAX_ZOOM, Math.max(1, from.get() * event.scale)));
      })
      .onEnd(settle);
    const pan = Gesture.Pan()
      .onStart(() => {
        fromX.set(x.get());
        fromY.set(y.get());
      })
      .onUpdate((event) => {
        x.set(fromX.get() + event.translationX);
        if (scale.get() > 1) y.set(fromY.get() + event.translationY);
      })
      .onEnd((event) => {
        if (scale.get() <= 1.01 && onStep && Math.abs(event.translationX) > 70) runOnJS(onStep)(event.translationX < 0 ? 1 : -1);
        settle();
      });
    const double = Gesture.Tap()
      .numberOfTaps(2)
      .onEnd(() => {
        const zoomed = scale.get() > 1.01;
        scale.set(withTiming(zoomed ? 1 : 2.5));
        if (zoomed) {
          x.set(withTiming(0));
          y.set(withTiming(0));
        }
      });
    return Gesture.Race(double, Gesture.Simultaneous(pinch, pan));
  }, [from, fromX, fromY, height, onStep, scale, width, x, y]);

  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }] }));

  if (failed) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: 24 }}>
        <DsText variant="body" color="textOnPrimary" align="center">
          {t('files.openFailed')}
        </DsText>
      </View>
    );
  }
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[{ flex: 1 }, style]} accessible accessibilityRole="image" accessibilityLabel={fileLabel(file)}>
        {uri ? <Image source={{ uri }} style={{ flex: 1, backgroundColor: drawing ? DRAWING_BACKDROP : undefined }} contentFit="contain" onError={() => setFailed(true)} /> : null}
      </Animated.View>
    </GestureDetector>
  );
}
