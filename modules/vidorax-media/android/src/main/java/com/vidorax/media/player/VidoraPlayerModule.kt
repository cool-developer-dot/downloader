package com.vidorax.media.player

import android.app.Activity
import android.app.KeyguardManager
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.net.Uri
import android.os.Build
import android.view.WindowManager
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import com.vidorax.media.dlna.HomeNetwork
import com.vidorax.media.dlna.MediaServerEntry
import com.vidorax.media.widget.MusicWidget
import com.vidorax.media.widget.MusicWidgetPress
import com.vidorax.media.widget.MusicWidgetProvider
import com.vidorax.media.widget.MusicWidgetSong
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.video.player.VideoPlayer
import expo.modules.video.player.VideoPlayerHooks
import expo.modules.video.records.VideoSource
import java.lang.ref.WeakReference
import java.util.WeakHashMap

/**
 * The `VidoraPlayer` Expo module: Faran's Player packages (P14–P19) reach expo-video's ExoPlayer through it — what
 * expo-video's JavaScript API cannot set. Its contract is modules/vidorax-media/src/VidoraPlayer.types.ts.
 *
 * JavaScript passes its expo-video `VideoPlayer` (a shared object) to each call; every call runs on the main thread,
 * where ExoPlayer lives. A player that has been released is ignored (its ExoPlayer refuses calls).
 *
 * The module also registers the hooks scripts/patch-expo-video.js adds to expo-video (VideoPlayerHooks): each media
 * session of a player controls a [QueueSessionPlayer], which hands "next" / "previous" to JavaScript.
 */
@OptIn(UnstableApi::class)
class VidoraPlayerModule : Module() {
  private val context: Context?
    get() = appContext.reactContext?.applicationContext

  /** One session player per expo-video player (its basic session and the playback service's share it). */
  private val sessionPlayers = WeakHashMap<VideoPlayer, QueueSessionPlayer>()

  /** P18: each player's sleep-timer / daily-limit countdown. */
  private val deadlines = WeakHashMap<VideoPlayer, PlaybackDeadline>()

  /** P19: each player's Android audio effects (bound to its audio session). */
  private val effects = WeakHashMap<VideoPlayer, AudioEffectsHost>()

  /** #642: each player's song waiting behind the one that plays. */
  private val gapless = WeakHashMap<VideoPlayer, GaplessNext>()

  private fun home(): Context = context ?: throw expo.modules.kotlin.exception.Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("VidoraPlayer")

    Events(ON_QUEUE_COMMAND, ON_PLAYBACK_DEADLINE, ON_GAPLESS_ADVANCE)

    OnCreate {
      // P17 / P19: every new player's audio sink runs a VidoraAudioProcessor first (its own instance).
      VideoPlayerHooks.audioProcessors = { arrayOf(VidoraAudioProcessor()) }
      VideoPlayerHooks.sessionPlayerFactory = { owner, exo ->
        sessionPlayers.getOrPut(owner) {
          QueueSessionPlayer(exo) { command -> runCatching { sendEvent(ON_QUEUE_COMMAND, mapOf("command" to command)) } }
        }
      }
      // #660: whatever an earlier run left on the music widget is not playing now.
      context?.let { runCatching { MusicWidget.idle(it) } }
      // P15 / P18 / P19: what the module kept for a player goes with it (main thread, before its ExoPlayer is released).
      VideoPlayerHooks.onRelease = { owner -> release(owner) }
    }

    OnDestroy {
      context?.let { runCatching { MusicWidget.idle(it) } }
      VideoPlayerHooks.audioProcessors = null
      VideoPlayerHooks.sessionPlayerFactory = null
      VideoPlayerHooks.onRelease = null
      sessionPlayers.clear()
      deadlines.values.forEach { it.cancel() }
      deadlines.clear()
      effects.values.forEach { it.releaseAll() }
      effects.clear()
      gapless.values.forEach { it.release() }
      gapless.clear()
    }

