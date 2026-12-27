import type { TranslationKey } from '@/localization';

import type { DRAWN_ONCE, NOT_BUILT } from './not-built';
import type { GUIDE_SCREENS, GuideControl, GuideDraw } from './placement';

export type GuideScreenId = keyof typeof GUIDE_SCREENS;
type Screen<N extends GuideScreenId> = (typeof GUIDE_SCREENS)[N];
type ItemOf<N extends GuideScreenId> = Screen<N>['top'][number] | Screen<N>['groups'][number]['items'][number];
type NotBuiltOn<N extends GuideScreenId> =
  | (N extends keyof typeof NOT_BUILT ? ((typeof NOT_BUILT)[N] extends readonly (infer I)[] ? I : never) : never)
  | (N extends keyof typeof DRAWN_ONCE ? ((typeof DRAWN_ONCE)[N] extends readonly (infer I)[] ? I : never) : never);

/** A button, a chip or a row: something that happens or opens when tapped. */
export type GuidePress = {
  onPress: () => void;
  /** What is set now, at the right of a row ("Google", "3 folders"). Pills don't show it, TalkBack reads it. */
  value?: string;
  /** A second line under a row's name. */
  note?: string;
  /** A pill that is on: filled with the accent. */
  selected?: boolean;
  disabled?: boolean;
  hint?: string;
  testID?: string;
};

/** A switch; in a group drawn as pills, a pill that fills when it is on. */
export type GuideToggle = {
  value: boolean;
  onChange: (next: boolean) => void;
  note?: string;
  disabled?: boolean;
  hint?: string;
  testID?: string;
};

export type GuideBinding = GuidePress | GuideToggle;
type BindingFor<C extends GuideControl> = C extends 'toggle' ? GuideToggle : GuidePress;

/**
 * What a screen hands to `GuideScreen`: one entry for every feature the guide puts on screen N (less `NOT_BUILT` and `DRAWN_ONCE`), each
 * of the kind the guide gives it. A missing, extra or wrong-kind entry does not compile.
 */
export type GuideBindings<N extends GuideScreenId> = {
  [I in ItemOf<N> as Exclude<I['id'], NotBuiltOn<N>>]: BindingFor<I['control']>;
};

export type GuideItem = { id: string; control: GuideControl };
export type GuideGroup = { head: string; draw: GuideDraw; items: readonly GuideItem[] };
export type GuideHead<N extends GuideScreenId> = Screen<N>['groups'][number]['head'];

export const guideKey = (id: string | number): TranslationKey => `guide.${typeof id === 'number' ? `s${id}` : id}` as TranslationKey;
