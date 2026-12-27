import { memo, useState } from 'react';

import { DsRow, DsRowGroup, DsText } from '@/design';
import { useTranslation } from '@/localization';
import type { PlayableItem } from '@/player/extras/browser-media';
import { formatPlaybackTime } from '@/player/format-time';

/** How many show before "Show all": the screen's own controls stay in reach. */
const SHORT = 6;

/** "MP3": tells two songs of one name apart when the length isn't known. */
const typeOf = (fileName: string) => /\.([A-Za-z0-9]{1,5})$/.exec(fileName)?.[1]?.toUpperCase();

export type MediaRowsProps = {
  items: readonly PlayableItem[] | null;
  empty: string;
  onPress: (item: PlayableItem) => void;
  /** A row's second line; the length by default. */
  detail?: (item: PlayableItem) => string | undefined;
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
          subtitle={detail ? detail(item) : typeof item.durationMs === 'number' ? formatPlaybackTime(item.durationMs / 1000) : typeOf(item.fileName)}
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
