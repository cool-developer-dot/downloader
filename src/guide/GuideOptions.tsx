import { memo, useState } from 'react';
import { View } from 'react-native';

import { Pressable } from '@/components/base/Pressable';
import { DsIcon, DsText, ds } from '@/design';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';

import { GuideGroups, type GuideGroupsProps } from './GuideGroups';
import { GUIDE_SCREENS } from './placement';
import { guideKey, type GuideGroup, type GuideScreenId } from './types';

/** Which screens' options are open, until the app closes: going into a file and back leaves them as they were. */
const opened = new Set<number>();

/**
 * The guide's groups for a screen that is a list (tabs, downloads): one line above the list, which opens the groups
 * with their headings in place. The list stays the first thing on the screen.
 */
function GuideOptionsImpl<N extends GuideScreenId>(props: GuideGroupsProps<N>) {
  const { screen } = props;
  const { colors } = useTheme();
  const { t, rtl } = useTranslation();
  const [open, setOpen] = useState(() => opened.has(screen));
  const heads = (GUIDE_SCREENS[screen].groups as readonly GuideGroup[]).map((group) => t(guideKey(group.head))).join(' · ');
  const toggle = () => {
    if (open) opened.delete(screen);
    else opened.add(screen);
    setOpen(!open);
  };
  return (
    <View style={{ gap: 14 }}>
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityLabel={`${t('guideUi.options')}. ${heads}`}
        accessibilityState={{ expanded: open }}
        testID={`guide-${screen}-options`}
        style={({ pressed }) => ({
          minHeight: 44,
          flexDirection: rtl.rowDirection,
          alignItems: 'center',
          gap: 10,
          paddingHorizontal: 14,
          borderRadius: ds.radius.card,
          borderWidth: 1,
          borderColor: colors.cardBorder,
          backgroundColor: pressed ? colors.surfacePressed : colors.card,
        })}>
        <DsIcon name="sliders-horizontal" size={16} color="primary" />
        <DsText variant="chipSelected" color="textPrimary">
          {t('guideUi.options')}
        </DsText>
        <DsText variant="rowSub" numberOfLines={1} style={{ flex: 1 }}>
          {heads}
        </DsText>
        <DsIcon name={open ? 'chevron-up' : 'chevron-down'} size={18} color="textSecondary" />
      </Pressable>
      {open ? <GuideGroups {...props} /> : null}
    </View>
  );
}
export const GuideOptions = memo(GuideOptionsImpl) as typeof GuideOptionsImpl;
