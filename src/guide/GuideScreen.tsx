import { memo, type ReactNode } from 'react';
import { View } from 'react-native';

import { DsScreen, type DsScreenProps } from '@/design';

import { GuideGroups, GuideOther, type GuideExtra, type GuideGroupsProps } from './GuideGroups';
import { GuideTopBar, type GuideTopBarProps } from './GuideTopBar';
import type { GuideScreenId } from './types';

export type GuideScreenProps<N extends GuideScreenId> = GuideGroupsProps<N> &
  Pick<DsScreenProps, 'edges' | 'footer' | 'onRefresh' | 'refreshing' | 'testID'> &
  Pick<GuideTopBarProps<N>, 'onOpenScreen'> & {
    title?: string;
    subtitle?: string;
    /** The screen's own content above the guide's groups. */
    before?: ReactNode;
    /** Options the app has and the guide doesn't place. */
    other?: readonly GuideExtra[];
    /** The round plus button (`GuideFab`), over the content. */
    fab?: ReactNode;
    /** After everything: more content, and the screen's sheets and dialogs. */
    children?: ReactNode;
  };

/** One screen of the placement guide: its top bar stays put, its groups scroll under it. */
function GuideScreenImpl<N extends GuideScreenId>({
  screen,
  bindings,
  only,
  under,
  title,
  subtitle,
  onOpenScreen,
  before,
  other,
  fab,
  children,
  testID,
  ...rest
}: GuideScreenProps<N>) {
  return (
    <View style={{ flex: 1 }}>
      <DsScreen
        {...rest}
        testID={testID ?? `guide-screen-${screen}`}
        fixedHeader={<GuideTopBar screen={screen} bindings={bindings} title={title} subtitle={subtitle} onOpenScreen={onOpenScreen} />}
        contentContainerStyle={{ paddingTop: 16, gap: 18, paddingBottom: fab ? 88 : 24 }}>
        {before}
        <GuideGroups screen={screen} bindings={bindings} only={only} under={under} />
        {other ? <GuideOther items={other} /> : null}
        {children}
      </DsScreen>
      {fab}
    </View>
  );
}
export const GuideScreen = memo(GuideScreenImpl) as typeof GuideScreenImpl;
