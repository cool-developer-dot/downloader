import { useCallback, useState, type ReactNode } from 'react';

import { getV2Engine } from '@/downloads/v2/engine-port';
import { useTranslation } from '@/localization';
import { guideKey } from '@/guide';
import { openPlayer } from '@/navigation';
import { isDeviceMediaId, knownDeviceVideo } from '@/player/device-media';
import type { PlayableItem } from '@/player/extras/browser-media';
import { requestPlayerOption } from '@/player/extras/pending-option';
import { usePlayerSessionHostStore } from '@/player/session-host/player-session-store';
import { kindOf, type LibraryKind } from '@/screens/library/utils/library-kind';

import { PickMediaSheet } from './PickMediaSheet';

type Kind = LibraryKind | 'any';
type Asked = { title: string; kind: Kind; ownOnly: boolean; then: (item: PlayableItem) => void };

/** The Player's options that make a new file: they work on VidoraX's own library only. */
const EDIT_OPTIONS = new Set(['p10.compress', 'p10.converter', 'p10.extractAudio', 'p12.changeSpeed', 'p12.createGif', 'p12.mergeVideos', 'p12.watermark']);

async function playingItem(kind: Kind, ownOnly: boolean): Promise<string | null> {
  const { live } = usePlayerSessionHostStore.getState();
  const id = live && !live.session.error ? live.requestedMediaId : null;
  if (!id) return null;
  if (isDeviceMediaId(id)) {
    const file = ownOnly ? null : knownDeviceVideo(id);
    return file && (kind === 'any' || kindOf({ mimeType: file.mimeType, fileName: file.title }) === kind) ? id : null;
  }
  if (kind === 'any') return id;
  try {
    const item = await getV2Engine()?.getLibraryItem(id);
    return item && kindOf({ mimeType: item.mimeType, fileName: item.fileName }) === kind ? id : null;
  } catch {
    return null;
  }
}

/**
 * The placement guide keeps the Player's tools on screens of their own, away from the video. `run(id, option)` starts
 * one: on the video that is playing now (in the mini player), or, when nothing fitting plays, on the one the user
 * picks first. `pick` only asks for a file (`pickOwn`: one of VidoraX's own). `sheet` must be rendered once by the screen.
 */
export function usePlayerRun(): {
  run: (featureId: string, optionId: string, kind?: Kind) => () => void;
  /** The file playing now when it fits, else the one the user picks: for a tool with a screen of its own. */
  withMedia: (featureId: string, kind: Kind, then: (mediaId: string) => void, ownOnly?: boolean) => () => void;
  pick: (featureId: string, kind: Kind, then: (item: PlayableItem) => void) => () => void;
  pickOwn: (featureId: string, kind: Kind, then: (item: PlayableItem) => void) => () => void;
  sheet: ReactNode;
} {
  const { t } = useTranslation();
  const [asked, setAsked] = useState<Asked | null>(null);

  const ask = useCallback(
    (featureId: string, kind: Kind, ownOnly: boolean, then: (item: PlayableItem) => void) => setAsked({ title: t(guideKey(featureId)), kind, ownOnly, then }),
    [t],
  );
  const pick = useCallback((featureId: string, kind: Kind, then: (item: PlayableItem) => void) => () => ask(featureId, kind, false, then), [ask]);
  const pickOwn = useCallback((featureId: string, kind: Kind, then: (item: PlayableItem) => void) => () => ask(featureId, kind, true, then), [ask]);
  const withMedia = useCallback(
    (featureId: string, kind: Kind, then: (mediaId: string) => void, ownOnly = false) => () => {
      void playingItem(kind, ownOnly).then((id) => (id ? then(id) : ask(featureId, kind, ownOnly, (item) => then(item.id))));
    },
    [ask],
  );
  const run = useCallback(
    (featureId: string, optionId: string, kind: Kind = 'video') =>
      withMedia(
        featureId,
        kind,
        (mediaId) => {
          requestPlayerOption(mediaId, optionId);
          openPlayer(mediaId);
        },
        EDIT_OPTIONS.has(optionId),
      ),
    [withMedia],
  );

  const sheet = (
    <PickMediaSheet
      title={asked?.title ?? null}
      kind={asked?.kind ?? 'any'}
      ownOnly={asked?.ownOnly}
      onPick={(item) => {
        const then = asked?.then;
        setAsked(null);
        then?.(item);
      }}
      onClose={() => setAsked(null)}
    />
  );
  return { run, withMedia, pick, pickOwn, sheet };
}
