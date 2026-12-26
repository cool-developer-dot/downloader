import { memo, useEffect, useState } from 'react';
import { FlatList, Text, View } from 'react-native';

import { ds, DsButton, DsButtonRow, DsText } from '@/design';
import { fileOnPhone, readingFile } from '@/files/ops/bytes';
import type { FileEntry } from '@/files/ui/files-index';
import { HEX_ROW, hexRow } from '@/files/ui/viewers';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';

import { announce } from '../announce';
import { askText } from '../ask';

const PAGE = 4096;

/** #967 Hex viewer: a file's bytes, 4 KB at a time, so a film opens as fast as a note. */
export const HexViewer = memo(function HexViewer({ file }: { file: FileEntry }) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [at, setAt] = useState(0);
  const [page, setPage] = useState<{ size: number; at: number; bytes: Uint8Array } | null>(null);

  useEffect(() => {
    let live = true;
    void fileOnPhone(file)
      .then((found) => readingFile(found, (source) => ({ size: source.size, at, bytes: source.read(at, Math.min(PAGE, source.size - at)) })))
      .then(
        (read) => live && setPage(read),
        () => announce(t('files.openFailed')),
      );
    return () => {
      live = false;
    };
  }, [at, file, t]);

  const size = page?.size ?? 0;
  const last = Math.max(0, Math.floor((size - 1) / PAGE) * PAGE);
  const jump = async () => {
    const typed = await askText({ title: t('filesGuide.hexGoTo'), label: t('filesGuide.hexOffset') });
    if (typed == null) return;
    const offset = Number(typed);
    if (Number.isInteger(offset) && offset >= 0 && offset < size) setAt(Math.floor(offset / PAGE) * PAGE);
    else announce(t('filesGuide.hexNoSuchPlace'));
  };

  const rows = page ? Array.from({ length: Math.ceil(page.bytes.length / HEX_ROW) }, (_, index) => index * HEX_ROW) : [];
  const mono = { fontFamily: 'monospace', fontSize: 12, lineHeight: 18 } as const;
  return (
    <View style={{ flex: 1 }}>
      <DsText variant="rowSub" style={{ paddingHorizontal: ds.space.screenX, paddingBottom: 6 }}>
        {t('filesGuide.hexPlace', { from: page ? page.at : 0, to: page ? Math.max(0, page.at + page.bytes.length - 1) : 0, size })}
      </DsText>
      <FlatList
        key={at}
        data={rows}
        keyExtractor={String}
        initialNumToRender={40}
        contentContainerStyle={{ paddingHorizontal: ds.space.screenX }}
        renderItem={({ item }) => {
          const row = hexRow(page!.bytes.subarray(item, item + HEX_ROW), page!.at + item);
          return (
            <Text selectable numberOfLines={1} adjustsFontSizeToFit style={[mono, { color: theme.colors.textPrimary }]}>
              <Text style={{ color: theme.colors.textSecondary }}>{row.offset}</Text>
              {`  ${row.hex}  `}
              <Text style={{ color: theme.colors.primary }}>{row.text}</Text>
            </Text>
          );
        }}
        testID="files-hex-rows"
      />
      <View style={{ padding: ds.space.screenX }}>
        <DsButtonRow>
          <DsButton flex variant="secondary" label={t('common.back')} disabled={at === 0} onPress={() => setAt(at - PAGE)} testID="files-hex-back" />
          <DsButton flex variant="secondary" label={t('filesGuide.hexGo')} disabled={size === 0} onPress={() => void jump()} testID="files-hex-go" />
          <DsButton flex label={t('common.next')} disabled={at >= last} onPress={() => setAt(at + PAGE)} testID="files-hex-next" />
        </DsButtonRow>
      </View>
    </View>
  );
});
