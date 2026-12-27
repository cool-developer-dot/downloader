import { memo, type PropsWithChildren, type ReactNode } from 'react';
import { RefreshControl, ScrollView, View, type ScrollViewProps, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';

import { useScreenEdges } from './inside-tabs';
import { ds } from './tokens';

export type DsScreenProps = PropsWithChildren<{
  /** Scrolls by default; `false` for screens that own a list. */
  scroll?: boolean;
  /** `false` holds the page still for a moment (a tile being dragged). Default true. */
  scrollEnabled?: boolean;
  /** Drawn above the scrolling content (a DsHeader usually goes inside the scroll; use this for a fixed header). */
  fixedHeader?: ReactNode;
  /** Drawn below the content, above the tab bar (a full-width button). */
  footer?: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentContainerStyle?: ScrollViewProps['contentContainerStyle'];
  style?: StyleProp<ViewStyle>;
  /** Default `['top']`. A screen that is also shown over the tabs passes `['top', 'bottom']`: inside the tabs the bottom is left to the tab bar. */
  edges?: ('top' | 'bottom' | 'left' | 'right')[];
  keyboardShouldPersistTaps?: ScrollViewProps['keyboardShouldPersistTaps'];
  testID?: string;
}>;

/**
 * A design screen: the theme's page, 16 dp side gutters, content that scrolls under a fixed footer. The bottom
 * tab bar is the navigator's, so nothing here pads for it. On the Red theme the safe-area strip above the header
 * takes the band's colour so the band reaches the top of the screen.
 */
export const DsScreen = memo(function DsScreen({
  children,
  scroll = true,
  scrollEnabled = true,
  fixedHeader,
  footer,
  refreshing = false,
  onRefresh,
  contentContainerStyle,
  style,
  edges = ['top'],
  keyboardShouldPersistTaps = 'handled',
  testID,
}: DsScreenProps) {
  const theme = useTheme();
  const { t } = useTranslation();
  const safeEdges = useScreenEdges(edges);
  const background = theme.colors.background;
  /** The Red theme's header band continues up behind the status bar. */
  const topBackground = theme.colors.headerStyle === 'band' ? theme.colors.headerBackground : background;

  const content = scroll ? (
    <ScrollView
      style={{ flex: 1, backgroundColor: background }}
      contentContainerStyle={[
        { paddingHorizontal: ds.space.screenX, paddingBottom: 24, gap: ds.space.stack },
        contentContainerStyle,
      ]}
      scrollEnabled={scrollEnabled}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      showsVerticalScrollIndicator={false}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.colors.primary}
            colors={[theme.colors.primary]}
            progressBackgroundColor={theme.colors.card}
            accessibilityLabel={t('common.refreshA11y')}
          />
        ) : undefined
      }>
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1, backgroundColor: background }, contentContainerStyle as ViewStyle]}>{children}</View>
  );

  return (
    <SafeAreaView edges={safeEdges} style={[{ flex: 1, backgroundColor: topBackground }, style]} testID={testID}>
      {fixedHeader}
      {content}
      {footer ? (
        <View style={{ paddingHorizontal: ds.space.screenX, paddingTop: 8, paddingBottom: 12, backgroundColor: background }}>
          {footer}
        </View>
      ) : null}
    </SafeAreaView>
  );
});