    // #642 Gapless Playback: the next song waits inside this player (null takes it out). True while one waits.
    AsyncFunction("setGaplessNext") { player: VideoPlayer, source: VideoSource?, mediaId: String? ->
      val host = context ?: return@AsyncFunction false
      if (source == null && gapless[player] == null) return@AsyncFunction false
      gapless.getOrPut(player) {
        GaplessNext(player) { id -> runCatching { sendEvent(ON_GAPLESS_ADVANCE, mapOf("mediaId" to id)) } }
      }.set(host, source, mediaId)
    }.runOnQueue(Queues.MAIN)

    // #660 Music widget: the song open in this player, or null for both once none is.
    AsyncFunction("setMusicWidget") { player: VideoPlayer?, song: MusicWidgetRecord? ->
      val host = context ?: return@AsyncFunction
      if (player == null || song == null) {
        MusicWidget.idle(host)
        return@AsyncFunction
      }
      val target = WeakReference(player)
      MusicWidget.onPress = { press ->
        when (press) {
          MusicWidgetPress.PLAY_PAUSE -> target.get()?.let { runCatching { Util.handlePlayPauseButtonAction(it.player) } }
          MusicWidgetPress.NEXT -> runCatching { sendEvent(ON_QUEUE_COMMAND, mapOf("command" to "next")) }
          MusicWidgetPress.PREVIOUS -> runCatching { sendEvent(ON_QUEUE_COMMAND, mapOf("command" to "previous")) }
        }
      }
      MusicWidget.show(host, song.toSong())
    }.runOnQueue(Queues.MAIN)

    // The song the widget names now (its media id), and taking it off once the song is deleted or made private.
    Function("getMusicWidgetSong") { context?.let { MusicWidget.last(it)?.id } }
    AsyncFunction("clearMusicWidget") { context?.let { MusicWidget.show(it, null) } }.runOnQueue(Queues.MAIN)

