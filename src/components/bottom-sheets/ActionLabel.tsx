import { memo } from 'react';

import { Box } from '@/components/base/Box';
import { Text } from '@/components/base/Text';

import type { ActionSheetItem } from './ActionSheet';

/** What a screen reader says for a choice: its name, then its second line. */
export const spokenAction = ({ label, note }: Pick<ActionSheetItem, 'label' | 'note'>): string => (note ? `${label}. ${note}` : label);

/** The text of one choice, the same in both action sheets. It takes the room left, so a long one wraps instead of being cut at the edge. */
export const ActionLabel = memo(function ActionLabel({ action, tick = false }: { action: ActionSheetItem; tick?: boolean }) {
  const marked = tick && action.selected;
  return (
    <Box flex={1} gap={2}>
      <Text variant="body" color={action.destructive ? 'error' : marked ? 'primary' : 'textPrimary'}>
        {marked ? `✓ ${action.label}` : action.label}
      </Text>
      {action.note ? (
        <Text variant="bodySmall" color="textSecondary">
          {action.note}
        </Text>
      ) : null}
    </Box>
  );
});
