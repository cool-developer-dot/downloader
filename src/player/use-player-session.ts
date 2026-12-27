/**
 * Screen-local player session: resolve → load → control → cleanup.
 * High-frequency progress stays here — never global Zustand.
 * Stage 3: AppState pause policy, prep timeout, retry, diagnostics.
 */

import { useEventListener } from 'expo';
import { useVideoPlayer } from 'expo-video';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { selectBackgroundPlayback, useSettingsStore } from '@/store/settings';

import { invalidateLibraryAvailability, reconcileAvailability } from '@/library';
import {
  decideActivityStopped,
  decideAppLifecycleAction,
  type PictureInPictureState,
} from './app-lifecycle-policy';
import { subscribeActivityStopped } from './picture-in-picture';
import { playerLog } from './diagnostics';
import { nowPlayingMetadata } from './now-playing';
import {
  classifyNativePlayerError,
  normalizePlayerError,
  PlaybackError,
  userMessageForPlayerError,
} from './errors';
import { emitPlaybackEvent } from './playback-events';
import { isCastingMedia, useCastStore } from './cast/cast-store';
import { useAudioOnly } from './engine/audio-settings';
import { releasePlayerEngine } from './engine/native-player';
import { useIsSong } from './extras/audiobook';
import {
  adaptVideoPlayer,
  createPlayerController,
} from './player-controller';
import {
  DEFAULT_PLAYBACK_RATE,
  normalizePlaybackRate,
} from './playback-rates';
import { PreparationWatchdog } from './preparation-watchdog';
import { classifyStreamError, isStreamMediaId, STREAM_PREPARATION_TIMEOUT_MS } from './remote-stream';
import { resolvePlaybackSource } from './resolve-playback-source';
import {
  applyFirstFrameAccepted,
  applySurfaceReveal,
  canAcceptFirstFrameEvent,
  createRequestAnimationFrameScheduler,
  hasNothingToPlay,
  hasOnlyUndecodableVideo,
  isSoundOnlyWebm,
  revealsWithoutFirstFrame,
  scheduleCompositionSyncedReveal,
  shouldAssignPlaybackSource,
} from './first-frame-state';
import { isCurrentPlayerSession } from './session-generation';
import { ensurePlaybackSourceRuntime } from './resolve-playback-source.runtime';
import {
  PROGRESS_INTERVAL_SECONDS,
  SEEK_STEP_SECONDS,
  initialPlayerSessionState,
  type PlayerController,
  type PlayerErrorCode,
  type PlayerSessionState,
  type PlaybackSource,
} from './types';
import {
  applyMute,
  applyUnmute,
  applyVolumeChange,
  createInitialVolumeState,
} from './volume-state';

const scheduleRevealFrame = createRequestAnimationFrameScheduler();

export type UsePlayerSessionResult = {
  session: PlayerSessionState;
  controller: PlayerController;
  /** Native player instance for VideoView only — not for control calls. */
  player: ReturnType<typeof useVideoPlayer>;
  /** Bumps on each resolve/load cycle — guards stale resume seeks. */
  resolveGeneration: number;
  /** Generation-safe: mark native first frame for the current armed load. */
  markFirstFrameRendered: () => void;
  seekPreviewSeconds: number | null;
  beginSeekPreview: (seconds: number) => void;
  updateSeekPreview: (seconds: number) => void;
  commitSeekPreview: () => void;
  cancelSeekPreview: () => void;
  setPlaybackRate: (rate: number) => boolean;
  setVolume: (volume: number) => boolean;
  mute: () => void;
  unmute: () => void;
  toggleMute: () => void;
  replay: () => void;
  /**
   * #520 Stop, completed by Faran's P15: pauses and ends the background session — the media notification goes and
   * the playback service stops (P1's Stop also goes back to 0:00). Playing again brings them back.
   */
  stop: () => void;
  /** Explicit user retry for recoverable errors. */
  retry: () => void;
  /**
   * #642 Gapless Playback: the native player already plays `source`, the song after this one. Called right before the
   * session's media id changes to it: the song that ended counts as finished, and nothing is paused or loaded again.
   */
  handOver: (source: PlaybackSource) => void;
  /** The song playing began that way: it starts at its beginning, whatever position was saved for it. */
  handedOver: boolean;
  /** The screen says whether leaving the app now opens a PiP window (keeps playback going instead of pausing). */
  setPictureInPictureArmed: (armed: boolean) => void;
  onPictureInPictureStart: () => void;
  onPictureInPictureStop: () => void;
};

