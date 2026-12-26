import { memo } from 'react';

import { acceptClipboardBanner, useClipboardBannerStore } from '@/browser/services/clipboard-link-monitor';
import { DsRowGroup } from '@/design';
import { GuideRow } from '@/guide';
import { useTranslation } from '@/localization';

/** #291 on the start page: while the Clipboard Monitor holds a copied link, a card that opens it as the banner's Open does. */
export const DetectedLinkLine = memo(function DetectedLinkLine({ testID = 'browser-home-clipboard' }: { testID?: string }) {
  const { t } = useTranslation();
  const detected = useClipboardBannerStore((state) => state.url != null);
  if (!detected) return null;
  return (
    <GuideRow
      label={t('lightHome.clipboardDetected')}
      control="row"
      binding={{ onPress: () => void acceptClipboardBanner(), note: t('lightHome.clipboardDetectedPrompt'), hint: t('lightHome.clipboardDetectedA11y') }}
      testID={testID}
    />
  );
});
