import { memo, type ReactNode } from 'react';
import { View } from 'react-native';

import { DsChipRow, DsHeader, ds } from '@/design';
import { useTranslation } from '@/localization';
import { navigation, type NavigationTarget } from '@/navigation';

import { GuideMenuButton } from './GuideMenuButton';
import { GuidePill } from './GuidePill';
import { GUIDE_SCREENS } from './placement';
import { guideKey, type GuideBinding, type GuideBindings, type GuideItem, type GuideScreenId } from './types';

/** The screens a bottom tab opens on, and the first-run pages: nothing to go back to. */
const ROOTS: ReadonlySet<number> = new Set([1, 10, 18, 26, 30, 31, 32]);

export type GuideTopBarProps<N extends GuideScreenId> = {
  screen: N;
  bindings: GuideBindings<N>;
  /** Another title than the guide's (a file's name on File details). */
  title?: string;
  subtitle?: string;
  /** What ← does; back to the screen before by default. */
  onBack?: () => void;
  /** How the ⋮ opens another screen (see `GuideMenuButton`). */
  onOpenScreen?: (target: NavigationTarget) => void;
  /** Under the title and its buttons (a search field). */
  children?: ReactNode;
};

/** The app's header for a screen of the guide: ←, the title, the ⋮ to the tab's other screens, and the screen's small buttons as one line of chips under them. */
function GuideTopBarImpl<N extends GuideScreenId>({ screen, bindings, title, subtitle, onBack, onOpenScreen, children }: GuideTopBarProps<N>) {
  const { t } = useTranslation();
  const all = bindings as Record<string, GuideBinding | undefined>;
  const buttons = (GUIDE_SCREENS[screen].top as readonly GuideItem[]).filter((item) => all[item.id]);
  return (
    <View testID={`guide-${screen}-top`} style={{ paddingHorizontal: ds.space.screenX, paddingBottom: buttons.length > 0 || children ? 10 : 0, gap: 10 }}>
      <DsHeader
        title={title ?? t(guideKey(screen))}
        subtitle={subtitle}
        onBack={ROOTS.has(screen) ? undefined : onBack ?? navigation.back}
        action={<GuideMenuButton screen={screen} open={onOpenScreen} />}
      />
      {buttons.length > 0 ? (
        <DsChipRow>
          {buttons.map((item) => {
            const binding = all[item.id]!;
            const toggle = 'onChange' in binding;
            return (
              <GuidePill
                key={item.id}
                label={t(guideKey(item.id))}
                onPress={toggle ? () => binding.onChange(!binding.value) : binding.onPress}
                toggle={toggle}
                selected={toggle ? binding.value : binding.selected}
                value={toggle ? undefined : binding.value}
                disabled={binding.disabled}
                hint={binding.hint}
                testID={binding.testID ?? `guide-${screen}-${item.id}`}
              />
            );
          })}
        </DsChipRow>
      ) : null}
      {children}
    </View>
  );
}
export const GuideTopBar = memo(GuideTopBarImpl) as typeof GuideTopBarImpl;
