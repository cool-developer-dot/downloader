import { memo, type ReactNode } from 'react';

import type { IconName } from '@/components/base/Icon';
import { GUIDE_SCREENS, guideKey, type GuidePress } from '@/guide';
import { useTranslation } from '@/localization';

import { SettingsRow } from './SettingsRow';
import { SettingsSection } from './SettingsSection';

type Section = (typeof GUIDE_SCREENS)[30]['groups'][number];
type SectionOf<H extends Section['head']> = Extract<Section, { head: H }>;

export type GuideSettingsSectionProps<H extends Section['head']> = {
  /** A heading of the guide's screen 30 (App settings). */
  head: H;
  icon: IconName;
  description?: string;
  /** Every feature the guide puts under the heading, in the guide's order. */
  rows: { [I in SectionOf<H>['items'][number]['id']]: GuidePress & { icon: IconName } };
  children?: ReactNode;
};

/** One heading of App settings as the Settings tab's own card: the guide decides what is in it and in which order. */
function GuideSettingsSectionImpl<H extends Section['head']>({ head, icon, description, rows, children }: GuideSettingsSectionProps<H>) {
  const { t } = useTranslation();
  const items = (GUIDE_SCREENS[30].groups as readonly Section[]).find((group) => group.head === head)!.items;
  const all = rows as Record<string, GuidePress & { icon: IconName }>;
  return (
    <SettingsSection title={t(guideKey(head))} description={description} icon={icon} testID={`guide-30-${head}`}>
      {items.map((item, index) => {
        const row = all[item.id]!;
        return (
          <SettingsRow
            key={item.id}
            title={t(guideKey(item.id))}
            description={row.note}
            icon={row.icon}
            value={row.value}
            onPress={row.disabled ? undefined : row.onPress}
            showDivider={index < items.length - 1}
            testID={`guide-30-${item.id}`}
          />
        );
      })}
      {children}
    </SettingsSection>
  );
}
export const GuideSettingsSection = memo(GuideSettingsSectionImpl) as typeof GuideSettingsSectionImpl;
