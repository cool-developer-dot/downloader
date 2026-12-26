import { memo } from 'react';
import { Modal, Pressable as RNPressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Box } from '@/components/base/Box';
import { Icon, type IconName } from '@/components/base/Icon';
import { Pressable } from '@/components/base/Pressable';
import { Text } from '@/components/base/Text';
import { Divider } from '@/components/common/Divider';
import type { BackHistoryEntry } from '@/browser/navigation/back-history';
import { readableTabUrl } from '@/browser/components/BrowserTabSwitcher/tab-display';
import { extractPageHostname } from '@/browser/utils';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import { useTourBlocker } from '@/tour/tour-store';

function HistoryRow({
  icon,
  title,
  address,
  onPress,
  testID,
}: {
  icon: IconName;
  title: string;
  address?: string;
  onPress: () => void;
  testID: string;
}) {
  const { rtl } = useTranslation();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={address ? `${title}. ${address}` : title}
      onPress={onPress}
      style={{ minHeight: 56, paddingVertical: 8, flexDirection: rtl.rowDirection, alignItems: 'center', gap: 12 }}>
      <Icon name={icon} size={22} color="secondary" />
      <Box flex={1} style={{ minWidth: 0 }}>
        <Text variant="body" numberOfLines={1}>
          {title}
        </Text>
        {address ? (
          <Text variant="caption" color="textSecondary" numberOfLines={1} style={{ writingDirection: 'ltr' }}>
            {address}
          </Text>
        ) : null}
      </Box>
    </Pressable>
  );
}

/**
 * B6 #44: the tab's earlier pages (newest first) after a long press on Back; a row goes back that far. The start page
 * and the full history close the list.
 */
export const BackHistorySheet = memo(function BackHistorySheet({
  visible,
  entries,
  onSelect,
  onHome,
  onFullHistory,
  onClose,
}: {
  visible: boolean;
  entries: readonly BackHistoryEntry[];
  onSelect: (entry: BackHistoryEntry) => void;
  onHome: () => void;
  onFullHistory: () => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();

  useTourBlocker(visible);

  if (!visible) return null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        <RNPressable
          accessibilityRole="button"
          accessibilityLabel={t('common.dismiss')}
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${theme.opacity.overlay})` }]}
        />
        <View
          testID="browser-back-history"
          style={{
            backgroundColor: theme.colors.card,
            borderTopLeftRadius: theme.radius.xl,
            borderTopRightRadius: theme.radius.xl,
            paddingTop: 8,
            paddingBottom: insets.bottom + 12,
            maxHeight: '75%',
          }}>
          <View style={[styles.handle, { backgroundColor: theme.colors.border }]} />
          <Box px={16} pb={8}>
            <Text variant="title" accessibilityRole="header">
              {t('browserNav.backHistoryTitle')}
            </Text>
          </Box>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 16 }} accessibilityRole="list">
            {entries.map((entry, index) => {
              return (
                // Two rows can lead to one address (pages opened twice): the position tells them apart.
                <Box key={`${index}-${entry.url}`}>
                  {index > 0 ? <Divider /> : null}
                  <HistoryRow
                    icon="history"
                    title={entry.title || extractPageHostname(entry.url) || entry.url}
                    address={readableTabUrl(entry.url)}
                    onPress={() => onSelect(entry)}
                    testID={`browser-back-history-${index + 1}`}
                  />
                </Box>
              );
            })}
            {entries.length > 0 ? <Divider /> : null}
            <HistoryRow
              icon="home-outline"
              title={t('browserNav.backHistoryHome')}
              onPress={onHome}
              testID="browser-back-history-home"
            />
            <Divider />
            <HistoryRow
              icon="clock-outline"
              title={t('browserNav.backHistoryAll')}
              onPress={onFullHistory}
              testID="browser-back-history-all"
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: 12 },
});
