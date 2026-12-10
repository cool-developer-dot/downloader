import { ToastAndroid } from 'react-native';

import { getVidoraWeb, isVidoraWebAvailable } from '@modules/vidorax-web';

import type { TranslationKey } from '@/localization';

/**
 * Saves a link as a plain file through Android's DownloadManager (the phone's Downloads; Files lists it) and says
 * so. Used when VidoraX can't keep a file as a video: the browser bar's "Download file" (§4.45) and a download the
 * engine refused as an unsupported format.
 */
export async function saveUrlAsFile(url: string, t: (key: TranslationKey) => string): Promise<boolean> {
  let started = false;
  try {
    started = isVidoraWebAvailable() ? await getVidoraWeb().startSystemDownload(url, null, null, null) : false;
  } catch {
    started = false;
  }
  ToastAndroid.show(t(started ? 'downloads.downloadFileStarted' : 'downloads.downloadFileFailed'), ToastAndroid.SHORT);
  return started;
}
