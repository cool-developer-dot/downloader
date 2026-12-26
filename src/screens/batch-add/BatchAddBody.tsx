import { memo, useCallback } from 'react';
import { TextInput, View } from 'react-native';

import { shortLink } from '@/browser/services/plain-file-link';
import { DsButton, DsButtonRow, DsCard, DsCheckTile, DsRow, DsRowGroup, DsSectionLabel, DsText, ds, type DsIconName } from '@/design';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import type { TranslationKey } from '@/localization/types';
import { navigation } from '@/navigation';
import { DOWNLOAD_RULES_ROUTE } from '@/screens/download-rules/route';
import { nativeFontFamilies } from '@/theme/typography';

import type { BatchRow, PlaylistNotice, useBatchAdd } from './useBatchAdd';

const OUTCOME_LABEL: Record<string, TranslationKey> = {
  added: 'linkIntake.outcomeAdded',
  duplicate: 'linkIntake.outcomeDuplicate',
  'needs-review': 'linkIntake.outcomeReview',
  refused: 'linkIntake.outcomeRefused',
};

const ROW_ICON: Record<string, DsIconName> = { added: 'check', duplicate: 'check', 'needs-review': 'globe', refused: 'ban' };

export function batchRowLabel(row: BatchRow, t: (key: TranslationKey) => string): string {
  if (row.status === 'pending') return t('linkIntake.statusWaiting');
  if (row.status === 'running') return t('linkIntake.statusChecking');
  if (row.result?.detail === 'SIZE_RULE') return t('bulkAdd.skippedBySize');
  if (row.result?.detail === 'NOT_FOUND') return t('bulkAdd.notFound');
  if (row.result?.detail === 'TRANSIENT_FAILURE') return t('bulkAdd.noAnswer');
  if (row.result?.detail === 'FILE_SAVED') return t('bulkAdd.fileSaved');
  if (row.result?.detail === 'PROGRAM_FILE') return t('bulkAdd.programFile');
  if (row.result?.detail === 'PROTECTED_FILE') return t('bulkAdd.protectedFile');
  return row.result ? t(OUTCOME_LABEL[row.result.outcome] ?? 'linkIntake.outcomeReview') : '';
}

export function playlistNoticeText(notice: PlaylistNotice, t: (key: TranslationKey, values?: Record<string, number>) => string): string | null {
  if (!notice) return null;
  if (notice.kind === 'loaded') return t('bulkAdd.playlistLoaded', { count: notice.count });
  if (notice.kind === 'stream') return t('bulkAdd.playlistStream');
  if (notice.kind === 'none') return t('bulkAdd.playlistNone');
  return t('bulkAdd.playlistFailed');
}

/** The result line: the outcome, plus how many mirrors (#347) were saved with it. */
function batchRowSubtitle(row: BatchRow, t: (key: TranslationKey, values?: Record<string, number>) => string): string {
  const label = batchRowLabel(row, t);
  return row.mirrors.length > 0 ? `${label} · ${t('downloadSources.batchMirrorsAdded', { count: row.mirrors.length })}` : label;
}

export type BatchAddBodyProps = {
  batch: ReturnType<typeof useBatchAdd>;
  testID?: string;
};

/**
 * Batch Add (#292) as design-kit blocks: the links field (numbered patterns #485 and `link | mirror` lines #347),
 * Check and add (or Stop), Open playlist (#368) and Download rules (#505), the choice of which links to add (#369),
 * and the result rows (tapping one that needs review opens it in the browser). Import Links from File (#293) is on the Add screen and lands here.
 */