    // Android's own "Add to home screen" question; false when this launcher has none.
    AsyncFunction("addMusicWidget") {
      val host = context ?: return@AsyncFunction false
      val manager = AppWidgetManager.getInstance(host)
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || manager == null || !manager.isRequestPinAppWidgetSupported) return@AsyncFunction false
      manager.requestPinAppWidget(ComponentName(host, MusicWidgetProvider::class.java), null, null)
    }.runOnQueue(Queues.MAIN)

    // #650 Waveform: the loudness along a file, 0–1.
    AsyncFunction("readWaveform") Coroutine { uri: String, points: Int ->
      val host = context ?: throw expo.modules.kotlin.exception.Exceptions.ReactContextLost()
      Waveform.read(host, Uri.parse(uri), points.coerceIn(20, 1_000))
    }

    // #665 DLNA / UPnP: the home network's media servers, a folder of one, and the address a file of it plays from.
    AsyncFunction("findMediaServers") Coroutine { ->
      HomeNetwork.find(home()).map { mapOf("id" to it.id, "name" to it.name, "control" to it.control.toString(), "service" to it.service) }
    }
    AsyncFunction("browseMediaServer") Coroutine { control: String, service: String, folder: String, start: Int ->
      val page = HomeNetwork.browse(home(), control, service, folder, start)
      mapOf("entries" to page.entries.map { it.toJs() }, "next" to page.next)
    }
    AsyncFunction("openMediaServerFile") Coroutine { url: String, mimeType: String -> HomeNetwork.open(home(), url, mimeType) }

    // The guide's Visualizer.
    View(VisualizerView::class) {
      Prop("player") { view: VisualizerView, player: VideoPlayer? -> view.setPlayer(player) }
      Prop("playing") { view: VisualizerView, playing: Boolean -> view.playing = playing }
      Prop("barColor") { view: VisualizerView, color: Int -> view.setBarColor(color) }
    }

    // P19 #555 mono, #556 balance, #557 night mode, #558 normalization, #548 volume boost (the player's PCM).
    AsyncFunction("setSoundShaping") {
      player: VideoPlayer, mono: Boolean, balance: Double, nightMode: Boolean, normalize: Boolean, boostPercent: Int ->
      player.audioProcessor()?.shaper?.settings = SoundShaper.Settings(
        mono = mono,
        balance = balance.toFloat().coerceIn(-1f, 1f),
        nightMode = nightMode,
        normalize = normalize,
        boost = SoundShaper.boostGain(boostPercent),
      )
    }.runOnQueue(Queues.MAIN)

    // P19 #549 equalizer (device bands, millibels), #551 bass boost, #552 virtualizer (0–1000).
    AsyncFunction("setAudioEffects") {
      player: VideoPlayer, eqEnabled: Boolean, bandLevelsMb: List<Int>, bassStrength: Int, virtualizerStrength: Int ->
      effectsFor(player).apply(AudioEffectsHost.Settings(eqEnabled, bandLevelsMb, bassStrength, virtualizerStrength))
    }.runOnQueue(Queues.MAIN)

    // P19: the device's equalizer bands and which effects exist.
    AsyncFunction("describeAudioEffects") { player: VideoPlayer -> effectsFor(player).describe() }.runOnQueue(Queues.MAIN)

    // P18 #644 / #730: the player fades out and pauses `inMs` from now (null cancels); then onPlaybackDeadline.
    AsyncFunction("setPlaybackDeadline") { player: VideoPlayer, inMs: Double?, fadeMs: Int ->
      val deadline = deadlines.getOrPut(player) {
        PlaybackDeadline(player.player) { runCatching { sendEvent(ON_PLAYBACK_DEADLINE, emptyMap<String, Any>()) } }
      }
      deadline.arm(inMs?.toLong(), fadeMs.toLong())
    }.runOnQueue(Queues.MAIN)

    // P14 #670 (stream quality cap) and P17 #574 (Audio Only Mode: no video decoding).
    AsyncFunction("setTrackLimits") { player: VideoPlayer, maxLongSide: Int?, videoDisabled: Boolean ->
      val exo = player.player
      val limits = PlayerTrackLimits.of(maxLongSide, videoDisabled)
      exo.trackSelectionParameters = limits.applyTo(exo.trackSelectionParameters)
    }.runOnQueue(Queues.MAIN)

    // P14 #670: what the stream plays now, for "Auto · 720p now" (null before the first video format is known).
    AsyncFunction("getPlayingVideoSize") { player: VideoPlayer, promise: Promise ->
      val format = player.player.videoFormat
      if (format == null || format.width <= 0 || format.height <= 0) {
        promise.resolve(null)
      } else {
        promise.resolve(mapOf("width" to format.width, "height" to format.height, "bitrate" to format.bitrate))
      }
    }.runOnQueue(Queues.MAIN)

    // P15 #661 / #701: what the media session's ⏮ / ⏭ (headset double press, remotes, the notification) may do.
    AsyncFunction("setQueueNavigation") { player: VideoPlayer, enabled: Boolean, hasNext: Boolean, hasPrevious: Boolean ->
      sessionPlayers[player]?.setNavigation(QueueNavigation(enabled, hasNext, hasPrevious))
    }.runOnQueue(Queues.MAIN)

    // P17 #554: the sound later (+) or earlier (−) than the picture, in ms, kept the same in real time at any speed.
    AsyncFunction("setAudioDelay") { player: VideoPlayer, delayMs: Int, speed: Double ->
      player.audioProcessor()?.setDelay(delayMs, speed.toFloat())
    }.runOnQueue(Queues.MAIN)

    // P15 #560: pause when the sound would move to the speaker (headphones unplugged, Bluetooth disconnected).
    AsyncFunction("setPauseWhenAudioBecomesNoisy") { player: VideoPlayer, enabled: Boolean ->
      player.player.setHandleAudioBecomingNoisy(enabled)
    }.runOnQueue(Queues.MAIN)

    // P15 #703: the app's window shows over the lock screen (only while the Player is in front; see the JS side).
    AsyncFunction("setShowWhenLocked") { show: Boolean ->
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      LockScreen.setShowWhenLocked(activity, show)
      true
    }.runOnQueue(Queues.MAIN)

    // P15 #703: whether the phone is locked (the keyguard is up), so leaving the Player asks for the unlock first.
    AsyncFunction("isDeviceLocked") {
      LockScreen.keyguard(context)?.isKeyguardLocked == true
    }.runOnQueue(Queues.MAIN)

    // P15 #703: asks the user to unlock (PIN, pattern, fingerprint); true once the phone is unlocked.
    AsyncFunction("requestUnlock") { promise: Promise ->
      val activity = appContext.currentActivity
      val keyguard = LockScreen.keyguard(context)
      if (activity == null || keyguard == null || !keyguard.isKeyguardLocked) {
        promise.resolve(keyguard?.isKeyguardLocked != true)
        return@AsyncFunction
      }
      LockScreen.requestUnlock(activity, keyguard) { unlocked -> promise.resolve(unlocked) }
    }.runOnQueue(Queues.MAIN)
  }

  /** Everything kept for a player (effects, countdown, session player): expo-video is releasing it. Main thread. */
  private fun release(player: VideoPlayer) {
    effects.remove(player)?.releaseAll()
    deadlines.remove(player)?.cancel()
    sessionPlayers.remove(player)
    gapless.remove(player)?.release()
  }

  /** The effects host for the player's current audio session (a new session gets new effects). */
  private fun effectsFor(player: VideoPlayer): AudioEffectsHost {
    val session = player.player.audioSessionId
    val current = effects[player]
    if (current != null && current.sessionId == session) return current
    current?.releaseAll()
    return AudioEffectsHost(session).also { effects[player] = it }
  }

  companion object {
    const val ON_QUEUE_COMMAND = "onQueueCommand"
    const val ON_PLAYBACK_DEADLINE = "onPlaybackDeadline"
    const val ON_GAPLESS_ADVANCE = "onGaplessAdvance"
  }
}

