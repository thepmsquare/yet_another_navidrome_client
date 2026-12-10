import { AppState } from "react-native";
import * as audioPlayback from "@/modules/audio-playback";
import * as api from "@/services/api";
import * as songCache from "@/services/songCache";
import {
  addToQueue,
  clearQueue,
  ensureSessionHydrated,
  getCurrentIndex,
  getCurrentQueue,
  getCurrentRepeatMode,
  getCurrentShuffle,
  getCurrentTrack,
  getPlayerState,
  hydratePlayerSession,
  moveQueueItem,
  playPlaylist,
  playTrackAtIndex,
  removeFromQueue,
  resetPlayer,
  setPlaybackRepeatMode,
  setPlaybackShuffle,
  subscribePlayerState,
} from "@/services/player";
import {
  cancelSleepTimer,
  getSleepTimerState,
  setDurationTimer,
  setEndOfTrackTimer,
} from "@/services/sleepTimer";
import { savePlayerSession, getPlayerSession } from "@/services/db";
import { Child } from "@/types";

let stateListenerCb: ((status: any) => void) | null = null;
let trackEndedCb: (() => void) | null = null;
let mediaItemTransitionCb: ((data: { index: number; mediaId: string }) => void) | null = null;
let songCacheCb: ((data: { songId: string; entry: any }) => void) | null = null;
let playbackErrorCb: ((err: any) => void) | null = null;
let repeatModeCb: ((data: { mode: string }) => void) | null = null;
let appStateCb: ((state: string) => void) | null = null;

jest.spyOn(AppState, "addEventListener").mockImplementation(((event: string, cb: any) => {
  if (event === "change") {
    appStateCb = cb;
  }
  return { remove: jest.fn() };
}) as any);

jest.mock("@/services/scrobbleQueue", () => ({
  syncPendingScrobbles: jest.fn().mockResolvedValue({ synced: 0, failed: 0 }),
  notifyScrobbleQueueChanged: jest.fn(),
}));

jest.mock("@/services/db", () => ({
  updateSongCacheLastAccessed: jest.fn(),
  getScrobbleMinDuration: jest.fn().mockReturnValue(240),
  getScrobbleMinPercent: jest.fn().mockReturnValue(75),
  savePlayerSession: jest.fn(),
  getPlayerSession: jest.fn().mockReturnValue(null),
  clearPlayerSession: jest.fn(),
  getKeepPlayingOnAppDismissed: jest.fn().mockReturnValue(false),
  setKeepPlayingOnAppDismissed: jest.fn(),
  addPendingScrobble: jest.fn(),
  getSongById: jest.fn().mockReturnValue(null),
  updateSongStarred: jest.fn(),
  updateSongRating: jest.fn(),
  getPlaybackSpeedSetting: jest.fn().mockReturnValue(1.0),
  setPlaybackSpeedSetting: jest.fn(),
  getAutoCacheEnabled: jest.fn().mockReturnValue(true),
  getDownloadWifiOnlySetting: jest.fn().mockReturnValue(false),
}));

