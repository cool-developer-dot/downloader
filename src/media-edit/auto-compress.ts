import { AccessibilityInfo, Platform, ToastAndroid } from 'react-native';

import { getV2Engine } from '@/downloads/v2/engine-port';
import { translate } from '@/localization/translate';
import { useSettingsStore } from '@/store/settings';

import { AUTO_COMPRESS_PRESET, autoCompressNext, autoCompressShouldAnnounce, isEditOutputTitle } from './auto-compress-rules';
import { getEditJob } from './edit-job-store';
import { getEditPort } from './edit-port';
import { playerEditMessageKey, runPlayerEdit, type PlayerEditOutcome } from './player-edit-run';

/**
 * Live & Convert → Compress (`compressAfterDownload`): every video download that completes gets a smaller copy, made
 * by the same one-at-a-time edit job as the Player's Compress (#680). Downloads that finish together wait their turn;
 * an edit the user started first is waited for, never interrupted. The copy is a new library item ("<title>
 * (compressed)"); the original stays. Nothing happens while the setting is off.
 */

const RETRY_BUSY_MS = 15_000;

const queue: string[] = [];
let running = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let attached = false;

function say(message: string): void {
  if (Platform.OS === 'android') ToastAndroid.show(message, ToastAndroid.SHORT);
  AccessibilityInfo.announceForAccessibility(message);
}

async function pump(): Promise<void> {
  if (running || queue.length === 0 || retryTimer) return;
  running = true;
  const id = queue[0]!;
  const engine = getV2Engine();
  const label = translate('videoPlayer.compressedLabel');
  let outcome: PlayerEditOutcome = { kind: 'missing' };
  try {
    const item = engine ? await engine.getLibraryItem(id).catch(() => null) : null;
    if (item && !isEditOutputTitle(item.title, label)) {
      const port = getEditPort();
      outcome = await runPlayerEdit(
        {
          job: getEditJob(),
          getItem: async () => item,
          getFreeBytes: () => (port ? port.getStorageStats().then((stats) => stats.freeBytes) : Promise.resolve(null)),
          pausePlayer: () => undefined,
          onStarted: () => undefined,
          outputLabel: () => label,
        },
        { id, kind: 'compress', preset: AUTO_COMPRESS_PRESET },
      );
    }
  } catch {
    outcome = { kind: 'missing' };
  }
  running = false;
  if (autoCompressNext(outcome) === 'retry') {
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void pump();
    }, RETRY_BUSY_MS);
    return;
  }
  queue.shift();
  const key = playerEditMessageKey(outcome);
  if (key && autoCompressShouldAnnounce(outcome)) say(translate(key));
  void pump();
}

/** Idempotent: follows the engine's completions while the app runs. A build without the native engine does nothing. */
export function ensureAutoCompress(): void {
  if (attached) return;
  const engine = getV2Engine();
  if (!engine || !getEditPort()) return;
  attached = true;
  engine.addListener('onDownloadStateChange', ({ record }) => {
    if (record.state !== 'completed' || useSettingsStore.getState().compressAfterDownload !== true) return;
    const id = record.libraryItemId ?? record.id;
    if (!queue.includes(id)) queue.push(id);
    void pump();
  });
}
