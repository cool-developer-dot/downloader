import { memo, useEffect, useState } from 'react';
import { View } from 'react-native';

import { Icon } from '@/components/base/Icon';
import { Pressable } from '@/components/base/Pressable';
import { Text } from '@/components/base/Text';
import { Switch } from '@/components/inputs/Switch';
import { clampAlertHours } from '@/browser/page-alerts/page-alerts-core';
import { listWatchedPages, syncPageAlertTask, unwatchPage, usePageAlertsVersion } from '@/browser/page-alerts/page-alerts.service';
import { DsChip, DsChipRow } from '@/design';
import { useTranslation } from '@/localization';
import type { PageWatch } from '@/storage/repositories/annotate.repository';
import { useSettingsStore } from '@/store/settings';
import { formatDayTime } from '@/utils/relative-date';

const HOURS = [1, 3, 6, 12, 24] as const;

/** #289 Page alerts, in the Utilities screen's sheet: the watched pages, how often they are checked, Wi-Fi only. */
export const PageAlertsSettings = memo(function PageAlertsSettings() {
  const { t, rtl } = useTranslation();
  const update = useSettingsStore((s) => s.updateSetting);
  const hours = useSettingsStore((s) => clampAlertHours(s.pageAlertHours));
  const wifiOnly = useSettingsStore((s) => s.pageAlertWifiOnly !== false);
  const changes = usePageAlertsVersion();
  const [watches, setWatches] = useState<PageWatch[]>([]);

  useEffect(() => {
    let cancelled = false;
    void listWatchedPages().then((list) => {
      if (!cancelled) setWatches(list);
    });
    return () => {
      cancelled = true;
    };
  }, [changes]);

  return (
    <View style={{ gap: 20 }}>
      <View style={{ gap: 4 }}>
        <Text variant="label" accessibilityRole="header" style={{ textAlign: rtl.textAlign }}>
          {t('browserAnnotate.alertsList')}
        </Text>
        {watches.length === 0 ? (
          <Text variant="caption" color="textSecondary" style={{ textAlign: rtl.textAlign }}>
            {t('browserAnnotate.alertsNone')}
          </Text>
        ) : (
          watches.map((w) => (
            <View key={w.id} style={{ flexDirection: rtl.rowDirection, alignItems: 'center', minHeight: 48, gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text variant="body" numberOfLines={1} style={{ textAlign: rtl.textAlign }}>
                  {w.title || w.url}
                </Text>
                <Text variant="caption" color={w.status === 'ok' ? 'textSecondary' : 'warning'} numberOfLines={1} style={{ textAlign: rtl.textAlign }}>
                  {w.status === 'cannotWatch'
                    ? t('browserAnnotate.alertsStatusCannot')
                    : w.status === 'failed'
                      ? t('browserAnnotate.alertsStatusFailed')
                      : w.lastChangedAt
                        ? t('browserAnnotate.alertsChanged', { when: formatDayTime(w.lastChangedAt) ?? '' })
                        : w.url}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('browserAnnotate.alertsRemoveA11y', { title: w.title || w.url })}
                onPress={() => void unwatchPage(w.id)}
                style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="delete-outline" size={20} color="error" />
              </Pressable>
            </View>
          ))
        )}
      </View>
      <View style={{ gap: 8 }}>
        <Text variant="label" style={{ textAlign: rtl.textAlign }}>
          {t('browserAnnotate.alertsEvery')}
        </Text>
        <DsChipRow>
          {HOURS.map((h) => (
            <DsChip
              key={h}
              label={t('browserAnnotate.alertsHours', { hours: h })}
              selected={hours === h}
              onPress={() => {
                update('pageAlertHours', h);
                void syncPageAlertTask();
              }}
            />
          ))}
        </DsChipRow>
      </View>
      <View style={{ flexDirection: rtl.rowDirection, alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text variant="body" style={{ textAlign: rtl.textAlign }}>
            {t('browserAnnotate.alertsWifi')}
          </Text>
          <Text variant="caption" color="textSecondary" style={{ textAlign: rtl.textAlign }}>
            {t('browserAnnotate.alertsWifiHint')}
          </Text>
        </View>
        <Switch value={wifiOnly} onValueChange={(v) => update('pageAlertWifiOnly', v)} accessibilityLabel={t('browserAnnotate.alertsWifi')} />
      </View>
      <Text variant="caption" color="textSecondary" style={{ textAlign: rtl.textAlign }}>
        {t('browserAnnotate.alertsNote')}
      </Text>
    </View>
  );
});
