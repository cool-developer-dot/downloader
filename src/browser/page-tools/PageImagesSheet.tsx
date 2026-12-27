import { Image } from 'expo-image';
import { memo, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { downloadImage } from '@/browser/capture/image-download';
import { grabPageImages } from '@/browser/services/page-link-grabber';
import { useImageText } from '@/browser/image-text/image-text.store';
import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { useBrowserStore } from '@/browser/stores';
import { tabControllerRegistry } from '@/browser/tabs/tab-controller-registry';
import { Pressable } from '@/components/base/Pressable';
import { DsButton, DsChip, DsChipRow, DsIcon, DsText } from '@/design';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';

import { usePageImages } from './page-images.store';

const COLUMNS = 3;

/**
 * #280 "Download Images": the page's pictures, all chosen; a tap leaves one out, "Select none" starts empty. Each is
 * saved like a long-pressed one. #281 "Copy from image": the same pictures, and a tap reads that one.
 */
export const PageImagesHost = memo(function PageImagesHost() {
  const { open, hide } = usePageImages();
  return open ? <PageImages forText={open === 'text'} onClose={hide} /> : null;
});

function PageImages({ forText, onClose }: { forText: boolean; onClose: () => void }) {
  const { colors } = useTheme();
  const { t, rtl } = useTranslation();
  const pageUrl = useBrowserStore((s) => s.currentUrl);
  const [images, setImages] = useState<string[] | null>(null);
  const [answered, setAnswered] = useState(true);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    let live = true;
    const tabId = useBrowserStore.getState().activeTabId;
    const webView = tabControllerRegistry.get(tabId)?.webViewRef.current;
    void grabPageImages(webView).then((found) => {
      if (!live) return;
      setImages(found ?? []);
      setAnswered(found != null);
    });
    return () => {
      live = false;
    };
  }, []);

  const chosen = images?.filter((url) => !left.has(url)) ?? [];
  const toggle = (url: string) =>
    setLeft((before) => {
      const next = new Set(before);
      if (!next.delete(url)) next.add(url);
      return next;
    });
  const readText = (url: string) => {
    onClose();
    useImageText.getState().read({ uri: url, pageUrl });
  };
  const save = async () => {
    onClose();
    for (const url of chosen) await downloadImage(url, pageUrl);
  };
  return (
    <SheetFrame
      visible
      title={t(forText ? 'guide.xCopyTextFromImage' : 'guide.f280')}
      onClose={onClose}
      testID="page-images-sheet"
      footer={
        images?.length && !forText ? (
          <DsButton
            fullWidth
            variant="primary"
            label={t('guideNotes.downloadImages', { count: chosen.length })}
            disabled={chosen.length === 0}
            onPress={() => void save()}
            testID="page-images-download"
          />
        ) : undefined
      }>
      {images == null ? (
        <ActivityIndicator color={colors.primary} accessibilityLabel={t('common.loading')} style={{ paddingVertical: 32 }} />
      ) : images.length === 0 ? (
        <DsText variant="body" align="center" style={{ paddingVertical: 24 }}>
          {t(!answered ? 'guideNotes.pageNoAnswer' : forText ? 'imageText.noneOnPage' : 'guideNotes.noImages')}
        </DsText>
      ) : (
        <View style={{ gap: 12 }}>
          {forText ? (
            <DsText variant="body">{t('imageText.pick')}</DsText>
          ) : (
            <DsChipRow>
              <DsChip
                label={t(chosen.length > 0 ? 'bulkAdd.selectNone' : 'bulkAdd.selectAll')}
                onPress={() => setLeft(new Set(chosen.length > 0 ? images : []))}
                testID="page-images-all"
              />
            </DsChipRow>
          )}
          <View style={{ flexDirection: rtl.rowDirection, flexWrap: 'wrap', margin: -4 }}>
            {images.map((url, index) => {
              const on = !forText && !left.has(url);
              return (
                <View key={url} style={{ width: `${100 / COLUMNS}%`, aspectRatio: 1, padding: 4 }}>
                  <Pressable
                    accessibilityRole={forText ? 'button' : 'checkbox'}
                    accessibilityState={forText ? undefined : { checked: on }}
                    accessibilityLabel={t('guideNotes.imageA11y', { index: index + 1, count: images.length })}
                    onPress={() => (forText ? readText(url) : toggle(url))}
                    testID={`page-image-${index + 1}`}
                    style={{ flex: 1, borderRadius: 10, overflow: 'hidden', borderWidth: 2, borderColor: on ? colors.primary : colors.cardBorder, opacity: on || forText ? 1 : 0.55 }}>
                    <Image source={{ uri: url }} contentFit="cover" style={{ flex: 1 }} accessible={false} />
                    {on ? (
                      <View style={{ position: 'absolute', top: 5, end: 5, width: 22, height: 22, borderRadius: 11, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
                        <DsIcon name="check" size={14} color="textOnPrimary" strokeWidth={2.6} />
                      </View>
                    ) : null}
                  </Pressable>
                </View>
              );
            })}
          </View>
        </View>
      )}
    </SheetFrame>
  );
}
