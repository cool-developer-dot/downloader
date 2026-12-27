import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { getVidoraPlayer, type MediaServer, type MediaServerEntry } from '@modules/vidorax-media';

import { DsButton, DsRow, DsRowGroup, DsText } from '@/design';
import { useTranslation, type TranslationKey } from '@/localization';
import { useAndroidBackHandler } from '@/navigation/hooks';
import {
  currentFolder,
  goUp,
  isSong,
  mediaServerProblem,
  openFolder,
  openServer,
  type MediaServerProblem,
  type ServerPlace,
} from '@/player/extras/media-servers';
import { playMediaServerFile } from '@/player/extras/media-servers.runtime';
import { formatPlaybackTime } from '@/player/format-time';
import { formatBytesLabel } from '@/storage-manager/utils/format-bytes';

const PROBLEMS: Record<MediaServerProblem, TranslationKey> = {
  no_wifi: 'playerGuide.dlnaNoWifi',
  no_answer: 'playerGuide.dlnaNoAnswer',
  unsupported: 'playerGuide.dlnaUnsupported',
};

type Listing = { entries: MediaServerEntry[]; next: number | null };

/**
 * #665 DLNA / UPnP: the media servers on this Wi-Fi (a computer, router, NAS or TV box sharing its files), their
 * folders, and a tap that plays a video or song from there. Searched when the panel opens and on "Search again" only.
 */
export const HomeServersPanel = memo(function HomeServersPanel() {
  const { t } = useTranslation();
  const [servers, setServers] = useState<MediaServer[] | null>(null);
  const [place, setPlace] = useState<ServerPlace | null>(null);
  const [listing, setListing] = useState<Listing | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<MediaServerProblem | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  // An answer to something the user has since left is dropped.
  const round = useRef(0);

  const run = useCallback(async (work: (wanted: () => boolean) => Promise<void>) => {
    const mine = ++round.current;
    const wanted = () => round.current === mine;
    setProblem(null);
    setBusy(true);
    try {
      await work(wanted);
    } catch (error) {
      if (wanted()) setProblem(mediaServerProblem(error));
    } finally {
      if (wanted()) {
        setBusy(false);
        setOpening(null);
      }
    }
  }, []);

  const search = useCallback(
    () =>
      run(async (wanted) => {
        setServers(null);
        const found = await getVidoraPlayer()?.findMediaServers();
        if (wanted()) setServers(found ?? []);
      }),
    [run],
  );

  const show = useCallback(
    (next: ServerPlace | null) => {
      setPlace(next);
      setListing(null);
      if (!next) {
        round.current += 1;
        setBusy(false);
        setProblem(null);
        return;
      }
      void run(async (wanted) => {
        const page = await getVidoraPlayer()?.browseMediaServer(next.server.control, next.server.service, currentFolder(next).id, 0);
        if (wanted()) setListing(page ?? { entries: [], next: null });
      });
    },
    [run],
  );

  const more = () =>
    run(async (wanted) => {
      if (!place || listing?.next == null) return;
      const page = await getVidoraPlayer()?.browseMediaServer(place.server.control, place.server.service, currentFolder(place).id, listing.next);
      if (wanted() && page) setListing({ entries: [...listing.entries, ...page.entries], next: page.next });
    });

  const play = (entry: MediaServerEntry) => {
    setOpening(entry.id);
    void run((wanted) => playMediaServerFile(entry, wanted));
  };

  useEffect(() => {
    void search();
  }, [search]);

  // Leaving the page stops the wait for a file: no player opens over another page.
  useFocusEffect(
    useCallback(
      () => () => {
        setOpening((now) => {
          if (now != null) {
            round.current += 1;
            setBusy(false);
          }
          return null;
        });
      },
      [],
    ),
  );

  useAndroidBackHandler({
    enabled: place != null,
    onBackPress: () => {
      if (place) show(goUp(place));
      return true;
    },
  });

  const details = (entry: MediaServerEntry): string | undefined => {
    if (opening === entry.id) return t('playerEngine.streamChecking');
    const parts = [entry.artist, entry.durationMs ? formatPlaybackTime(entry.durationMs / 1000) : null, formatBytesLabel(entry.sizeBytes)];
    return parts.filter(Boolean).join(' · ') || undefined;
  };

  return (
    <View style={{ gap: 10 }}>
      {place ? (
        <DsRow icon="arrow-up-to-line" title={currentFolder(place).title} subtitle={t('playerGuide.dlnaUp')} maxLines={2} trailing="none" onPress={() => show(goUp(place))} testID="dlna-up" />
      ) : (
        <DsText variant="rowSub">{t('playerGuide.dlnaHint')}</DsText>
      )}
      {problem ? (
        <View accessibilityLiveRegion="polite">
          <DsText variant="rowSub" color="error" testID="dlna-error">
            {t(PROBLEMS[problem])}
          </DsText>
        </View>
      ) : null}
      {place ? (
        <>
          {listing && listing.entries.length > 0 ? (
            <DsRowGroup testID="dlna-entries">
              {listing.entries.map((entry, i) => (
                <DsRow
                  key={`${i}-${entry.id}`}
                  icon={entry.url == null ? 'folder' : isSong(entry) ? 'music' : 'film'}
                  title={entry.title}
                  subtitle={details(entry)}
                  maxLines={2}
                  disabled={opening != null && opening !== entry.id}
                  onPress={() => (entry.url == null ? show(openFolder(place, entry)) : play(entry))}
                  testID={`dlna-entry-${i}`}
                />
              ))}
            </DsRowGroup>
          ) : null}
          {listing?.entries.length === 0 && !busy ? <DsText variant="rowSub">{t('playerGuide.dlnaEmpty')}</DsText> : null}
          {!listing && busy ? <DsText variant="rowSub">{t('common.loading')}</DsText> : null}
          {!listing && problem ? <DsButton label={t('common.retry')} variant="secondary" onPress={() => show(place)} testID="dlna-retry" /> : null}
          {listing?.next != null ? <DsButton label={t('playerGuide.dlnaMore')} variant="secondary" disabled={busy} onPress={() => void more()} testID="dlna-more" /> : null}
        </>
      ) : (
        <>
          {servers && servers.length > 0 ? (
            <DsRowGroup testID="dlna-servers">
              {servers.map((server, i) => (
                <DsRow key={server.id} icon="tv" title={server.name} onPress={() => show(openServer(server))} testID={`dlna-server-${i}`} />
              ))}
            </DsRowGroup>
          ) : null}
          {servers?.length === 0 ? <DsText variant="rowSub" testID="dlna-none">{t('playerGuide.dlnaNone')}</DsText> : null}
          <DsButton label={t(busy ? 'playerGuide.dlnaSearching' : 'playerGuide.dlnaSearch')} icon="wifi" variant="secondary" disabled={busy} onPress={() => void search()} testID="dlna-search" />
        </>
      )}
    </View>
  );
});
