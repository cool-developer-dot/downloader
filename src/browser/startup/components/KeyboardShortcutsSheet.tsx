import { memo, type ReactNode } from 'react';
import { View } from 'react-native';

import { Box } from '@/components/base/Box';
import { Text } from '@/components/base/Text';
import { Divider } from '@/components/common/Divider';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation, type TranslationKey } from '@/localization';

import { KEYBOARD_SHORTCUTS, type ShortcutAction } from '../keyboard-shortcuts';
import { SheetFrame } from './SheetFrame';

export const SHORTCUT_LABELS: Record<ShortcutAction, TranslationKey> = {
  newTab: 'browserStartup.shortcutNewTab',
  closeTab: 'browserStartup.shortcutCloseTab',
  reopenTab: 'browserStartup.shortcutReopenTab',
  nextTab: 'browserStartup.shortcutNextTab',
  previousTab: 'browserStartup.shortcutPreviousTab',
  focusAddressBar: 'browserStartup.shortcutFocusAddressBar',
  reload: 'browserStartup.shortcutReload',
  hardReload: 'browserStartup.shortcutHardReload',
  back: 'browserStartup.shortcutBack',
  forward: 'browserStartup.shortcutForward',
  bookmark: 'browserStartup.shortcutBookmark',
  history: 'browserStartup.shortcutHistory',
  findInPage: 'browserStartup.shortcutFindInPage',
  closePanel: 'browserStartup.shortcutClosePanel',
};

/** Android's names for the keys stay left-to-right in both languages. */
const ShortcutRow = memo(function ShortcutRow({ action, keys, first }: { action: string; keys: string; first: boolean }) {
  const theme = useTheme();
  const { t, rtl } = useTranslation();
  return (
    <Box>
      {first ? null : <Divider />}
      <View
        accessible
        accessibilityLabel={t('browserStartup.shortcutA11y', { action, keys })}
        style={{ minHeight: 48, flexDirection: rtl.rowDirection, alignItems: 'center', gap: 12, paddingVertical: 6 }}>
        <Text variant="body" style={{ flex: 1 }}>
          {action}
        </Text>
        <View
          style={{
            paddingHorizontal: 8,
            paddingVertical: 2,
            borderRadius: theme.radius.sm,
            borderWidth: 1,
            borderColor: theme.colors.border,
          }}>
          <Text variant="label" style={{ writingDirection: 'ltr' }}>
            {keys}
          </Text>
        </View>
      </View>
    </Box>
  );
});

export type ShortcutLine = { id: string; action: string; keys: string };

/** #246 / #702 / #963 — a list of keyboard shortcuts, with a line (or a switch) above it. */
export const ShortcutListSheet = memo(function ShortcutListSheet({
  visible,
  title,
  hint,
  lines,
  above,
  onClose,
  testID,
}: {
  visible: boolean;
  title: string;
  hint: string;
  lines: readonly ShortcutLine[];
  above?: ReactNode;
  onClose: () => void;
  testID?: string;
}) {
  return (
    <SheetFrame visible={visible} title={title} onClose={onClose} testID={testID}>
      <Text variant="caption" color="textSecondary" style={{ marginBottom: 4 }}>
        {hint}
      </Text>
      {above}
      {lines.map((line, index) => (
        <ShortcutRow key={line.id} action={line.action} keys={line.keys} first={index === 0} />
      ))}
    </SheetFrame>
  );
});

/** B21 #246 — the browser's keyboard shortcuts (read-only). */
export const KeyboardShortcutsSheet = memo(function KeyboardShortcutsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <ShortcutListSheet
      visible={visible}
      title={t('browserStartup.shortcuts')}
      hint={t('browserStartup.shortcutsHint')}
      lines={KEYBOARD_SHORTCUTS.map((shortcut) => ({ id: shortcut.action, action: t(SHORTCUT_LABELS[shortcut.action]), keys: shortcut.keys }))}
      onClose={onClose}
      testID="browser-settings-shortcuts-sheet"
    />
  );
});
