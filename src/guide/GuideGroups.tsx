import { memo, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { DsChip, DsChipRow, DsRowGroup, DsSectionLabel, type DsIconName } from '@/design';
import { useTranslation } from '@/localization';

import { GuidePill } from './GuidePill';
import { GuideRow } from './GuideRow';
import { guideIcon } from './icons';
import { GUIDE_SCREENS } from './placement';
import { guideKey, type GuideBinding, type GuideBindings, type GuideGroup, type GuideHead, type GuideScreenId } from './types';

/** A heading of the guide, as the app's section label. */
export const GuideHeading = memo(function GuideHeading({ children }: { children: string }) {
  return <DsSectionLabel first>{children}</DsSectionLabel>;
});

export type GuideExtra = { id: string; label: string; control?: 'button' | 'chip' | 'row' | 'toggle'; icon?: DsIconName } & GuideBinding;

/** Options the app has and the guide doesn't place: after the guide's groups, in the same rows, under one heading. */
export const GuideOther = memo(function GuideOther({ items, heading }: { items: readonly GuideExtra[]; heading?: string }) {
  const { t } = useTranslation();
  if (items.length === 0) return null;
  return (
    <View style={{ gap: 8 }}>
      <GuideHeading>{heading ?? t('guideUi.other')}</GuideHeading>
      <DsRowGroup>
        {items.map((item) => (
          <GuideRow key={item.id} icon={item.icon ?? guideIcon(item.id)} label={item.label} control={item.control ?? ('onChange' in item ? 'toggle' : 'row')} binding={item} testID={item.id} />
        ))}
      </DsRowGroup>
    </View>
  );
});

/** A longer group shows this many pills, then "+N more": the screen stays readable and every option is one tap away. */
const SHOWN_PILLS = 5;
/** One or two left over are shown: a "more" pill would take their place. */
const LONG_GROUP = SHOWN_PILLS + 2;
/** Groups opened in full, until the app closes. */
const openedGroups = new Set<string>();

const isOn = (binding: GuideBinding) => ('onChange' in binding ? binding.value : Boolean(binding.selected));

/** A group's pills. One that is on is always shown, wherever the guide has it. */
const GuidePills = memo(function GuidePills({ id, screen, items, all, compact }: { id: string; screen: number; items: GuideGroup['items']; all: Record<string, GuideBinding | undefined>; compact: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(() => openedGroups.has(id));
  // A pill the user pressed stays where it is: switched off, it must not vanish into "+N more" under the finger.
  const [pressed, setPressed] = useState<readonly string[]>([]);
  const long = !compact && items.length > LONG_GROUP;
  const shown = long && !open ? items.filter((item, index) => index < SHOWN_PILLS || isOn(all[item.id]!) || pressed.includes(item.id)) : items;
  const keep = (itemId: string) => setPressed((ids) => (ids.includes(itemId) ? ids : [...ids, itemId]));
  const toggleOpen = () => {
    if (open) openedGroups.delete(id);
    else openedGroups.add(id);
    setOpen(!open);
  };
  return (
    <DsChipRow scroll={compact}>
      {shown.map((item) => {
        const binding = all[item.id]!;
        const toggle = 'onChange' in binding;
        return (
          <GuidePill
            key={item.id}
            label={t(guideKey(item.id))}
            toggle={toggle}
            selected={toggle ? binding.value : binding.selected}
            onPress={
              toggle
                ? () => {
                    keep(item.id);
                    binding.onChange(!binding.value);
                  }
                : binding.onPress
            }
            value={toggle ? undefined : binding.value}
            disabled={binding.disabled}
            hint={binding.hint ?? binding.note}
            testID={binding.testID ?? `guide-${screen}-${item.id}`}
          />
        );
      })}
      {long ? (
        <DsChip
          label={open ? t('guideUi.showLess') : t('guideUi.more', { count: items.length - shown.length })}
          onPress={toggleOpen}
          testID={`${id}-more`}
        />
      ) : null}
    </DsChipRow>
  );
});

export type GuideGroupsProps<N extends GuideScreenId> = {
  screen: N;
  bindings: GuideBindings<N>;
  /** Only these headings (a screen that puts its own content between two groups). All by default. */
  only?: readonly GuideHead<N>[];
  /** Shown under a heading's controls (a slider, a list the group is about). */
  under?: Partial<Record<GuideHead<N>, ReactNode>>;
  /** Each group's chips in one line that scrolls sideways: for a screen whose own content comes after them. */
  compact?: boolean;
};

/** The guide's headings with their features, in the guide's order: chips where it has pills, a card of rows where it has rows. */
function GuideGroupsImpl<N extends GuideScreenId>({ screen, bindings, only, under, compact = false }: GuideGroupsProps<N>) {
  const { t } = useTranslation();
  const all = bindings as Record<string, GuideBinding | undefined>;
  const groups = (GUIDE_SCREENS[screen].groups as readonly GuideGroup[]).filter((group) => !only || (only as readonly string[]).includes(group.head));
  return (
    <>
      {groups.map((group) => {
        const items = group.items.filter((item) => all[item.id]);
        const extra = (under as Record<string, ReactNode> | undefined)?.[group.head];
        if (items.length === 0 && !extra) return null;
        return (
          <View key={group.head} style={{ gap: 8 }} testID={`guide-${screen}-${group.head}`}>
            <GuideHeading>{t(guideKey(group.head))}</GuideHeading>
            {group.draw === 'rows' ? (
              <DsRowGroup>
                {items.map((item) => (
                  <GuideRow key={item.id} icon={guideIcon(item.id)} label={t(guideKey(item.id))} control={item.control} binding={all[item.id]!} testID={`guide-${screen}-${item.id}`} />
                ))}
              </DsRowGroup>
            ) : (
              <GuidePills id={`guide-${screen}-${group.head}`} screen={screen} items={items} all={all} compact={compact} />
            )}
            {extra}
          </View>
        );
      })}
    </>
  );
}
export const GuideGroups = memo(GuideGroupsImpl) as typeof GuideGroupsImpl;
