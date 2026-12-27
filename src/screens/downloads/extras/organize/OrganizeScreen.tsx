import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useMemo, useState } from 'react';

import { DUPLICATE_ACTIONS, type DuplicateAction } from '@/downloads/v2/duplicate-action';
import { FILE_EXTENSION_CHOICES, normalizeFileExtensionChoice, type FileExtensionChoice } from '@/downloads/v2/file-extension';
import { useDuplicateActionStore } from '@/downloads/v2/duplicate-action-store';
import { useSaveLocationStore } from '@/downloads/v2/save-location-store';
import { DOWNLOAD_RULES_ROUTE } from '@/screens/download-rules/route';
import { navigation, routePaths } from '@/navigation';
import { GuideScreen, useGuideSwitches, type GuideBindings } from '@/guide';
import { ORGANIZE_BY, type OrganizeBy } from '@/files/organize/auto-organize';
import { followWatchedFolder, stopWatching, useWatchedFolder, watchDownloads, watchPickedFolder, type WatchResult } from '@/files/folder-watch/folder-watch';
import { useTranslation } from '@/localization';
import type { TranslationKey } from '@/localization/types';
import { runAutoOrganize } from '@/screens/files/utils/auto-organize-runner';
import { ChoiceSheet } from '@/screens/settings/browser-settings/ChoiceSheet';
import { selectFileExtension, selectFilenameTemplate, useSettingsStore } from '@/store/settings';

import { toast } from '../shared/toast';

import { FilenameTemplateModal } from './FilenameTemplateModal';

const DUPLICATE_LABELS: Record<DuplicateAction, TranslationKey> = {
  skip: 'duplicates.skip',
  ask: 'duplicates.ask',
  keep_both: 'duplicates.keepBoth',
  replace: 'duplicates.replace',
};

const DUPLICATE_HINTS: Record<DuplicateAction, TranslationKey> = {
  skip: 'duplicates.skipHint',
  ask: 'duplicates.askHint',
  keep_both: 'duplicates.keepBothHint',
  replace: 'duplicates.replaceSettingHint',
};

const ORGANIZE_LABELS: Record<OrganizeBy, TranslationKey> = {
  type: 'fileManager.organizeByType',
  site: 'fileManager.organizeBySite',
  month: 'fileManager.organizeByMonth',
};

/**
 * Guide screen 42 "Auto organize". Downloads: the save-location copy's folder layout (#382 / #383 by type, #384 by
 * site), the filename template (H10), the duplicate action (H12), the size filter (download rules), tags and the
 * extension (#494). Files: finished downloads go into folders on their own (#937), by type, site or month (#938 / #943).
 */
