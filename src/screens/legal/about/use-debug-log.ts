import { useCallback, useState } from 'react';
import { Share } from 'react-native';

import { notify } from '@/browser/settings-screens/not-available';
import { debugLog, debugLogToText, type DebugLogEntry } from '@/diagnostics/debug-log';
import { useTranslation } from '@/localization';
import { withExpectedSystemScreen } from '@/security/app-lock/expected-system-screen';
import { selectDebugLogs, useSettingsStore } from '@/store/settings';

/** #518 Debug logs: off by default, kept on the phone, shown and shared only when the user asks. */
export function useDebugLog() {
  const { t } = useTranslation();
  const enabled = useSettingsStore(selectDebugLogs);
  const [entries, setEntries] = useState<readonly DebugLogEntry[] | null>(null);
  const setEnabled = useCallback((next: boolean) => {
    useSettingsStore.getState().updateSetting('debugLogs', next);
    setEntries(null);
  }, []);
  const show = useCallback(() => setEntries([...debugLog.entries()]), []);
  const share = useCallback(() => {
    const message = debugLogToText(debugLog.entries(), t('downloadHistory.debugLogTitle'));
    void withExpectedSystemScreen(() => Share.share({ message })).catch(() => notify(t('downloadHistory.exportFailed')));
  }, [t]);
  const clear = useCallback(() => {
    debugLog.clear();
    setEntries([]);
  }, []);
  return { enabled, entries, setEnabled, show, share, clear };
}