export const BatchAddBody = memo(function BatchAddBody({ batch, testID = 'batch-add' }: BatchAddBodyProps) {
  const theme = useTheme();
  const { t, rtl } = useTranslation();
  const hasReview = batch.rows.some((row) => row.result?.outcome === 'needs-review');
  const notice = playlistNoticeText(batch.playlistNotice, t);
  const showChoice = !batch.running && batch.rows.length === 0 && batch.candidates.length > 1;
  const openRules = useCallback(() => navigation.push(DOWNLOAD_RULES_ROUTE), []);

  return (
    <>
      <DsText variant="body">{t('linkIntake.batchHint')}</DsText>
      <DsText variant="rowSub" testID={`${testID}-mirrors-hint`}>
        {t('downloadSources.batchMirrorsHint')}
      </DsText>
      <DsText variant="rowSub">{t('bulkAdd.patternHint')}</DsText>
      <DsCard>
        <TextInput
          value={batch.text}
          onChangeText={batch.setText}
          multiline
          numberOfLines={6}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!batch.running}
          placeholder={t('linkIntake.batchField')}
          placeholderTextColor={theme.colors.textSecondary}
          selectionColor={theme.colors.primary}
          accessibilityLabel={t('linkIntake.batchField')}
          testID={`${testID}-text`}
          style={{
            minHeight: 120,
            padding: 0,
            textAlignVertical: 'top',
            fontFamily: nativeFontFamilies.body,
            fontSize: ds.text.rowTitle,
            color: theme.colors.textPrimary,
            textAlign: rtl.textAlign,
            writingDirection: rtl.writingDirection,
          }}
        />
        <DsText variant="rowSub" style={{ marginTop: 8 }}>
          {t('linkIntake.batchCount', { count: batch.links.length })}
        </DsText>
      </DsCard>
      {batch.truncated ? (
        <DsText variant="body" color="primary" testID={`${testID}-truncated`}>
          {t('bulkAdd.truncated', { count: batch.candidates.length + batch.ruleSkipped.length })}
        </DsText>
      ) : null}
      {batch.ruleSkipped.length > 0 ? (
        <DsText variant="rowSub" testID={`${testID}-rule-skips`}>
          {t('bulkAdd.rulesActive', { count: batch.ruleSkipped.length })}
        </DsText>
      ) : null}
      <DsRowGroup>
        {batch.playlistLinks.length > 0 ? (
          <DsRow
            icon="list"
            title={batch.playlistBusy ? t('bulkAdd.playlistLoading') : t('bulkAdd.openPlaylist')}
            onPress={() => void batch.loadPlaylists()}
            disabled={batch.running || batch.playlistBusy}
            testID={`${testID}-open-playlist`}
          />
        ) : null}
        <DsRow icon="sliders-horizontal" title={t('bulkAdd.rules')} onPress={openRules} disabled={batch.running} testID={`${testID}-rules`} />
      </DsRowGroup>
      {notice ? (
        <DsText
          variant="rowSub"
          color={batch.playlistNotice?.kind === 'failed' ? 'primary' : undefined}
          accessibilityLiveRegion="polite"
          testID={`${testID}-playlist-notice`}>
          {notice}
        </DsText>
      ) : null}
      {batch.running ? (
        <DsButton label={t('linkIntake.stop')} variant="secondary" fullWidth onPress={batch.stop} testID={`${testID}-stop`} />
      ) : (
        <DsButton
          label={t(batch.rows.length > 0 && batch.remaining > 0 ? 'bulkAdd.tryRest' : 'linkIntake.start')}
          icon="download"
          fullWidth
          onPress={() => void batch.start()}
          disabled={batch.remaining === 0}
          testID={`${testID}-start`}
        />
      )}
      {showChoice ? (
        <View style={{ gap: ds.space.stack }} testID={`${testID}-choice`}>
          <DsSectionLabel>{t('bulkAdd.choose')}</DsSectionLabel>
          <DsText variant="rowSub">{t('bulkAdd.chosenCount', { selected: batch.links.length, total: batch.candidates.length })}</DsText>
          <DsButtonRow>
            <DsButton label={t('bulkAdd.selectAll')} variant="secondary" flex onPress={batch.selectAll} testID={`${testID}-select-all`} />
            <DsButton label={t('bulkAdd.selectNone')} variant="secondary" flex onPress={batch.selectNone} testID={`${testID}-select-none`} />
          </DsButtonRow>
          <DsRowGroup>
            {batch.candidates.map((url) => {
              const checked = !batch.unselected.has(url);
              return (
                <DsRow
                  key={url}
                  leading={<DsCheckTile checked={checked} />}
                  title={batch.titles[url] ?? url}
                  subtitle={batch.titles[url] ? url : undefined}
                  trailing="none"
                  onPress={() => batch.toggle(url)}
                  accessibilityLabel={batch.titles[url] ?? url}
                  accessibilityHint={checked ? t('lightPlaylist.unselectHint') : t('lightPlaylist.selectHint')}
                  testID={`${testID}-choice-${url}`}
                />
              );
            })}
          </DsRowGroup>
        </View>
      ) : null}
      {batch.rows.length > 0 ? (
        <View style={{ gap: ds.space.stack }}>
          <DsSectionLabel>{t('linkIntake.results')}</DsSectionLabel>
          {hasReview ? <DsText variant="rowSub">{t('linkIntake.needsReviewHint')}</DsText> : null}
          <DsRowGroup>
            {batch.rows.map((row) => (
              <DsRow
                key={row.url}
                icon={ROW_ICON[row.result?.outcome ?? ''] ?? 'link'}
                title={row.result?.title || batch.titles[row.url] || shortLink(row.url)}
                subtitle={batchRowSubtitle(row, t)}
                maxLines={2}
                trailing={row.result?.outcome === 'needs-review' ? undefined : 'none'}
                onPress={row.result?.outcome === 'needs-review' ? () => batch.openInBrowser(row.url) : undefined}
                accessibilityLabel={`${row.url}. ${batchRowLabel(row, t)}`}
                testID={`${testID}-row-${row.url}`}
              />
            ))}
          </DsRowGroup>
        </View>
      ) : null}

    </>
  );
});
