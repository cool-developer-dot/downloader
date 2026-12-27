import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ToastAndroid, View } from 'react-native';

import { browserMediaActionService } from '@/browser/media-actions/browser-media-action.service';
import { previewBrowserDownloadTitle } from '@/browser/media-actions/browser-media-download.service';
import { directMediaFileTitle } from '@/browser/media-actions/download-title';
import { DsCard, DsChip, DsChipRow, DsSearchField, DsText } from '@/design';
import { resolveDisplayTitle, type AnalyzedMediaSelection, type DownloadQualityOption } from '@/downloads/quality';
import type { GalleryChoice, WifiChoice } from '@/downloads/v2/download-options';
import {
  followSelectedQuality,
  updateDownloadOptionsDraft,
  useDownloadOptionsDraft,
} from '@/downloads/v2/download-options-store';
import { getV2Engine } from '@/downloads/v2/engine-port';
import { applyFilenameTemplate, MAX_NAME_LENGTH, sanitizeFileName } from '@/downloads/v2/filename-template';
import { GuideGroups, GuideOther, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import type { TranslationKey } from '@/localization/types';
import { isSmoothToPlayer } from '@/player/remote-stream';
import { useFoldersStore } from '@/store/organization/folders';
import { selectFilenameTemplate, useSettingsStore } from '@/store/settings';

import { pastedLinkOffer } from './pasted-link';

const GALLERY_CHOICES: { value: GalleryChoice; label: TranslationKey }[] = [
  { value: 'default', label: 'downloadOptions.galleryDefault' },
  { value: 'on', label: 'downloadOptions.galleryOn' },
  { value: 'off', label: 'downloadOptions.galleryOff' },
];

const WIFI_CHOICES: { value: WifiChoice; label: TranslationKey }[] = [
  { value: 'default', label: 'downloadOptions.wifiOnlyDefault' },
  { value: 'on', label: 'downloadOptions.wifiOnlyOn' },
  { value: 'off', label: 'downloadOptions.wifiOnlyOff' },
];

/**
 * The name the download will get: on a browser offer exactly what the handoff names it (the page's title from its
 * tab, or a directly opened file's name); a pasted link is its own page (`pastedLinkOffer`), so the browser's (possibly
 * older) page never names it. Never a stream's manifest name ("x36xhzz.m3u8").
 */
function previewTitle(
  selection: AnalyzedMediaSelection,
  option: DownloadQualityOption | null | undefined,
  browserOffer: boolean,
): string {
  if (!browserOffer) {
    const pasted = pastedLinkOffer(selection);
    return (option ? previewBrowserDownloadTitle(pasted.selection, option, pasted.pageUrl) : null) ?? resolveDisplayTitle(selection);
  }
  const pageUrl = browserMediaActionService.getState().pageUrl;
  const browserTitle = option ? previewBrowserDownloadTitle(selection, option, pageUrl) : null;
  return browserTitle ?? directMediaFileTitle(pageUrl) ?? resolveDisplayTitle(selection);
}

/**
 * Guide screen 33 "Choose": Rename Before Download (#296), Choose Save Location (#155 / #297), Preview Before Download
 * (#381) and Subtitle Download (#370), then this download's own gallery and Wi-Fi choices (H8, #480). The name and
 * the folder are live wherever the native engine takes the download (its handoff applies the draft): browser offers and
 * pasted links alike. Without that engine the rows say how to rename or file it later. Left alone, nothing changes.
 */
export const DownloadOptionsPanel = memo(function DownloadOptionsPanel({
  selection,
  selectedOption,
  onPreview,
  subtitlesOn,
  onSubtitles,
}: {
  selection: AnalyzedMediaSelection;
  selectedOption: DownloadQualityOption | null;
  onPreview: () => void;
  subtitlesOn: boolean;
  onSubtitles: () => void;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [editingName, setEditingName] = useState(false);
  // Download settings → Ask where to save: the folder choice is open from the start.
  const askWhereToSave = useSettingsStore((state) => state.askWhereToSave === true);
  const [choosingFolder, setChoosingFolder] = useState(askWhereToSave);
  const template = useSettingsStore(selectFilenameTemplate);
  const draft = useDownloadOptionsDraft((state) => state.draft);
  const folderIds = useFoldersStore((state) => state.orderedIds);
  const foldersById = useFoldersStore((state) => state.itemsById);
  const identity = selectedOption?.sourceUrl ?? null;
  const browserOffer = browserMediaActionService.isSelectionLocked();
  const live = Boolean(identity) && (browserOffer || getV2Engine() != null);

  // The name the File naming template gives this video, cleaned the same way — from the title the download gets
  // (a video file opened directly is named by its file, as the handoff does).
  const prefill = useMemo(
    () =>
      sanitizeFileName(
        applyFilenameTemplate({
          template,
          title: previewTitle(selection, selectedOption, browserOffer),
          pageUrl: browserOffer ? browserMediaActionService.getState().pageUrl : pastedLinkOffer(selection).pageUrl,
          site: null,
          qualityLabel: selectedOption?.label ?? null,
          now: new Date(),
        }),
      ),
    [selection, selectedOption, template, browserOffer],
  );

  // Another quality picked after setting options: they follow it.
  useEffect(() => {
    if (identity) {
      followSelectedQuality(identity);
    }
  }, [identity]);

  // Only the native engine's handoff applies the options: without it, say what does work instead.
  const notYet = useCallback(() => {
    ToastAndroid.show(t('downloadOptions.pastedLinkHint'), ToastAndroid.LONG);
  }, [t]);

  const current = draft && identity && draft.identity === identity ? draft : null;
  const name = current?.titleEdited ? current.title : prefill;
  const folderId = current?.folderId ?? null;
  const folderLabel = (folderId && foldersById[folderId]?.name) || t('downloadOptions.unfiled');
  // The gallery and Wi-Fi row's own note: the name and the folder show theirs on their rows.
  const changed = current ? (current.saveToGallery ?? 'default') !== 'default' || (current.wifiOnly ?? 'default') !== 'default' : false;

  const onRename = useCallback(() => {
    if (!live) {
      notYet();
      return;
    }
    // One at a time: the second would open below the first, out of sight.
    setChoosingFolder(false);
    setEditingName((open) => !open);
  }, [live, notYet]);

  const onSaveTo = useCallback(() => {
    if (!live) {
      notYet();
      return;
    }
    setEditingName(false);
    setChoosingFolder((open) => !open);
  }, [live, notYet]);

  const onToggle = useCallback(
    (value: boolean) => {
      if (!live) {
        notYet();
        return;
      }
      setExpanded(value);
    },
    [live, notYet],
  );

  const playsAfterDownload = isSmoothToPlayer(selectedOption?.sourceUrl);
  const bindings: GuideBindings<33> = {
    f296: { onPress: onRename, note: name, hint: t('lightVideoSheet.renameHint'), testID: 'quality-download-options-rename' },
    f297: { onPress: onSaveTo, value: folderLabel, hint: t('lightVideoSheet.saveToHint'), testID: 'quality-download-options-folder' },
    f381: {
      onPress: onPreview,
      disabled: !selectedOption?.downloadable || playsAfterDownload,
      note: playsAfterDownload ? t('downloadOptions.previewAfterDownload') : undefined,
      testID: 'quality-download-options-preview',
    },
    f370: { onPress: onSubtitles, value: subtitlesOn ? t('common.on') : t('common.off'), testID: 'quality-chip-subtitles' },
  };

  return (
    <View style={{ gap: 14 }} testID="quality-download-options">
      <GuideGroups
        screen={33}
        bindings={bindings}
        under={{
          hChoose: (
            <>
              {editingName && live && identity ? (
                <DsCard>
                  <View style={{ gap: 6 }}>
                    <DsSearchField
                      icon={null}
                      value={name}
                      onChangeText={(text) => updateDownloadOptionsDraft({ identity, title: text, titleEdited: true })}
                      maxLength={MAX_NAME_LENGTH}
                      placeholder={prefill}
                      accessibilityLabel={t('downloadOptions.name')}
                      testID="quality-download-options-name"
                    />
                    <DsText variant="rowSub">{t('downloadOptions.nameHint')}</DsText>
                  </View>
                </DsCard>
              ) : null}
              {choosingFolder && live && identity ? (
                <DsCard>
                  <View>
                    <DsChipRow scroll={false}>
                      <DsChip
                        label={t('downloadOptions.unfiled')}
                        selected={folderId == null}
                        onPress={() => updateDownloadOptionsDraft({ identity, folderId: null })}
                        testID="quality-download-options-folder-unfiled"
                      />
                      {folderIds.map((id) => {
                        const folder = foldersById[id];
                        return folder ? (
                          <DsChip
                            key={id}
                            label={folder.name}
                            selected={folderId === id}
                            onPress={() => updateDownloadOptionsDraft({ identity, folderId: id })}
                            testID={`quality-download-options-folder-${id}`}
                          />
                        ) : null;
                      })}
                    </DsChipRow>
                  </View>
                </DsCard>
              ) : null}
            </>
          ),
        }}
      />
      <GuideOther
        items={[
          {
            id: 'quality-download-options-toggle',
            label: t('guideNotes.sheetMore'),
            note: changed ? t('downloadOptions.changed') : undefined,
            value: expanded && live,
            onChange: onToggle,
          },
        ]}
      />
      {expanded && live && identity ? (
        <DsCard>
          <View style={{ gap: 12 }}>
            <View style={{ gap: 6 }}>
              <DsText variant="rowSub">{t('downloadOptions.gallery')}</DsText>
              <DsChipRow scroll={false}>
                {GALLERY_CHOICES.map((choice) => (
                  <DsChip
                    key={choice.value}
                    label={t(choice.label)}
                    selected={(current?.saveToGallery ?? 'default') === choice.value}
                    onPress={() => updateDownloadOptionsDraft({ identity, saveToGallery: choice.value })}
                    testID={`quality-download-options-gallery-${choice.value}`}
                  />
                ))}
              </DsChipRow>
            </View>
            <View style={{ gap: 6 }}>
              <DsText variant="rowSub">{t('downloadOptions.wifiOnly')}</DsText>
              <DsChipRow scroll={false}>
                {WIFI_CHOICES.map((choice) => (
                  <DsChip
                    key={choice.value}
                    label={t(choice.label)}
                    selected={(current?.wifiOnly ?? 'default') === choice.value}
                    onPress={() => updateDownloadOptionsDraft({ identity, wifiOnly: choice.value })}
                    testID={`quality-download-options-wifi-${choice.value}`}
                  />
                ))}
              </DsChipRow>
            </View>
          </View>
        </DsCard>
      ) : null}
    </View>
  );
});
