import { memo, type PropsWithChildren, type ReactNode } from 'react';
import { Modal, ScrollView, type StyleProp, type ViewStyle } from 'react-native';
import { Portal } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Box } from '@/components/base/Box';
import { IconButton } from '@/components/buttons/IconButton';
import { Text } from '@/components/base/Text';
import { useKeyboardHeight } from '@/hooks/use-keyboard-height';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import { useTourBlocker } from '@/tour/tour-store';

export type AppModalProps = PropsWithChildren<{
  visible: boolean;
  title?: string;
  subtitle?: string;
  onClose?: () => void;
  showCloseButton?: boolean;
  footer?: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}>;

export const AppModal = memo(function AppModal({
  visible,
  title,
  subtitle,
  onClose,
  showCloseButton = true,
  footer,
  children,
  style,
  testID,
}: AppModalProps) {
  const theme = useTheme();
  const { t } = useTranslation();
  // A Modal is not resized for the keyboard: the dialog centres itself in the room above it, its buttons in reach.
  const keyboardHeight = useKeyboardHeight(visible);
  const insets = useSafeAreaInsets();

  useTourBlocker(visible);

  // Unmount when dismissed — Android transparent Modal can keep a touch
  // interceptor after visible=false.
  if (!visible) {
    return null;
  }

  return (
    <Portal>
      <Modal
        visible
        transparent
        animationType="fade"
        onRequestClose={onClose}
        testID={testID}>
        <Box flex={1} center p={24} style={{ backgroundColor: theme.colors.overlay, paddingTop: insets.top + 12, paddingBottom: (keyboardHeight || insets.bottom) + 12 }}>
          <Box
            gap={16}
            p={24}
            borderRadius="lg"
            backgroundColor="card"
            style={[theme.elevation.lg, { width: '100%', maxWidth: 420, flexShrink: 1 }, style as ViewStyle | undefined]}>
            <Box row rtlRow center gap={12}>
              <Box flex={1} gap={4}>
                {title ? <Text variant="title">{title}</Text> : null}
                {subtitle ? (
                  <Text variant="bodySmall" color="textSecondary">
                    {subtitle}
                  </Text>
                ) : null}
              </Box>
              {showCloseButton && onClose ? (
                <IconButton icon="close" accessibilityLabel={t('common.closeModal')} onPress={onClose} variant="ghost" />
              ) : null}
            </Box>
            {children ? (
              // Scrolls only in the room a keyboard leaves: a dialog's own lists keep their scrolling otherwise.
              <ScrollView
                style={{ flexGrow: 0, flexShrink: 1 }}
                contentContainerStyle={{ gap: 16 }}
                scrollEnabled={keyboardHeight > 0}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}>
                {children}
              </ScrollView>
            ) : null}
            {footer}
          </Box>
        </Box>
      </Modal>
    </Portal>
  );
});
