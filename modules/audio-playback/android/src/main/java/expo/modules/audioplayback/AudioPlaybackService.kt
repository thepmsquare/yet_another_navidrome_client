package expo.modules.audioplayback

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import androidx.media3.session.MediaSessionService
import androidx.media3.session.MediaNotification
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Binder
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.media3.common.AudioAttributes as Media3AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.CommandButton
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaStyleNotificationHelper
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import com.bumptech.glide.Glide
import com.bumptech.glide.load.model.GlideUrl
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume

@OptIn(UnstableApi::class)
class AudioPlaybackService : MediaSessionService() {

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? {
    return mediaSession
  }

  override fun onUpdateNotification(session: MediaSession, startInForegroundRequired: Boolean) {
    if (!hasActiveMedia()) {
      stopForegroundService()
      return
    }
    if (startInForegroundRequired && !isForegroundServiceStarted) {
      startAsForegroundService()
    } else {
      updateNotification()
    }
  }

  interface PlaybackEventListener {
    fun onPlaybackStateChanged(status: Map<String, Any?>)
    fun onTrackEnded()
    fun onNextTrack()
    fun onPreviousTrack()
    fun onPlaybackError(errorCode: String, message: String)
    fun onRepeatModeChanged(mode: String)
    fun onPlaybackStopped()
    fun onMediaItemTransition(index: Int, mediaId: String)
    fun onSleepTimerExpired()
  }

  inner class LocalBinder : Binder() {
    fun getService(): AudioPlaybackService = this@AudioPlaybackService
  }

  private val binder = LocalBinder()
  private var player: ExoPlayer? = null
  private var forwardingPlayer: ForwardingPlayer? = null
  private var mediaSession: MediaSession? = null
  private var notificationManager: NotificationManager? = null
  private val mainHandler = Handler(Looper.getMainLooper())
  private var lastKnownPositionSeconds: Double = 0.0

  private var currentTitle: String = ""
  private var currentArtist: String = ""
  private var currentAlbum: String = ""
  @Volatile private var currentArtworkUrl: String? = null
  @Volatile private var currentArtworkBitmap: Bitmap? = null
  private var artworkLoadJob: Job? = null
  private val autoCacheJobs = ConcurrentHashMap<String, Job>()
  private val coverArtLocks = ConcurrentHashMap<String, Any>()
  private var currentRepeatMode: String = "off"
  private var currentPlaybackSpeed: Float = 1.0f

  private val scope = CoroutineScope(Dispatchers.IO + Job())
  private var mediaActionReceiver: BroadcastReceiver? = null

  private var eventListener: PlaybackEventListener? = null
  private var isForegroundServiceStarted = false
  private var progressRunnable: Runnable? = null
  private var lastActiveMediaId: String? = null
  private var lastActiveMediaIndex: Int = -1
  private val completedTracks = java.util.Collections.synchronizedList(mutableListOf<Map<String, Any>>())
  private val pendingAutoCacheTracks = java.util.Collections.synchronizedList(mutableListOf<Map<String, Any>>())
  private val pendingNativeLogs = java.util.Collections.synchronizedList(mutableListOf<Map<String, Any>>())
  private val maxPendingNativeLogs = 100

  private fun recordNativeLog(
    level: String,
    tag: String,
    message: String,
    details: String? = null
  ) {
    val entry = mutableMapOf<String, Any>(
      "timestamp" to System.currentTimeMillis(),
      "level" to level,
      "tag" to tag,
      "message" to message
    )
    if (!details.isNullOrEmpty()) {
      entry["details"] = details
    }
    synchronized(pendingNativeLogs) {
      pendingNativeLogs.add(entry)
      while (pendingNativeLogs.size > maxPendingNativeLogs) {
        pendingNativeLogs.removeAt(0)
      }
    }
  }
  private val mediaStreamUrls = java.util.Collections.synchronizedMap(mutableMapOf<String, String>())
  private val mediaSuffixes = java.util.Collections.synchronizedMap(mutableMapOf<String, String>())
  private val mediaArtworkUrls = java.util.Collections.synchronizedMap(mutableMapOf<String, String>())
  private val mediaCoverArtIds = java.util.Collections.synchronizedMap(mutableMapOf<String, String>())
  private var isSleepTimerActive = false
  private var sleepTimerTargetElapsedRealtime: Long = 0L
  private var sleepTimerFadeDurationMs: Long = 0L
  private var sleepTimerPendingIntent: PendingIntent? = null
  private var baseVolume: Float = 1.0f
  private val sleepTimerRunnable = Runnable {
    handleSleepTimerExpired()
  }
  private val sleepTimerFadeStartRunnable = Runnable {
    startSleepTimerFade()
  }
  private val sleepTimerFadeStepRunnable = object : Runnable {
    override fun run() {
      if (!isSleepTimerActive || sleepTimerFadeDurationMs <= 0L) return
      val remainingMs = sleepTimerTargetElapsedRealtime - SystemClock.elapsedRealtime()
      if (remainingMs <= 0L) {
        player?.volume = 0f
      } else {
        val fraction = (remainingMs.toFloat() / sleepTimerFadeDurationMs.toFloat()).coerceIn(0f, 1f)
        player?.volume = baseVolume * fraction
        mainHandler.postDelayed(this, 100L)
      }
    }
  }

  private fun startSleepTimerFade() {
    mainHandler.removeCallbacks(sleepTimerFadeStepRunnable)
    sleepTimerFadeStepRunnable.run()
  }

  private fun startProgressUpdates() {
    stopProgressUpdates()
    val runnable = object : Runnable {
      override fun run() {
        val p = player
        if (p != null && p.isPlaying) {
          eventListener?.onPlaybackStateChanged(getPlaybackStatusMap())
          mainHandler.postDelayed(this, 1000L)
        }
      }
    }
    progressRunnable = runnable
    mainHandler.post(runnable)
  }

  private fun stopProgressUpdates() {
    progressRunnable?.let {
      mainHandler.removeCallbacks(it)
    }
    progressRunnable = null
  }

  companion object {
    const val CHANNEL_ID = "audio_playback_channel"
    const val NOTIFICATION_ID = 1001
    const val ACTION_PREV = "expo.modules.audioplayback.ACTION_PREV"
    const val ACTION_PLAY_PAUSE = "expo.modules.audioplayback.ACTION_PLAY_PAUSE"
    const val ACTION_NEXT = "expo.modules.audioplayback.ACTION_NEXT"
    const val ACTION_STOP = "expo.modules.audioplayback.ACTION_STOP"
    const val ACTION_REPEAT = "expo.modules.audioplayback.ACTION_REPEAT"
    const val ACTION_SLEEP_TIMER = "expo.modules.audioplayback.ACTION_SLEEP_TIMER"
    const val REQUEST_CODE_SLEEP_TIMER = 2001
    const val TAG = "AudioPlaybackService"
    const val MAX_ARTWORK_SIZE = 512
    const val PREFS_NAME = "audio_playback_prefs"
    const val PREF_STOP_ON_APP_DISMISSED = "stop_on_app_dismissed"
    const val PREF_AUTO_CACHE_ENABLED = "auto_cache_enabled"
    const val PREF_DOWNLOAD_WIFI_ONLY = "download_wifi_only"

    private var instance: AudioPlaybackService? = null

    fun getInstance(): AudioPlaybackService? = instance

    fun startService(context: Context) {
      val intent = Intent(context, AudioPlaybackService::class.java)
      try {
        context.startService(intent)
      } catch (e: Exception) {
        android.util.Log.w(TAG, "Failed to start service: ${e.message}")
      }
    }
  }

