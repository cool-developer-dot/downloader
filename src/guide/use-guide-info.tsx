import { useCallback, useState, type ReactNode } from 'react';

import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { DsButton, DsText } from '@/design';
import { useTranslation, type TranslationKey } from '@/localization';

import { guideKey } from './types';

type Info = { id: string; text: TranslationKey; action?: { label: TranslationKey; run: () => void } };

/**
 * For the guide's features that have nothing to set (they always work, or the phone does them): their row or pill opens
 * a short sheet that says how the feature works and, where there is one, a button that goes to it.
 * `sheet` must be rendered once by the screen.
 */
export function useGuideInfo(): { info: (id: string, text: TranslationKey, action?: Info['action']) => () => void; sheet: ReactNode } {
  const { t } = useTranslation();
  const [shown, setShown] = useState<Info | null>(null);
  const info = useCallback((id: string, text: TranslationKey, action?: Info['action']) => () => setShown({ id, text, action }), []);
  const close = useCallback(() => setShown(null), []);
  const action = shown?.action;
  const sheet = (
    <SheetFrame
      visible={shown != null}
      title={shown ? t(guideKey(shown.id)) : ''}
      onClose={close}
      testID="guide-info-sheet"
      footer={
        <DsButton
          label={t(action?.label ?? 'common.ok')}
          fullWidth
          onPress={() => {
            close();
            action?.run();
          }}
          testID="guide-info-action"
        />
      }>
      <DsText variant="body" style={{ fontSize: 15, lineHeight: 22 }}>
        {shown ? t(shown.text) : ''}
      </DsText>
    </SheetFrame>
  );
  return { info, sheet };
}
