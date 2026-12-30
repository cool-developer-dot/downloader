import type { MediaRequestContext } from '@/downloads/types/request-context';

type GateResult = { ok: true; finalUrl: string; requestContext: MediaRequestContext } | { ok: false };

/** The original is a bonus: a site that is slow to confirm it must not hold the download back. */
const ORIGINAL_CHECK_MS = 8_000;

/**
 * A list of videos can play a reduced copy and offer the full file beside it (samplelib's 4K sample: a 277 KB copy
 * plays, the 24 MB file downloads). The user who taps Download wants the full file. Null (the played file is saved)
 * when the page names none for this very video, or when it does not answer as a video.
 */
export async function resolveOriginalFile(input: {
  offeredUrl: string;
  player: { currentSrc: string | null; originalFile?: string | null } | null;
  requestContext: MediaRequestContext | null;
  sameFile: (a: string, b: string) => boolean;
  gate: (request: { sourceUrl: string; requestContext: MediaRequestContext }) => Promise<GateResult>;
  timeoutMs?: number;
}): Promise<{ url: string; requestContext: MediaRequestContext } | null> {
  const original = input.player?.originalFile;
  if (
    !original ||
    !input.requestContext ||
    !input.player?.currentSrc ||
    !input.sameFile(input.player.currentSrc, input.offeredUrl)
  ) {
    return null;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooSlow = new Promise<GateResult>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false }), input.timeoutMs ?? ORIGINAL_CHECK_MS);
  });
  try {
    const result = await Promise.race([
      input.gate({ sourceUrl: original, requestContext: input.requestContext }),
      tooSlow,
    ]);
    return result.ok ? { url: result.finalUrl, requestContext: result.requestContext } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