  override fun onCreate() {
    super.onCreate()
    instance = this
    setupPlayer()
    setupReceiver()
    scope.launch(Dispatchers.IO) {
      try {
        val legacyDir = File(cacheDir, "artwork_cache")
        if (legacyDir.exists()) {
          legacyDir.deleteRecursively()
        }
      } catch (_: Exception) {
        // Ignore legacy cleanup errors
      }
    }
  }

  override fun onBind(intent: Intent?): IBinder? {
    return super.onBind(intent) ?: binder
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    super.onStartCommand(intent, flags, startId)
    when (intent?.action) {
      ACTION_PREV -> handlePrevious()
      ACTION_NEXT -> handleNext()
      ACTION_PLAY_PAUSE -> handlePlayPause()
      ACTION_STOP -> handleStop()
      ACTION_REPEAT -> handleRepeat()
      ACTION_SLEEP_TIMER -> handleSleepTimerExpired()
    }
    return START_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    super.onTaskRemoved(rootIntent)
    val shouldStop = shouldStopOnAppDismissed()
    recordNativeLog("info", "native-player", if (shouldStop) "task removed: stopping playback" else "task removed: keeping playback alive")
    if (shouldStop) {
      stopProgressUpdates()
      val p = player
      p?.stop()
      stopForegroundService()
      stopSelf()
    }
  }

  override fun onDestroy() {
    recordNativeLog("info", "native-player", "playback service destroyed")
    cancelSleepTimerInternal()
    stopProgressUpdates()
    scope.coroutineContext[Job]?.cancel()
    unregisterReceiver()
    releasePlayer()
    instance = null
    super.onDestroy()
  }

  fun setStopOnAppDismissed(stop: Boolean) {
    val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    prefs.edit().putBoolean(PREF_STOP_ON_APP_DISMISSED, stop).apply()
  }

  fun shouldStopOnAppDismissed(): Boolean {
    val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    return prefs.getBoolean(PREF_STOP_ON_APP_DISMISSED, true)
  }

  fun setEventListener(listener: PlaybackEventListener?) {
    this.eventListener = listener
  }

  private fun getSmallIconResId(): Int {
    return try {
      R.drawable.ic_notification
    } catch (_: Exception) {
      val resId = resources.getIdentifier("ic_notification", "drawable", packageName)
      if (resId != 0) resId else applicationInfo.icon
    }
  }

  private fun setupPlayer() {
    if (player != null) return

    createNotificationChannel()

    val audioAttributes = Media3AudioAttributes.Builder()
      .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
      .setUsage(C.USAGE_MEDIA)
      .build()

    val exoPlayer = ExoPlayer.Builder(this)
      .setLooper(Looper.getMainLooper())
      .setAudioAttributes(audioAttributes, true)
      .setHandleAudioBecomingNoisy(true)
      .setWakeMode(C.WAKE_MODE_NETWORK)
      .build()

    exoPlayer.addListener(object : Player.Listener {
      override fun onIsPlayingChanged(isPlaying: Boolean) {
        if (isPlaying) {
          startProgressUpdates()
        } else {
          stopProgressUpdates()
        }
        eventListener?.onPlaybackStateChanged(getPlaybackStatusMap())
        updateNotification()
      }

      override fun onPlaybackStateChanged(playbackState: Int) {
        if (playbackState == Player.STATE_ENDED) {
          stopProgressUpdates()
          val prevId = lastActiveMediaId
          val prevIndex = lastActiveMediaIndex
          if (!prevId.isNullOrEmpty()) {
            completedTracks.add(
              mapOf(
                "mediaId" to prevId,
                "index" to prevIndex,
                "timestamp" to System.currentTimeMillis()
              )
            )
          }
          if (exoPlayer.playWhenReady) {
            exoPlayer.playWhenReady = false
          }
          eventListener?.onTrackEnded()
          mainHandler.post {
            val p = player ?: return@post
            if (p.playbackState == Player.STATE_ENDED && p.mediaItemCount > 0) {
              val firstIdx = p.currentTimeline.getFirstWindowIndex(p.shuffleModeEnabled)
              lastActiveMediaIndex = firstIdx
              lastActiveMediaId = p.getMediaItemAt(firstIdx).mediaId
              p.seekTo(firstIdx, 0L)
              updateNotification()
            }
          }
        }
        eventListener?.onPlaybackStateChanged(getPlaybackStatusMap())
        updateNotification()
      }

      override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
        val p = player ?: return
        val index = p.currentMediaItemIndex
        val mediaId = mediaItem?.mediaId ?: ""

        if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED) {
          lastActiveMediaId = mediaId
          lastActiveMediaIndex = index

          val metadata = mediaItem?.mediaMetadata
          currentTitle = metadata?.title?.toString() ?: ""
          currentArtist = metadata?.artist?.toString() ?: ""
          currentAlbum = metadata?.albumTitle?.toString() ?: ""
          currentArtworkUrl = metadata?.artworkUri?.toString()
          loadOrUpdateArtwork(currentArtworkUrl)
          updateNotification()
          return
        }

        val prevId = lastActiveMediaId
        val prevIndex = lastActiveMediaIndex

        if (!prevId.isNullOrEmpty() && (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO || reason == Player.MEDIA_ITEM_TRANSITION_REASON_SEEK)) {
          if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) {
            completedTracks.add(
              mapOf(
                "mediaId" to prevId,
                "index" to prevIndex,
                "timestamp" to System.currentTimeMillis()
              )
            )
          }
        }

        if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO && mediaId.isNotEmpty()) {
          pendingAutoCacheTracks.add(
            mapOf(
              "mediaId" to mediaId,
              "index" to index,
              "timestamp" to System.currentTimeMillis(),
              "status" to "pending"
            )
          )
          triggerNativeAutoCache(mediaId, mediaItem?.localConfiguration?.uri)
        }

        lastActiveMediaId = mediaId
        lastActiveMediaIndex = index

