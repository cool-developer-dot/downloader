import { memo, useMemo, useState } from 'react';

import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import { DsIconButton } from '@/design';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import { navigation, type NavigationTarget } from '@/navigation';

import { GUIDE_SCREENS } from './placement';
import { GUIDE_ROUTES } from './routes';
import { guideKey, type GuideScreenId } from './types';

const IDS = Object.keys(GUIDE_SCREENS).map(Number) as GuideScreenId[];
const MODULE_NAMES = { browser: 'nav.browser', downloads: 'nav.downloads', player: 'nav.library', files: 'nav.files', settings: 'nav.settings', none: 'common.brand' } as const;

/**
 * The ⋮ of every guide screen: the other screens of the same bottom tab, by the guide's names and in its order. It
 * only moves between screens, so no feature shows in two places. A screen that lies over the tabs (the Player, the trim
 * editor) says how to `open` one: pushing from there would make a second set of tabs.
 */
export const GuideMenuButton = memo(function GuideMenuButton({ screen, open: go = navigation.push }: { screen: GuideScreenId; open?: (target: NavigationTarget) => void }) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const tab = GUIDE_SCREENS[screen].tab;
  const name = t(MODULE_NAMES[tab]);
  const actions = useMemo(
    () =>
      IDS.filter((id) => id !== screen && GUIDE_SCREENS[id].tab === tab && GUIDE_ROUTES[id]).map((id) => ({
        id: String(id),
        label: t(guideKey(id)),
        onPress: () => go(GUIDE_ROUTES[id]!),
      })),
    [go, screen, t, tab],
  );
  if (actions.length === 0) return null;
  return (
    <>
      <DsIconButton
        icon="ellipsis-vertical"
        accessibilityLabel={t('guideUi.menuA11y', { module: name })}
        onPress={() => setOpen(true)}
        tone={theme.colors.headerStyle === 'band' ? 'header' : 'surface'}
        testID={`guide-${screen}-menu`}
      />
      <ActionSheetModal visible={open} title={name} subtitle={t('guideUi.menu')} actions={actions} onClose={() => setOpen(false)} testID={`guide-${screen}-menu-sheet`} />
    </>
  );
});
