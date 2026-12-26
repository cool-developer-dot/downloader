import { memo } from 'react';
import { View } from 'react-native';

import { DsRow, DsRowGroup } from '@/design';
import { setFilesExtras, useFilesExtra } from '@/files/ui/files-extras';
import { setFilesViewSettings, useFilesViewSettings } from '@/files/ui/files-view-settings';
import { GuideGroups, useGuideInfo, useGuideSwitches, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';

/**
 * Guide screen 29 "Vault", under the vault's own files: what protects them, and the rules for the other files. File
 * encryption has no off switch, so its rows say On and tell how it works.
 */
export const VaultGuide = memo(function VaultGuide() {
  const { t } = useTranslation();
  const { info, sheet } = useGuideInfo();
  const hideHistory = useFilesExtra('hideHistory');
  const readOnly = useFilesExtra('readOnly');
  const askSensitive = useFilesExtra('askSensitive');
  const { showHidden } = useFilesViewSettings();
  const switches = useGuideSwitches({
    f915: { value: askSensitive, onChange: (next) => setFilesExtras({ askSensitive: next }), text: t('filesGuide.askSensitiveText') },
  });
  const bindings: GuideBindings<29> = {
    f909: { onPress: info('f909', 'fileManager.fileEncryptionHint'), value: t('fileManager.alwaysOnValue'), note: t('filesGuide.encryptFilesNote') },
    f463: { onPress: info('f463', 'filesGuide.encryptDownloadsText'), value: t('fileManager.alwaysOnValue'), note: t('downloads.title') },
    f460: { value: hideHistory, onChange: (next) => setFilesExtras({ hideHistory: next, ...(next ? { recentFolders: [], searches: [] } : {}) }), note: t('filesGuide.hideHistoryNote') },
    f911: { value: !showHidden, onChange: (next) => setFilesViewSettings({ showHidden: !next }), note: t('filesGuide.hideFileNote') },
    f915: switches.row('f915'),
    f983: { value: readOnly, onChange: (next) => setFilesExtras({ readOnly: next }), note: t('filesGuide.readOnlyNote') },
  };
  return (
    <View style={{ gap: 18, marginTop: 18 }}>
      <GuideGroups screen={29} bindings={bindings} />
      <DsRowGroup>
        <DsRow icon="alert-triangle" title={t('fileManager.malwareWarning')} subtitle={t('fileManager.malwareWarningHint')} value={t('fileManager.alwaysOnValue')} testID="private-protection-malwareWarning" />
      </DsRowGroup>
      {switches.sheet}
      {sheet}
    </View>
  );
});
