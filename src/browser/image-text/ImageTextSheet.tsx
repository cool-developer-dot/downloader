import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { memo, useEffect, useState } from 'react';
import { ActivityIndicator, Share, View } from 'react-native';

import { notify } from '@/browser/capture/capture.service';
import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { Text } from '@/components/base/Text';
import { DsButton, DsText } from '@/design';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';

import type { PictureText } from './image-text-core';
import { readPicture } from './image-text.service';
import { useImageText, type PictureToRead } from './image-text.store';

/** #281: over the page, for a picture on it (Page menu → Copy from image, or a long press on the picture). */
export const ImageTextHost = memo(function ImageTextHost() {
  const { picture, close } = useImageText();
  return picture ? <ImageTextSheet key={picture.uri} picture={picture} onClose={close} /> : null;
});

/** #281 "Copy text from image": the picture, and its words to copy whole, share, or select a part of. Give it the picture's address as `key`. */
export const ImageTextSheet = memo(function ImageTextSheet({ picture, onClose, onAnother }: { picture: PictureToRead; onClose: () => void; onAnother?: () => void }) {
  const { colors } = useTheme();
  const { t, rtl } = useTranslation();
  const [found, setFound] = useState<PictureText | null>(null);

  useEffect(() => {
    let live = true;
    void readPicture(picture).then((result) => {
      if (live) setFound(result);
    });
    return () => {
      live = false;
    };
  }, [picture]);

  const text = found && 'text' in found ? found.text : null;
  const copy = async (words: string) => {
    await Clipboard.setStringAsync(words);
    notify(t('browserShare.copied'));
  };
  return (
    <SheetFrame
      visible
      title={t('guide.xCopyTextFromImage')}
      onClose={onClose}
      testID="image-text-sheet"
      footer={
        <View style={{ gap: 10 }}>
          {text ? (
            <View style={{ flexDirection: rtl.rowDirection, gap: 10 }}>
              <DsButton flex icon="copy" label={t('imageText.copyAll')} onPress={() => void copy(text)} testID="image-text-copy" />
              <DsButton flex variant="secondary" icon="share-2" label={t('common.share')} onPress={() => void Share.share({ message: text }).catch(() => undefined)} testID="image-text-share" />
            </View>
          ) : null}
          {found && onAnother ? <DsButton fullWidth variant="secondary" icon="image" label={t('imageText.another')} onPress={onAnother} testID="image-text-another" /> : null}
        </View>
      }>
      <View style={{ gap: 12 }}>
        <Image source={{ uri: picture.uri }} contentFit="contain" style={{ height: 130, borderRadius: 10, backgroundColor: colors.surface }} accessible={false} />
        {found == null ? (
          <View style={{ alignItems: 'center', gap: 10, paddingVertical: 20 }}>
            <ActivityIndicator color={colors.primary} />
            <DsText variant="body">{t('imageText.reading')}</DsText>
          </View>
        ) : 'text' in found ? (
          // Its own direction, not the app's: the words are in Latin letters.
          <Text variant="body" selectable style={{ writingDirection: 'ltr', textAlign: 'left' }} testID="image-text-words">
            {found.text}
          </Text>
        ) : (
          <View style={{ gap: 6, paddingVertical: 12 }}>
            <DsText variant="body" align="center" testID="image-text-problem">
              {t(found.problem)}
            </DsText>
            {found.languages ? (
              <DsText variant="rowSub" align="center">
                {t('imageText.languages')}
              </DsText>
            ) : null}
          </View>
        )}
      </View>
    </SheetFrame>
  );
});
