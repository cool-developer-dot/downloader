import { useCallback, useState, type ReactNode } from 'react';

import { getV2Engine } from '@/downloads/v2/engine-port';
import { useTranslation } from '@/localization';
import { guideKey } from '@/guide';
import { openPlayer } from '@/navigation';
import { requestPlayerOption } from '@/player/extras/pending-option';
import { usePlayerSessionHostStore } from '@/player/session-host/player-session-store';
import { kindOf, type LibraryKind } from '@/screens/library/utils/library-kind';
import type { LibraryItem } from '@modules/vidorax-media/src/VidoraMedia.types';

import { PickMediaSheet } from './PickMediaSheet';

type Kind = LibraryKind | 'any';
type Asked = { title: string; kind: Kind; then: (item: LibraryItem) => void };

async function playingItem(kind: Kind): Promise<string | null> {
  const { live } = usePlayerSessionHostStore.getState();
  const id = live && !live.session.error ? live.requestedMediaId : null;
  if (!id || kind === 'any') return id;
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
 * picks first. `pick` only asks for a file. `sheet` must be rendered once by the screen.
 */
export function usePlayerRun(): {
  run: (featureId: string, optionId: string, kind?: Kind) => () => void;
  /** The file playing now when it fits, else the one the user picks: for a tool with a screen of its own. */
  withMedia: (featureId: string, kind: Kind, then: (mediaId: string) => void) => () => void;
  pick: (featureId: string, kind: Kind, then: (item: LibraryItem) => void) => () => void;
  sheet: ReactNode;
} {
  const { t } = useTranslation();
  const [asked, setAsked] = useState<Asked | null>(null);

  const pick = useCallback(
    (featureId: string, kind: Kind, then: (item: LibraryItem) => void) => () => setAsked({ title: t(guideKey(featureId)), kind, then }),
    [t],
  );
  const withMedia = useCallback(
    (featureId: string, kind: Kind, then: (mediaId: string) => void) => () => {
      void playingItem(kind).then((id) => (id ? then(id) : pick(featureId, kind, (item) => then(item.id))()));
    },
    [pick],
  );
  const run = useCallback(
    (featureId: string, optionId: string, kind: Kind = 'video') =>
      withMedia(featureId, kind, (mediaId) => {
        requestPlayerOption(mediaId, optionId);
        openPlayer(mediaId);
      }),
    [withMedia],
  );

  const sheet = (
    <PickMediaSheet
      title={asked?.title ?? null}
      kind={asked?.kind ?? 'any'}
      onPick={(item) => {
        const then = asked?.then;
        setAsked(null);
        then?.(item);
      }}
      onClose={() => setAsked(null)}
    />
  );
  return { run, withMedia, pick, sheet };
}
