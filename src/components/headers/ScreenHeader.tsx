import { memo, type ReactNode } from 'react';
import { View } from 'react-native';

import { DsHeader } from '@/design/DsHeader';
import { ds } from '@/design/tokens';
import { navigation } from '@/navigation';

export type ScreenHeaderProps = {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  /** Back to the screen before by default. */
  onBackPress?: () => void;
  actions?: ReactNode;
  /** The parent already has the side gutters (a padded scroll). */
  inset?: boolean;
  testID?: string;
};

/** The app's header (`DsHeader`) for the screens that aren't a `DsScreen`. */
export const ScreenHeader = memo(function ScreenHeader({ title, subtitle, showBack = false, onBackPress, actions, inset = false, testID }: ScreenHeaderProps) {
  return (
    <View style={{ paddingHorizontal: inset ? 0 : ds.space.screenX, paddingBottom: 8 }}>
      <DsHeader title={title} subtitle={subtitle} onBack={showBack ? onBackPress ?? navigation.back : undefined} action={actions} testID={testID} />
    </View>
  );
});
