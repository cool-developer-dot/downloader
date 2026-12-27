import { memo, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import WebView from 'react-native-webview';

import { Box } from '@/components/base/Box';
import { ds, DsButton, DsIconButton, DsText } from '@/design';
import { readChapter, readEpub, resolveInBook, type EpubBook } from '@/files/info/epub';
import { fileOnPhone, readingFile, toBase64 } from '@/files/ops/bytes';
import type { FileEntry } from '@/files/ui/files-index';
import { useTheme } from '@/hooks/use-theme';
import { useRtl, useTranslation } from '@/localization';
import { openExternalUrl } from '@/utils';

import { announce } from '../announce';
import { askChoice } from '../ask';

const BASE = 'https://book.invalid/';

/** #870 E-book reader: an EPUB chapter by chapter, its pictures from the book itself; nothing is loaded from the web. */
export const BookViewer = memo(function BookViewer({ file }: { file: FileEntry }) {
  const theme = useTheme();
  const { t } = useTranslation();
  const rtl = useRtl();
  const [book, setBook] = useState<EpubBook | null>(null);
  const [chapter, setChapter] = useState(0);
  const [size, setSize] = useState(100);
  const [page, setPage] = useState<{ chapter: number; html: string } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void fileOnPhone(file)
      .then((found) => readingFile(found, readEpub))
      .then(
        (read) => live && (read.chapters.length > 0 ? setBook(read) : setFailed(true)),
        () => live && setFailed(true),
      );
    return () => {
      live = false;
    };
  }, [file]);

  useEffect(() => {
    if (!book) return undefined;
    let live = true;
    void fileOnPhone(file)
      .then((found) => readingFile(found, (source) => readChapter(source, book, book.chapters[chapter]!.path, toBase64)))
      .then(
        (html) => live && setPage({ chapter, html }),
        () => live && announce(t('files.openFailed')),
      );
    return () => {
      live = false;
    };
  }, [book, chapter, file, t]);

  if (failed) {
    return (
      <DsText variant="body" align="center" style={{ padding: 24 }}>
        {t('filesGuide.bookFailed')}
      </DsText>
    );
  }
  if (!book || !page) return <ActivityIndicator style={{ marginTop: 40 }} color={theme.colors.primary} accessibilityLabel={t('common.loading')} />;

  const titleOf = (index: number) => book.chapters[index]!.title ?? t('filesGuide.bookPart', { number: index + 1 });
  const { colors } = theme;
  const style = `<style>body{background:${colors.background}!important;color:${colors.textPrimary}!important;font-size:${size}%!important;line-height:1.6;margin:16px;overflow-wrap:break-word}a{color:${colors.primary}}img,svg{max-width:100%;height:auto}</style><meta name="viewport" content="width=device-width,initial-scale=1">`;
  const contents = async () => {
    const picked = await askChoice({ title: book.title ?? t('filesGuide.bookContents'), options: book.chapters.map((_, index) => ({ value: String(index), label: titleOf(index) })), selected: String(chapter) });
    if (picked) setChapter(Number(picked));
  };
  // A link inside the book opens its chapter; one to the web opens in the browser.
  const follow = (url: string) => {
    if (url.startsWith('about:') || url.startsWith('data:')) return true;
    if (url.startsWith(BASE)) {
      const wanted = resolveInBook(book.chapters[page.chapter]!.path, decodeURIComponent(url.slice(BASE.length)));
      const found = book.chapters.findIndex((entry) => entry.path === wanted);
      if (found >= 0 && found !== page.chapter) setChapter(found);
      return found < 0 ? url === BASE : false;
    }
    if (/^https?:/.test(url)) void openExternalUrl(url);
    return false;
  };
  return (
    <View style={{ flex: 1 }}>
      <WebView
        key={`${page.chapter}-${size}`}
        source={{ html: style + page.html, baseUrl: BASE }}
        originWhitelist={['*']}
        javaScriptEnabled={false}
        onShouldStartLoadWithRequest={(request) => follow(request.url)}
        style={{ flex: 1, backgroundColor: colors.background }}
        testID="files-book-page"
      />
      <View style={{ paddingHorizontal: ds.space.screenX, paddingVertical: 10, gap: 8 }}>
        <DsText variant="rowSub" align="center" numberOfLines={1}>{`${titleOf(chapter)} · ${chapter + 1} / ${book.chapters.length}`}</DsText>
        <Box row rtlRow center gap={10}>
          <DsIconButton icon={rtl.chevronBack} accessibilityLabel={t('common.back')} disabled={chapter === 0} onPress={() => setChapter(chapter - 1)} testID="files-book-back" />
          <DsButton flex variant="secondary" label={t('filesGuide.bookContents')} onPress={() => void contents()} testID="files-book-contents" />
          <DsButton flex variant="secondary" label={`A ${size}%`} onPress={() => setSize(size >= 180 ? 80 : size + 20)} testID="files-book-size" />
          <DsIconButton icon={rtl.chevronForward} accessibilityLabel={t('common.next')} disabled={chapter >= book.chapters.length - 1} onPress={() => setChapter(chapter + 1)} testID="files-book-next" />
        </Box>
      </View>
    </View>
  );
});
