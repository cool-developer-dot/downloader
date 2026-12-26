import { memo, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { DsButton, DsButtonRow, DsChip, DsRow, DsRowGroup, DsText } from '@/design';
import { GuideHeading, GuideScreen, guideKey, useGuideInfo, type GuideBindings } from '@/guide';
import { useTranslation, type TranslationKey } from '@/localization';
import { openPlayer } from '@/navigation';
import { useLibraryStatsStore } from '@/library/library-stats-store';
import { parseCueSheet } from '@/player/extras/cue-sheet';
import { groupMusic, MUSIC_GROUPS, type MusicGroupBy } from '@/player/extras/music-groups';
import { useLibraryMedia } from '@/player/extras/use-library-media';
import { useMusicTags } from '@/player/extras/use-music-tags';
import { addVideoBookmarkAt } from '@/player/video-bookmarks-store';
import { announcePlayer } from '@/screens/player/page/use-player-not-yet';
import { AddToPlaylistSheet } from '@/screens/playlists/components/AddToPlaylistSheet';
import { importTextFile } from '@/utils/text-file-export';
import type { LibraryItem } from '@modules/vidorax-media/src/VidoraMedia.types';

import { MediaRows } from './MediaRows';
import { usePlayerRun } from './use-player-run';

type Mode = 'groups' | 'mostPlayed' | 'albums';

const GROUP_LABELS: Record<MusicGroupBy, TranslationKey> = {
  artist: 'playerGuide.byArtist',
  album: 'playerGuide.byAlbum',
  genre: 'playerGuide.byGenre',
};
const MODE_IDS: Record<Mode, string> = { groups: 'f623', mostPlayed: 'f626', albums: 'f976' };

/** Guide screen 49 "Music library": the songs by artist, album or genre, the most played, and whole albums. */
export const MusicLibraryScreen = memo(function MusicLibraryScreen() {
  const { t, tp } = useTranslation();
  const [mode, setMode] = useState<Mode>('groups');
  const [by, setBy] = useState<MusicGroupBy>('artist');
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [adding, setAdding] = useState<LibraryItem[] | null>(null);
  const { items } = useLibraryMedia('audio');
  const { tags, reading } = useMusicTags(items, mode !== 'mostPlayed');
  const playCounts = useLibraryStatsStore((state) => state.playCounts);
  const { info, sheet: infoSheet } = useGuideInfo();
  const { pick, sheet: pickSheet } = usePlayerRun();

  const show = (next: Mode) => () => {
    setMode(next);
    setOpenGroup(null);
  };
  const groupBy = mode === 'albums' ? 'album' : by;
  const groups = useMemo(() => (items && mode !== 'mostPlayed' ? groupMusic(items, (item) => tags[item.id], groupBy) : []), [groupBy, items, mode, tags]);
  const mostPlayed = useMemo(
    () =>
      items
        ? items
            .filter((item) => (playCounts[item.id]?.playCount ?? 0) > 0)
            .sort((a, b) => playCounts[b.id]!.playCount - playCounts[a.id]!.playCount)
        : null,
    [items, playCounts],
  );
  const play = (list: readonly LibraryItem[], first = list[0]) => first && openPlayer(first.id, list.map((item) => item.id));
  // An album is its named songs only; "no album" is not one.
  const shown = mode === 'albums' ? groups.filter((group) => group.name != null) : groups;
  const opened = openGroup == null ? null : shown.find((group) => (group.name ?? '') === openGroup);

  // #649: each track of the sheet becomes a named bookmark of the one long file, so it can be jumped to while playing.
  const readCueSheet = pick('f649', 'audio', (item) => {
    void (async () => {
      const picked = await importTextFile(['*/*']);
      if (picked.status === 'cancelled') return;
      const tracks = picked.status === 'picked' ? parseCueSheet(picked.text) : [];
      let added = 0;
      for (const track of tracks) {
        const name = track.performer ? `${track.title} · ${track.performer}` : track.title;
        const outcome = await addVideoBookmarkAt({ mediaId: item.id, positionMs: Math.round(track.startSeconds * 1000), durationMs: item.durationMs ?? null, name });
        if (outcome.ok) added += 1;
      }
      announcePlayer(added > 0 ? tp('playerGuide.cueAddedOther', added) : t('playerGuide.cueNone'));
      if (added > 0) openPlayer(item.id);
    })();
  });

  const bindings: GuideBindings<49> = {
    f623: { onPress: show('groups'), selected: mode === 'groups' },
    f626: { onPress: show('mostPlayed'), selected: mode === 'mostPlayed' },
    f976: { onPress: show('albums'), selected: mode === 'albums' },
    f647: { onPress: info('f647', 'playerGuide.losslessFormats') },
    f648: { onPress: info('f648', 'playerGuide.audioFormats') },
    f649: { onPress: readCueSheet },
  };

  const songs = (list: readonly LibraryItem[], testID: string) => (
    <MediaRows items={list} empty={t('playerDesign.emptyAudio')} onPress={(item) => play(list, item)} testID={testID} />
  );
  return (
    <GuideScreen screen={49} bindings={bindings} testID="player-music-library-screen">
      <GuideHeading>{t(guideKey(MODE_IDS[mode]))}</GuideHeading>
      {mode === 'groups' ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {MUSIC_GROUPS.map((group) => (
            <DsChip
              key={group}
              label={t(GROUP_LABELS[group])}
              selected={by === group}
              onPress={() => {
                setBy(group);
                setOpenGroup(null);
              }}
              testID={`music-by-${group}`}
            />
          ))}
        </ScrollView>
      ) : null}
      {reading && mode !== 'mostPlayed' ? <DsText variant="rowSub">{t('playerGuide.readingTags')}</DsText> : null}
      {mode === 'mostPlayed' ? (
        <MediaRows
          items={mostPlayed}
          empty={t('playerGuide.mostPlayedNone')}
          onPress={(item) => mostPlayed && play(mostPlayed, item)}
          detail={(item) => tp('playerGuide.playedOther', playCounts[item.id]?.playCount ?? 0)}
          testID="music-most-played"
        />
      ) : opened ? (
        <View style={{ gap: 12 }}>
          <DsText variant="title">{opened.name ?? t('playerGuide.unknownGroup')}</DsText>
          <DsButtonRow>
            <DsButton label={t('playerGuide.playAll')} flex onPress={() => play(opened.items)} testID="music-group-play" />
            <DsButton label={t('playlists.addToPlaylist')} variant="secondary" flex onPress={() => setAdding(opened.items)} testID="music-group-add" />
          </DsButtonRow>
          {songs(opened.items, 'music-group-songs')}
          <DsButton label={t('playerGuide.allGroups')} variant="secondary" onPress={() => setOpenGroup(null)} testID="music-group-back" />
        </View>
      ) : items == null ? (
        <DsText variant="rowSub">{t('common.loading')}</DsText>
      ) : shown.length === 0 ? (
        <DsText variant="body">{t(items.length === 0 ? 'playerDesign.emptyAudio' : 'playerGuide.noAlbums')}</DsText>
      ) : (
        <DsRowGroup testID="music-groups">
          {shown.map((group) => (
            <DsRow
              key={group.name ?? ''}
              icon="music"
              title={group.name ?? t('playerGuide.unknownGroup')}
              subtitle={tp('playerGuide.songCountOther', group.items.length)}
              onPress={() => setOpenGroup(group.name ?? '')}
              testID={`music-group-${group.name ?? 'none'}`}
            />
          ))}
        </DsRowGroup>
      )}
      {infoSheet}
      {pickSheet}
      <AddToPlaylistSheet
        inputs={adding && adding.map((item) => ({ mediaId: item.id, title: item.title || item.fileName, fileName: item.fileName, durationSeconds: item.durationMs ? item.durationMs / 1000 : null }))}
        onClose={() => setAdding(null)}
        onAdded={() => setAdding(null)}
      />
    </GuideScreen>
  );
});
