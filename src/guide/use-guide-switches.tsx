import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { DsRowGroup, DsText } from '@/design';
import { useTranslation } from '@/localization';

import { GuideRow } from './GuideRow';
import { guideKey, type GuidePress } from './types';

export type GuideSwitchEntry = { value: boolean; onChange: (next: boolean) => void; text: string; extra?: ReactNode; disabled?: boolean };

/**
 * For the on / off features the guide draws as a row with `>`: the row says On or Off and opens a sheet with the
 * switch, what it does, and anything that belongs to it (`extra`). `sheet` must be rendered once by the screen.
 */
export function useGuideSwitches<K extends string>(entries: Record<K, GuideSwitchEntry>): { row: (id: K) => GuidePress; sheet: ReactNode } {
  const { t } = useTranslation();
  const [open, setOpen] = useState<K | null>(null);
  const shown = open == null ? null : entries[open];
  const label = open == null ? '' : t(guideKey(open));
  return {
    row: (id) => ({ onPress: () => setOpen(id), value: entries[id].value ? t('common.on') : t('common.off') }),
    sheet: (
      <SheetFrame visible={shown != null} title={label} onClose={() => setOpen(null)} testID="guide-switch-sheet">
        {shown ? (
          <View style={{ gap: 12 }}>
            <DsRowGroup>
              <GuideRow label={label} control="toggle" binding={{ value: shown.value, onChange: shown.onChange, disabled: shown.disabled }} testID="guide-switch" />
            </DsRowGroup>
            <DsText variant="body">{shown.text}</DsText>
            {shown.extra}
          </View>
        ) : null}
      </SheetFrame>
    ),
  };
}