export const OrganizeScreen = memo(function OrganizeScreen() {
  const { t } = useTranslation();
  const byType = useSaveLocationStore((s) => s.byType);
  const bySite = useSaveLocationStore((s) => s.bySite);
  const template = useSettingsStore(selectFilenameTemplate);
  const duplicateAction = useDuplicateActionStore((s) => s.action);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [extensionOpen, setExtensionOpen] = useState(false);
  const extension = normalizeFileExtensionChoice(useSettingsStore(selectFileExtension));
  const extensionOptions = useMemo(
    () =>
      FILE_EXTENSION_CHOICES.map((value) => ({
        value,
        label: value === 'auto' ? t('downloadNaming.extensionAuto') : `.${value}`,
        description: value === 'auto' ? t('downloadNaming.extensionHint') : undefined,
      })),
    [t],
  );
  const openTags = useCallback(() => {
    toast(t('lightOrganize.tagsHint'));
    navigation.push(routePaths.filesSearch);
  }, [t]);

  const setByType = useCallback((value: boolean) => {
    useSaveLocationStore.getState().dispatch({ type: 'set-by-type', value });
  }, []);
  const setBySite = useCallback((value: boolean) => {
    useSaveLocationStore.getState().dispatch({ type: 'set-by-site', value });
  }, []);

  const duplicateOptions = useMemo(
    () =>
      DUPLICATE_ACTIONS.map((value) => ({
        value,
        label: t(DUPLICATE_LABELS[value]),
        description: t(DUPLICATE_HINTS[value]),
      })),
    [t],
  );

  const autoOrganize = useSettingsStore((state) => state.autoOrganizeFiles === true);
  const organizeBy = useSettingsStore((state) => state.autoOrganizeBy);
  const [rulesOpen, setRulesOpen] = useState(false);
  const setAuto = useCallback((on: boolean, by?: OrganizeBy) => {
    const update = useSettingsStore.getState().updateSetting;
    if (by) update('autoOrganizeBy', by);
    update('autoOrganizeFiles', on);
    // The files that are in no folder now go too, so it says how many moved.
    if (on) void runAutoOrganize().then((moved) => moved > 0 && toast(t('fileManager.organizeDone', { count: moved })));
  }, [t]);
  const ruleOptions = useMemo(() => ORGANIZE_BY.map((value) => ({ value, label: t(ORGANIZE_LABELS[value]) })), [t]);

  // #944 Watch Folder: turning it on asks which folder.
  const watched = useWatchedFolder((state) => state.folder);
  const [watchOpen, setWatchOpen] = useState(false);
  useFocusEffect(useCallback(() => followWatchedFolder(), []));
  const startWatching = useCallback(
    (which: 'downloads' | 'other') => {
      const answer = (result: WatchResult) => {
        if (result === 'no_permission') toast(t('lightOrganize.watchNoPermission'));
        if (result === 'failed') toast(t('lightOrganize.watchFailed'));
      };
      void (which === 'downloads' ? watchDownloads(t('lightOrganize.watchDownloads')) : watchPickedFolder()).then(answer);
    },
    [t],
  );
  const watchOptions = useMemo(
    () => [
      { value: 'downloads' as const, label: t('lightOrganize.watchDownloads'), description: t('lightOrganize.watchDownloadsHint') },
      { value: 'other' as const, label: t('lightOrganize.watchOther'), description: t('lightOrganize.watchOtherHint') },
    ],
    [t],
  );
  const watchNote = !watched
    ? t('lightOrganize.watchNote')
    : watched.problem
      ? t(watched.problem === 'no_space' ? 'lightOrganize.watchNoSpace' : 'lightOrganize.watchNoAccess', { name: watched.label })
      : t('lightOrganize.watchOn', { name: watched.label, count: watched.added });

  const switches = useGuideSwitches({
    f383: { value: byType, onChange: setByType, text: t('lightOrganize.perTypeFolderHint') },
    f384: { value: bySite, onChange: setBySite, text: t('guideInfo.perSiteFolder') },
  });
  const bindings: GuideBindings<42> = {
    f382: { value: byType, onChange: setByType, testID: 'organize-auto-categorize' },
    f383: { ...switches.row('f383'), testID: 'organize-per-type' },
    f384: { ...switches.row('f384'), testID: 'organize-per-site' },
    f379: { onPress: () => setTemplateOpen(true), value: template, testID: 'organize-template' },
    f386: { onPress: () => setDuplicateOpen(true), value: t(DUPLICATE_LABELS[duplicateAction]), testID: 'organize-duplicate' },
    f396: { onPress: () => navigation.push(DOWNLOAD_RULES_ROUTE), note: t('lightDownloadSettings.rulesSub'), testID: 'organize-size-filter' },
    f387: { onPress: openTags, testID: 'organize-tags' },
    f494: {
      onPress: () => setExtensionOpen(true),
      value: extension === 'auto' ? t('downloadNaming.extensionAuto') : `.${extension}`,
      note: t('lightOrganize.urduAlwaysOn'),
      testID: 'organize-urdu-filenames',
    },
    f937: { value: autoOrganize, onChange: (value) => setAuto(value), note: t('guideNotes.autoOrganize'), testID: 'organize-auto' },
    f938: { onPress: () => setRulesOpen(true), value: t(ORGANIZE_LABELS[organizeBy]), testID: 'organize-rules' },
    f943: {
      value: autoOrganize && organizeBy === 'month',
      onChange: (value) => setAuto(value || autoOrganize, value ? 'month' : 'type'),
      note: t('guideNotes.autoDateFolders'),
      testID: 'organize-date-folders',
    },
    f944: {
      value: watched != null,
      onChange: (value) => (value ? setWatchOpen(true) : void stopWatching()),
      note: watchNote,
      testID: 'organize-watch-folder',
    },
  };

  return (
    <GuideScreen screen={42} bindings={bindings} testID="organize-screen">
      <FilenameTemplateModal visible={templateOpen} onClose={() => setTemplateOpen(false)} />
      <ChoiceSheet
        visible={duplicateOpen}
        title={t('lightOrganize.duplicateAction')}
        options={duplicateOptions}
        value={duplicateAction}
        onSelect={(value) => useDuplicateActionStore.getState().setAction(value)}
        onClose={() => setDuplicateOpen(false)}
        testID="organize-duplicate-sheet"
      />
      <ChoiceSheet
        visible={extensionOpen}
        title={t('lightOrganize.extensionTitle')}
        options={extensionOptions}
        value={extension}
        onSelect={(value: FileExtensionChoice) => useSettingsStore.getState().updateSetting('fileExtension', value)}
        onClose={() => setExtensionOpen(false)}
        testID="organize-extension-sheet"
      />
      <ChoiceSheet
        visible={rulesOpen}
        title={t('guide.f938')}
        options={ruleOptions}
        value={organizeBy}
        onSelect={(value) => setAuto(autoOrganize, value)}
        onClose={() => setRulesOpen(false)}
        testID="organize-rules-sheet"
      />
      <ChoiceSheet
        visible={watchOpen}
        title={t('guide.f944')}
        subtitle={t('lightOrganize.watchSubtitle')}
        options={watchOptions}
        value={'' as 'downloads' | 'other'}
        onSelect={startWatching}
        onClose={() => setWatchOpen(false)}
        testID="organize-watch-sheet"
      />
      {switches.sheet}
    </GuideScreen>
  );
});
