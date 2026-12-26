import { memo } from 'react';

import { DsText } from '@/design';
import { guideKey } from '@/guide';
import { useTranslation } from '@/localization';
import { EngineSlider, type EngineSliderProps } from '@/screens/player/engine/EngineSlider';
import { PlayerSheetFrame } from '@/screens/player/page/PlayerSheetFrame';

export type SliderSheetProps = Omit<EngineSliderProps, 'label' | 'testID'> & {
  visible: boolean;
  /** The guide feature it sets: its name is the title. */
  featureId: string;
  /** One or two sentences on what it does. */
  text: string;
  onClose: () => void;
};

/** One of the Player's sound or picture settings that is a strength, in a sheet of its own. */
export const SliderSheet = memo(function SliderSheet({ visible, featureId, text, onClose, ...slider }: SliderSheetProps) {
  const { t } = useTranslation();
  const label = t(guideKey(featureId));
  return (
    <PlayerSheetFrame visible={visible} title={label} onClose={onClose} testID={`slider-sheet-${featureId}`}>
      <EngineSlider {...slider} label={label} testID={`slider-${featureId}`} />
      <DsText variant="rowSub">{text}</DsText>
    </PlayerSheetFrame>
  );
});
