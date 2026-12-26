import { memo, useState } from 'react';
import { View } from 'react-native';

import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { DsButton, DsButtonRow, DsIconButton, DsRow, DsRowGroup, DsText } from '@/design';
import { guideKey } from '@/guide';
import { useTranslation } from '@/localization';
import { cancelMusicAlarm, formatAlarmTime, setMusicAlarm, useMusicAlarm } from '@/player/extras/music-alarm';
import { announcePlayer } from '@/screens/player/page/use-player-not-yet';

import { PickMediaSheet } from './PickMediaSheet';

const MINUTE_STEP = 5;

/** Guide screen 51, Music alarm: the time, the song, and Save or Turn off. Rendered only while open. */
export const MusicAlarmSheet = memo(function MusicAlarmSheet({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const saved = useMusicAlarm();
  const [hour, setHour] = useState(saved?.hour ?? 7);
  const [minute, setMinute] = useState(saved?.minute ?? 0);
  const [song, setSong] = useState(saved ? { id: saved.mediaId, title: saved.title } : null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<string>, close: boolean) => {
    setBusy(true);
    try {
      announcePlayer(await action());
      if (close) onClose();
    } catch {
      announcePlayer(t('playerGuide.alarmFailed'));
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    if (!song) return;
    void run(async () => {
      const alarm = { hour, minute, mediaId: song.id, title: song.title };
      return (await setMusicAlarm(alarm)) ? t('playerGuide.alarmSet', { time: formatAlarmTime(alarm) }) : t('playerGuide.alarmNoPermission');
    }, true);
  };

  if (picking) {
    return (
      <PickMediaSheet
        title={t('playerGuide.alarmSong')}
        kind="audio"
        onPick={(item) => {
          setSong({ id: item.id, title: item.title || item.fileName });
          setPicking(false);
        }}
        onClose={() => setPicking(false)}
      />
    );
  }

  const stepper = (label: string, text: string, step: (by: 1 | -1) => void, testID: string) => (
    <View style={{ alignItems: 'center', gap: 4 }} accessibilityLabel={`${label}, ${text}`}>
      <DsIconButton icon="plus" accessibilityLabel={`${label} +`} onPress={() => step(1)} testID={`${testID}-plus`} />
      <DsText variant="title">{text}</DsText>
      <DsIconButton icon="minus" accessibilityLabel={`${label} −`} onPress={() => step(-1)} testID={`${testID}-minus`} />
    </View>
  );
  const [hours, minutes] = formatAlarmTime({ hour, minute }).split(':') as [string, string];

  return (
    <SheetFrame
      visible
      title={t(guideKey('xMusicAlarm'))}
      onClose={onClose}
      testID="music-alarm-sheet"
      footer={
        <DsButtonRow>
          <DsButton label={t('common.save')} flex disabled={!song || busy} onPress={save} testID="music-alarm-save" />
          {saved ? (
            <DsButton
              label={t('playerGuide.alarmOff')}
              variant="secondary"
              flex
              disabled={busy}
              onPress={() => void run(async () => cancelMusicAlarm().then(() => t('playerGuide.alarmIsOff')), true)}
              testID="music-alarm-off"
            />
          ) : null}
        </DsButtonRow>
      }>
      <View style={{ gap: 14 }}>
        {/* Hours left of minutes in every language, as a clock shows them. */}
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 18 }}>
          {stepper(t('playerGuide.alarmHour'), hours, (by) => setHour((h) => (h + by + 24) % 24), 'music-alarm-hour')}
          <DsText variant="title">:</DsText>
          {stepper(t('playerGuide.alarmMinute'), minutes, (by) => setMinute((m) => (m + by * MINUTE_STEP + 60) % 60), 'music-alarm-minute')}
        </View>
        <DsRowGroup>
          <DsRow icon="music" title={t('playerGuide.alarmSong')} subtitle={song?.title ?? t('playerGuide.alarmNoSong')} onPress={() => setPicking(true)} testID="music-alarm-song" />
        </DsRowGroup>
        <DsText variant="rowSub">{t('playerGuide.alarmText')}</DsText>
      </View>
    </SheetFrame>
  );
});
