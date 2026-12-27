/**
 * First-frame startup cover — pure helpers.
 *
 * readyToPlay ≠ first video pixels.
 * onFirstFrameRender means expo-video raised SurfaceView alpha and emitted JS,
 * but the painted frame may not yet be committed to the window in the same turn.
 * Cover stays fully opaque until a composition-synced reveal.
 */

export type FirstFrameStartupPhase =
  | 'idle'
  | 'preparing'
  | 'ready'
  | 'first_frame'
  | 'composition_sync'
  | 'revealed'
  | 'error';

export type StartupRevealState = {
  hasFirstFrame: boolean;
  isSurfaceRevealed: boolean;
};

export function initialStartupRevealState(): StartupRevealState {
  return {
    hasFirstFrame: false,
    isSurfaceRevealed: false,
  };
}

export function shouldShowStartupCover(input: {
  isSurfaceRevealed: boolean;
  hasError: boolean;
}): boolean {
  if (input.hasError) {
    return false;
  }
  return !input.isSurfaceRevealed;
}

/**
 * An audio-only source (MP3, M4A… — a file opened from another app or saved from one) never paints a video frame, so
 * waiting for one would leave "Preparing video" over a playing file with no controls: it is revealed once ready.
 */
export function revealsWithoutFirstFrame(mimeType: string | null | undefined): boolean {
  const type = (mimeType ?? '').trim().toLowerCase();
  return type.startsWith('audio/') || type === 'application/ogg';
}

/**
 * A WebM that holds only sound (servers call it `video/webm` all the same). Android knows every codec a WebM may use,
 * so one with a sound track and no video track really has no picture: it plays like a song.
 */
export function isSoundOnlyWebm(input: {
  mimeType: string | null | undefined;
  videoTracks: readonly unknown[] | null | undefined;
  audioTracks: readonly unknown[] | null | undefined;
}): boolean {
  return (input.mimeType ?? '').trim().toLowerCase().startsWith('video/webm') && input.videoTracks?.length === 0 && (input.audioTracks?.length ?? 0) > 0;
}

/**
 * The file's video tracks are all ones this device cannot decode (Android reports `isSupported: false` — an MPEG-1/2
 * `.mpg`/`.vob` kept as downloaded on a phone without an MPEG-2 decoder, a DivX 3 AVI): the player gets ready but never
 * paints a frame, so it is an unsupported format (with "Open with"), not an endless "Preparing video". Unknown support
 * (iOS, no tracks yet) is never treated as unsupported.
 */
export function hasOnlyUndecodableVideo(tracks: readonly { isSupported?: boolean }[] | null | undefined): boolean {
  return Array.isArray(tracks) && tracks.length > 0 && tracks.every((track) => track.isSupported === false);
}

/**
 * Formats guide: a phone file the player is ready for but cannot show or hear. Android's media library drops a track
 * whose codec it does not know (ProRes, DNxHD, FFV1, HuffYUV), so such a video arrives with no video track at all and
 * the cover waited for a first frame forever (with only its sound playing, if any). A video file with no video track,
 * or a file of unknown type with no track at all, is an unsupported format (with "Open with", to an app that can play
 * it). Only for files on the phone: a stream may still be listing its tracks.
 *
 * An audio file is never judged here: expo-video leaves out every sound track without an id, and MP3, FLAC, Opus, OGG
 * and AMR files have none, so an empty list says nothing (they were all refused). One that really can't be played makes
 * the player itself report an error.
 */
export function hasNothingToPlay(input: {
  remote: boolean;
  mimeType: string | null | undefined;
  videoTracks: readonly unknown[] | null | undefined;
  audioTracks: readonly unknown[] | null | undefined;
}): boolean {
  if (input.remote || !Array.isArray(input.videoTracks) || !Array.isArray(input.audioTracks)) {
    return false;
  }
  if (input.videoTracks.length > 0) {
    return false;
  }
  const type = (input.mimeType ?? '').trim().toLowerCase();
  if (revealsWithoutFirstFrame(type) || isSoundOnlyWebm(input)) {
    return false;
  }
  return type.startsWith('video/') || input.audioTracks.length === 0;
}

/**
 * Mid-playback buffering must not re-cover an already painted / revealed frame.
 */
export function shouldShowStartupCoverWhileBuffering(input: {
  hasFirstFrame: boolean;
  isSurfaceRevealed: boolean;
  isBuffering: boolean;
  hasError: boolean;
}): boolean {
  if (input.hasFirstFrame || input.isSurfaceRevealed) {
    return false;
  }
  return shouldShowStartupCover({
    isSurfaceRevealed: input.isSurfaceRevealed,
    hasError: input.hasError,
  });
}

/**
 * Native first-frame callback must not drop the cover in the same JS turn:
 * SurfaceView alpha→1 and window composition can lag one frame behind the event.
 */
export function shouldRevealSurfaceInSameTurnAsFirstFrameEvent(): boolean {
  return false;
}

export function canAcceptFirstFrameEvent(input: {
  mounted: boolean;
  loadArmed: boolean;
  armedGeneration: number;
  currentGeneration: number;
  activeMediaId: string | null;
}): boolean {
  if (!input.mounted || !input.loadArmed) {
    return false;
  }
  if (input.armedGeneration !== input.currentGeneration) {
    return false;
  }
  return input.activeMediaId != null;
}

export function applyFirstFrameAccepted(
  prev: StartupRevealState,
): StartupRevealState {
  if (prev.hasFirstFrame) {
    return prev;
  }
  return {
    ...prev,
    hasFirstFrame: true,
    // Cover stays until composition-synced reveal.
    isSurfaceRevealed: false,
  };
}

/**
 * Reveal exactly once after composition sync. Idempotent.
 */
export function applySurfaceReveal(prev: StartupRevealState): StartupRevealState {
  if (!prev.hasFirstFrame || prev.isSurfaceRevealed) {
    return prev;
  }
  return {
    ...prev,
    isSurfaceRevealed: true,
  };
}

export function resetFirstFrameForNewSource(): StartupRevealState {
  return initialStartupRevealState();
}

export type FrameScheduler = (cb: () => void) => { cancel: () => void };

/**
 * Schedule cover reveal on the next UI frame after first-frame acceptance.
 * This is render synchronization with Android composition — not a timing hack.
 */
export function scheduleCompositionSyncedReveal(options: {
  scheduleFrame: FrameScheduler;
  isStillValid: () => boolean;
  onReveal: () => void;
}): { cancel: () => void } {
  return options.scheduleFrame(() => {
    if (!options.isStillValid()) {
      return;
    }
    options.onReveal();
  });
}

export function createRequestAnimationFrameScheduler(
  raf: (cb: () => void) => number = requestAnimationFrame,
  caf: (id: number) => void = cancelAnimationFrame,
): FrameScheduler {
  return (cb) => {
    const id = raf(() => {
      cb();
    });
    return {
      cancel: () => {
        caf(id);
      },
    };
  };
}

/**
 * Same URI must not trigger another replace for an already-armed load.
 */
export function shouldAssignPlaybackSource(input: {
  nextUri: string;
  lastAssignedUri: string | null;
  generation: number;
  lastAssignedGeneration: number | null;
}): boolean {
  if (!input.nextUri) {
    return false;
  }
  if (
    input.lastAssignedUri === input.nextUri &&
    input.lastAssignedGeneration === input.generation
  ) {
    return false;
  }
  return true;
}
