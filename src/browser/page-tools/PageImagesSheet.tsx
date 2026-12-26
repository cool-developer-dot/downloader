import { Image } from 'expo-image';
import { memo, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { downloadImage } from '@/browser/capture/image-download';
import { grabPageImages } from '@/browser/services/page-link-grabber';
import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { useBrowserStore } from '@/browser/stores';
import { tabControllerRegistry } from '@/browser/tabs/tab-controller-registry';
import { Pressable } from '@/components/base/Pressable';
import { DsButton, DsIcon, DsText } from '@/design';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';

/** #280 "Download Images": the page's pictures, all chosen; a tap leaves one out. Each is saved like a long-pressed one. */
export const PageImagesSheet = memo(function PageImagesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <SheetFrame visible={visible} title={t('guide.f280')} onClose={onClose} testID="page-images-sheet">
      {visible ? <PageImages onClose={onClose} /> : null}
    </SheetFrame>
  );
});

function PageImages({ onClose }: { onClose: () => void }) {
  const { colors } = useTheme();
  const { t, rtl } = useTranslation();
  const pageUrl = useBrowserStore((s) => s.currentUrl);
  const [images, setImages] = useState<string[] | null>(null);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    let live = true;
    const webView = tabControllerRegistry.get(useBrowserStore.getState().activeTabId)?.webViewRef.current;
    void grabPageImages(webView).then((found) => {
      if (live) setImages(found ?? []);
    });
    return () => {
      live = false;
    };
  }, []);

  if (images == null) return <ActivityIndicator color={colors.primary} accessibilityLabel={t('common.loading')} style={{ paddingVertical: 32 }} />;
  if (images.length === 0) {
    return (
      <DsText variant="body" align="center" style={{ paddingVertical: 24 }}>
        {t('guideNotes.noImages')}
      </DsText>
    );
  }
  const chosen = images.filter((url) => !left.has(url));
  const toggle = (url: string) =>
    setLeft((before) => {
      const next = new Set(before);
      if (!next.delete(url)) next.add(url);
      return next;
    });
  const save = async () => {
    onClose();
    for (const url of chosen) await downloadImage(url, pageUrl);
  };
  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: rtl.rowDirection, flexWrap: 'wrap', gap: 8 }}>
        {images.map((url, index) => {
          const on = !left.has(url);
          return (
            <Pressable
              key={url}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={t('guideNotes.imageA11y', { index: index + 1, count: images.length })}
              onPress={() => toggle(url)}
              testID={`page-image-${index + 1}`}
              style={{ width: 96, height: 96, borderRadius: 10, overflow: 'hidden', borderWidth: 2, borderColor: on ? colors.primary : colors.cardBorder, opacity: on ? 1 : 0.55 }}>
              <Image source={{ uri: url }} contentFit="cover" style={{ flex: 1 }} accessible={false} />
              {on ? (
                <View style={{ position: 'absolute', top: 5, end: 5, width: 22, height: 22, borderRadius: 11, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
                  <DsIcon name="check" size={14} color="textOnPrimary" strokeWidth={2.6} />
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      <DsButton
        fullWidth
        variant="primary"
        label={t('guideNotes.downloadImages', { count: chosen.length })}
        disabled={chosen.length === 0}
        onPress={() => void save()}
        testID="page-images-download"
      />
    </View>
  );
}
