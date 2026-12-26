import { useEffect, useRef, useState } from 'react';

import { useTranslation } from '@/localization';
import { subscribePlayerOption, takePlayerOption } from '@/player/extras/pending-option';
import { playerOptionEntry, type PlayerOptionContext } from '@/player/options';

import { announcePlayer } from './use-player-not-yet';

/** A tool may need the video's first frame or its library entry: it gets this long before "can't do that". */
const WAIT_MS = 5_000;

/**
 * Runs the tool another screen asked for (`requestPlayerOption`: the guide's Subtitles, Audio, Video tools…) once the
 * video is ready for it. `cast` is the Cast button, which is no row of the options.
 */
export function usePendingPlayerOption(context: PlayerOptionContext, cast: { onPress: () => void } | null): void {
  const { t } = useTranslation();
  const { mediaId } = context;
  const { isReady } = context.session;
  const [asked, setAsked] = useState<{ optionId: string; until: number } | null>(null);

  useEffect(() => {
    if (!isReady) return undefined;
    const take = () => {
      const optionId = takePlayerOption(mediaId);
      if (optionId) setAsked({ optionId, until: Date.now() + WAIT_MS });
    };
    const first = setTimeout(take, 0);
    const unsubscribe = subscribePlayerOption(take);
    return () => {
      clearTimeout(first);
      unsubscribe();
    };
  }, [isReady, mediaId]);

  const latest = useRef({ context, cast });
  useEffect(() => {
    latest.current = { context, cast };
  });

  useEffect(() => {
    if (!asked) return undefined;
    const isCast = asked.optionId === 'cast';
    const attempt = () => {
      const now = latest.current;
      const entry = isCast ? null : playerOptionEntry(now.context, asked.optionId);
      const run = isCast ? now.cast?.onPress : entry?.enabled ? () => entry.row.onPress(now.context) : undefined;
      if (!run && Date.now() < asked.until) return;
      setAsked(null);
      if (run) run();
      else announcePlayer(t(isCast ? 'playerGuide.noCastDevice' : 'playerGuide.notForThisFile'));
    };
    const timer = setInterval(attempt, 200);
    return () => clearInterval(timer);
  }, [asked, t]);
}