export function usePlayerSession(
  mediaId: string | null,
): UsePlayerSessionResult {
  ensurePlaybackSourceRuntime();
  const [session, setSession] = useState<PlayerSessionState>(() => ({
    ...initialPlayerSessionState,
    mediaId,
    isLoading: true,
    phase: 'resolving',
  }));
  const [seekPreviewSeconds, setSeekPreviewSeconds] = useState<number | null>(
    null,
  );
  /** Bumped by explicit retry without changing mediaId. */
  const [loadNonce, setLoadNonce] = useState(0);
  const [resolveGeneration, setResolveGeneration] = useState(0);

  const sourceRef = useRef<PlaybackSource | null>(null);
  const completionEmittedRef = useRef(false);
  const startedEmittedRef = useRef(false);
  const wasPlayingRef = useRef(false);
  const mountedRef = useRef(true);
  const seekingRef = useRef(false);
  const seekPreviewRef = useRef<number | null>(null);
  const resolveGenRef = useRef(0);
  const armedGenerationRef = useRef(0);
  const lastAssignedUriRef = useRef<string | null>(null);
  const lastAssignedGenerationRef = useRef<number | null>(null);
  const lastPositionEmitRef = useRef(0);
  const lastEmittedPositionRef = useRef<number | null>(null);
  /** The current media's last reported position — read on exit instead of the (then released) player. */
  const lastKnownPositionRef = useRef(0);
  const volumeRef = useRef(createInitialVolumeState(1));
  const sessionRef = useRef(session);
  const watchdogRef = useRef<PreparationWatchdog | null>(null);
  const loadArmedRef = useRef(false);
  const revealCancelRef = useRef<(() => void) | null>(null);
  const firstFrameAcceptedGenRef = useRef(0);
  /** #642: set between `handOver` and the load effect of the song it hands over to. */
  const handOverRef = useRef<{ source: PlaybackSource; leftId: string | null } | null>(null);
  const [handedOverGeneration, setHandedOverGeneration] = useState<number | null>(null);

  const cancelPendingReveal = useCallback(() => {
    revealCancelRef.current?.();
    revealCancelRef.current = null;
  }, []);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const player = useVideoPlayer(null, (instance) => {
    instance.loop = false;
    instance.timeUpdateEventInterval = PROGRESS_INTERVAL_SECONDS;
    instance.playbackRate = DEFAULT_PLAYBACK_RATE;
    instance.volume = 1;
    instance.muted = false;
  });

  // Settings → Player → "Keep playing in background" (off by default). Faran's P17 #574 Audio only keeps the sound
  // playing with the screen off too, whatever the setting. So does a song: there is no picture to stop for.
  const backgroundSetting = useSettingsStore(selectBackgroundPlayback);
  const audioOnly = useAudioOnly();
  const isSong = useIsSong(mediaId);
  const backgroundPlayback = backgroundSetting || audioOnly || isSong;
  const backgroundPlaybackRef = useRef(backgroundPlayback);
  useEffect(() => {
    backgroundPlaybackRef.current = backgroundPlayback;
  }, [backgroundPlayback]);
  // When the PiP window last closed: an activity stop right after it is the window being dismissed.
  const pictureInPictureEndedAtRef = useRef(0);

  const controller = useMemo(
    () =>
      createPlayerController(adaptVideoPlayer(player), {
        externalLifecycle: true,
      }),
    [player],
  );

  const safeSetSession = useCallback(
    (updater: (prev: PlayerSessionState) => PlayerSessionState) => {
      if (!mountedRef.current) {
        return;
      }
      setSession(updater);
    },
    [],
  );

  const applyTerminalError = useCallback(
    (code: PlayerErrorCode) => {
      cancelPendingReveal();
      try {
        player.pause();
      } catch {
        // ignore
      }
      const id = sourceRef.current?.mediaId ?? mediaId;
      playerLog('player.error', { code, mediaId: id ?? undefined }, 'warn');
      if (code === 'FILE_UNAVAILABLE' && id) {
        // Availability only — never flip download status to FAILED.
        invalidateLibraryAvailability(id);
        void reconcileAvailability([id]).catch(() => undefined);
      }
      safeSetSession((prev) => ({
        ...prev,
        phase: 'error',
        isLoading: false,
        isReady: false,
        hasFirstFrame: false,
        isSurfaceRevealed: false,
        isPlaying: false,
        isSeeking: false,
        error: code,
        errorMessage: userMessageForPlayerError(code),
      }));
    },
    [cancelPendingReveal, mediaId, player, safeSetSession],
  );

  const completeSurfaceReveal = useCallback(() => {
    safeSetSession((prev) => {
      const next = applySurfaceReveal({
        hasFirstFrame: prev.hasFirstFrame,
        isSurfaceRevealed: prev.isSurfaceRevealed,
      });
      if (next.isSurfaceRevealed === prev.isSurfaceRevealed) {
        return prev;
      }
      playerLog('player.surface_revealed', {
        mediaId: sourceRef.current?.mediaId,
        generation: resolveGenRef.current,
      });
      return {
        ...prev,
        hasFirstFrame: next.hasFirstFrame,
        isSurfaceRevealed: true,
        isLoading: false,
      };
    });
  }, [safeSetSession]);

  // Audio has no first frame to wait for: reveal as soon as the source is ready.
  const revealAudioOnlySource = useCallback(() => {
    const mimeType = sourceRef.current?.mimeType;
    if (!revealsWithoutFirstFrame(mimeType) && !isSoundOnlyWebm({ mimeType, videoTracks: player.availableVideoTracks, audioTracks: player.availableAudioTracks })) {
      return;
    }
    safeSetSession((prev) => {
      if (prev.isSurfaceRevealed) {
        return prev;
      }
      playerLog('player.surface_revealed', {
        mediaId: sourceRef.current?.mediaId,
        generation: resolveGenRef.current,
      });
      return { ...prev, hasFirstFrame: true, isSurfaceRevealed: true, isLoading: false };
    });
  }, [player, safeSetSession]);

  const markFirstFrameRendered = useCallback(() => {
    if (
      !canAcceptFirstFrameEvent({
        mounted: mountedRef.current,
        loadArmed: loadArmedRef.current,
        armedGeneration: armedGenerationRef.current,
        currentGeneration: resolveGenRef.current,
        activeMediaId: sourceRef.current?.mediaId ?? null,
      })
    ) {
      return;
    }

    const gen = resolveGenRef.current;
    // Sync guard: Strict Mode may re-run updaters; schedule reveal once per gen.
    if (firstFrameAcceptedGenRef.current === gen) {
      return;
    }
    firstFrameAcceptedGenRef.current = gen;

    safeSetSession((prev) => {
      const next = applyFirstFrameAccepted({
        hasFirstFrame: prev.hasFirstFrame,
        isSurfaceRevealed: prev.isSurfaceRevealed,
      });
      if (next.hasFirstFrame === prev.hasFirstFrame) {
        return prev;
      }
      playerLog('player.first_frame', {
        mediaId: sourceRef.current?.mediaId,
        generation: gen,
      });
      return {
        ...prev,
        hasFirstFrame: true,
        // Keep cover opaque; isLoading stays true until composition sync reveal.
        isSurfaceRevealed: false,
        isLoading: true,
      };
    });

    cancelPendingReveal();
    const handle = scheduleCompositionSyncedReveal({
      scheduleFrame: scheduleRevealFrame,
      isStillValid: () =>
        mountedRef.current &&
        loadArmedRef.current &&
        armedGenerationRef.current === gen &&
        resolveGenRef.current === gen &&
        firstFrameAcceptedGenRef.current === gen,
      onReveal: () => {
        revealCancelRef.current = null;
        completeSurfaceReveal();
      },
    });
    revealCancelRef.current = handle.cancel;
  }, [cancelPendingReveal, completeSurfaceReveal, safeSetSession]);

  // Resolve + load when mediaId / retry nonce changes.
  useEffect(() => {
    mountedRef.current = true;
    const gen = ++resolveGenRef.current;
    setResolveGeneration(gen);
    completionEmittedRef.current = false;
    startedEmittedRef.current = false;
    wasPlayingRef.current = false;
    sourceRef.current = null;
    seekPreviewRef.current = null;
    setSeekPreviewSeconds(null);
    seekingRef.current = false;
    volumeRef.current = createInitialVolumeState(1);

    loadArmedRef.current = false;
    armedGenerationRef.current = 0;
    firstFrameAcceptedGenRef.current = 0;
    cancelPendingReveal();
    lastPositionEmitRef.current = 0;
    lastEmittedPositionRef.current = null;
    lastKnownPositionRef.current = 0;
    watchdogRef.current?.dispose();
    watchdogRef.current = new PreparationWatchdog({
      // An online stream waits on the network: its first frame may take longer than a local file's.
      timeoutMs: isStreamMediaId(mediaId) ? STREAM_PREPARATION_TIMEOUT_MS : undefined,
      onTimeout: () => {
        if (gen !== resolveGenRef.current || !mountedRef.current) {
          return;
        }
        applyTerminalError('PREPARATION_TIMEOUT');
      },
    });

    const handed = handOverRef.current;
    handOverRef.current = null;
    if (!mediaId) {
      applyTerminalError('MEDIA_NOT_FOUND');
      return () => {
        watchdogRef.current?.dispose();
      };
    }

    const leave = () => {
      loadArmedRef.current = false;
      armedGenerationRef.current = 0;
      cancelPendingReveal();
      watchdogRef.current?.dispose();
      watchdogRef.current = null;
      if (handOverRef.current) {
        return;
      }
      try {
        player.pause();
      } catch {
        // ignore
      }
    };

    if (handed && handed.source.mediaId === mediaId) {
      // #642: the player is in the middle of this song's first moments. Only what the app knows about it changes.
      sourceRef.current = handed.source;
      lastAssignedUriRef.current = handed.source.uri;
      lastAssignedGenerationRef.current = gen;
      loadArmedRef.current = true;
      armedGenerationRef.current = gen;
      firstFrameAcceptedGenRef.current = gen;
      volumeRef.current = { ...volumeRef.current, volume: sessionRef.current.volume, isMuted: sessionRef.current.isMuted };
      setHandedOverGeneration(gen);
      const playing = player.playing;
      wasPlayingRef.current = playing;
      startedEmittedRef.current = playing;
      if (playing) {
        emitPlaybackEvent({ type: 'playbackStarted', mediaId, at: Date.now() });
      }
      playerLog('player.gapless', { mediaId });
      safeSetSession((prev) => ({
        ...initialPlayerSessionState,
        mediaId,
        displayName: handed.source.displayName,
        phase: 'ready',
        isLoading: false,
        isReady: true,
        hasFirstFrame: true,
        isSurfaceRevealed: true,
        isPlaying: playing,
        durationSeconds: player.duration > 0 ? player.duration : null,
        playbackRate: prev.playbackRate,
        volume: prev.volume,
        isMuted: prev.isMuted,
      }));
      return leave;
    }

    playerLog('player.resolve_started', { mediaId });
    safeSetSession(() => ({
      ...initialPlayerSessionState,
      mediaId,
      isLoading: true,
      hasFirstFrame: false,
      isSurfaceRevealed: false,
      phase: 'resolving',
      playbackRate: DEFAULT_PLAYBACK_RATE,
      volume: 1,
      isMuted: false,
      isCompleted: false,
    }));
    watchdogRef.current.start();

    let cancelled = false;

    (async () => {
      try {
        const source = await resolvePlaybackSource(mediaId);
        if (cancelled || gen !== resolveGenRef.current || !mountedRef.current) {
          return;
        }
        sourceRef.current = source;
        safeSetSession((prev) => ({
          ...prev,
          mediaId: source.mediaId,
          displayName: source.displayName,
          phase: 'preparing',
          isLoading: true,
          hasFirstFrame: false,
          isSurfaceRevealed: false,
          error: null,
          errorMessage: null,
          playbackRate: DEFAULT_PLAYBACK_RATE,
          volume: volumeRef.current.volume,
          isMuted: volumeRef.current.isMuted,
          isCompleted: false,
          positionSeconds: 0,
          durationSeconds: null,
        }));

        const shouldReplace = shouldAssignPlaybackSource({
          nextUri: source.uri,
          lastAssignedUri: lastAssignedUriRef.current,
          generation: gen,
          lastAssignedGeneration: lastAssignedGenerationRef.current,
        });
        if (shouldReplace) {
          await player.replaceAsync({
            uri: source.uri,
            // A local file is recognised by its content; an online stream says what it is (F17).
            contentType: source.contentType ?? 'auto',
            ...(source.headers && Object.keys(source.headers).length > 0 ? { headers: source.headers } : null),
            // Shown by the media notification when background play is on.
            metadata: nowPlayingMetadata(source.mediaId, source.displayName, source.artworkUrl),
          });
          lastAssignedUriRef.current = source.uri;
          lastAssignedGenerationRef.current = gen;
        }
        try {
          controller.setPlaybackRate(DEFAULT_PLAYBACK_RATE);
          controller.setVolume(volumeRef.current.volume);
          controller.setMuted(volumeRef.current.isMuted);
        } catch {
          // ignore
        }

        if (cancelled || gen !== resolveGenRef.current || !mountedRef.current) {
          return;
        }
        loadArmedRef.current = true;
        armedGenerationRef.current = gen;
        try {
          if (player.status === 'readyToPlay') {
            watchdogRef.current?.clear();
            const duration =
              Number.isFinite(player.duration) && player.duration > 0
                ? player.duration
                : null;
            safeSetSession((prev) => ({
              ...prev,
              isReady: true,
              // Keep isLoading until first frame so chrome does not imply pixels.
              isLoading: prev.hasFirstFrame ? false : true,
              phase: 'ready',
              durationSeconds: duration,
              error: null,
              errorMessage: null,
            }));
            revealAudioOnlySource();
          }
        } catch {
          // Native statusChange will follow if status is not yet readable.
        }
      } catch (error) {
        if (cancelled || gen !== resolveGenRef.current || !mountedRef.current) {
          return;
        }
        watchdogRef.current?.clear();
        const code =
          error instanceof PlaybackError
            ? error.code
            : sourceRef.current
              ? 'PLAYER_INIT_FAILED'
              : normalizePlayerError(error).code;
        applyTerminalError(code);
      }
    })();

    return () => {
      cancelled = true;
      leave();
    };
  }, [
    mediaId,
    loadNonce,
    player,
    controller,
    safeSetSession,
    applyTerminalError,
    cancelPendingReveal,
    revealAudioOnlySource,
  ]);

  // Cleanup on unmount / media exit. The position comes from what the player last reported: by the time this runs
  // on unmount, useVideoPlayer has already released the player, whose currentTime then reads 0 — and saving that
  // erased the resume point on every exit.
  useEffect(() => {
    return () => {
      cancelPendingReveal();
      const handed = handOverRef.current;
      const id = handed ? handed.leftId : (sourceRef.current?.mediaId ?? mediaId);
      const position = lastKnownPositionRef.current;
      if (id) {
        emitPlaybackEvent({
          type: 'playerExited',
          mediaId: id,
          positionSeconds: Number.isFinite(position) ? position : 0,
          at: Date.now(),
        });
      }
      playerLog('player.disposed', { mediaId: id ?? undefined });
      if (handed) {
        return;
      }
      try {
        player.pause();
      } catch {
        // ignore
      }
    };
  }, [cancelPendingReveal, mediaId, player]);

  // Faran's packages skip this player from now on (their hooks' cleanups would reach it released). A layout effect's
  // cleanup runs before every passive cleanup of the same commit — so before useVideoPlayer's, which releases it.
  useLayoutEffect(() => () => releasePlayerEngine(player), [player]);

  // Native controller lifetime matches the screen, not media switches.
  useEffect(() => {
    return () => {
      mountedRef.current = false;
      loadArmedRef.current = false;
      cancelPendingReveal();
      watchdogRef.current?.dispose();
      watchdogRef.current = null;
      try {
        controller.dispose();
      } catch {
        // ignore
      }
    };
  }, [cancelPendingReveal, controller, player]);

  // Picture-in-picture: the screen arms it while the video plays; the window's own events say when it is showing.
  const pictureInPictureRef = useRef<PictureInPictureState>({ armed: false, active: false });

  const pauseForBackground = useCallback(
    (reason: 'background' | 'activity_stopped') => {
      if (!mountedRef.current) {
        return;
      }
      const wasPlaying = sessionRef.current.isPlaying || player.playing;
      try {
        player.pause();
      } catch {
        // ignore
      }
      if (!wasPlaying) {
        return;
      }
      const id = sourceRef.current?.mediaId;
      const position = Number.isFinite(player.currentTime)
        ? player.currentTime
        : sessionRef.current.positionSeconds;
      playerLog('player.background_pause', {
        mediaId: id ?? undefined,
        reason,
      });
      if (id) {
        emitPlaybackEvent({
          type: 'paused',
          mediaId: id,
          positionSeconds: position,
          at: Date.now(),
        });
      }
      wasPlayingRef.current = false;
      safeSetSession((prev) => ({
        ...prev,
        isPlaying: false,
      }));
    },
    [player, safeSetSession],
  );

  // Background / screen-lock → pause, unless the video moves into a PiP window; foreground → no autoplay.
  useEffect(() => {
    const onChange = (next: AppStateStatus) => {
      if (!mountedRef.current) {
        return;
      }
      const decision = decideAppLifecycleAction({
        nextState: next,
        isPlaying: sessionRef.current.isPlaying,
        pictureInPicture: pictureInPictureRef.current,
        backgroundPlayback: backgroundPlaybackRef.current,
      });
      if (decision.action === 'background_pause') {
        pauseForBackground('background');
      }
      // continue_in_background: the media notification's service keeps the sound going.
      // await_picture_in_picture: keeps playing into the PiP window; the activity stopping (below) ends it otherwise.
      // foreground_no_autoplay: intentionally no play()
    };

    const sub = AppState.addEventListener('change', onChange);
    return () => {
      sub.remove();
    };
  }, [pauseForBackground]);

  // No one can see the video any more (PiP dismissed, no PiP window opened, screen off): stop it.
  useEffect(
    () =>
      subscribeActivityStopped((event) => {
        if (!mountedRef.current) {
          return;
        }
        const playing = sessionRef.current.isPlaying || player.playing;
        const pictureInPictureEnded =
          Boolean(event?.inPictureInPicture) ||
          pictureInPictureRef.current.active ||
          Date.now() - pictureInPictureEndedAtRef.current < PIP_DISMISS_STOP_WINDOW_MS;
        const decision = decideActivityStopped({
          isPlaying: playing,
          backgroundPlayback: backgroundPlaybackRef.current,
          pictureInPictureEnded,
        });
        if (decision === 'pause') {
          pauseForBackground('activity_stopped');
        }
        // A stopped activity shows no PiP window. expo-video's stop event does not come when the window was closed
        // while its view had let go of the player (background play), so the state is cleared here.
        if (pictureInPictureRef.current.active) {
          pictureInPictureRef.current = { ...pictureInPictureRef.current, active: false };
          pictureInPictureEndedAtRef.current = Date.now();
        }
      }),
    [pauseForBackground, player],
  );

  const setPictureInPictureArmed = useCallback((armed: boolean) => {
    pictureInPictureRef.current = { ...pictureInPictureRef.current, armed };
  }, []);

  const onPictureInPictureStart = useCallback(() => {
    pictureInPictureRef.current = { ...pictureInPictureRef.current, active: true };
    playerLog('player.pip_start', { mediaId: sourceRef.current?.mediaId ?? undefined });
  }, []);

  // Expanded → VidoraX is in front again and playback simply continues. Dismissed → the activity stops next, and the
  // listener above pauses.
  const onPictureInPictureStop = useCallback(() => {
    pictureInPictureRef.current = { ...pictureInPictureRef.current, active: false };
    pictureInPictureEndedAtRef.current = Date.now();
    playerLog('player.pip_stop', { mediaId: sourceRef.current?.mediaId ?? undefined });
  }, []);

  // Background play: expo-video's media session and its foreground service while a video is ready and not finished.
  // Reaching the end (or an error) turns them off, which removes the notification; Replay turns them on again.
  // #520 Stop ends it too, until the video plays again.
  // P13 (Faran, after the review): while a TV plays this video, the phone's player waits paused; its notification and
  // lock-screen controls would drive that paused player, not the TV, so they go until the cast ends. The Player's own
  // controls drive the TV meanwhile.
  const [stopped, setStopped] = useState(false);
  const castingHere = useCastStore((state) => isCastingMedia(state, mediaId));
  const backgroundSessionActive =
    backgroundPlayback &&
    session.isReady &&
    !session.isCompleted &&
    session.error == null &&
    !stopped &&
    !castingHere;
  useEffect(() => {
    applyBackgroundPlayback(player, backgroundSessionActive);
  }, [backgroundSessionActive, player]);

  const stop = useCallback(() => {
    controller.pause();
    setStopped(true);
  }, [controller]);
  useEventListener(player, 'playingChange', ({ isPlaying }) => {
    if (isPlaying) {
      setStopped(false);
    }
  });

  useEventListener(player, 'statusChange', ({ status, error }) => {
    if (!mountedRef.current) {
      return;
    }
    if (status === 'error') {
      if (!loadArmedRef.current && sourceRef.current == null) {
        return;
      }
      watchdogRef.current?.clear();
      // An online stream's refused link or lost network gets its own message (and Retry for the network).
      const code =
        (sourceRef.current?.remote ? classifyStreamError(error) : null) ?? classifyNativePlayerError(error);
      applyTerminalError(code);
      return;
    }
    if (
      !isCurrentPlayerSession({
        mounted: mountedRef.current,
        loadArmed: loadArmedRef.current,
        capturedGeneration: resolveGenRef.current,
        currentGeneration: resolveGenRef.current,
        activeMediaId: sourceRef.current?.mediaId ?? null,
      })
    ) {
      return;
    }
    if (status === 'readyToPlay') {
      watchdogRef.current?.clear();
      if (hasOnlyUndecodableVideo(player.availableVideoTracks)) {
        playerLog('player.undecodable_video', { mediaId: sourceRef.current?.mediaId });
        applyTerminalError('UNSUPPORTED_MEDIA');
        return;
      }
      if (
        hasNothingToPlay({
          remote: sourceRef.current?.remote === true,
          mimeType: sourceRef.current?.mimeType,
          videoTracks: player.availableVideoTracks,
          audioTracks: player.availableAudioTracks,
        })
      ) {
        playerLog('player.no_playable_track', { mediaId: sourceRef.current?.mediaId });
        applyTerminalError('UNSUPPORTED_MEDIA');
        return;
      }
      const duration =
        Number.isFinite(player.duration) && player.duration > 0
          ? player.duration
          : null;
      playerLog('player.ready', {
        mediaId: sourceRef.current?.mediaId,
        duration: duration ?? undefined,
      });
      safeSetSession((prev) => ({
        ...prev,
        isReady: true,
        // Do not treat readyToPlay as first pixels — cover stays until first frame.
        isLoading: prev.hasFirstFrame ? false : true,
        phase: seekingRef.current ? 'seeking' : 'ready',
        durationSeconds: duration,
        error: null,
        errorMessage: null,
      }));
      revealAudioOnlySource();
      return;
    }
    if (status === 'loading') {
      safeSetSession((prev) => ({
        ...prev,
        // After first frame, buffering is chrome-only — keep painted frame visible.
        isLoading: true,
        phase: prev.hasFirstFrame
          ? prev.phase === 'seeking'
            ? 'seeking'
            : 'ready'
          : prev.phase === 'resolving'
            ? 'resolving'
            : 'preparing',
      }));
    }
  });

  useEventListener(player, 'playingChange', ({ isPlaying }) => {
    if (
      handOverRef.current != null ||
      !isCurrentPlayerSession({
        mounted: mountedRef.current,
        loadArmed: loadArmedRef.current,
        capturedGeneration: resolveGenRef.current,
        currentGeneration: resolveGenRef.current,
        activeMediaId: sourceRef.current?.mediaId ?? null,
      })
    ) {
      return;
    }
    const id = sourceRef.current?.mediaId;
    const playing = isPlaying === true;
    safeSetSession((prev) => ({
      ...prev,
      isPlaying: playing,
    }));
    if (playing && id && !startedEmittedRef.current) {
      startedEmittedRef.current = true;
      playerLog('player.play', { mediaId: id });
      emitPlaybackEvent({
        type: 'playbackStarted',
        mediaId: id,
        at: Date.now(),
      });
    }
    if (!playing && id && wasPlayingRef.current) {
      const position = Number.isFinite(player.currentTime)
        ? player.currentTime
        : 0;
      playerLog('player.pause', { mediaId: id });
      emitPlaybackEvent({
        type: 'paused',
        mediaId: id,
        positionSeconds: position,
        at: Date.now(),
      });
    }
    wasPlayingRef.current = playing;
  });

  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    if (
      !isCurrentPlayerSession({
        mounted: mountedRef.current,
        loadArmed: loadArmedRef.current,
        capturedGeneration: resolveGenRef.current,
        currentGeneration: resolveGenRef.current,
        activeMediaId: sourceRef.current?.mediaId ?? null,
      }) ||
      seekingRef.current ||
      handOverRef.current != null
    ) {
      return;
    }
    const duration =
      Number.isFinite(player.duration) && player.duration > 0
        ? player.duration
        : null;
    const position = Number.isFinite(currentTime) ? currentTime : 0;
    lastKnownPositionRef.current = position;
    // expo-video keeps sending timeUpdate while paused: an unchanged position must not re-render the screen
    // (~3×/s) or re-save progress.
    safeSetSession((prev) => {
      const nextDuration = duration ?? prev.durationSeconds;
      // The last update after the end stops a frame short of it: a finished video reads "00:10", not "00:09".
      const shown = prev.isCompleted && nextDuration != null && nextDuration - position < 1 ? nextDuration : position;
      if (prev.positionSeconds === shown && prev.durationSeconds === nextDuration) {
        return prev;
      }
      return { ...prev, positionSeconds: shown, durationSeconds: nextDuration };
    });

    const id = sourceRef.current?.mediaId;
    const now = Date.now();
    if (
      id &&
      now - lastPositionEmitRef.current >= 1000 &&
      position !== lastEmittedPositionRef.current
    ) {
      lastPositionEmitRef.current = now;
      lastEmittedPositionRef.current = position;
      emitPlaybackEvent({
        type: 'positionChanged',
        mediaId: id,
        positionSeconds: position,
        durationSeconds: duration,
        at: now,
      });
    }
  });

  useEventListener(player, 'playToEnd', () => {
    if (
      !isCurrentPlayerSession({
        mounted: mountedRef.current,
        loadArmed: loadArmedRef.current,
        capturedGeneration: resolveGenRef.current,
        currentGeneration: resolveGenRef.current,
        activeMediaId: sourceRef.current?.mediaId ?? null,
      })
    ) {
      return;
    }
    const id = sourceRef.current?.mediaId;
    if (!id || completionEmittedRef.current) {
      return;
    }
    completionEmittedRef.current = true;
    playerLog('player.completed', { mediaId: id });
    safeSetSession((prev) => ({
      ...prev,
      isPlaying: false,
      isCompleted: true,
      positionSeconds:
        prev.durationSeconds != null
          ? prev.durationSeconds
          : prev.positionSeconds,
    }));
    emitPlaybackEvent({
      type: 'completed',
      mediaId: id,
      at: Date.now(),
    });
  });

  const setPlaybackRate = useCallback(
    (rate: number): boolean => {
      const normalized = normalizePlaybackRate(rate);
      if (normalized == null) {
        return false;
      }
      controller.setPlaybackRate(normalized);
      safeSetSession((prev) => ({
        ...prev,
        playbackRate: normalized,
      }));
      return true;
    },
    [controller, safeSetSession],
  );

  const setVolume = useCallback(
    (volume: number): boolean => {
      const next = applyVolumeChange(volumeRef.current, volume);
      if (!next) {
        return false;
      }
      volumeRef.current = next;
      controller.setVolume(next.volume);
      controller.setMuted(next.isMuted);
      safeSetSession((prev) => ({
        ...prev,
        volume: next.volume,
        isMuted: next.isMuted,
      }));
      return true;
    },
    [controller, safeSetSession],
  );

  const mute = useCallback(() => {
    const next = applyMute(volumeRef.current);
    volumeRef.current = next;
    controller.setMuted(true);
    safeSetSession((prev) => ({
      ...prev,
      isMuted: true,
      volume: next.volume,
    }));
  }, [controller, safeSetSession]);

  const unmute = useCallback(() => {
    const next = applyUnmute(volumeRef.current);
    volumeRef.current = next;
    controller.setVolume(next.volume);
    controller.setMuted(false);
    safeSetSession((prev) => ({
      ...prev,
      isMuted: false,
      volume: next.volume,
    }));
  }, [controller, safeSetSession]);

  const toggleMute = useCallback(() => {
    if (volumeRef.current.isMuted || volumeRef.current.volume === 0) {
      unmute();
    } else {
      mute();
    }
  }, [mute, unmute]);

  const replay = useCallback(() => {
    completionEmittedRef.current = false;
    safeSetSession((prev) => ({
      ...prev,
      isCompleted: false,
      positionSeconds: 0,
      error: null,
      errorMessage: null,
    }));
    controller.seekTo(0);
    controller.play();
  }, [controller, safeSetSession]);

  const retry = useCallback(() => {
    if (!mediaId) {
      return;
    }
    playerLog('player.retry', { mediaId });
    completionEmittedRef.current = false;
    startedEmittedRef.current = false;
    setLoadNonce((n) => n + 1);
  }, [mediaId]);

  const handOver = useCallback((source: PlaybackSource) => {
    const id = sourceRef.current?.mediaId ?? null;
    if (id && !completionEmittedRef.current) {
      completionEmittedRef.current = true;
      playerLog('player.completed', { mediaId: id });
      emitPlaybackEvent({ type: 'completed', mediaId: id, at: Date.now() });
    }
    lastKnownPositionRef.current = sessionRef.current.durationSeconds ?? lastKnownPositionRef.current;
    handOverRef.current = { source, leftId: id };
  }, []);

  const beginSeekPreview = useCallback(
    (seconds: number) => {
      seekingRef.current = true;
      seekPreviewRef.current = seconds;
      setSeekPreviewSeconds(seconds);
      safeSetSession((prev) => ({
        ...prev,
        isSeeking: true,
        phase: 'seeking',
        isCompleted: false,
      }));
    },
    [safeSetSession],
  );

  const updateSeekPreview = useCallback((seconds: number) => {
    if (!seekingRef.current) {
      return;
    }
    seekPreviewRef.current = seconds;
    setSeekPreviewSeconds(seconds);
  }, []);

  const commitSeekPreview = useCallback(() => {
    const target = seekPreviewRef.current;
    seekingRef.current = false;
    seekPreviewRef.current = null;
    setSeekPreviewSeconds(null);
    if (target != null) {
      controller.seekTo(target);
      playerLog('player.seek', {
        mediaId: sourceRef.current?.mediaId,
        position: Math.floor(target),
      });
      safeSetSession((prev) => ({
        ...prev,
        positionSeconds: target,
        isSeeking: false,
        phase: prev.isReady ? 'ready' : prev.phase,
      }));
    } else {
      safeSetSession((prev) => ({
        ...prev,
        isSeeking: false,
        phase: prev.isReady ? 'ready' : prev.phase,
      }));
    }
  }, [controller, safeSetSession]);

  const cancelSeekPreview = useCallback(() => {
    seekingRef.current = false;
    seekPreviewRef.current = null;
    setSeekPreviewSeconds(null);
    safeSetSession((prev) => ({
      ...prev,
      isSeeking: false,
      phase: prev.isReady ? 'ready' : prev.phase,
    }));
  }, [safeSetSession]);

  return {
    session,
    controller,
    player,
    resolveGeneration,
    markFirstFrameRendered,
    seekPreviewSeconds,
    beginSeekPreview,
    updateSeekPreview,
    commitSeekPreview,
    cancelSeekPreview,
    setPlaybackRate,
    setVolume,
    mute,
    unmute,
    toggleMute,
    replay,
    stop,
    retry,
    handOver,
    handedOver: handedOverGeneration === resolveGeneration,
    setPictureInPictureArmed,
    onPictureInPictureStart,
    onPictureInPictureStop,
  };
}

export { SEEK_STEP_SECONDS };

/** expo-video keeps playing and shows the media notification (its playback service) only while both are on. */
function applyBackgroundPlayback(player: { staysActiveInBackground: boolean; showNowPlayingNotification: boolean }, active: boolean): void {
  try {
    player.staysActiveInBackground = active;
    player.showNowPlayingNotification = active;
  } catch {
    // A released player: nothing to keep alive.
  }
}

/** A stop this soon after the PiP window closed is that window being dismissed (which pauses). */
const PIP_DISMISS_STOP_WINDOW_MS = 2_000;
