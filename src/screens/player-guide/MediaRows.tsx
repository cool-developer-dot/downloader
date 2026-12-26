import { memo, useState } from 'react';

import { DsRow, DsRowGroup, DsText } from '@/design';
import { useTranslation } from '@/localization';
import { formatPlaybackTime } from '@/player/format-time';
import type { LibraryItem } from '@modules/vidorax-media/src/VidoraMedia.types';

/** How many show before "Show all": the screen's own controls stay in reach. */
const SHORT = 6;

export type MediaRowsProps = {
  items: readonly LibraryItem[] | null;
  empty: string;
  onPress: (item: LibraryItem) => void;
  /** A row's second line; the length by default. */
  detail?: (item: LibraryItem) => string | undefined;
  icon?: 'music' | 'film';
  testID: string;
};

/** Files of the library on a guide screen: the first few, then "Show all". */
export const MediaRows = memo(function MediaRows({ items, empty, onPress, detail, icon = 'music', testID }: MediaRowsProps) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  if (items == null) return <DsText variant="rowSub">{t('common.loading')}</DsText>;
  if (items.length === 0) return <DsText variant="body">{empty}</DsText>;
  const shown = all ? items : items.slice(0, SHORT);
  return (
    <DsRowGroup testID={testID}>
      {shown.map((item) => (
        <DsRow
          key={item.id}
          icon={icon}
          title={item.title || item.fileName}
          subtitle={detail ? detail(item) : typeof item.durationMs === 'number' ? formatPlaybackTime(item.durationMs / 1000) : undefined}
          onPress={() => onPress(item)}
          testID={`${testID}-${item.id}`}
        />
      ))}
      {items.length > SHORT ? (
        <DsRow title={all ? t('playerGuide.showLess') : t('playerGuide.showAll', { count: items.length })} onPress={() => setAll((on) => !on)} trailing="none" testID={`${testID}-all`} />
      ) : null}
    </DsRowGroup>
  );
});
