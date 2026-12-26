import { memo } from 'react';

import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { DsIcon, DsRow, DsRowGroup, DsText } from '@/design';
import { useTranslation } from '@/localization';

export type CheckSheetProps<T extends string> = {
  visible: boolean;
  title: string;
  note?: string;
  options: readonly { value: T; label: string }[];
  checked: readonly T[];
  onToggle: (value: T) => void;
  onClose: () => void;
  testID?: string;
};

/** Several choices at once: every tap checks or clears one. */
function CheckSheetImpl<T extends string>({ visible, title, note, options, checked, onToggle, onClose, testID = 'files-check-sheet' }: CheckSheetProps<T>) {
  const { t } = useTranslation();
  return (
    <SheetFrame visible={visible} title={title} onClose={onClose} testID={testID}>
      {note ? <DsText variant="body">{note}</DsText> : null}
      <DsRowGroup>
        {options.map((option) => {
          const on = checked.includes(option.value);
          return (
            <DsRow
              key={option.value}
              title={option.label}
              onPress={() => onToggle(option.value)}
              accessibilityLabel={on ? t('fileManager.selectedA11y', { name: option.label }) : option.label}
              trailing={<DsIcon name={on ? 'square-check' : 'square'} size={22} color={on ? 'primary' : 'textSecondary'} strokeWidth={1.8} />}
              testID={`${testID}-${option.value}`}
            />
          );
        })}
      </DsRowGroup>
    </SheetFrame>
  );
}
export const CheckSheet = memo(CheckSheetImpl) as typeof CheckSheetImpl;
