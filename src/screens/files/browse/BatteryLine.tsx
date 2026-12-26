import { memo, useState } from 'react';
import { View } from 'react-native';
import WebView from 'react-native-webview';

import { DsRow, DsRowGroup } from '@/design';
import { useTranslation } from '@/localization';

const PAGE = `<script>
const say = (body) => window.ReactNativeWebView.postMessage(JSON.stringify(body));
if (!navigator.getBattery) say({});
else navigator.getBattery().then((battery) => {
  const tell = () => say({ level: Math.round(battery.level * 100), charging: battery.charging });
  battery.onlevelchange = battery.onchargingchange = tell;
  tell();
}, () => say({}));
</script>`;

/** #926 Battery info: the charge, from the phone's own web engine (no permission, nothing leaves the phone). */
export const BatteryLine = memo(function BatteryLine() {
  const { t } = useTranslation();
  const [battery, setBattery] = useState<{ level?: number; charging?: boolean } | null>(null);
  const value = battery?.level == null ? undefined : `${battery.level}%`;
  return (
    <>
      <DsRowGroup>
        <DsRow
          icon="battery-medium"
          title={t('filesGuide.battery')}
          subtitle={battery == null ? t('common.loading') : value == null ? t('filesGuide.batteryUnknown') : battery.charging ? t('filesGuide.batteryCharging') : t('filesGuide.batteryNotCharging')}
          value={value}
          testID="files-battery"
        />
      </DsRowGroup>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}>
        <WebView source={{ html: PAGE, baseUrl: 'https://battery.vidorax.invalid/' }} originWhitelist={['*']} onMessage={(event) => setBattery(JSON.parse(event.nativeEvent.data))} />
      </View>
    </>
  );
});