        val metadata = mediaItem?.mediaMetadata
        currentTitle = metadata?.title?.toString() ?: ""
        currentArtist = metadata?.artist?.toString() ?: ""
        currentAlbum = metadata?.albumTitle?.toString() ?: ""
        currentArtworkUrl = metadata?.artworkUri?.toString()
        loadOrUpdateArtwork(currentArtworkUrl)
        eventListener?.onMediaItemTransition(index, mediaId)
        eventListener?.onPlaybackStateChanged(getPlaybackStatusMap())
      }

      override fun onPositionDiscontinuity(
        oldPosition: Player.PositionInfo,
        newPosition: Player.PositionInfo,
        reason: Int
      ) {
        if (reason == Player.DISCONTINUITY_REASON_AUTO_TRANSITION &&
            player?.repeatMode == Player.REPEAT_MODE_ONE) {
          eventListener?.onPlaybackStateChanged(getPlaybackStatusMap())
        }
      }

      override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
        if (!playWhenReady) {
          val reasonLabel = when (reason) {
            Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY -> "audio_becoming_noisy"
            Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS -> "audio_focus_loss"
            Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM -> "end_of_media_item"
            Player.PLAY_WHEN_READY_CHANGE_REASON_REMOTE -> "remote"
            Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST -> "user_request"
            else -> "reason_$reason"
          }
          if (reason != Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) {
            recordNativeLog("info", "native-player", "playback paused", reasonLabel)
          }
        }
      }

      override fun onPlaybackSuppressionReasonChanged(playbackSuppressionReason: Int) {
        if (playbackSuppressionReason != Player.PLAYBACK_SUPPRESSION_REASON_NONE) {
          val label = when (playbackSuppressionReason) {
            Player.PLAYBACK_SUPPRESSION_REASON_TRANSIENT_AUDIO_FOCUS_LOSS -> "transient_audio_focus_loss"
            Player.PLAYBACK_SUPPRESSION_REASON_UNSUITABLE_AUDIO_ROUTE -> "unsuitable_audio_route"
            else -> "reason_$playbackSuppressionReason"
          }
          recordNativeLog("info", "native-player", "playback suppressed", label)
        }
      }

      override fun onPlayerError(error: PlaybackException) {
        android.util.Log.e(TAG, "Playback error: ${error.errorCodeName}", error)
        recordNativeLog(
          "error",
          "native-player",
          "playback error: ${error.errorCodeName}",
          error.message
        )
        eventListener?.onPlaybackError(
          error.errorCodeName,
          error.message ?: "Playback error occurred"
        )
      }

      override fun onRepeatModeChanged(repeatMode: Int) {
        val modeString = when (repeatMode) {
          Player.REPEAT_MODE_ONE -> "one"
          Player.REPEAT_MODE_ALL -> "all"
          else -> "off"
        }
        if (modeString != currentRepeatMode) {
          currentRepeatMode = modeString
          eventListener?.onRepeatModeChanged(modeString)
          updateSessionCustomLayout()
          updateNotification()
        }
      }
    })

    player = exoPlayer
    notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
  }

  private fun hasActiveMedia(): Boolean {
    val p = player ?: return false
    return p.mediaItemCount > 0 && p.currentMediaItem != null
  }

  private fun ensureMediaSession(): MediaSession? {
    mediaSession?.let { return it }
    val exoPlayer = player ?: return null

    val customPlayer = forwardingPlayer ?: object : ForwardingPlayer(exoPlayer) {
      override fun getAvailableCommands(): Player.Commands {
        return super.getAvailableCommands().buildUpon()
          .add(Player.COMMAND_PLAY_PAUSE)
          .add(Player.COMMAND_SEEK_TO_NEXT)
          .add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
          .add(Player.COMMAND_SEEK_TO_PREVIOUS)
          .add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
          .add(Player.COMMAND_STOP)
          .add(Player.COMMAND_SET_REPEAT_MODE)
          .add(Player.COMMAND_SET_SPEED_AND_PITCH)
          .build()
      }

      override fun isCommandAvailable(command: Int): Boolean {
        return when (command) {
          Player.COMMAND_PLAY_PAUSE,
          Player.COMMAND_SEEK_TO_NEXT,
          Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
          Player.COMMAND_SEEK_TO_PREVIOUS,
          Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
          Player.COMMAND_STOP,
          Player.COMMAND_SET_REPEAT_MODE,
          Player.COMMAND_SET_SPEED_AND_PITCH -> true
          else -> super.isCommandAvailable(command)
        }
      }

      override fun play() {
        playPlayback()
      }

      override fun seekToNext() {
        val p = player
        if (p != null && (p.hasNextMediaItem() || p.repeatMode == Player.REPEAT_MODE_ALL)) {
          super.seekToNext()
        } else {
          eventListener?.onNextTrack()
        }
      }

      override fun seekToNextMediaItem() {
        val p = player
        if (p != null && (p.hasNextMediaItem() || p.repeatMode == Player.REPEAT_MODE_ALL)) {
          super.seekToNextMediaItem()
        } else {
          eventListener?.onNextTrack()
        }
      }

      override fun seekToPrevious() {
        val p = player
        if (p != null && (p.hasPreviousMediaItem() || p.repeatMode == Player.REPEAT_MODE_ALL)) {
          super.seekToPrevious()
        } else {
          eventListener?.onPreviousTrack()
        }
      }

      override fun seekToPreviousMediaItem() {
        val p = player
        if (p != null && (p.hasPreviousMediaItem() || p.repeatMode == Player.REPEAT_MODE_ALL)) {
          super.seekToPreviousMediaItem()
        } else {
          eventListener?.onPreviousTrack()
        }
      }

      override fun stop() {
        super.stop()
        stopPlayback()
      }
    }

    val repeatCommand = SessionCommand(ACTION_REPEAT, Bundle.EMPTY)
    val stopCommand = SessionCommand(ACTION_STOP, Bundle.EMPTY)

    val session = MediaSession.Builder(this, customPlayer)
      .setId("AudioPlaybackSession")
      .setCallback(object : MediaSession.Callback {
        override fun onConnect(
          session: MediaSession,
          controller: MediaSession.ControllerInfo
        ): MediaSession.ConnectionResult {
          val sessionCommands = MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS.buildUpon()
            .add(repeatCommand)
            .add(stopCommand)
            .build()
          val playerCommands = MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS.buildUpon()
            .add(Player.COMMAND_PLAY_PAUSE)
            .add(Player.COMMAND_SEEK_TO_NEXT)
            .add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
            .add(Player.COMMAND_SEEK_TO_PREVIOUS)
            .add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
            .add(Player.COMMAND_STOP)
            .add(Player.COMMAND_SET_REPEAT_MODE)
            .build()
          return MediaSession.ConnectionResult.AcceptedResultBuilder(session)
            .setAvailableSessionCommands(sessionCommands)
            .setAvailablePlayerCommands(playerCommands)
            .build()
        }

        override fun onCustomCommand(
          session: MediaSession,
          controller: MediaSession.ControllerInfo,
          customCommand: SessionCommand,
          args: Bundle
        ): ListenableFuture<SessionResult> {
          when (customCommand.customAction) {
            ACTION_REPEAT -> handleRepeat()
            ACTION_STOP -> handleStop()
          }
          return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
        }
      })
      .build()

    forwardingPlayer = customPlayer
    mediaSession = session
    addSession(session)
    updateSessionCustomLayout()
    return session
  }

  private fun releaseMediaSession() {
    mediaSession?.let {
      try {
        removeSession(it)
        it.release()
      } catch (e: Exception) {
        android.util.Log.w(TAG, "Error releasing mediaSession: ${e.message}")
      }
    }
    mediaSession = null
    forwardingPlayer = null
  }

  private fun updateSessionCustomLayout() {
    val session = mediaSession ?: return
    val repeatIcon = getRepeatIconResId(currentRepeatMode)

    val repeatButton = CommandButton.Builder()
      .setDisplayName(getRepeatModeLabel(currentRepeatMode))
      .setSessionCommand(SessionCommand(ACTION_REPEAT, Bundle.EMPTY))
      .setIconResId(repeatIcon)
      .build()

    val stopButton = CommandButton.Builder()
      .setDisplayName("stop")
      .setSessionCommand(SessionCommand(ACTION_STOP, Bundle.EMPTY))
      .setIconResId(android.R.drawable.ic_menu_close_clear_cancel)
      .build()

    session.setCustomLayout(listOf(repeatButton, stopButton))
  }

  private fun setupReceiver() {
    if (mediaActionReceiver != null) return

    val receiver = object : BroadcastReceiver() {
      override fun onReceive(ctx: Context?, intent: Intent?) {
        when (intent?.action) {
          ACTION_PREV -> handlePrevious()
          ACTION_NEXT -> handleNext()
          ACTION_PLAY_PAUSE -> handlePlayPause()
          ACTION_STOP -> handleStop()
          ACTION_REPEAT -> handleRepeat()
          ACTION_SLEEP_TIMER -> handleSleepTimerExpired()
        }
      }
    }

    val filter = IntentFilter().apply {
      addAction(ACTION_PREV)
      addAction(ACTION_PLAY_PAUSE)
      addAction(ACTION_NEXT)
      addAction(ACTION_STOP)
      addAction(ACTION_REPEAT)
      addAction(ACTION_SLEEP_TIMER)
    }

    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
      } else {
        @Suppress("UnspecifiedRegisterReceiverFlag")
        registerReceiver(receiver, filter)
      }
      mediaActionReceiver = receiver
    } catch (e: Exception) {
      android.util.Log.e(TAG, "Failed to register receiver: ${e.message}", e)
    }
  }

  private fun unregisterReceiver() {
    val receiver = mediaActionReceiver ?: return
    try {
      unregisterReceiver(receiver)
    } catch (e: Exception) {
      android.util.Log.w(TAG, "Failed to unregister receiver: ${e.message}")
    }
    mediaActionReceiver = null
  }

  private fun handlePrevious() {
    mainHandler.post {
      val p = player ?: return@post
      if (p.hasPreviousMediaItem() || p.repeatMode == Player.REPEAT_MODE_ALL) {
        p.seekToPreviousMediaItem()
      } else {
        eventListener?.onPreviousTrack()
      }
    }
  }

  private fun handleNext() {
    mainHandler.post {
      val p = player ?: return@post
      if (p.hasNextMediaItem() || p.repeatMode == Player.REPEAT_MODE_ALL) {
        p.seekToNextMediaItem()
      } else {
        eventListener?.onNextTrack()
      }
    }
  }

  private fun handlePlayPause() {
    mainHandler.post {
      val p = player ?: return@post
      if (p.isPlaying) {
        pausePlayback()
      } else {
        playPlayback()
      }
    }
  }

  private fun handleStop() {
    mainHandler.post {
      stopPlayback()
    }
  }

  private fun handleRepeat() {
    mainHandler.post {
      val newMode = when (currentRepeatMode) {
        "off" -> "all"
        "all" -> "one"
        else -> "off"
      }
      setRepeatMode(newMode)
      eventListener?.onRepeatModeChanged(newMode)
    }
  }

  fun loadOrUpdateArtwork(artworkUrl: String?) {
    artworkLoadJob?.cancel()
    currentArtworkBitmap = null

    if (artworkUrl.isNullOrBlank()) {
      updateNotification()
      return
    }

    val mediaId = player?.currentMediaItem?.mediaId
    val coverArtId = mediaId?.let { mediaCoverArtIds[it] }

    artworkLoadJob = scope.launch {
      try {
        loadArtwork(artworkUrl, coverArtId)
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        android.util.Log.w(TAG, "Failed to load artwork: ${e.message}")
        if (isActive && currentArtworkUrl == artworkUrl) {
          currentArtworkBitmap = null
          mainHandler.post {
            updateNotification()
          }
        }
      }
    }
  }

  private fun buildMediaItem(itemMap: Map<String, Any?>): MediaItem {
    val mediaId = itemMap["mediaId"] as? String ?: ""
    val url = itemMap["url"] as? String ?: ""
    val suffix = itemMap["suffix"] as? String ?: "mp3"
    val title = itemMap["title"] as? String ?: ""
    val artist = itemMap["artist"] as? String ?: ""
    val album = itemMap["album"] as? String ?: ""
    val artworkUrl = itemMap["artworkUrl"] as? String
    val coverArtId = itemMap["coverArtId"] as? String

    if (mediaId.isNotEmpty()) {
      if (url.isNotEmpty()) {
        mediaStreamUrls[mediaId] = url
      }
      mediaSuffixes[mediaId] = suffix
      if (!artworkUrl.isNullOrBlank()) {
        mediaArtworkUrls[mediaId] = artworkUrl
      }
      if (!coverArtId.isNullOrBlank()) {
        mediaCoverArtIds[mediaId] = coverArtId
      }
    }

    val mediaMetadata = MediaMetadata.Builder()
      .setTitle(title.takeIf { it.isNotBlank() })
      .setArtist(artist.takeIf { it.isNotBlank() })
      .setAlbumTitle(album.takeIf { it.isNotBlank() })
      .apply {
        if (!artworkUrl.isNullOrBlank()) {
          setArtworkUri(Uri.parse(artworkUrl))
        }
      }
      .build()

    return MediaItem.Builder()
      .setMediaId(mediaId)
      .setUri(Uri.parse(url))
      .setMediaMetadata(mediaMetadata)
      .build()
  }

  fun loadTrack(
    url: String,
    title: String,
    artist: String,
    album: String,
    artworkUrl: String?,
    playWhenReady: Boolean
  ) {
    val p = player ?: return
    currentTitle = title
    currentArtist = artist
    currentAlbum = album
    currentArtworkUrl = artworkUrl

    val mediaMetadata = MediaMetadata.Builder()
      .setTitle(title.takeIf { it.isNotBlank() })
      .setArtist(artist.takeIf { it.isNotBlank() })
      .setAlbumTitle(album.takeIf { it.isNotBlank() })
      .build()

    val mediaItem = MediaItem.Builder()
      .setUri(Uri.parse(url))
      .setMediaMetadata(mediaMetadata)
      .build()

    ensureMediaSession()
    p.setMediaItem(mediaItem)
    p.setPlaybackSpeed(currentPlaybackSpeed)
    p.prepare()
    lastKnownPositionSeconds = 0.0
    p.playWhenReady = playWhenReady

    loadOrUpdateArtwork(artworkUrl)
  }

  fun setPlaylist(
    items: List<Map<String, Any?>>,
    startIndex: Int,
    initialPositionSeconds: Double
  ) {
    val p = player ?: return
    val mediaItems = items.map { buildMediaItem(it) }
    val validStartIndex = if (startIndex in 0 until mediaItems.size) startIndex else 0
    val startPositionMs = (initialPositionSeconds * 1000).toLong().coerceAtLeast(0L)

    if (mediaItems.isNotEmpty()) {
      ensureMediaSession()
    }
    p.setMediaItems(mediaItems, validStartIndex, startPositionMs)
    p.setPlaybackSpeed(currentPlaybackSpeed)
    p.prepare()
    lastKnownPositionSeconds = 0.0
    p.playWhenReady = true

    val activeItem = mediaItems.getOrNull(validStartIndex)
    lastActiveMediaIndex = validStartIndex
    lastActiveMediaId = activeItem?.mediaId
    completedTracks.clear()
    pendingAutoCacheTracks.clear()
    if (activeItem != null) {
      val meta = activeItem.mediaMetadata
      currentTitle = meta.title?.toString() ?: ""
      currentArtist = meta.artist?.toString() ?: ""
      currentAlbum = meta.albumTitle?.toString() ?: ""
      currentArtworkUrl = meta.artworkUri?.toString()
      loadOrUpdateArtwork(currentArtworkUrl)
    }
    startAsForegroundService()
  }

  fun addPlaylistItem(itemMap: Map<String, Any?>, index: Int? = null) {
    val p = player ?: return
    val mediaItem = buildMediaItem(itemMap)
    if (index != null && index >= 0 && index <= p.mediaItemCount) {
      p.addMediaItem(index, mediaItem)
    } else {
      p.addMediaItem(mediaItem)
    }
  }

  fun removePlaylistItem(index: Int) {
    val p = player ?: return
    if (index in 0 until p.mediaItemCount) {
      p.removeMediaItem(index)
    }
  }

  fun movePlaylistItem(fromIndex: Int, toIndex: Int) {
    val p = player ?: return
    if (fromIndex in 0 until p.mediaItemCount && toIndex in 0 until p.mediaItemCount) {
      p.moveMediaItem(fromIndex, toIndex)
    }
  }

  fun clearPlaylist() {
    val p = player ?: return
    artworkLoadJob?.cancel()
    currentArtworkUrl = null
    currentArtworkBitmap = null
    autoCacheJobs.values.forEach { it.cancel() }
    autoCacheJobs.clear()
    mediaStreamUrls.clear()
    mediaSuffixes.clear()
    mediaArtworkUrls.clear()
    mediaCoverArtIds.clear()
    pendingAutoCacheTracks.clear()
    p.clearMediaItems()
    stopForegroundService()
    releaseMediaSession()
  }

  fun seekToTrack(index: Int, positionSeconds: Double) {
    val p = player ?: return
    if (index in 0 until p.mediaItemCount) {
      lastActiveMediaIndex = index
      lastActiveMediaId = p.getMediaItemAt(index).mediaId
      p.seekTo(index, (positionSeconds * 1000).toLong().coerceAtLeast(0L))
    }
  }

  fun getCompletedTracks(): List<Map<String, Any>> {
    return synchronized(completedTracks) {
      completedTracks.toList()
    }
  }

  fun clearCompletedTracks() {
    synchronized(completedTracks) {
      completedTracks.clear()
    }
  }

  fun getPendingAutoCacheTracks(): List<Map<String, Any>> {
    return synchronized(pendingAutoCacheTracks) {
      pendingAutoCacheTracks.toList()
    }
  }

  fun clearPendingAutoCacheTracks() {
    synchronized(pendingAutoCacheTracks) {
      pendingAutoCacheTracks.clear()
    }
  }

  fun getPendingNativeLogs(): List<Map<String, Any>> {
    return synchronized(pendingNativeLogs) {
      pendingNativeLogs.toList()
    }
  }

  fun clearPendingNativeLogs() {
    synchronized(pendingNativeLogs) {
      pendingNativeLogs.clear()
    }
  }

  fun setAutoCacheEnabled(enabled: Boolean) {
    val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    prefs.edit().putBoolean(PREF_AUTO_CACHE_ENABLED, enabled).apply()
  }

  fun isAutoCacheEnabled(): Boolean {
    val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    return prefs.getBoolean(PREF_AUTO_CACHE_ENABLED, true)
  }

  fun setDownloadWifiOnly(wifiOnly: Boolean) {
    val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    prefs.edit().putBoolean(PREF_DOWNLOAD_WIFI_ONLY, wifiOnly).apply()
  }

  fun shouldDownloadWifiOnly(): Boolean {
    val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    return prefs.getBoolean(PREF_DOWNLOAD_WIFI_ONLY, false)
  }

  fun isWifiConnected(): Boolean {
    val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
    val activeNetwork = cm.activeNetwork ?: return false
    val caps = cm.getNetworkCapabilities(activeNetwork) ?: return false
    return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
  }

  private fun triggerNativeAutoCache(mediaId: String, streamUri: Uri?) {
    if (!isAutoCacheEnabled()) {
      return
    }
    if (shouldDownloadWifiOnly() && !isWifiConnected()) {
      updatePendingAutoCacheStatus(mediaId, "failed", null, 0L)
      return
    }

    val streamUrl = mediaStreamUrls[mediaId] ?: streamUri?.toString() ?: return
    if (streamUrl.startsWith("file://")) {
      updatePendingAutoCacheStatus(mediaId, "completed", streamUrl, 0L)
      return
    }

    val suffix = mediaSuffixes[mediaId] ?: "mp3"

    autoCacheJobs[mediaId]?.cancel()
    val job = scope.launch(Dispatchers.IO) {
      try {
        downloadCoverArtToCacheIfNeeded(mediaId)
        downloadTrackToAutoCache(mediaId, streamUrl, suffix)
      } finally {
        autoCacheJobs.remove(mediaId)
      }
    }
    autoCacheJobs[mediaId] = job
  }

  private fun getCoverFileName(coverArtId: String): String {
    val encoded = URLEncoder.encode(coverArtId, "UTF-8")
      .replace("+", "%20")
      .replace("%21", "!")
      .replace("%27", "'")
      .replace("%28", "(")
      .replace("%29", ")")
      .replace("%7E", "~")
    val safeId = encoded.replace(Regex("[%*:?\"<>|/\\\\]"), "_")
    return "$safeId.jpg"
  }

  private fun downloadCoverArtToCacheIfNeeded(mediaId: String) {
    val coverArtId = mediaCoverArtIds[mediaId] ?: return
    val artworkUrl = mediaArtworkUrls[mediaId] ?: return
    if (!artworkUrl.startsWith("http://") && !artworkUrl.startsWith("https://")) {
      return
    }

    val lock = coverArtLocks.computeIfAbsent(coverArtId) { Any() }
    synchronized(lock) {
      var connection: HttpURLConnection? = null
      var tempFile: File? = null
      try {
        val coverDir = File(filesDir, "cover-cache")
        if (!coverDir.exists()) {
          coverDir.mkdirs()
        }

        val fileName = getCoverFileName(coverArtId)
        val destFile = File(coverDir, fileName)
        if (destFile.exists() && destFile.length() > 0) {
          return
        }

        tempFile = File(coverDir, "$fileName.native-${UUID.randomUUID()}.tmp")
        val url = URL(artworkUrl)
        connection = (url.openConnection() as HttpURLConnection).apply {
          connectTimeout = 10000
          readTimeout = 15000
          instanceFollowRedirects = true
          requestMethod = "GET"
          connect()
        }

        val responseCode = connection.responseCode
        val contentType = connection.contentType?.lowercase() ?: ""
        if (responseCode in 200..299 && contentType.startsWith("image/")) {
          connection.inputStream.use { input ->
            FileOutputStream(tempFile).use { output ->
              input.copyTo(output)
            }
          }
          if (tempFile.exists() && tempFile.length() > 0) {
            if (!tempFile.renameTo(destFile)) {
              tempFile.delete()
            }
          } else {
            tempFile.delete()
          }
        } else {
          try {
            connection.errorStream?.close()
          } catch (_: Exception) {}
          tempFile.delete()
        }
      } catch (e: Exception) {
        android.util.Log.w(TAG, "Native cover art auto-cache error for $mediaId: ${e.message}")
        recordNativeLog("warning", "native-cache", "cover art auto-cache failed", "$mediaId: ${e.message}")
        try {
          tempFile?.delete()
        } catch (_: Exception) {}
      } finally {
        connection?.disconnect()
      }
    }
  }

  private fun downloadTrackToAutoCache(mediaId: String, streamUrl: String, suffix: String) {
    try {
      if (shouldDownloadWifiOnly() && !isWifiConnected()) {
        updatePendingAutoCacheStatus(mediaId, "failed", null, 0L)
        return
      }

      val cacheDir = File(filesDir, "auto-cache")
      if (!cacheDir.exists()) {
        cacheDir.mkdirs()
      }

      val destFile = File(cacheDir, "$mediaId.$suffix")
      if (destFile.exists() && destFile.length() > 0) {
        val destUri = "file://${destFile.absolutePath}"
        updatePendingAutoCacheStatus(mediaId, "completed", destUri, destFile.length())
        return
      }

      val tempFile = File(cacheDir, "$mediaId.$suffix.tmp")
      if (tempFile.exists()) {
        tempFile.delete()
      }

      val url = URL(streamUrl)
      val connection = url.openConnection() as HttpURLConnection
      connection.connectTimeout = 15000
      connection.readTimeout = 30000
      connection.instanceFollowRedirects = true
      connection.requestMethod = "GET"
      connection.connect()

      val responseCode = connection.responseCode
      if (responseCode in 200..299) {
        connection.inputStream.use { input ->
          FileOutputStream(tempFile).use { output ->
            input.copyTo(output)
          }
        }

        if (tempFile.exists() && tempFile.length() > 0) {
          if (destFile.exists()) {
            destFile.delete()
          }
          if (tempFile.renameTo(destFile)) {
            val destUri = "file://${destFile.absolutePath}"
            val sizeBytes = destFile.length()
            updatePendingAutoCacheStatus(mediaId, "completed", destUri, sizeBytes)
            android.util.Log.d(TAG, "Native auto-cache completed for $mediaId ($sizeBytes bytes)")
          } else {
            tempFile.delete()
            updatePendingAutoCacheStatus(mediaId, "failed", null, 0L)
          }
        } else {
          tempFile.delete()
          updatePendingAutoCacheStatus(mediaId, "failed", null, 0L)
        }
      } else {
        tempFile.delete()
        updatePendingAutoCacheStatus(mediaId, "failed", null, 0L)
      }
      connection.disconnect()
    } catch (e: Exception) {
      android.util.Log.w(TAG, "Native auto-cache error for $mediaId: ${e.message}")
      updatePendingAutoCacheStatus(mediaId, "failed", null, 0L)
    }
  }

  private fun updatePendingAutoCacheStatus(mediaId: String, status: String, filePath: String?, sizeBytes: Long) {
    synchronized(pendingAutoCacheTracks) {
      val index = pendingAutoCacheTracks.indexOfLast { it["mediaId"] == mediaId }
      if (index >= 0) {
        val existing = pendingAutoCacheTracks[index].toMutableMap()
        existing["status"] = status
        if (filePath != null) {
          existing["filePath"] = filePath
        }
        if (sizeBytes > 0) {
          existing["fileSizeBytes"] = sizeBytes
        }
        pendingAutoCacheTracks[index] = existing
      }
    }
  }

  fun updatePlaylistItemUri(index: Int, newUrl: String) {
    val p = player ?: return
    if (index in 0 until p.mediaItemCount) {
      val isCurrent = (index == p.currentMediaItemIndex)
      val currentPositionMs = if (isCurrent) p.currentPosition else 0L
      val playWhenReady = p.playWhenReady
      val existing = p.getMediaItemAt(index)
      if (existing.mediaId.isNotEmpty() && newUrl.isNotEmpty()) {
        mediaStreamUrls[existing.mediaId] = newUrl
      }
      val updated = existing.buildUpon()
        .setUri(Uri.parse(newUrl))
        .build()
      p.replaceMediaItem(index, updated)
      if (isCurrent && currentPositionMs > 0) {
        p.seekTo(index, currentPositionMs)
        p.playWhenReady = playWhenReady
      }
    }
  }

  fun setShuffleModeEnabled(enabled: Boolean) {
    val p = player ?: return
    p.shuffleModeEnabled = enabled
  }

  fun getPlaylistStateMap(): Map<String, Any?>? {
    val p = player ?: return null
    if (p.mediaItemCount == 0) return null
    val pos = if (p.playbackState == Player.STATE_IDLE && lastKnownPositionSeconds > 0.0) {
      lastKnownPositionSeconds
    } else {
      (p.currentPosition) / 1000.0
    }
    return mapOf(
      "activeIndex" to p.currentMediaItemIndex,
      "position" to pos,
      "duration" to (if (p.duration > 0) p.duration / 1000.0 else 0.0),
      "isPlaying" to p.isPlaying,
      "repeatMode" to currentRepeatMode,
      "shuffle" to p.shuffleModeEnabled,
      "itemCount" to p.mediaItemCount
    )
  }

  fun playPlayback() {
    val p = player ?: return
    if (p.mediaItemCount > 0) {
      ensureMediaSession()
    }
    if (p.playbackState == Player.STATE_IDLE) {
      p.prepare()
    } else if (p.playbackState == Player.STATE_ENDED) {
      p.seekToDefaultPosition()
    }
    p.play()
    startAsForegroundService()
  }

  fun pausePlayback() {
    val p = player ?: return
    p.pause()
    updateNotification()
  }

  fun stopPlayback() {
    stopProgressUpdates()
    cancelSleepTimerInternal()
    val p = player ?: return
    val currentPosSec = p.currentPosition / 1000.0
    if (currentPosSec > 0.0) {
      lastKnownPositionSeconds = currentPosSec
    }
    p.stop()
    stopForegroundService()
    releaseMediaSession()
    eventListener?.onPlaybackStopped()
  }

  fun seekTo(positionSeconds: Double) {
    player?.seekTo((positionSeconds * 1000).toLong())
    updateNotification()
  }

  fun setVolume(volume: Float) {
    baseVolume = volume.coerceIn(0f, 1f)
    if (isSleepTimerActive && sleepTimerFadeDurationMs > 0L) {
      val remainingMs = sleepTimerTargetElapsedRealtime - SystemClock.elapsedRealtime()
      if (remainingMs in 1..sleepTimerFadeDurationMs) {
        val fraction = (remainingMs.toFloat() / sleepTimerFadeDurationMs.toFloat()).coerceIn(0f, 1f)
        player?.volume = baseVolume * fraction
        return
      }
    }
    player?.volume = baseVolume
  }

  fun getVolume(): Float = player?.volume ?: baseVolume

  fun setRepeatMode(mode: String) {
    val normalized = mode.lowercase()
    currentRepeatMode = when (normalized) {
      "one" -> "one"
      "all" -> "all"
      else -> "off"
    }
    player?.repeatMode = when (currentRepeatMode) {
      "one" -> Player.REPEAT_MODE_ONE
      "all" -> Player.REPEAT_MODE_ALL
      else -> Player.REPEAT_MODE_OFF
    }
    updateSessionCustomLayout()
    updateNotification()
  }

  fun setPlaybackSpeed(speed: Float) {
    val clamped = speed.coerceIn(0.25f, 3.0f)
    currentPlaybackSpeed = clamped
    player?.setPlaybackSpeed(clamped)
    eventListener?.onPlaybackStateChanged(getPlaybackStatusMap())
  }

  fun setSleepTimer(durationMs: Long) {
    mainHandler.post {
      if (durationMs <= 0L) {
        cancelSleepTimerInternal()
        return@post
      }
      cancelSleepTimerInternal()

      isSleepTimerActive = true
      val now = SystemClock.elapsedRealtime()
      sleepTimerTargetElapsedRealtime = now + durationMs
      val fadeDuration = minOf(30_000L, durationMs)
      sleepTimerFadeDurationMs = fadeDuration

      mainHandler.postDelayed(sleepTimerRunnable, durationMs)

      val fadeStartDelay = durationMs - fadeDuration
      if (fadeStartDelay <= 0L) {
        startSleepTimerFade()
      } else {
        mainHandler.postDelayed(sleepTimerFadeStartRunnable, fadeStartDelay)
      }

      val alarmManager = getSystemService(Context.ALARM_SERVICE) as? AlarmManager
      if (alarmManager != null) {
        val intent = Intent(this, AudioPlaybackService::class.java).apply {
          action = ACTION_SLEEP_TIMER
        }
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
          PendingIntent.FLAG_UPDATE_CURRENT
        }
        val pi = PendingIntent.getService(this, REQUEST_CODE_SLEEP_TIMER, intent, flags)
        sleepTimerPendingIntent = pi

        val triggerAtMillis = SystemClock.elapsedRealtime() + durationMs
        try {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            alarmManager.setExactAndAllowWhileIdle(
              AlarmManager.ELAPSED_REALTIME_WAKEUP,
              triggerAtMillis,
              pi
            )
          } else {
            alarmManager.setExact(
              AlarmManager.ELAPSED_REALTIME_WAKEUP,
              triggerAtMillis,
              pi
            )
          }
        } catch (e: SecurityException) {
          android.util.Log.w(TAG, "Exact alarm permission not granted, falling back to set(): ${e.message}")
          try {
            alarmManager.set(
              AlarmManager.ELAPSED_REALTIME_WAKEUP,
              triggerAtMillis,
              pi
            )
          } catch (e2: Exception) {
            android.util.Log.e(TAG, "Failed to schedule alarm: ${e2.message}", e2)
            recordNativeLog("error", "native-sleep-timer", "failed to schedule fallback alarm", e2.message)
          }
        } catch (e: Exception) {
          android.util.Log.e(TAG, "Failed to schedule sleep timer alarm: ${e.message}", e)
          recordNativeLog("error", "native-sleep-timer", "failed to schedule sleep timer alarm", e.message)
        }
      }
    }
  }

  fun cancelSleepTimer() {
    mainHandler.post {
      cancelSleepTimerInternal()
    }
  }

  private fun cancelSleepTimerInternal() {
    isSleepTimerActive = false
    sleepTimerTargetElapsedRealtime = 0L
    sleepTimerFadeDurationMs = 0L
    mainHandler.removeCallbacks(sleepTimerRunnable)
    mainHandler.removeCallbacks(sleepTimerFadeStartRunnable)
    mainHandler.removeCallbacks(sleepTimerFadeStepRunnable)
    player?.volume = baseVolume
    sleepTimerPendingIntent?.let { pi ->
      val alarmManager = getSystemService(Context.ALARM_SERVICE) as? AlarmManager
      alarmManager?.cancel(pi)
      pi.cancel()
    }
    sleepTimerPendingIntent = null
  }

  fun getSleepTimerRemainingSeconds(): Double {
    if (!isSleepTimerActive) return 0.0
    val remainingMs = sleepTimerTargetElapsedRealtime - SystemClock.elapsedRealtime()
    return if (remainingMs > 0L) remainingMs / 1000.0 else 0.0
  }

  fun handleSleepTimerExpired() {
    mainHandler.post {
      if (!isSleepTimerActive) return@post
      recordNativeLog("info", "native-sleep-timer", "sleep timer expired")
      cancelSleepTimerInternal()
      stopPlayback()
      eventListener?.onSleepTimerExpired()
    }
  }

  fun getPlaybackSpeed(): Float = currentPlaybackSpeed

  fun isPlayerInitialized(): Boolean = player != null

  fun getPlaybackStatusMap(): Map<String, Any?> {
    val p = player
    val pos = if (p?.playbackState == Player.STATE_IDLE && lastKnownPositionSeconds > 0.0) {
      lastKnownPositionSeconds
    } else {
      (p?.currentPosition ?: 0L) / 1000.0
    }
    return mapOf(
      "isPlaying" to (p?.isPlaying ?: false),
      "isBuffering" to (p?.playbackState == Player.STATE_BUFFERING),
      "duration" to ((p?.duration ?: 0L).takeIf { it > 0 }?.let { it / 1000.0 } ?: 0.0),
      "position" to pos,
      "repeatMode" to currentRepeatMode,
      "playbackSpeed" to (p?.playbackParameters?.speed ?: currentPlaybackSpeed)
    )
  }

  private fun startAsForegroundService() {
    val notification = buildNotification() ?: return
    try {
      try {
        startService(Intent(this, AudioPlaybackService::class.java))
      } catch (e: Exception) {
        android.util.Log.w(TAG, "Failed to call startService: ${e.message}")
      }

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ServiceCompat.startForeground(
          this,
          NOTIFICATION_ID,
          notification,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        )
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
      isForegroundServiceStarted = true
    } catch (e: Exception) {
      android.util.Log.e(TAG, "Failed to start foreground service: ${e.message}", e)
    }
  }

  private fun stopForegroundService() {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        stopForeground(STOP_FOREGROUND_REMOVE)
      } else {
        @Suppress("DEPRECATION")
        stopForeground(true)
      }
      isForegroundServiceStarted = false
      notificationManager?.cancel(NOTIFICATION_ID)
    } catch (e: Exception) {
      android.util.Log.w(TAG, "Failed to stop foreground service: ${e.message}")
    }
  }

  private fun createNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        "audio playback",
        NotificationManager.IMPORTANCE_LOW
      ).apply {
        description = "media playback controls"
        setShowBadge(false)
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      }
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      nm?.createNotificationChannel(channel)
    }
  }

  private fun buildNotification(): Notification? {
    if (!hasActiveMedia()) return null
    val p = player ?: return null
    val session = ensureMediaSession() ?: return null

    val isPlaying = p.isPlaying

    val prevIntent = Intent(ACTION_PREV).setPackage(packageName)
    val prevPending = PendingIntent.getBroadcast(
      this, 101, prevIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val playPauseIntent = Intent(ACTION_PLAY_PAUSE).setPackage(packageName)
    val playPausePending = PendingIntent.getBroadcast(
      this, 102, playPauseIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val nextIntent = Intent(ACTION_NEXT).setPackage(packageName)
    val nextPending = PendingIntent.getBroadcast(
      this, 103, nextIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val repeatIntent = Intent(ACTION_REPEAT).setPackage(packageName)
    val repeatPending = PendingIntent.getBroadcast(
      this, 104, repeatIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val stopIntent = Intent(ACTION_STOP).setPackage(packageName)
    val stopPending = PendingIntent.getBroadcast(
      this, 105, stopIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val iconResId = getSmallIconResId()

    val playPauseIcon = if (isPlaying) {
      android.R.drawable.ic_media_pause
    } else {
      android.R.drawable.ic_media_play
    }

    val repeatIcon = getRepeatIconResId(currentRepeatMode)

    val style = MediaStyleNotificationHelper.MediaStyle(session)
      .setShowActionsInCompactView(0, 1, 2)

    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val contentPendingIntent = if (launchIntent != null) {
      PendingIntent.getActivity(
        this,
        100,
        launchIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    } else null

    val builder = NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(iconResId)
      .setContentTitle(currentTitle.ifBlank { "unknown track" })
      .setContentText(if (currentArtist.isNotBlank()) currentArtist else currentAlbum)
      .setSubText(currentAlbum.takeIf { it.isNotBlank() })
      .setStyle(style)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(isPlaying)
      .setContentIntent(contentPendingIntent)
      .setDeleteIntent(stopPending)
      .addAction(android.R.drawable.ic_media_previous, "previous", prevPending)
      .addAction(playPauseIcon, if (isPlaying) "pause" else "play", playPausePending)
      .addAction(android.R.drawable.ic_media_next, "next", nextPending)
      .addAction(repeatIcon, getRepeatModeLabel(currentRepeatMode), repeatPending)
      .addAction(android.R.drawable.ic_menu_close_clear_cancel, "stop", stopPending)

    currentArtworkBitmap?.let {
      builder.setLargeIcon(it)
    }

    return builder.build()
  }

  private fun updateNotification() {
    val notification = buildNotification() ?: run {
      notificationManager?.cancel(NOTIFICATION_ID)
      return
    }
    val nm = notificationManager ?: return
    try {
      if (player?.isPlaying == true && !isForegroundServiceStarted) {
        startAsForegroundService()
      } else {
        nm.notify(NOTIFICATION_ID, notification)
      }
    } catch (e: Exception) {
      android.util.Log.e(TAG, "Failed to update notification: ${e.message}", e)
    }
  }

  private fun getRepeatIconResId(mode: String): Int {
    return try {
      when (mode) {
        "one" -> R.drawable.ic_repeat_one
        "all" -> R.drawable.ic_repeat
        else -> R.drawable.ic_repeat_off
      }
    } catch (_: Exception) {
      val resName = when (mode) {
        "one" -> "ic_repeat_one"
        "all" -> "ic_repeat"
        else -> "ic_repeat_off"
      }
      val resId = resources.getIdentifier(resName, "drawable", packageName)
      if (resId != 0) resId else android.R.drawable.ic_menu_rotate
    }
  }

  private fun getRepeatModeLabel(mode: String): String {
    return when (mode) {
      "one" -> "repeat one"
      "all" -> "repeat all"
      else -> "repeat off"
    }
  }

  private suspend fun loadArtwork(artworkUrl: String, coverArtId: String? = null) {
    val localCoverFile = if (!coverArtId.isNullOrBlank()) {
      File(File(filesDir, "cover-cache"), getCoverFileName(coverArtId)).takeIf {
        it.exists() && it.length() > 0
      }
    } else {
      null
    }

    val model: Any = when {
      localCoverFile != null -> localCoverFile
      !coverArtId.isNullOrBlank() &&
        (artworkUrl.startsWith("http://") || artworkUrl.startsWith("https://")) -> {
        object : GlideUrl(artworkUrl) {
          override fun getCacheKey(): String = "$coverArtId-300"
        }
      }
      else -> artworkUrl
    }

    val future = Glide.with(applicationContext)
      .asBitmap()
      .load(model)
      .override(MAX_ARTWORK_SIZE, MAX_ARTWORK_SIZE)
      .submit()

    val bitmap = try {
      suspendCancellableCoroutine<Bitmap?> { cont ->
        cont.invokeOnCancellation { future.cancel(true) }
        val copied = runCatching { future.get(8, TimeUnit.SECONDS) }
          .getOrNull()
          ?.let { it.copy(it.config ?: Bitmap.Config.ARGB_8888, false) }
        if (cont.isActive) {
          cont.resume(copied)
        }
      }
    } finally {
      Glide.with(applicationContext).clear(future)
    }

    if (currentArtworkUrl == artworkUrl) {
      currentArtworkBitmap = bitmap
      mainHandler.post {
        updateNotification()
      }
    }
  }

  private fun releasePlayer() {
    try {
      stopForegroundService()
      releaseMediaSession()
      player?.release()
      player = null
      currentArtworkBitmap = null
    } catch (e: Exception) {
      android.util.Log.e(TAG, "Error releasing player: ${e.message}", e)
    }
  }
}