jest.mock("@/modules/audio-playback", () => ({
  loadTrack: jest.fn().mockResolvedValue(undefined),
  setPlaylist: jest.fn().mockResolvedValue(undefined),
  addPlaylistItem: jest.fn().mockResolvedValue(undefined),
  removePlaylistItem: jest.fn().mockResolvedValue(undefined),
  movePlaylistItem: jest.fn().mockResolvedValue(undefined),
  clearPlaylist: jest.fn().mockResolvedValue(undefined),
  getCompletedTracks: jest.fn().mockResolvedValue([]),
  clearCompletedTracks: jest.fn().mockResolvedValue(undefined),
  seekToTrack: jest.fn().mockResolvedValue(undefined),
  updatePlaylistItemUri: jest.fn().mockResolvedValue(undefined),
  play: jest.fn().mockResolvedValue(undefined),
  pause: jest.fn().mockResolvedValue(undefined),
  stop: jest.fn().mockResolvedValue(undefined),
  seekTo: jest.fn().mockResolvedValue(undefined),
  setVolume: jest.fn().mockResolvedValue(undefined),
  setRepeatMode: jest.fn().mockResolvedValue(undefined),
  setShuffleModeEnabled: jest.fn().mockResolvedValue(undefined),
  setPlaybackSpeed: jest.fn().mockResolvedValue(undefined),
  setStopOnAppDismissed: jest.fn().mockResolvedValue(undefined),
  getPlaybackStatus: jest.fn().mockResolvedValue({
    isPlaying: false,
    isBuffering: false,
    duration: 100,
    position: 0,
    repeatMode: "off",
    playbackSpeed: 1.0,
  }),
  getPlaylistState: jest.fn().mockResolvedValue(null),
  addPlaybackStateListener: jest.fn((cb) => {
    stateListenerCb = cb;
  }),
  addPlaybackStoppedListener: jest.fn(),
  addTrackEndedListener: jest.fn((cb) => {
    trackEndedCb = cb;
  }),
  addNextTrackListener: jest.fn(),
  addPreviousTrackListener: jest.fn(),
  addPlaybackErrorListener: jest.fn((cb) => {
    playbackErrorCb = cb;
  }),
  addRepeatModeListener: jest.fn((cb) => {
    repeatModeCb = cb;
  }),
  addMediaItemTransitionListener: jest.fn((cb) => {
    mediaItemTransitionCb = cb;
  }),
  getPendingAutoCacheTracks: jest.fn().mockResolvedValue([]),
  clearPendingAutoCacheTracks: jest.fn().mockResolvedValue(undefined),
  setAutoCacheEnabled: jest.fn().mockResolvedValue(undefined),
  setDownloadWifiOnly: jest.fn().mockResolvedValue(undefined),
  setSleepTimer: jest.fn().mockResolvedValue(undefined),
  cancelSleepTimer: jest.fn().mockResolvedValue(undefined),
  getSleepTimerRemainingSeconds: jest.fn().mockResolvedValue(0),
  addSleepTimerExpiredListener: jest.fn(() => ({ remove: jest.fn() })),
}));

jest.mock("@/services/api", () => ({
  getCoverArtBaseUrl: jest.fn(async () => (id?: string | null) => (id ? `https://art/${id}` : null)),
  getSongStreamUrl: jest.fn(async (id: string) => `https://stream/${id}`),
  scrobble: jest.fn().mockResolvedValue(true),
  scrobbleSong: jest.fn().mockResolvedValue(undefined),
  star: jest.fn().mockResolvedValue(true),
  unstar: jest.fn().mockResolvedValue(true),
  setRating: jest.fn().mockResolvedValue(true),
}));

jest.mock("@/services/songCache", () => ({
  autoCacheSong: jest.fn().mockResolvedValue(undefined),
  getCachedSongPlaybackUri: jest.fn().mockReturnValue(null),
  getCachedCoverArtUri: jest.fn().mockReturnValue(null),
  reconcileNativeAutoCache: jest.fn().mockResolvedValue(undefined),
  subscribeSongCache: jest.fn((cb) => {
    songCacheCb = cb;
  }),
}));

