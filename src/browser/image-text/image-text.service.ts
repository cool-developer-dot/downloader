import { getVidoraWeb, isVidoraWebAvailable } from '@modules/vidorax-web';

import { useBrowserStore } from '@/browser/stores';
import { getTabWebViewTag } from '@/browser/webview/webview-view-tags';
import { withExpectedSystemScreen } from '@/security/app-lock/expected-system-screen';

import { pictureText, type PictureText } from './image-text-core';
import type { PictureToRead } from './image-text.store';

/** #281: a picture from the phone, chosen in Android's photo picker (no permission); null when none was chosen. */
export async function pickPictureToRead(): Promise<PictureToRead | null> {
  const web = isVidoraWebAvailable() ? getVidoraWeb() : null;
  if (!web?.pickPicture) return null;
  // The picker is a system screen of this action: App Lock does not relock for it.
  const uri = await withExpectedSystemScreen(() => web.pickPicture!()).catch(() => null);
  return uri ? { uri, pageUrl: null } : null;
}

/** #281: the words in a picture, read on the phone. One on a page is fetched as its tab would, with that tab's cookies. */
export async function readPicture(picture: PictureToRead): Promise<PictureText> {
  const web = isVidoraWebAvailable() ? getVidoraWeb() : null;
  const viewTag = getTabWebViewTag(useBrowserStore.getState().activeTabId) ?? -1;
  return pictureText((await web?.readImageText?.(viewTag, picture.uri, picture.pageUrl).catch(() => null)) ?? null);
}
