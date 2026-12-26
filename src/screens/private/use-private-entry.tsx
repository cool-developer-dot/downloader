import { useCallback, useState, type ReactNode } from 'react';

import { ConfirmModal } from '@/components/modals/ConfirmModal';
import { useTranslation } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { privateEntryAction } from '@/private-vault/vault-gate';
import { getVaultPort } from '@/private-vault/vault-port';
import { selectAppLockBootstrapped, selectAppLockEnabled, useAppLockStore } from '@/security/app-lock';

/** The Private section's route (src/app/(app)/private.tsx). */
export const PRIVATE_ROUTE = '/private';

/**
 * The way to the Private section (#459) from the Player tab. With App Lock on it opens the section (which then asks for
 * the PIN); without a PIN it offers the existing App Lock setup — nothing private exists without one. Not `available`
 * on builds without the vault. `dialog` must be rendered once by the screen.
 */
export function usePrivateEntry(): { available: boolean; open: () => void; dialog: ReactNode } {
  const { t } = useTranslation();
  const bootstrapped = useAppLockStore(selectAppLockBootstrapped);
  const enabled = useAppLockStore(selectAppLockEnabled);
  const [offerSetup, setOfferSetup] = useState(false);

  const open = useCallback(() => {
    switch (privateEntryAction({ bootstrapped, enabled })) {
      case 'open':
        navigation.push(PRIVATE_ROUTE);
        return;
      case 'offer-app-lock-setup':
        setOfferSetup(true);
        return;
      default:
    }
  }, [bootstrapped, enabled]);

  const dialog = (
    <ConfirmModal
      visible={offerSetup}
      variant="warning"
      title={t('privateVault.needsAppLockTitle')}
      message={t('privateVault.needsAppLockMessage')}
      confirmLabel={t('privateVault.setUpAppLock')}
      cancelLabel={t('privateVault.notNow')}
      onConfirm={() => {
        setOfferSetup(false);
        navigation.push(routePaths.appLockSetup);
      }}
      onCancel={() => setOfferSetup(false)}
      testID="library-private-app-lock"
    />
  );
  return { available: getVaultPort() != null, open, dialog };
}
