import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { TextInput, View } from 'react-native';

import { DsButton, DsButtonRow, DsCard, DsCheckTile, DsRow, DsRowGroup, DsText, ds } from '@/design';
import { estimateLinkSizes, type LinkSizeEstimate } from '@/downloads/bulk/link-sizes';
import { COOLDOWN_SECONDS_CHOICES, normalizeCooldownSeconds } from '@/downloads/v2/settings';
import { GuideScreen, type GuideBindings } from '@/guide';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import { parseUrl } from '@/media-detection/utils/parsed-url';
import { batchRowLabel, playlistNoticeText, useBatchAdd, type BatchRow } from '@/screens/batch-add';
import { ChoiceSheet, type ChoiceOption } from '@/screens/settings/browser-settings/ChoiceSheet';
import { LightSheet } from '@/screens/settings/download-settings/light/LightSheet';
import { useSettingsStore } from '@/store/settings';
import { nativeFontFamilies } from '@/theme/typography';

import { formatDownloadFileSize } from '../utils/download-format';

const SHOWN_AT_FIRST = 6;

function hostOf(url: string): string {
  try {
    return parseUrl(url).hostname.replace(/^www\./, '') || url;
  } catch {
    return url;
  }
}

type Sheet = 'playlist' | 'select' | 'cooldown' | null;

/**
 * Guide screen 40 "Playlist download": a playlist or a list of links (#368), which of its videos to take (#369), how
 * much data they need (#488) and the pause between files (#506). They are added one by one through Batch Add (#292).
 */
