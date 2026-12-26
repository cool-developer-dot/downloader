/**
 * "Turn it on here" (owner's voice note, 2026-12): a feature that is off is never a dead end. Tapping it opens the
 * screen where it is turned on, with a banner naming it and its switch right there; once on, it works at once and
 * "Go back" returns to it. Pure: which features, where each one is turned on, and the route to get there.
 */

import type { TranslationKey } from '@/localization/types';
import type { SettingsState } from '@/store/settings/types';

/** Settings that are a plain on/off switch. */
export type BooleanSettingKey = { [K in keyof SettingsState]: SettingsState[K] extends boolean ? K : never }[keyof SettingsState];

export type EnableFeature = 'liveRecording' | 'remoteControl' | 'subtitles';

export type EnableSpec = {
  /** The feature's name in the banner. */
  title: TranslationKey;
  /** The screen it is turned on in. */
  route: string;
  /**
   * Its on/off setting; null when the screen turns it on its own way (Remote control starts a server; Subtitles is
   * its own store): the screen then gives the banner its state and how to turn it on.
   */
  setting: BooleanSettingKey | null;
};

export const ENABLE_FEATURES: Readonly<Record<EnableFeature, EnableSpec>> = {
  liveRecording: { title: 'featureEnable.liveRecording', route: '/downloads/live-convert', setting: 'liveRecording' },
  remoteControl: { title: 'featureEnable.remoteControl', route: '/remote-control', setting: null },
  subtitles: { title: 'featureEnable.subtitles', route: '/downloads/settings', setting: null },
};

export function isEnableFeature(value: unknown): value is EnableFeature {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ENABLE_FEATURES, value);
}

/** The `enable` route parameter as a feature; null when absent or not one of ours. */
export function enableParam(raw: string | string[] | null | undefined): EnableFeature | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return isEnableFeature(value) ? value : null;
}

/** Where to go to turn `feature` on. */
export function enableTarget(feature: EnableFeature): { pathname: string; params: { enable: EnableFeature } } {
  return { pathname: ENABLE_FEATURES[feature].route, params: { enable: feature } };
}
