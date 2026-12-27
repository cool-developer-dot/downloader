import { getVidoraWeb, isVidoraWebAvailable } from '@modules/vidorax-web';

import { noteArrival } from '@/ads/arrival';
import { BROWSER_HOMEPAGE } from '@/browser/constants';
import { requestAddressBarFocus } from '@/browser/services/address-bar-focus';
import { scanQrCode } from '@/browser/share-qr/share-qr.service';
import { announceTabsLimitReached } from '@/browser/services/tabs-limit-notice';
import { useBrowserStore } from '@/browser/stores';
import { navigation, routePaths } from '@/navigation';
import { useAppLockStore } from '@/security/app-lock/app-lock.store';

/**
 * The home-screen widgets, once App Lock is open (or off). B24 #65 Search: a new tab on the start page with the address
 * bar focused, on the Browser tab (as B9's bookmark shortcuts open their site). #30 Scan QR: the QR code scanner.
 */

/** Now, or as soon as App Lock is open. */
function whenUnlocked(open: () => void): void {
  const ready = () => {
    const lock = useAppLockStore.getState();
    return lock.isBootstrapped && lock.status !== 'LOCKED';
  };
  if (ready()) {
    open();
    return;
  }
  const unsubscribe = useAppLockStore.subscribe(() => {
    if (!ready()) return;
    unsubscribe();
    open();
  });
}

function showBrowser(): void {
  try {
    navigation.navigate(routePaths.browser);
  } catch {
    // The browser is the start screen anyway.
  }
}

function openSearchTab(): void {
  whenUnlocked(() => {
    const result = useBrowserStore.getState().createTab({ url: BROWSER_HOMEPAGE });
    if (result.status === 'LIMIT_REACHED') {
      announceTabsLimitReached();
      return;
    }
    showBrowser();
    requestAddressBarFocus();
  });
}

/** #30: the scanner, over the browser (what was scanned is shown there). */
function openScanner(): void {
  whenUnlocked(() => {
    showBrowser();
    void scanQrCode();
  });
}

let attached = false;

/** Idempotent; app start: a widget tap that started the app, and those while it runs. */
export function ensureHomeWidgetHandling(): void {
  if (attached || !isVidoraWebAvailable()) return;
  attached = true;
  const web = getVidoraWeb();
  try {
    if (web.consumeSearchWidgetTap?.()) openSearchTab();
  } catch {
    // Older native build.
  }
  try {
    web.addListener('onSearchWidget', () => {
      noteArrival();
      openSearchTab();
    });
  } catch {
    // Older native build.
  }
  try {
    if (web.consumeQrWidgetTap?.()) openScanner();
    if (web.consumeQrWidgetTap) web.addListener('onQrWidget', () => {
      noteArrival();
      openScanner();
    });
  } catch {
    // Older native build.
  }
}

/** #30: whether this phone's launcher lets VidoraX offer its QR widget. */
export function canAddQrWidget(): boolean {
  if (!isVidoraWebAvailable()) return false;
  try {
    return getVidoraWeb().canPinQrWidget?.() === true;
  } catch {
    return false;
  }
}

/** Android's own "Add to home screen" dialog for the QR widget. */
export async function addQrWidget(): Promise<boolean> {
  try {
    return (await getVidoraWeb().pinQrWidget?.()) === true;
  } catch {
    return false;
  }
}

/** B24 #271: whether an Urdu keyboard is on (null when unknown: an older native build). */
export function hasUrduKeyboard(): boolean | null {
  if (!isVidoraWebAvailable()) return null;
  const fn = getVidoraWeb().hasUrduKeyboard;
  if (!fn) return null;
  try {
    return fn();
  } catch {
    return null;
  }
}

export function openKeyboardSettings(): boolean {
  if (!isVidoraWebAvailable()) return false;
  try {
    return getVidoraWeb().openKeyboardSettings?.() === true;
  } catch {
    return false;
  }
}