/** #660: the song as JavaScript sends it; `art` is a file:// uri of the app's cache. */
internal data class MusicWidgetRecord(
  @Field val id: String = "",
  @Field val title: String = "",
  @Field val artist: String? = null,
  @Field val art: String? = null,
  @Field val playing: Boolean = false,
  @Field val hasNext: Boolean = false,
  @Field val hasPrevious: Boolean = false,
) : Record {
  fun toSong() = MusicWidgetSong(id, title, artist, art?.let { Uri.parse(it).path }, playing, hasNext, hasPrevious)
}

/** This player's VidoraAudioProcessor; null for a player built before the module registered its hook. */
@OptIn(UnstableApi::class)
internal fun VideoPlayer.audioProcessor(): VidoraAudioProcessor? =
  extraAudioProcessors.firstNotNullOfOrNull { it as? VidoraAudioProcessor }

/** P15 #703: showing over the lock screen, and asking for the unlock. Main thread. */
internal object LockScreen {
  fun keyguard(context: Context?): KeyguardManager? =
    context?.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager

  @Suppress("DEPRECATION")
  fun setShowWhenLocked(activity: Activity, show: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      activity.setShowWhenLocked(show)
    } else if (show) {
      activity.window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED)
    } else {
      activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED)
    }
  }

  fun requestUnlock(activity: Activity, keyguard: KeyguardManager, done: (Boolean) -> Unit) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      // No dismiss request before Android 8: stop showing over the lock screen, so the system asks for the unlock.
      setShowWhenLocked(activity, false)
      done(false)
      return
    }
    keyguard.requestDismissKeyguard(
      activity,
      object : KeyguardManager.KeyguardDismissCallback() {
        override fun onDismissSucceeded() = done(true)
        override fun onDismissCancelled() = done(false)
        override fun onDismissError() = done(false)
      },
    )
  }
}

private fun MediaServerEntry.toJs(): Map<String, Any?> = mapOf(
  "id" to id,
  "title" to title,
  "url" to url,
  "mimeType" to mimeType,
  "sizeBytes" to sizeBytes?.toDouble(),
  "durationMs" to durationMs?.toDouble(),
  "artist" to artist,
)
