import { memo, useEffect, useRef, useSyncExternalStore } from 'react';
import { AccessibilityInfo, View } from 'react-native';

import { Icon, type IconName } from '@/components/base/Icon';
import { Pressable } from '@/components/base/Pressable';
import { Text } from '@/components/base/Text';
import { AUTO_SCROLL_LEVELS } from '@/browser/scroll/auto-scroll';
import { pageActivity } from '@/browser/scroll/page-activity';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';

function ControlButton({
  icon,
  label,
  onPress,
  disabled = false,
  testID,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={24} color={disabled ? 'disabled' : 'default'} />
    </Pressable>
  );
}

/**
 * B6 #54: Auto scroll's bar — pause / resume, slower, faster, stop — while it is on. It has a row of its own between
 * the page and the bars below: floating over the page it covered the text being read and the download bar.
 */
export const AutoScrollControl = memo(function AutoScrollControl({ visible }: { visible: boolean }) {
  const theme = useTheme();
  const { t, rtl } = useTranslation();
  const { autoScroll } = useSyncExternalStore(pageActivity.subscribe, pageActivity.getSnapshot, pageActivity.getSnapshot);
  const previous = useRef(autoScroll.status);

  useEffect(() => {
    const before = previous.current;
    previous.current = autoScroll.status;
    if (before === autoScroll.status) return;
    const message =
      autoScroll.status === 'running'
        ? t('browserNav.autoScrollStarted')
        : autoScroll.status === 'paused'
          ? t('browserNav.autoScrollPaused')
          : t('browserNav.autoScrollEnded');
    AccessibilityInfo.announceForAccessibility(message);
  }, [autoScroll.status, t]);

  if (!visible || autoScroll.status === 'off') return null;

  const running = autoScroll.status === 'running';
  const top = AUTO_SCROLL_LEVELS.length - 1;
  return (
    <View
      testID="browser-auto-scroll"
      accessibilityRole="toolbar"
      accessibilityLabel={t('browserNav.autoScroll')}
      style={{
        flexDirection: rtl.rowDirection,
        alignItems: 'center',
        minHeight: 48,
        paddingStart: 16,
        paddingEnd: 4,
        backgroundColor: theme.colors.card,
        borderTopWidth: 1,
        borderTopColor: theme.colors.border,
      }}>
      <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
        {t('browserNav.autoScroll')}
      </Text>
      <ControlButton
        testID="browser-auto-scroll-slower"
        icon="minus"
        label={t('browserNav.autoScrollSlower')}
        disabled={autoScroll.level <= 0}
        onPress={() => pageActivity.autoScroll({ type: 'slower' })}
      />
      <Text
        variant="label"
        accessibilityLabel={t('browserNav.autoScrollSpeed', { level: autoScroll.level + 1, count: top + 1 })}
        style={{ minWidth: 20, textAlign: 'center' }}>
        {`${autoScroll.level + 1}`}
      </Text>
      <ControlButton
        testID="browser-auto-scroll-faster"
        icon="plus"
        label={t('browserNav.autoScrollFaster')}
        disabled={autoScroll.level >= top}
        onPress={() => pageActivity.autoScroll({ type: 'faster' })}
      />
      <ControlButton
        testID="browser-auto-scroll-toggle"
        icon={running ? 'pause' : 'play'}
        label={running ? t('browserNav.autoScrollPause') : t('browserNav.autoScrollResume')}
        onPress={() => pageActivity.autoScroll({ type: 'toggle' })}
      />
      <ControlButton
        testID="browser-auto-scroll-stop"
        icon="close"
        label={t('browserNav.autoScrollStop')}
        onPress={() => pageActivity.autoScroll({ type: 'stop' })}
      />
    </View>
  );
});
