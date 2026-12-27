/**
 * Guide screen 51, Music alarm: every day at a time the user sets, a notification rings with the phone's sound; a tap
 * opens the chosen song and plays it. Android starts no player by itself from the background, so the ring is the
 * notification's own. One alarm; it is kept by Android, so it rings with VidoraX closed too.
 */

import { mmkvKeys } from '@/storage/constants';
import { mmkvGetObject, mmkvSetObject } from '@/storage/mmkv';
import { createStore } from '@/store/shared/create-store';
import { translate } from '@/localization/translate';
import { withExpectedSystemScreen } from '@/security/app-lock/expected-system-screen';

import { MUSIC_ALARM_TYPE } from './music-alarm-type';

export type MusicAlarm = { hour: number; minute: number; mediaId: string; title: string };

const CHANNEL_ID = 'vidorax_music_alarm';
const NOTIFICATION_ID = 'vidorax-music-alarm';

export function normalizeMusicAlarm(value: unknown): MusicAlarm | null {
  if (!value || typeof value !== 'object') return null;
  const { hour, minute, mediaId, title } = value as Record<string, unknown>;
  const within = (n: unknown, max: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max;
  return within(hour, 23) && within(minute, 59) && typeof mediaId === 'string' && mediaId
    ? { hour, minute, mediaId, title: typeof title === 'string' ? title : '' }
    : null;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const formatAlarmTime = (alarm: Pick<MusicAlarm, 'hour' | 'minute'>): string => `${pad(alarm.hour)}:${pad(alarm.minute)}`;

function read(): MusicAlarm | null {
  try {
    return normalizeMusicAlarm(mmkvGetObject<{ alarm?: unknown }>(mmkvKeys.playerMusicAlarm)?.alarm);
  } catch {
    return null;
  }
}

const useStore = createStore<{ alarm: MusicAlarm | null }>()(() => ({ alarm: read() }));
export const useMusicAlarm = (): MusicAlarm | null => useStore((state) => state.alarm);

function keep(alarm: MusicAlarm | null): void {
  try {
    mmkvSetObject(mmkvKeys.playerMusicAlarm, { alarm });
  } catch {
    // Android still holds the scheduled ring; only this screen forgets it after a restart.
  }
  useStore.setState({ alarm });
}

/** False when notifications are not allowed: without them nothing could ring. */
export async function setMusicAlarm(alarm: MusicAlarm): Promise<boolean> {
  const Notifications = await import('expo-notifications');
  const allowed =
    (await Notifications.getPermissionsAsync()).granted ||
    (await withExpectedSystemScreen(() => Notifications.requestPermissionsAsync())).granted;
  if (!allowed) return false;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: translate('playerGuide.alarmChannel'),
    importance: Notifications.AndroidImportance.MAX,
    sound: 'default',
    enableVibrate: true,
    audioAttributes: { usage: Notifications.AndroidAudioUsage.ALARM },
  });
  await Notifications.scheduleNotificationAsync({
    identifier: NOTIFICATION_ID,
    content: {
      title: translate('playerGuide.alarmTitle', { time: formatAlarmTime(alarm) }),
      body: translate('playerGuide.alarmBody', { title: alarm.title }),
      sound: 'default',
      data: { type: MUSIC_ALARM_TYPE, mediaId: alarm.mediaId },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: alarm.hour, minute: alarm.minute, channelId: CHANNEL_ID },
  });
  keep(alarm);
  return true;
}

export async function cancelMusicAlarm(): Promise<void> {
  const Notifications = await import('expo-notifications');
  await Notifications.cancelScheduledNotificationAsync(NOTIFICATION_ID);
  keep(null);
}

let handledAt = 0;

/** Calls `open` with the song when the user taps the alarm, also when that tap started the app. */
export function listenToMusicAlarm(open: (mediaId: string) => void): () => void {
  let stop = () => {};
  let live = true;
  void import('expo-notifications')
    .then(async (Notifications) => {
      const handle = (response: Awaited<ReturnType<typeof Notifications.getLastNotificationResponseAsync>>) => {
        const data = response?.notification.request.content.data;
        const at = response?.notification.date ?? 0;
        if (!live || data?.type !== MUSIC_ALARM_TYPE || typeof data.mediaId !== 'string' || at === handledAt) return;
        handledAt = at;
        open(data.mediaId);
      };
      const subscription = Notifications.addNotificationResponseReceivedListener(handle);
      stop = () => subscription.remove();
      if (!live) stop();
      handle(await Notifications.getLastNotificationResponseAsync());
    })
    .catch(() => undefined);
  return () => {
    live = false;
    stop();
  };
}