export const PlaylistScreen = memo(function PlaylistScreen() {
  const { t, rtl } = useTranslation();
  const theme = useTheme();
  const batch = useBatchAdd('playlist');
  const cooldown = normalizeCooldownSeconds(useSettingsStore((state) => state.cooldownSeconds));
  const [sheet, setSheet] = useState<Sheet>(null);
  const [showAll, setShowAll] = useState(false);
  const [estimate, setEstimate] = useState<{ key: string; result: LinkSizeEstimate | null } | null>(null);
  const [estimating, setEstimating] = useState<AbortController | null>(null);
  const close = useCallback(() => setSheet(null), []);

  const { candidates, links, rows } = batch;
  const linksKey = links.join('\n');
  const known = estimate?.key === linksKey ? estimate.result : null;
  const rowsByUrl = useMemo(() => new Map(rows.map((row) => [row.url, row])), [rows]);

  useEffect(() => () => estimating?.abort(), [estimating]);

  const runEstimate = useCallback(async () => {
    const controller = new AbortController();
    setEstimating(controller);
    const result = await estimateLinkSizes(links, controller.signal);
    if (controller.signal.aborted) return;
    setEstimate({ key: linksKey, result });
    setEstimating(null);
  }, [links, linksKey]);

  const cooldownText = useCallback(
    (seconds: number) => (seconds === 0 ? t('downloadTuning.cooldownOff') : t('downloadTuning.cooldownValue', { count: seconds })),
    [t],
  );
  const cooldownOptions = useMemo<ChoiceOption<string>[]>(
    () => COOLDOWN_SECONDS_CHOICES.map((seconds) => ({ value: String(seconds), label: cooldownText(seconds) })),
    [cooldownText],
  );

  const estimateValue = estimating
    ? t('guideNotes.estimating')
    : known
      ? known.known > 0
        ? t('lightAddDownload.estimateValue', { size: formatDownloadFileSize(String(known.bytes)) ?? '—' })
        : t('guideNotes.sizesUnknown')
      : undefined;
  const notice = playlistNoticeText(batch.playlistNotice, t);

  const bindings: GuideBindings<40> = {
    f368: {
      onPress: () => setSheet('playlist'),
      value: candidates.length > 0 ? t('lightPlaylist.videos', { count: candidates.length }) : undefined,
      disabled: batch.running,
      testID: 'playlist-links',
    },
    f369: {
      onPress: () => setSheet('select'),
      value: candidates.length > 0 ? t('bulkAdd.chosenCount', { selected: links.length, total: candidates.length }) : undefined,
      disabled: batch.running || candidates.length === 0,
      testID: 'playlist-select',
    },
    f488: {
      onPress: () => void runEstimate(),
      value: estimateValue,
      note: known && known.known > 0 && known.known < known.asked ? t('guideNotes.estimateOf', { known: known.known, count: known.asked }) : undefined,
      disabled: links.length === 0 || estimating != null,
      testID: 'playlist-estimate',
    },
    f506: { onPress: () => setSheet('cooldown'), value: cooldownText(cooldown), testID: 'playlist-cooldown' },
  };

  const subtitleOf = (url: string, row: BatchRow | undefined): string => (row ? batchRowLabel(row, t) : hostOf(url));
  const titleOf = (url: string): string => rowsByUrl.get(url)?.result?.title || batch.titles[url] || hostOf(url);
  const shown = showAll ? links : links.slice(0, SHOWN_AT_FIRST);

  return (
    <GuideScreen
      screen={40}
      bindings={bindings}
      testID="playlist-screen"
      footer={
        batch.running ? (
          <DsButton label={t('linkIntake.stop')} variant="secondary" fullWidth onPress={batch.stop} testID="playlist-stop" />
        ) : (
          <DsButton
            label={t('lightPlaylist.download', { count: links.length })}
            fullWidth
            onPress={() => void batch.start()}
            disabled={links.length === 0}
            accessibilityHint={t('lightPlaylist.downloadHint')}
            testID="playlist-download"
          />
        )
      }
      before={
        links.length > 0 ? (
          <View style={{ gap: ds.space.chip }}>
            <DsRowGroup testID="playlist-items">
              {shown.map((url) => {
                const row = rowsByUrl.get(url);
                return (
                  <DsRow
                    key={url}
                    icon={row?.result?.outcome === 'added' ? 'check' : row?.result?.outcome === 'refused' ? 'ban' : 'film'}
                    title={titleOf(url)}
                    subtitle={subtitleOf(url, row)}
                    trailing="none"
                    testID={`playlist-item-${url}`}
                  />
                );
              })}
            </DsRowGroup>
            {links.length > shown.length ? (
              <DsButton label={t('guideUi.showAll', { count: links.length })} variant="secondary" fullWidth onPress={() => setShowAll(true)} testID="playlist-show-all" />
            ) : null}
            <DsText variant="rowSub">{t('lightPlaylist.qualityBestHint')}</DsText>
          </View>
        ) : (
          <DsText variant="body">{t('guideNotes.playlistEmpty')}</DsText>
        )
      }>
      <LightSheet visible={sheet === 'playlist'} title={t('guide.f368')} subtitle={t('guideNotes.playlistHint')} onClose={close} testID="playlist-links-sheet">
        <DsCard>
          <TextInput
            value={batch.text}
            onChangeText={batch.setText}
            multiline
            numberOfLines={5}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={t('linkIntake.batchField')}
            placeholderTextColor={theme.colors.textSecondary}
            selectionColor={theme.colors.primary}
            accessibilityLabel={t('linkIntake.batchField')}
            testID="playlist-text"
            style={{
              minHeight: 110,
              padding: 0,
              textAlignVertical: 'top',
              fontFamily: nativeFontFamilies.body,
              fontSize: ds.text.rowTitle,
              color: theme.colors.textPrimary,
              textAlign: rtl.textAlign,
              writingDirection: rtl.writingDirection,
            }}
          />
        </DsCard>
        <DsText variant="rowSub">{t('linkIntake.batchCount', { count: links.length })}</DsText>
        {notice ? (
          <DsText variant="rowSub" color={batch.playlistNotice?.kind === 'failed' ? 'primary' : undefined} accessibilityLiveRegion="polite" testID="playlist-notice">
            {notice}
          </DsText>
        ) : null}
        {batch.playlistLinks.length > 0 ? (
          <DsButton
            label={t('bulkAdd.openPlaylist')}
            icon="list"
            fullWidth
            onPress={() => void batch.loadPlaylists()}
            loading={batch.playlistBusy}
            testID="playlist-open"
          />
        ) : (
          <DsButton label={t('common.done')} fullWidth onPress={close} testID="playlist-links-done" />
        )}
      </LightSheet>
      <LightSheet
        visible={sheet === 'select'}
        title={t('guide.f369')}
        subtitle={t('bulkAdd.chosenCount', { selected: links.length, total: candidates.length })}
        onClose={close}
        testID="playlist-select-sheet">
        <DsButtonRow>
          <DsButton label={t('bulkAdd.selectAll')} variant="secondary" flex onPress={batch.selectAll} testID="playlist-select-all" />
          <DsButton label={t('bulkAdd.selectNone')} variant="secondary" flex onPress={batch.selectNone} testID="playlist-select-none" />
        </DsButtonRow>
        <DsRowGroup>
          {candidates.map((url) => {
            const checked = !batch.unselected.has(url);
            return (
              <DsRow
                key={url}
                leading={<DsCheckTile checked={checked} />}
                title={titleOf(url)}
                subtitle={hostOf(url)}
                trailing="none"
                onPress={() => batch.toggle(url)}
                accessibilityHint={checked ? t('lightPlaylist.unselectHint') : t('lightPlaylist.selectHint')}
                testID={`playlist-choice-${url}`}
              />
            );
          })}
        </DsRowGroup>
      </LightSheet>
      <ChoiceSheet<string>
        visible={sheet === 'cooldown'}
        title={t('guide.f506')}
        options={cooldownOptions}
        value={String(cooldown)}
        onSelect={(value) => useSettingsStore.getState().updateSetting('cooldownSeconds', normalizeCooldownSeconds(value))}
        onClose={close}
        testID="playlist-cooldown-choice"
      />
    </GuideScreen>
  );
});
