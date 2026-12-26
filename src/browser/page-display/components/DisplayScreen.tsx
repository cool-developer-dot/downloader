import { memo, useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';

import { Text } from '@/components/base/Text';
import { SectionSheet } from '@/browser/settings-screens/SectionSheet';
import { DsCard, DsText } from '@/design';
import { GuideScreen, useGuideSwitches, type GuideBindings } from '@/guide';
import { RadioRow } from '@/browser/startup/components/RadioRow';
import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { StartPageBackgroundSheet } from '@/browser/startup/components/StartPageBackgroundSheet';
import { PercentSlider } from '@/browser/tab-sound/components/PercentSlider';
import { useTranslation, type TranslationKey } from '@/localization';
import { ChoiceSheet, type ChoiceOption } from '@/screens/settings/browser-settings/ChoiceSheet';
import { SitesSheet } from '@/screens/settings/browser-settings/PageDisplaySettingsSection';
import { LanguageInputSection } from '@/screens/settings/browser-settings/UrduSettingsSection';
import { useSettingsStore } from '@/store/settings';

import {
  BRIGHTNESS_MIN,
  BRIGHTNESS_SYSTEM,
  COLOR_FILTERS,
  normalizeColorFilter,
  normalizeForceDark,
  normalizeNightLightStrength,
  normalizePageBrightness,
  normalizePageFontStyle,
  normalizeTextZoom,
  parseSiteDisplays,
  PAGE_FONT_STYLES,
  TEXT_ZOOM_MAX,
  TEXT_ZOOM_MIN,
  TEXT_ZOOM_STEP,
  type ColorFilter,
  type PageFontStyle,
} from '../page-display-settings';
import { SwitchLine } from './PageDisplayControls';

const FONT_LABELS: Record<PageFontStyle, TranslationKey> = {
  default: 'browserPageDisplay.fontDefault',
  sans: 'browserPageDisplay.fontSans',
  serif: 'browserPageDisplay.fontSerif',
  monospace: 'browserPageDisplay.fontMono',
};
const FILTER_LABELS: Record<ColorFilter, TranslationKey> = {
  none: 'browserPageDisplay.filterNone',
  grayscale: 'browserPageDisplay.filterGrayscale',
  protanopia: 'browserPageDisplay.filterProtanopia',
  deuteranopia: 'browserPageDisplay.filterDeuteranopia',
  tritanopia: 'browserPageDisplay.filterTritanopia',
};

/** Every text size the stepper offers (B16 #164), as choice values. */
const TEXT_ZOOM_CHOICES: string[] = [];
for (let zoom = TEXT_ZOOM_MIN; zoom <= TEXT_ZOOM_MAX; zoom += TEXT_ZOOM_STEP) TEXT_ZOOM_CHOICES.push(String(zoom));

type Sheet = 'fontSize' | 'fontStyle' | 'filters' | 'brightness' | 'background' | 'urduInput' | 'sites' | null;

/**
 * Guide screen 39 "Display & Urdu": how pages look (B16 Page display, B21 start page background) and Urdu reading and
 * typing. Every value is the settings store's; the night light's strength is under its switch while it is on.
 */
export const DisplayScreen = memo(function DisplayScreen() {
  const { t } = useTranslation();
  const update = useSettingsStore((s) => s.updateSetting);
  const textZoom = normalizeTextZoom(useSettingsStore((s) => s.pageTextZoom));
  const fontStyle = normalizePageFontStyle(useSettingsStore((s) => s.pageFontStyle));
  const urdu = useSettingsStore((s) => s.pageUrduNastaliq !== false);
  const forceZoom = useSettingsStore((s) => s.pageForceZoom === true);
  const reflow = useSettingsStore((s) => s.pageTextReflow === true);
  const forceDark = normalizeForceDark(useSettingsStore((s) => s.pageForceDark));
  const filter = normalizeColorFilter(useSettingsStore((s) => s.pageColorFilter));
  const night = useSettingsStore((s) => s.pageNightLight === true);
  const strength = normalizeNightLightStrength(useSettingsStore((s) => s.pageNightLightStrength));
  const brightness = normalizePageBrightness(useSettingsStore((s) => s.pageBrightness));

  const [sheet, setSheet] = useState<Sheet>(null);
  const close = useCallback(() => setSheet(null), []);
  const spellCheck = useSettingsStore((s) => s.spellCheck !== false);
  const sitesRaw = useSettingsStore((s) => s.pageDisplaySites);
  const sites = Object.keys(parseSiteDisplays(sitesRaw)).length;
  const switches = useGuideSwitches({
    f272: { value: urdu, onChange: (next) => update('pageUrduNastaliq', next), text: 'browserPageDisplay.urduHint' },
    f237: { value: spellCheck, onChange: (next) => update('spellCheck', next), text: 'browserStartup.spellCheckHint' },
    f165: { value: forceZoom, onChange: (next) => update('pageForceZoom', next), text: 'browserPageDisplay.forceZoomHint' },
    f169: { value: reflow, onChange: (next) => update('pageTextReflow', next), text: 'browserPageDisplay.reflowHint' },
  });

  const zoomOptions = useMemo(
    (): ChoiceOption<string>[] => TEXT_ZOOM_CHOICES.map((value) => ({ value, label: `${value}%` })),
    [],
  );
  const fontOptions = useMemo(
    (): ChoiceOption<PageFontStyle>[] => PAGE_FONT_STYLES.map((value) => ({ value, label: t(FONT_LABELS[value]) })),
    [t],
  );

  const bindings: GuideBindings<39> = {
    f164: { onPress: () => setSheet('fontSize'), value: `${textZoom}%`, testID: 'display-font-size' },
    f170: { onPress: () => setSheet('fontStyle'), value: t(FONT_LABELS[fontStyle]), testID: 'display-font-style' },
    f272: { ...switches.row('f272'), testID: 'display-urdu-font' },
    f271: { onPress: () => setSheet('urduInput'), testID: 'display-urdu-input' },
    f237: { ...switches.row('f237'), testID: 'display-spell-check' },
    f165: { ...switches.row('f165'), testID: 'display-page-zoom' },
    f169: { ...switches.row('f169'), testID: 'display-text-reflow' },
    f163: { value: forceDark !== 'off', onChange: (next) => update('pageForceDark', next ? 'on' : 'off'), testID: 'display-force-dark' },
    f179: { onPress: () => setSheet('filters'), value: t(FILTER_LABELS[filter]), testID: 'display-filters' },
    f180: { value: night, onChange: (next) => update('pageNightLight', next), note: t('browserPageDisplay.nightLightHint'), testID: 'display-night' },
    f181: { onPress: () => setSheet('brightness'), value: brightness === BRIGHTNESS_SYSTEM ? t('browserPageDisplay.phoneBrightness') : `${brightness}%`, testID: 'display-brightness' },
    f245: { onPress: () => setSheet('background'), testID: 'display-background' },
  };

  return (
    <GuideScreen
      screen={39}
      bindings={bindings}
      testID="display-screen"
      under={
        night
          ? {
              hScreenComfort: (
                <DsCard>
                  <DsText variant="body">{t('browserPageDisplay.nightStrength', { value: strength })}</DsText>
                  <PercentSlider
                    value={strength}
                    onChange={(value) => update('pageNightLightStrength', normalizeNightLightStrength(value))}
                    accessibilityLabel={t('browserPageDisplay.nightStrength', { value: strength })}
                    testID="display-night-strength"
                  />
                </DsCard>
              ),
            }
          : undefined
      }
      other={[
        { id: 'display-sites', label: t('browserPageDisplay.sites'), value: String(sites), onPress: () => setSheet('sites') },
        {
          id: 'display-force-dark-app',
          label: t('guideNotes.forceDarkApp'),
          note: t('guideNotes.forceDarkAppNote'),
          value: forceDark === 'app',
          onChange: (next) => update('pageForceDark', next ? 'app' : 'off'),
        },
      ]}>
      <ChoiceSheet
        visible={sheet === 'fontSize'}
        title={t('lightDisplay.fontSize')}
        options={zoomOptions}
        value={String(textZoom)}
        onSelect={(value) => update('pageTextZoom', normalizeTextZoom(Number(value)))}
        onClose={close}
        testID="display-font-size-sheet"
      />
      <ChoiceSheet
        visible={sheet === 'fontStyle'}
        title={t('lightDisplay.fontStyle')}
        options={fontOptions}
        value={fontStyle}
        onSelect={(value) => update('pageFontStyle', value)}
        onClose={close}
        testID="display-font-style-sheet"
      />
      <SheetFrame visible={sheet === 'filters'} title={t('lightDisplay.filters')} onClose={close} testID="display-filters-sheet">
        <View style={{ gap: 16 }}>
          <View style={{ gap: 8 }}>
            <Text variant="label" color="textSecondary">
              {t('browserPageDisplay.colorFilter')}
            </Text>
            <View accessibilityRole="radiogroup">
              {COLOR_FILTERS.map((value) => (
                <RadioRow
                  key={value}
                  label={t(FILTER_LABELS[value])}
                  selected={filter === value}
                  onPress={() => update('pageColorFilter', value)}
                  testID={`display-filter-${value}`}
                />
              ))}
            </View>
          </View>
        </View>
      </SheetFrame>
      <SheetFrame visible={sheet === 'brightness'} title={t('lightDisplay.brightness')} onClose={close} testID="display-brightness-sheet">
        <View style={{ gap: 12 }}>
          <SwitchLine
            title={t('browserPageDisplay.phoneBrightness')}
            hint={t('browserPageDisplay.brightnessHint')}
            value={brightness === BRIGHTNESS_SYSTEM}
            onChange={(value) => update('pageBrightness', value ? BRIGHTNESS_SYSTEM : 60)}
            testID="display-brightness-system"
          />
          {brightness !== BRIGHTNESS_SYSTEM ? (
            <PercentSlider
              value={brightness}
              onChange={(value) => update('pageBrightness', Math.max(BRIGHTNESS_MIN, value))}
              accessibilityLabel={t('browserPageDisplay.brightness', { value: brightness })}
              testID="display-brightness-slider"
            />
          ) : null}
        </View>
      </SheetFrame>
      <StartPageBackgroundSheet visible={sheet === 'background'} onClose={close} />
      <SectionSheet visible={sheet === 'urduInput'} title={t('guide.f271')} onClose={close} testID="display-urdu-input-sheet">
        <LanguageInputSection />
        <DsText variant="body">{t('lightDisplay.urduInputAlwaysOn')}</DsText>
      </SectionSheet>
      <SitesSheet visible={sheet === 'sites'} onClose={close} />
      {switches.sheet}
    </GuideScreen>
  );
});
