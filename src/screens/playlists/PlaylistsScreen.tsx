import { memo, useCallback, useEffect, useMemo, useState } from 'react';

import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import { DsCard, DsRow, DsRowGroup, DsText } from '@/design';
import { GuideScreen, useGuideInfo, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { navigation, openPlayer } from '@/navigation';
import { playlistPath } from '@/navigation/constants/route-paths';
import { suggestPlaylistName } from '@/playlists/playlist-names';
import { announcePlaylist, createPlaylistWith, exportPlaylist, importPlaylistFile, playlistLines, sharePlaylist } from '@/playlists/playlists-service';
import { requestPlayerOption } from '@/player/extras/pending-option';
import type { EndOfPlaybackAction } from '@/player/end-of-playback';
import { usePlaylists } from '@/playlists/use-playlists';
import { playNextInQueue, queueNeighbours, setPlayQueueShuffle, usePlayQueueStore } from '@/player/play-queue';
import { setEndOfPlaybackAction, useEndOfPlaybackAction } from '@/player/repeat-preference';
import { EMPTY_QUEUE_MEDIA_INDEX, loadQueueMediaIndex, queueMediaTitle, type QueueMediaIndex } from '@/player/queue-media';
import { usePlayerSessionHostStore } from '@/player/session-host/player-session-store';

import { usePlayerRun } from '@/screens/player-guide/use-player-run';

import { ImportResultModal, type ImportResult } from './components/ImportResultModal';
import { PlaylistNameModal } from './components/PlaylistNameModal';

/** What a picked playlist is for. */
type Picking = 'edit' | 'export' | 'share';

/**
 * Guide screen 48 "Playlists" (P7 #617 / #618 / #629): the user's playlists and the queue of the video playing (Now /
 * Next, P6 #619), then what the guide puts there: edit, import / export (an M3U / M3U8 file) and share a playlist, the
 * play queue, and the play order. With several playlists, edit, export and share first ask which one.
 */
export const PlaylistsScreen = memo(function PlaylistsScreen() {
  const { t, tp } = useTranslation();
  const { status, playlists } = usePlaylists();
  const [naming, setNaming] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [picking, setPicking] = useState<Picking | null>(null);
  const [transfer, setTransfer] = useState(false);
  const { info, sheet: infoSheet } = useGuideInfo();
  const { pick, sheet: pickSheet } = usePlayerRun();
  const shuffled = usePlayQueueStore((s) => s.shuffled);
  const endAction = useEndOfPlaybackAction();

  // The queue: the video playing now (full Player or mini player) and the one after it.
  const live = usePlayerSessionHostStore((s) => s.live);
  const queueIds = usePlayQueueStore((s) => s.ids);
  const nowId = live?.requestedMediaId ?? null;
  const nextId = queueNeighbours(queueIds, nowId).nextId;
  const [mediaIndex, setMediaIndex] = useState<QueueMediaIndex>(EMPTY_QUEUE_MEDIA_INDEX);
  useEffect(() => {
    let alive = true;
    void loadQueueMediaIndex().then((index) => {
      if (alive) setMediaIndex(index);
    });
    return () => {
      alive = false;
    };
  }, [nowId]);
  const nowTitle = live?.session.displayName ?? (nowId ? queueMediaTitle(mediaIndex, nowId) : null);
  const nextTitle = nextId ? queueMediaTitle(mediaIndex, nextId) : null;
  const act = useCallback((what: Picking, playlist: { id: string; name: string }) => {
    if (what === 'edit') navigation.push(playlistPath(playlist.id));
    else
      void playlistLines(playlist.id).then(
        (lines) => (what === 'share' ? sharePlaylist : exportPlaylist)(playlist.name, lines),
        () => announcePlaylist(t('playlists.exportFailed')),
      );
  }, [t]);
  const choose = (what: Picking) => () => (playlists.length === 1 && playlists[0] ? act(what, playlists[0]) : setPicking(what));
  const pickActions = useMemo(
    () =>
      playlists.map((playlist) => ({
        id: playlist.id,
        label: playlist.name,
        onPress: () => {
          setPicking(null);
          if (picking) act(picking, playlist);
        },
      })),
    [act, picking, playlists],
  );

  const subtitle =
    status === 'ready'
      ? playlists.length === 1
        ? t('playlists.countOne')
        : t('playlists.countOther', { count: playlists.length })
      : undefined;

  const onImport = useCallback(async () => {
    if (importing) return;
    setImporting(true);
    try {
      const outcome = await importPlaylistFile();
      if (outcome.kind === 'done') setImportResult(outcome);
      else if (outcome.kind === 'too-large') announcePlaylist(t('playlists.tooLarge'));
      else if (outcome.kind === 'failed') announcePlaylist(t('playlists.importFailed'));
      else if (outcome.kind === 'empty') announcePlaylist(t('playlists.emptyFile'));
    } finally {
      setImporting(false);
    }
  }, [importing, t]);

  const none = playlists.length === 0;
  const repeat = (action: EndOfPlaybackAction) => ({ onPress: () => setEndOfPlaybackAction(endAction === action ? 'stop' : action), selected: endAction === action });
  const bindings: GuideBindings<48> = {
    f617: { onPress: () => setNaming(true), testID: 'playlists-new' },
    f618: { onPress: choose('edit'), disabled: none, note: t('playerDesign.rowEditReorderSub') },
    f629: { onPress: () => setTransfer(true), disabled: importing, note: importing ? t('playlists.importing') : t('playerDesign.rowImportExportSub') },
    f728: { onPress: choose('share'), disabled: none },
    f619: {
      onPress: nowId
        ? () => {
            requestPlayerOption(nowId, 'p6.queue');
            openPlayer(nowId);
          }
        : info('f619', 'playerGuide.queueNone'),
      value: queueIds.length > 1 && nowId ? String(queueIds.length) : undefined,
    },
    f620: {
      onPress: nowId
        ? pick('f620', 'any', (item) => {
            playNextInQueue(item.id, nowId);
            announcePlaylist(t('playerGuide.playsNext', { title: item.title || item.fileName }));
          })
        : info('f620', 'playerGuide.queueNone'),
    },
    f542: { onPress: () => setPlayQueueShuffle(!shuffled), selected: shuffled, disabled: queueIds.length < 2 },
    f539: repeat('repeatOne'),
    f540: repeat('repeatAll'),
  };

  return (
    <GuideScreen
      screen={48}
      bindings={bindings}
      subtitle={subtitle}
      testID="playlists-screen"
      before={
        <>
          {status === 'error' ? <DsText variant="rowSub">{t('playlists.loadFailed')}</DsText> : null}

          {status === 'ready' && playlists.length === 0 ? (
            <DsCard testID="playlists-empty" style={{ gap: 4 }}>
              <DsText variant="bodyStrong">{t('playlists.emptyTitle')}</DsText>
              <DsText variant="rowSub">{t('playlists.emptyBody')}</DsText>
            </DsCard>
          ) : null}

          {playlists.length > 0 ? (
            <DsRowGroup testID="playlists-list">
              {playlists.map((playlist) => (
                <DsRow
                  key={playlist.id}
                  icon="film"
                  title={playlist.name}
                  subtitle={tp('plurals.videosOther', playlist.itemCount)}
                  onPress={() => navigation.push(playlistPath(playlist.id))}
                  testID={`playlists-row-${playlist.id}`}
                />
              ))}
            </DsRowGroup>
          ) : null}
        </>
      }
      under={{
        hQueue: nowId ? (
          <DsRowGroup testID="playlists-queue">
            <DsRow
              icon="play"
              title={t('playerDesign.queueNow', { title: nowTitle ?? '…' })}
              onPress={() => openPlayer(nowId)}
              testID="playlists-queue-now"
            />
            <DsRow
              icon="skip-forward"
              title={nextId ? t('playerDesign.queueNext', { title: nextTitle ?? '…' }) : t('playerDesign.queueNothingNext')}
              onPress={nextId ? () => openPlayer(nextId) : undefined}
              disabled={!nextId}
              testID="playlists-queue-next"
            />
          </DsRowGroup>
        ) : null,
      }}>
      {infoSheet}
      {pickSheet}
      <ActionSheetModal
        visible={transfer}
        onClose={() => setTransfer(false)}
        title={t('playerDesign.rowImportExport')}
        actions={[
          {
            id: 'import',
            label: t('playerGuide.playlistImport'),
            onPress: () => {
              setTransfer(false);
              void onImport();
            },
          },
          ...(none
            ? []
            : [
                {
                  id: 'export',
                  label: t('playerGuide.playlistExport'),
                  onPress: () => {
                    setTransfer(false);
                    choose('export')();
                  },
                },
              ]),
        ]}
        testID="playlists-transfer"
      />
      <ActionSheetModal
        visible={picking != null}
        onClose={() => setPicking(null)}
        title={t('playerDesign.pickPlaylist')}
        actions={pickActions}
        testID="playlists-pick"
      />
      <PlaylistNameModal
        visible={naming}
        title={t('playlists.newPlaylist')}
        initialName={suggestPlaylistName(
          playlists.map((playlist) => playlist.name),
          (number) => t('playlists.defaultName', { number }),
        )}
        confirmLabel={t('common.create')}
        onClose={() => setNaming(false)}
        onSave={(name) => {
          setNaming(false);
          void createPlaylistWith(name).then((playlist) => {
            if (playlist) navigation.push(playlistPath(playlist.id));
          });
        }}
        testID="playlists-name"
      />
      <ImportResultModal
        result={importResult}
        onClose={() => setImportResult(null)}
        onOpenPlaylist={(id) => {
          setImportResult(null);
          navigation.push(playlistPath(id));
        }}
      />
    </GuideScreen>
  );
});
