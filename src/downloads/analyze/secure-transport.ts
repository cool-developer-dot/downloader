/**
 * Plain http in a build that cannot open it. A release build has no cleartext in its manifest (a product decision,
 * HANDOFF §4.17), so the browser opens an http page over https; a link pasted for download gets the same treatment
 * instead of failing deep inside the engine. The rule is the browser's own (`httpsUpgradeFor`), not a second copy.
 */

import { getVidoraWeb, isVidoraWebAvailable } from '@modules/vidorax-web';

import { httpsUpgradeFor } from '@/browser/privacy/https-upgrade';

let cleartext: boolean | null = null;

/** Whether this build may open plain http (debug may, release may not). Asked once: it cannot change while running. */
export function buildAllowsCleartext(): boolean {
  if (cleartext == null) {
    try {
      cleartext = isVidoraWebAvailable() ? (getVidoraWeb().isCleartextAllowed?.() ?? true) : true;
    } catch {
      cleartext = true;
    }
  }
  return cleartext;
}

export function isPlainHttp(url: string): boolean {
  return /^http:\/\//i.test(url.trim());
}

/** The https address of a plain-http link, or null when the link is not http. */
export function secureCounterpart(url: string): string | null {
  return httpsUpgradeFor(url, new Set(), 'secure-only');
}
