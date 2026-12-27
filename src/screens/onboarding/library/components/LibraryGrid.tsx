import { memo, useCallback, useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';

import type { LibrarySequenceValues } from '../animations';
import { chipRow } from '../chip-row';
import { LIBRARY_CARDS, LIBRARY_FEATURES, LIBRARY_LAYOUT, type LibraryFeatureId } from '../constants';

import { DownloadCard } from './DownloadCard';
import { FeatureChip } from './FeatureChip';

type LibraryGridProps = {
  sequence: LibrarySequenceValues;
  size: number;
};

/**
 * Absolute canvas where cards organize from scatter → grid → dashboard.
 */
export const LibraryGrid = memo(function LibraryGrid({ sequence, size }: LibraryGridProps) {
  const center = size / 2;
  const [widths, setWidths] = useState<Partial<Record<LibraryFeatureId, number>>>({});
  const onWidth = useCallback((id: LibraryFeatureId, width: number) => {
    setWidths((current) => (current[id] === width ? current : { ...current, [id]: width }));
  }, []);
  const places = useMemo(() => {
    const found: Partial<Record<LibraryFeatureId, { x: number; scale: number }>> = {};
    for (const row of ['top', 'bottom'] as const) {
      const ids = LIBRARY_FEATURES.filter((feature) => feature.row === row).map((feature) => feature.id);
      const { centers, scale } = chipRow(ids.map((id) => widths[id] ?? 0), size, LIBRARY_LAYOUT.chipGap);
      ids.forEach((id, index) => {
        found[id] = { x: centers[index]!, scale };
      });
    }
    return found;
  }, [size, widths]);

  return (
    <View style={{ width: size, height: size }}>
      {LIBRARY_CARDS.map((card, index) => (
        <DownloadCard
          key={card.id}
          card={card}
          anim={sequence.cards[index]}
          organize={sequence.organize}
          converge={sequence.converge}
          filterProgress={sequence.filterProgress}
          playProgress={sequence.playProgress}
          playingOpacity={sequence.playingOpacity}
          playPulse={sequence.playPulse}
          waveform={sequence.waveform}
          center={center}
        />
      ))}

      {LIBRARY_FEATURES.map((feature, index) => (
        <FeatureChip
          key={feature.id}
          feature={feature}
          anim={sequence.chips[index]}
          converge={sequence.converge}
          center={center}
          width={widths[feature.id] ?? 0}
          rowX={places[feature.id]?.x ?? 0}
          rowScale={places[feature.id]?.scale ?? 1}
          onWidth={onWidth}
        />
      ))}
    </View>
  );
});

type UseLibraryCanvasSizeResult = {
  size: number;
  searchWidth: number;
};

export function useLibraryCanvasSize(): UseLibraryCanvasSizeResult {
  const { width, height } = useWindowDimensions();

  return useMemo(() => {
    const size = Math.min(width * 0.88, height * 0.42, LIBRARY_LAYOUT.canvasMax);
    const searchWidth = Math.min(size * 0.78, LIBRARY_LAYOUT.searchMaxWidth);
    return { size, searchWidth };
  }, [height, width]);
}
