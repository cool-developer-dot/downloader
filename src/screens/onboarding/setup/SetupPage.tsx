import { memo, useMemo, type ReactNode } from 'react';
import { ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/base/Pressable';
import { DsIcon } from '@/design';
import { GUIDE_SCREENS, guideKey, type GuideBinding, type GuideBindings } from '@/guide';
import { guideIcon } from '@/guide/icons';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import { resolveIntroColors } from '@/theme';
import { fontFamilies } from '@/theme/typography';

import { useOnboardingSurfaces } from '../onboarding-surfaces-context';

export type SetupPageProps<N extends 31 | 32> = {
  screen: N;
  subtitle: string;
  bindings: GuideBindings<N>;
  footer?: ReactNode;
  testID: string;
};

/** The guide's two first-run screens (31 Welcome, 32 Permissions) in the look of the pages around them: glass rows over the intro's background. */
function SetupPageImpl<N extends 31 | 32>({ screen, subtitle, bindings, footer, testID }: SetupPageProps<N>) {
  const { t, rtl } = useTranslation();
  const theme = useTheme();
  const intro = useMemo(() => resolveIntroColors(theme.mode), [theme.mode]);
  const surfaces = useOnboardingSurfaces();
  const insets = useSafeAreaInsets();
  const all = bindings as Record<string, GuideBinding>;
  const text = { textAlign: rtl.textAlign } as const;
  return (
    <View style={{ flex: 1, backgroundColor: intro.background, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 12) }} testID={testID}>
      <StatusBar barStyle={intro.statusBarStyle} backgroundColor={intro.background} />
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text accessibilityRole="header" style={[styles.title, { fontFamily: fontFamilies.heading, color: surfaces.title }]}>
          {t(guideKey(screen))}
        </Text>
        <Text style={[styles.subtitle, { fontFamily: fontFamilies.body, color: surfaces.subtitle }]}>{subtitle}</Text>
        {GUIDE_SCREENS[screen].groups.map((group) => (
          <View key={group.head} style={{ gap: 10 }}>
            <Text style={[styles.heading, text, { fontFamily: fontFamilies.bodySemiBold, color: surfaces.accent }]}>{t(guideKey(group.head))}</Text>
            {group.items.map((item, index) => {
              const binding = all[item.id]!;
              const toggle = 'onChange' in binding;
              const on = toggle ? binding.value : binding.selected === true;
              const label = t(guideKey(item.id));
              return (
                <Animated.View key={item.id} entering={FadeInDown.delay(80 * index).duration(260)}>
                  <Pressable
                    onPress={toggle ? () => binding.onChange(!binding.value) : binding.onPress}
                    accessibilityRole={toggle ? 'switch' : 'button'}
                    accessibilityState={toggle ? { checked: on } : { selected: on }}
                    accessibilityLabel={label}
                    accessibilityHint={binding.note}
                    testID={`${testID}-${item.id}`}
                    style={[styles.row, { flexDirection: rtl.rowDirection, backgroundColor: surfaces.glassBg, borderColor: on ? surfaces.glassBorderActive : surfaces.glassBorder }]}>
                    <View style={[styles.icon, { backgroundColor: surfaces.accentSoft }]}>
                      <DsIcon name={guideIcon(item.id)} size={20} color={surfaces.accent} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[styles.label, text, { fontFamily: fontFamilies.bodySemiBold, color: surfaces.title }]}>{label}</Text>
                      {binding.note ? <Text style={[styles.note, text, { fontFamily: fontFamilies.body, color: surfaces.subtitle }]}>{binding.note}</Text> : null}
                    </View>
                    {on ? <DsIcon name="check" size={20} color={surfaces.accent} /> : <DsIcon name={rtl.isRtl ? 'chevron-left' : 'chevron-right'} size={20} color={surfaces.footerMuted} />}
                  </Pressable>
                </Animated.View>
              );
            })}
          </View>
        ))}
      </ScrollView>
      {footer}
    </View>
  );
}
export const SetupPage = memo(SetupPageImpl) as typeof SetupPageImpl;

const styles = StyleSheet.create({
  body: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 24, gap: 16 },
  title: { fontSize: 28, lineHeight: 36, textAlign: 'center' },
  subtitle: { fontSize: 14, lineHeight: 21, textAlign: 'center', marginBottom: 8 },
  heading: { fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase' },
  row: { minHeight: 64, alignItems: 'center', gap: 14, borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 16, lineHeight: 22 },
  note: { fontSize: 12.5, lineHeight: 18 },
});
