import { memo, useState } from 'react';

import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { DsRow, DsRowGroup, DsSearchField, DsText } from '@/design';
import { useTranslation } from '@/localization';
import { useLibraryMedia } from '@/player/extras/use-library-media';
import { formatPlaybackTime } from '@/player/format-time';
import { kindOf, type LibraryKind } from '@/screens/library/utils/library-kind';
import type { LibraryItem } from '@modules/vidorax-media/src/VidoraMedia.types';

export type PickMediaSheetProps = {
  /** What the picked file is for ("Trim video"); null keeps the sheet closed. */
  title: string | null;
  /** Videos, audio files, or both. */
  kind: LibraryKind | 'any';
  onPick: (item: LibraryItem) => void;
  onClose: () => void;
};

/** Few enough to see at a glance: no search field. */
const SEARCH_FROM = 9;

/** The library's videos or songs, newest first, to choose the one a tool works on. */
export const PickMediaSheet = memo(function PickMediaSheet({ title, kind, onPick, onClose }: PickMediaSheetProps) {
  const { t } = useTranslation();
  const open = title != null;
  const { items } = useLibraryMedia(kind, open);
  const [query, setQuery] = useState('');

  const wanted = items ?? [];
  const needle = query.trim().toLowerCase();
  const shown = needle ? wanted.filter((item) => `${item.title} ${item.fileName}`.toLowerCase().includes(needle)) : wanted;
  const close = () => {
    setQuery('');
    onClose();
  };

  return (
    <SheetFrame visible={open} title={title ?? ''} onClose={close} testID="pick-media-sheet">
      <DsText variant="rowSub">{t(kind === 'audio' ? 'playerGuide.pickAudio' : 'playerGuide.pickVideo')}</DsText>
      {wanted.length >= SEARCH_FROM ? (
        <DsSearchField
          icon="search"
          value={query}
          onChangeText={setQuery}
          placeholder={t('common.search')}
          accessibilityLabel={t('common.search')}
          testID="pick-media-search"
        />
      ) : null}
      {items == null ? (
        <DsText variant="rowSub">{t('common.loading')}</DsText>
      ) : shown.length === 0 ? (
        <DsText variant="body" testID="pick-media-empty">
          {t(needle ? 'playerGuide.pickNoMatch' : kind === 'audio' ? 'playerGuide.pickNoAudio' : 'playerGuide.pickNoVideo')}
        </DsText>
      ) : (
        <DsRowGroup>
          {shown.map((item) => (
            <DsRow
              key={item.id}
              icon={kindOf({ mimeType: item.mimeType, fileName: item.fileName }) === 'audio' ? 'music' : 'film'}
              title={item.title || item.fileName}
              subtitle={typeof item.durationMs === 'number' ? formatPlaybackTime(item.durationMs / 1000) : undefined}
              onPress={() => {
                setQuery('');
                onPick(item);
              }}
              testID={`pick-media-${item.id}`}
            />
          ))}
        </DsRowGroup>
      )}
    </SheetFrame>
  );
});