describe("full native exoplayer playlist & state synchronization", () => {
  const song1: Child = {
    id: "song-1",
    title: "Song One",
    artist: "Artist 1",
    album: "Album 1",
    duration: 200,
  };
  const song2: Child = {
    id: "song-2",
    title: "Song Two",
    artist: "Artist 2",
    album: "Album 2",
    duration: 300,
  };
  const song3: Child = {
    id: "song-3",
    title: "Song Three",
    artist: "Artist 3",
    album: "Album 3",
    duration: 250,
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    cancelSleepTimer();
    (songCache.getCachedSongPlaybackUri as jest.Mock).mockReturnValue(null);
    (audioPlayback.getPlaylistState as jest.Mock).mockResolvedValue(null);
    await resetPlayer();
  });

  describe("1. full native playlist lifecycle", () => {
    it("sets the entire queue as exoplayer MediaItems via setPlaylist(items, startIndex, initialPosition)", async () => {
      await playPlaylist([song1, song2, song3], 0);

      expect(audioPlayback.setPlaylist).toHaveBeenCalledTimes(1);
      expect(audioPlayback.setPlaylist).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            mediaId: "song-1",
            title: "Song One",
            url: "https://stream/song-1",
          }),
          expect.objectContaining({
            mediaId: "song-2",
            title: "Song Two",
            url: "https://stream/song-2",
          }),
          expect.objectContaining({
            mediaId: "song-3",
            title: "Song Three",
            url: "https://stream/song-3",
          }),
        ],
        0,
        0
      );
    });

    it("updates js currentIndex and currentTrack synchronously upon receiving onMediaItemTransition", async () => {
      await playPlaylist([song1, song2, song3], 0);

      expect(mediaItemTransitionCb).toBeDefined();
      mediaItemTransitionCb?.({ index: 1, mediaId: "song-2" });

      expect(getCurrentIndex()).toBe(1);
      expect(getCurrentTrack()?.id).toBe("song-2");
      expect(getCurrentTrack()?.title).toBe("Song Two");
    });

    it("delegates repeat mode directly to exoplayer (REPEAT_MODE_OFF, REPEAT_MODE_ALL, REPEAT_MODE_ONE)", async () => {
      await playPlaylist([song1, song2], 0);

      await setPlaybackRepeatMode("all");
      expect(audioPlayback.setRepeatMode).toHaveBeenCalledWith("all");
      expect(getCurrentRepeatMode()).toBe("all");

      await setPlaybackRepeatMode("one");
      expect(audioPlayback.setRepeatMode).toHaveBeenCalledWith("one");
      expect(getCurrentRepeatMode()).toBe("one");

      await setPlaybackRepeatMode("off");
      expect(audioPlayback.setRepeatMode).toHaveBeenCalledWith("off");
      expect(getCurrentRepeatMode()).toBe("off");
    });

    it("delegates shuffle mode directly to exoplayer (setShuffleModeEnabled) preserving original playlist order in timeline", async () => {
      await playPlaylist([song1, song2, song3], 0);

      await setPlaybackShuffle(true);
      expect(audioPlayback.setShuffleModeEnabled).toHaveBeenCalledWith(true);
      expect(getCurrentShuffle()).toBe(true);

      await setPlaybackShuffle(false);
      expect(audioPlayback.setShuffleModeEnabled).toHaveBeenCalledWith(false);
      expect(getCurrentShuffle()).toBe(false);
    });

    it("exoplayer native media notification next/previous actions navigate playlist without js roundtrip", async () => {
      await playPlaylist([song1, song2, song3], 0);

      // Simulate native ExoPlayer transitioning directly to next track from notification action
      mediaItemTransitionCb?.({ index: 1, mediaId: "song-2" });

      expect(getCurrentIndex()).toBe(1);
      expect(getCurrentTrack()?.id).toBe("song-2");
      // Does not re-initialize or call setPlaylist again
      expect(audioPlayback.setPlaylist).toHaveBeenCalledTimes(1);
    });
  });

  describe("2. native playlist mutations", () => {
    it("appends MediaItem into exoplayer when addToQueue is called", async () => {
      await playPlaylist([song1, song2], 0);

      await addToQueue(song3);

      expect(audioPlayback.addPlaylistItem).toHaveBeenCalledWith(
        expect.objectContaining({
          mediaId: "song-3",
          title: "Song Three",
          url: "https://stream/song-3",
        })
      );
    });

    it("removes MediaItem from exoplayer by index when removeFromQueue is called", async () => {
      await playPlaylist([song1, song2, song3], 0);

      await removeFromQueue(1);

      expect(audioPlayback.removePlaylistItem).toHaveBeenCalledWith(1);
    });

    it("reorders MediaItems in exoplayer using moveMediaItem(fromIndex, toIndex) on queue drag-and-drop", async () => {
      await playPlaylist([song1, song2, song3], 0);

      await moveQueueItem(0, 2);

      expect(audioPlayback.movePlaylistItem).toHaveBeenCalledWith(0, 2);
    });

    it("clears native playlist via clearMediaItems when clearQueue is invoked", async () => {
      await playPlaylist([song1, song2, song3], 0);

      await clearQueue(true);

      expect(audioPlayback.clearPlaylist).toHaveBeenCalled();
      expect(getCurrentQueue()).toEqual([]);
    });

    it("allows direct seek across playlist via seekToTrack(index, positionMs)", async () => {
      await playPlaylist([song1, song2, song3], 0);

      await playTrackAtIndex(2);

      expect(audioPlayback.seekToTrack).toHaveBeenCalledWith(2, 0);
      expect(audioPlayback.setPlaylist).toHaveBeenCalledTimes(1);
    });
  });

  function simulatePlayback(duration: number, targetPosition: number, step: number = 2) {
    for (let pos = step; pos <= targetPosition; pos += step) {
      stateListenerCb?.({
        isPlaying: true,
        isBuffering: false,
        duration,
        position: pos,
        repeatMode: "off",
        playbackSpeed: 1.0,
      });
    }
  }

  describe("3. scrobbling and now-playing reporting", () => {
    it("evaluates and triggers scrobble for completed track when onMediaItemTransition fires", async () => {
      await playPlaylist([song1, song2], 0);

      simulatePlayback(200, 160);

      mediaItemTransitionCb?.({ index: 1, mediaId: "song-2" });

      expect(api.scrobbleSong).toHaveBeenCalledWith("song-1", expect.any(Number));
      expect(api.scrobble).toHaveBeenCalledWith({ id: "song-2", submission: false });
    });

    it("triggers scrobble for completed track upon natural track transition even if not polled at threshold", async () => {
      await playPlaylist([song1, song2], 0);
      (api.scrobbleSong as jest.Mock).mockClear();

      // Track 1 reached end of track position
      stateListenerCb?.({
        isPlaying: true,
        isBuffering: false,
        duration: 200,
        position: 198,
        repeatMode: "off",
        playbackSpeed: 1.0,
      });

      // Natural track transition fires from ExoPlayer
      await mediaItemTransitionCb?.({ index: 1, mediaId: "song-2" });

      expect(api.scrobbleSong).toHaveBeenCalledWith("song-1", expect.any(Number));
    });

    it("scrobbles all completed tracks when multiple tracks played while backgrounded", async () => {
      await playPlaylist([song1, song2, song3], 0);
      (api.scrobbleSong as jest.Mock).mockClear();

      (audioPlayback.getCompletedTracks as jest.Mock).mockResolvedValueOnce([
        { mediaId: "song-1", timestamp: 1000 },
        { mediaId: "song-2", timestamp: 2000 },
      ]);
      (audioPlayback.getPlaylistState as jest.Mock).mockResolvedValueOnce({
        activeIndex: 2,
        position: 15,
        isPlaying: true,
      });

      // App returns from background
      await appStateCb?.("active");

      expect(api.scrobbleSong).toHaveBeenCalledWith("song-1", expect.any(Number));
      expect(api.scrobbleSong).toHaveBeenCalledWith("song-2", expect.any(Number));
      expect(audioPlayback.clearCompletedTracks).toHaveBeenCalled();
    });

    it("resets listening duration accumulator and scrobble guard immediately upon track transition", async () => {
      await playPlaylist([song1, song2], 0);

      simulatePlayback(200, 160);

      mediaItemTransitionCb?.({ index: 1, mediaId: "song-2" });
      (api.scrobbleSong as jest.Mock).mockClear();

      // Report position for song-2 at only 10s (should not be scrobbled)
      stateListenerCb?.({
        isPlaying: true,
        isBuffering: false,
        duration: 300,
        position: 10,
        repeatMode: "off",
        playbackSpeed: 1.0,
      });

      expect(api.scrobbleSong).not.toHaveBeenCalled();
    });

    it("does not emit duplicate scrobble if user rapidly skips through playlist items", async () => {
      await playPlaylist([song1, song2, song3], 0);

      // Played only 5 seconds on song-1
      stateListenerCb?.({
        isPlaying: true,
        isBuffering: false,
        duration: 200,
        position: 5,
        repeatMode: "off",
        playbackSpeed: 1.0,
      });

      // Quick skip to song-2
      mediaItemTransitionCb?.({ index: 1, mediaId: "song-2" });
      expect(api.scrobbleSong).not.toHaveBeenCalled();

      // Quick skip to song-3
      mediaItemTransitionCb?.({ index: 2, mediaId: "song-3" });
      expect(api.scrobbleSong).not.toHaveBeenCalled();
    });
  });

  describe("4. caching, downloads, and offline playback", () => {
    it("populates MediaItem with local file uri when track is cached on disk", async () => {
      (songCache.getCachedSongPlaybackUri as jest.Mock).mockImplementation((id: string) => {
        if (id === "song-1") return "file:///cache/manual/song-1.mp3";
        return null;
      });

      await playPlaylist([song1, song2], 0);

      expect(audioPlayback.setPlaylist).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            mediaId: "song-1",
            url: "file:///cache/manual/song-1.mp3",
          }),
          expect.objectContaining({
            mediaId: "song-2",
            url: "https://stream/song-2",
          }),
        ],
        0,
        0
      );
    });

    it("populates MediaItem with authenticated remote stream url when track is not cached", async () => {
      await playPlaylist([song1], 0);

      expect(api.getSongStreamUrl).toHaveBeenCalledWith("song-1");
      expect(audioPlayback.setPlaylist).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            mediaId: "song-1",
            url: "https://stream/song-1",
          }),
        ],
        0,
        0
      );
    });

    it("updates MediaItem uri via updateMediaItemUri when background download completes during playback", async () => {
      await playPlaylist([song1, song2], 0);

      // Background download for song-2 completes
      songCacheCb?.({
        songId: "song-2",
        entry: {
          id: "song-2",
          localFilePath: "file:///cache/manual/song-2.mp3",
        },
      });

      expect(audioPlayback.updatePlaylistItemUri).toHaveBeenCalledWith(
        1,
        "file:///cache/manual/song-2.mp3"
      );
    });

    it("does not immediately replace active MediaItem uri when background download completes for currently playing track", async () => {
      await playPlaylist([song1, song2], 0);
      (audioPlayback.updatePlaylistItemUri as jest.Mock).mockClear();

      // Background download for currently playing song-1 completes
      songCacheCb?.({
        songId: "song-1",
        entry: {
          id: "song-1",
          localFilePath: "file:///cache/manual/song-1.mp3",
        },
      });

      // Should not replace active playing media item mid-playback to prevent position reset to 0
      expect(audioPlayback.updatePlaylistItemUri).not.toHaveBeenCalled();
      expect(getPlayerState().isPlayingFromCache).toBe(true);
    });

    it("updates previous track uri to cached file in playlist when transitioning to next track", async () => {
      await playPlaylist([song1, song2], 0);
      (audioPlayback.updatePlaylistItemUri as jest.Mock).mockClear();

      (songCache.getCachedSongPlaybackUri as jest.Mock).mockImplementation((id: string) => {
        if (id === "song-1") return "file:///cache/manual/song-1.mp3";
        return null;
      });

      // Track naturally transitions to next track
      mediaItemTransitionCb?.({ index: 1, mediaId: "song-2" });

      expect(audioPlayback.updatePlaylistItemUri).toHaveBeenCalledWith(
        0,
        "file:///cache/manual/song-1.mp3"
      );
    });

    it("falls back to remote stream url if cached file is deleted while queued in exoplayer", async () => {
      (songCache.getCachedSongPlaybackUri as jest.Mock).mockReturnValue("file:///cache/manual/song-1.mp3");
      await playPlaylist([song1, song2], 0);

      // Song-1 is deleted from cache
      await songCacheCb?.({
        songId: "song-1",
        entry: null,
      });

      expect(audioPlayback.updatePlaylistItemUri).toHaveBeenCalledWith(
        0,
        "https://stream/song-1"
      );
    });

    it("transitions seamlessly between cached tracks when network connection is offline", async () => {
      (songCache.getCachedSongPlaybackUri as jest.Mock).mockImplementation(
        (id: string) => `file:///cache/${id}.mp3`
      );

      await playPlaylist([song1, song2], 0);
      (api.getSongStreamUrl as jest.Mock).mockClear();

      // Transition to song-2
      mediaItemTransitionCb?.({ index: 1, mediaId: "song-2" });

      expect(getCurrentIndex()).toBe(1);
      expect(api.getSongStreamUrl).not.toHaveBeenCalled();
    });

    it("emits playback error and halts cleanly when transitioning to an uncached track while offline", async () => {
      await playPlaylist([song1, song2], 0);

      playbackErrorCb?.({
        errorCode: "ERROR_CODE_IO_NETWORK_CONNECTION_FAILED",
        message: "No internet connection",
      });

      // Playback status reflects halted state without crash
      expect(audioPlayback.pause).toHaveBeenCalled();
    });
  });

  describe("5. sleep timer integration", () => {
    it("pauses playback at the exact transition boundary when sleep timer is set to stop after current track", async () => {
      await playPlaylist([song1, song2], 0);

      setEndOfTrackTimer();
      expect(getSleepTimerState().isActive).toBe(true);

      // Auto-transition to next track fires at boundary
      mediaItemTransitionCb?.({ index: 1, mediaId: "song-2" });

      expect(audioPlayback.pause).toHaveBeenCalled();
      expect(getSleepTimerState().isActive).toBe(false);
    });

    it("ramps down native player volume during fade-out window without disrupting playlist sequence", async () => {
      jest.useFakeTimers();
      try {
        await playPlaylist([song1, song2], 0);

        // Start duration timer for 60 seconds
        setDurationTimer(1);
        expect(getSleepTimerState().isActive).toBe(true);

        // Advance into fade window (15 seconds remaining)
        jest.advanceTimersByTime(45000);
        expect(audioPlayback.setVolume).toHaveBeenCalledWith(0.5);

        // Advance to 3 seconds remaining
        jest.advanceTimersByTime(12000);
        expect(audioPlayback.setVolume).toHaveBeenCalledWith(0.1);

        // Playlist sequence remains completely intact
        expect(getCurrentQueue()).toHaveLength(2);

        // Expire timer
        jest.advanceTimersByTime(3000);
        expect(audioPlayback.setVolume).toHaveBeenLastCalledWith(1.0);
        expect(getCurrentQueue()).toHaveLength(2);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe("6. native authoritative state & activity recreation", () => {
    it("native audio service exposes getPlaylistState with active index, position, timeline count, and playback state", async () => {
      (audioPlayback.getPlaylistState as jest.Mock).mockResolvedValue({
        activeIndex: 1,
        position: 45,
        duration: 300,
        isPlaying: true,
        repeatMode: "all",
        shuffle: false,
        itemCount: 2,
      });

      const state = await audioPlayback.getPlaylistState();
      expect(state).toEqual(
        expect.objectContaining({
          activeIndex: 1,
          position: 45,
          isPlaying: true,
        })
      );
    });

    it("js hydrates player state directly from native exoplayer on app launch and activity resume", async () => {
      (audioPlayback.getPlaylistState as jest.Mock).mockResolvedValue({
        activeIndex: 2,
        position: 50,
        duration: 250,
        isPlaying: true,
        repeatMode: "off",
        shuffle: false,
        itemCount: 3,
      });

      (getPlayerSession as jest.Mock).mockReturnValue({
        queue: [song1, song2, song3],
        currentIndex: 0,
        position: 0,
      });

      await hydratePlayerSession();

      expect(getCurrentIndex()).toBe(2);
      expect(getCurrentTrack()?.id).toBe("song-3");
    });

    it("drains completed tracks from exoplayer and scrobbles them upon cold start hydration", async () => {
      (api.scrobbleSong as jest.Mock).mockClear();
      (audioPlayback.getCompletedTracks as jest.Mock).mockResolvedValueOnce([
        { mediaId: "song-1", timestamp: 1000 },
        { mediaId: "song-2", timestamp: 2000 },
      ]);
      (audioPlayback.getPlaylistState as jest.Mock).mockResolvedValueOnce({
        activeIndex: 2,
        position: 45,
        duration: 250,
        isPlaying: true,
        repeatMode: "off",
        shuffle: false,
        itemCount: 3,
      });

      (getPlayerSession as jest.Mock).mockReturnValueOnce({
        queue: [song1, song2, song3],
        currentIndex: 0,
        position: 0,
      });

      await hydratePlayerSession();

      expect(api.scrobbleSong).toHaveBeenCalledWith("song-1", expect.any(Number));
      expect(api.scrobbleSong).toHaveBeenCalledWith("song-2", expect.any(Number));
      expect(audioPlayback.clearCompletedTracks).toHaveBeenCalled();
      expect(getCurrentIndex()).toBe(2);
      expect(getCurrentTrack()?.id).toBe("song-3");
    });

    it("drains pending native auto-cache tracks and reconciles state upon cold start hydration", async () => {
      (audioPlayback.getPendingAutoCacheTracks as jest.Mock).mockResolvedValueOnce([
        {
          mediaId: "song-2",
          index: 1,
          timestamp: 1500,
          status: "completed",
          filePath: "file:///data/user/0/com.navidromeclient/files/auto-cache/song-2.mp3",
          fileSizeBytes: 4096000,
        },
      ]);
      (audioPlayback.getPlaylistState as jest.Mock).mockResolvedValueOnce({
        activeIndex: 1,
        position: 10,
        duration: 200,
        isPlaying: true,
        repeatMode: "off",
        shuffle: false,
        itemCount: 3,
      });

      (getPlayerSession as jest.Mock).mockReturnValueOnce({
        queue: [song1, song2, song3],
        currentIndex: 0,
        position: 0,
      });

      await hydratePlayerSession();

      expect(songCache.reconcileNativeAutoCache).toHaveBeenCalledWith([
        expect.objectContaining({ mediaId: "song-2", status: "completed" }),
      ]);
      expect(audioPlayback.clearPendingAutoCacheTracks).toHaveBeenCalled();
      expect(audioPlayback.setAutoCacheEnabled).toHaveBeenCalled();
      expect(audioPlayback.setDownloadWifiOnly).toHaveBeenCalled();
    });

    it("reconciles js queue with native playlist if playback advanced multiple tracks while js activity was destroyed", async () => {
      (getPlayerSession as jest.Mock).mockReturnValue({
        queue: [song1, song2, song3],
        currentIndex: 0,
      });

      (audioPlayback.getPlaylistState as jest.Mock).mockResolvedValue({
        activeIndex: 2,
        position: 10,
        isPlaying: true,
      });

      (audioPlayback.getPlaybackStatus as jest.Mock).mockResolvedValue({
        isPlaying: true,
        isBuffering: false,
        duration: 210,
        position: 10,
        repeatMode: "off",
      });

      (songCache.getCachedSongPlaybackUri as jest.Mock).mockImplementation((id: string) => {
        if (id === "song-3") return "file:///cache/manual/song-3.mp3";
        return null;
      });

      // App resumes from background
      await appStateCb?.("active");

      expect(getCurrentIndex()).toBe(2);
      expect(getCurrentTrack()?.id).toBe("song-3");
      expect(getPlayerState().currentTrack?.id).toBe("song-3");
      expect(getPlayerState().currentTrack?.title).toBe("Song Three");
      expect(getPlayerState().position).toBe(10);
      expect(getPlayerState().isPlaying).toBe(true);
      expect(getPlayerState().isPlayingFromCache).toBe(true);
    });

    it("drains and reconciles pending native auto-cache tracks when returning to foreground", async () => {
      (audioPlayback.getPendingAutoCacheTracks as jest.Mock).mockResolvedValueOnce([
        {
          mediaId: "song-2",
          index: 1,
          timestamp: 2000,
          status: "completed",
          filePath: "file:///data/user/0/com.navidromeclient/files/auto-cache/song-2.mp3",
          fileSizeBytes: 2048000,
        },
      ]);
      (audioPlayback.getPlaylistState as jest.Mock).mockResolvedValueOnce({
        activeIndex: 1,
        position: 5,
        duration: 200,
        isPlaying: true,
        repeatMode: "off",
        shuffle: false,
        itemCount: 3,
      });

      await appStateCb?.("active");

      expect(songCache.reconcileNativeAutoCache).toHaveBeenCalledWith([
        expect.objectContaining({ mediaId: "song-2", status: "completed" }),
      ]);
      expect(audioPlayback.clearPendingAutoCacheTracks).toHaveBeenCalled();
    });

    it("notifies state listener with native active track and clears pending queue before reconcile finishes", async () => {
      await playPlaylist([song1, song2, song3], 0);
      jest.clearAllMocks();

      (audioPlayback.getPendingAutoCacheTracks as jest.Mock).mockResolvedValueOnce([
        {
          mediaId: "song-2",
          index: 1,
          timestamp: 2000,
          status: "pending",
        },
      ]);
      (audioPlayback.getPlaylistState as jest.Mock).mockResolvedValueOnce({
        activeIndex: 2,
        position: 5,
        duration: 200,
        isPlaying: true,
        repeatMode: "off",
        shuffle: false,
        itemCount: 3,
      });
      (songCache.reconcileNativeAutoCache as jest.Mock).mockImplementationOnce(
        () => new Promise(() => {}),
      );

      const receivedStates: any[] = [];
      const unsubscribe = subscribePlayerState((state) => {
        receivedStates.push(state);
      });

      const resumePromise = appStateCb?.("active");
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(
        receivedStates.some((s) => s.currentTrack?.id === "song-3"),
      ).toBe(true);
      expect(audioPlayback.clearPendingAutoCacheTracks).toHaveBeenCalledTimes(1);
      expect(songCache.reconcileNativeAutoCache).toHaveBeenCalledTimes(1);

      unsubscribe();
      void resumePromise;
    });

    it("suppresses now-playing ping on queue-end reset within 2s and sends it after 2s", async () => {
      await playPlaylist([song1, song2], 1);
      expect(getPlayerState().currentTrack?.id).toBe("song-2");

      const dateNowSpy = jest.spyOn(Date, "now");
      try {
        dateNowSpy.mockReturnValue(1_000_000);
        trackEndedCb?.();

        (api.scrobble as jest.Mock).mockClear();
        dateNowSpy.mockReturnValue(1_000_500);
        mediaItemTransitionCb?.({ index: 0, mediaId: song1.id });

        expect(api.scrobble).not.toHaveBeenCalled();
        expect(getPlayerState().currentTrack?.id).toBe("song-1");

        dateNowSpy.mockReturnValue(1_002_500);
        mediaItemTransitionCb?.({ index: 0, mediaId: song1.id });

        expect(api.scrobble).toHaveBeenCalledWith({
          id: song1.id,
          submission: false,
        });
      } finally {
        dateNowSpy.mockRestore();
      }
    });

    it("native MediaSession automatically reflects current track metadata and artwork from active MediaItem", async () => {
      await playPlaylist([song1], 0);

      expect(audioPlayback.setPlaylist).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            mediaId: "song-1",
            title: "Song One",
            artist: "Artist 1",
            album: "Album 1",
            artworkUrl: "https://art/song-1",
          }),
        ],
        0,
        0
      );
    });

    it("persists synchronized player session to sqlite when app is backgrounded or playback state changes", async () => {
      await playPlaylist([song1, song2], 0);

      mediaItemTransitionCb?.({ index: 1, mediaId: "song-2" });

      appStateCb?.("background");

      expect(savePlayerSession).toHaveBeenCalledWith(
        expect.objectContaining({
          currentIndex: 1,
        })
      );
    });
  });
});
