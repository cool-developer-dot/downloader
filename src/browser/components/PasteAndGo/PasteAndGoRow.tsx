import { memo, useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { hasCopiedText, pasteAndGo } from '@/browser/services/paste-and-go.service';
import { DsRow, DsRowGroup } from '@/design';
import { useTranslation } from '@/localization';

/** #35 "Paste & Go" as the first row under an empty address field, only while something is copied. */
export const PasteAndGoRow = memo(function PasteAndGoRow({
  visible,
  onOpened,
  marginTop = 0,
  testID = 'browser-paste-and-go',
}: {
  visible: boolean;
  /** A page is on its way: close the field. */
  onOpened: () => void;
  marginTop?: number;
  testID?: string;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!visible) return undefined;
    let cancelled = false;
    void hasCopiedText().then((has) => {
      if (!cancelled) setCopied(has);
    });
    return () => {
      cancelled = true;
    };
  }, [visible]);

  const onPress = useCallback(() => {
    void pasteAndGo().then((opened) => {
      if (opened) onOpened();
    });
  }, [onOpened]);

  if (!visible || !copied) return null;
  return (
    <View style={{ marginTop }}>
      <DsRowGroup testID={`${testID}-group`}>
        <DsRow
          icon="clipboard"
          title={t('lightHome.pasteAndGo')}
          subtitle={t('browserAddress.pasteAndGoHint')}
          onPress={onPress}
          testID={testID}
        />
      </DsRowGroup>
    </View>
  );
});
