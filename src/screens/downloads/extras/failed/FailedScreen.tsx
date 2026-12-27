import { memo, useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';

import { DsButton, DsCard, DsProgressBar, DsRow, DsRowGroup, DsText } from '@/design';
import { failureText } from '@/downloads/failure-text';
import { canOfferRepair, fileIntegrity, repairMessageKey } from '@/downloads/v2/file-integrity';
import { AUTOMATIC_RETRY_LIMIT, RETRY_LIMIT_CHOICES, TIMEOUT_CHOICES, type RetryLimitChoice } from '@/downloads/v2/network-options';
import { useNetworkOptionsStore } from '@/downloads/v2/network-options-store';
import { v2FailureMessage } from '@/downloads/v2/projection';
import { GuideScreen, useGuideInfo, useGuideSwitches, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { downloadDetailsPath, navigation } from '@/navigation';
import { ChoiceSheet } from '@/screens/settings/browser-settings/ChoiceSheet';
import { updateAutoResumePreference } from '@/services/auth/settings.service';
import { useDownloadsStore } from '@/store/downloads';
import { selectAutoResume, useSettingsStore } from '@/store/settings';

import { fraction } from '../shared/format';
import { toast } from '../shared/toast';
import { useNotYet } from '../shared/use-not-yet';

import { failedSignature, retryLimitNumber, splitSignature } from './failed-model';

/** One of the other failed downloads, below the newest one's card: title and reason; tap opens its details. */
const FailedRow = memo(function FailedRow({ id }: { id: string }) {
  const { t } = useTranslation();
  const item = useDownloadsStore((s) => s.itemsById[id] ?? null);
  if (!item) {
    return null;
  }
  return (
    <DsRow
      icon="alert-triangle"
      title={item.fileName?.trim() || item.title?.trim() || t('player.untitled')}
      subtitle={failureText(item) ?? v2FailureMessage(null)}
      onPress={() => navigation.push(downloadDetailsPath(id))}
      testID={`failed-row-${id}`}
    />
  );
});

/**
 * Guide screen 46 "Failed · Retry": the newest failed download with Retry, the retry rules (limit #332, server limits
 * #345, timeout #349, auto-resume) and Repair partial file (H20 #412) for it; then the other failed downloads.
 */
export const FailedScreen = memo(function FailedScreen() {
  const { t, rtl } = useTranslation();
  const notYet = useNotYet();
  const signature = useDownloadsStore(failedSignature);
  const ids = useMemo(() => splitSignature(signature), [signature]);
  const latestId = ids[0] ?? null;
  const latest = useDownloadsStore((s) => (latestId ? (s.itemsById[latestId] ?? null) : null));
  const retryLimit = useNetworkOptionsStore((s) => s.retryLimit) ?? 'automatic';
  const autoResume = useSettingsStore(selectAutoResume);
  const [limitOpen, setLimitOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [repairing, setRepairing] = useState(false);

  const retry = useCallback(async () => {
    if (!latestId) {
      return;
    }
    setRetrying(true);
    try {
      await useDownloadsStore.getState().retry(latestId);
    } finally {
      setRetrying(false);
    }
  }, [latestId]);

  const repair = useCallback(async () => {
    const port = fileIntegrity();
    if (!latestId || !port?.repairDownload || !port.getRepairInfo) {
      notYet();
      return;
    }
    let info = null;
    try {
      info = port.getRepairInfo(latestId) ?? null;
    } catch {
      info = null;
    }
    if (!canOfferRepair('FAILED', info)) {
      toast(t('fileIntegrity.repairNothing'));
      return;
    }
    setRepairing(true);
    let message: string;
    try {
      message = t(repairMessageKey(await port.repairDownload(latestId)));
    } catch {
      message = t('fileIntegrity.repairFailed');
    }
    setRepairing(false);
    toast(message);
  }, [latestId, notYet, t]);

  const limitOptions = useMemo(
    () =>
      RETRY_LIMIT_CHOICES.map((value) => ({
        value,
        label: value === 'automatic' ? t('networkOptions.retryLimitAutomatic', { count: String(AUTOMATIC_RETRY_LIMIT) }) : value,
      })),
    [t],
  );

  const chooseLimit = useCallback((value: RetryLimitChoice) => {
    useNetworkOptionsStore.getState().setRetryLimit(value);
  }, []);

  const setAutoResume = useCallback((value: boolean) => {
    void updateAutoResumePreference(value);
  }, []);

  const limit = retryLimitNumber(retryLimit);
  const others = ids.slice(1);

  const timeout = useNetworkOptionsStore((s) => s.timeout);
  const [timeoutOpen, setTimeoutOpen] = useState(false);
  const timeoutLabel = useCallback(
    (value: string) => (value === 'automatic' ? t('networkOptions.automatic') : t('networkOptions.seconds', { seconds: value })),
    [t],
  );
  const timeoutOptions = useMemo(() => TIMEOUT_CHOICES.map((value) => ({ value, label: timeoutLabel(value) })), [timeoutLabel]);
  const { info, sheet: infoSheet } = useGuideInfo();
  const switches = useGuideSwitches({
    xAutoResume: { value: autoResume, onChange: setAutoResume, text: t('settings.autoResumeHint') },
  });
  const bindings: GuideBindings<46> = {
    f332: { onPress: () => setLimitOpen(true), note: t('guideNotes.retryLimitNow', { count: limit }), testID: 'failed-retry-limit' },
    f345: { onPress: info('f345', 'lightFailed.serverLimitAlwaysOn'), value: t('common.on'), testID: 'failed-server-limit' },
    f349: { onPress: () => setTimeoutOpen(true), value: timeoutLabel(timeout), testID: 'failed-timeout' },
    xAutoResume: { ...switches.row('xAutoResume'), testID: 'failed-auto-resume' },
    f412: { onPress: () => void repair(), disabled: repairing || !latestId, testID: 'failed-repair-row' },
  };

  return (
    <GuideScreen
      screen={46}
      bindings={bindings}
      subtitle={ids.length === 1 ? t('lightFailed.errorsOne') : t('lightFailed.errorsOther', { count: ids.length })}
      testID="failed-screen"
      before={
  latest && latestId ? (
          <>
            <DsCard testID="failed-latest">
              <DsText variant="cardTitle" numberOfLines={1}>
                {latest.fileName?.trim() || latest.title?.trim() || t('player.untitled')}
              </DsText>
              <DsText variant="body" color="primary" numberOfLines={2} style={{ marginTop: 4 }} testID="failed-latest-reason">
                {failureText(latest) ?? v2FailureMessage(null)}
              </DsText>
              <DsProgressBar progress={fraction(latest.progress)} accessibilityLabel={t('lightFailed.progressA11y')} style={{ marginTop: 12 }} />
              <View style={{ flexDirection: rtl.rowDirection, justifyContent: 'space-between', marginTop: 8 }}>
                <DsText variant="rowValue">{`${Math.round(fraction(latest.progress) * 100)}%`}</DsText>
                <DsText variant="rowValue">{t('lightFailed.retryOf', { attempts: latest.retryCount ?? 0, limit })}</DsText>
              </View>
            </DsCard>
            <DsButton label={t('lightFailed.retry')} fullWidth onPress={() => void retry()} loading={retrying} testID="failed-retry" />
          </>
        ) : (
          <DsCard testID="failed-empty">
            <DsText variant="body">{t('lightFailed.noFailed')}</DsText>
          </DsCard>
        )
      }>
      {others.length > 0 ? (
        <DsRowGroup testID="failed-others">
          {others.map((id) => (
            <FailedRow key={id} id={id} />
          ))}
        </DsRowGroup>
      ) : null}

      <ChoiceSheet
        visible={limitOpen}
        title={t('networkOptions.retryLimit')}
        options={limitOptions}
        value={retryLimit}
        onSelect={chooseLimit}
        onClose={() => setLimitOpen(false)}
        testID="failed-retry-limit-sheet"
      />
      <ChoiceSheet
        visible={timeoutOpen}
        title={t('guide.f349')}
        options={timeoutOptions}
        value={timeout}
        onSelect={(value) => useNetworkOptionsStore.getState().setTimeoutChoice(value)}
        onClose={() => setTimeoutOpen(false)}
        testID="failed-timeout-sheet"
      />
      {switches.sheet}
      {infoSheet}
    </GuideScreen>
  );
});
