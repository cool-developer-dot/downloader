import { memo, useEffect } from 'react';

import { openPlayer } from '@/navigation';

import { listenToMusicAlarm } from './music-alarm';

/** Guide 51, Music alarm: a tap on its ring opens the Player with the chosen song, also when it starts the app. */
export const MusicAlarmHost = memo(function MusicAlarmHost() {
  useEffect(() => listenToMusicAlarm((mediaId) => openPlayer(mediaId)), []);
  return null;
});
