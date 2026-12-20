import React from "react";
import { AppState, Image } from "react-native";
import renderer from "react-test-renderer";

import * as audioPlayback from "@/modules/audio-playback";
import * as api from "@/services/api";
import * as snackbarModule from "@/services/snackbar";
import {
  addToQueue,
  clearQueue,
  cycleRepeatMode,
  getCurrentIndex,
  getCurrentQueue,
  getCurrentRepeatMode,
  getCurrentShuffle,
  getCurrentTrack,
  getOriginalQueue,
  getPlaybackQueueState,
  getPlayerState,
  getStatus,
  moveQueueItem,
  pausePlayback,
  playNext,
  playNextSong,
  playPlaylist,
  playPrevious,
  playSong,
  playTestSound,
  playTrackAtIndex,
  removeFromQueue,
  resetPlayer,
  resumePlayback,
  seekToPosition,
  setPlaybackRepeatMode,
  setPlaybackShuffle,
  setPlaybackSpeed,
  setPlaybackVolume,
  setQueue,
  stopPlayback,
  stopTestSound,
  subscribePlayerState,
  togglePlayback,
  toggleShuffle,
  usePlaybackQueue,
  usePlayerState,
  hydratePlayerSession,
  setRatingCurrentTrack,
  toggleStarCurrentTrack,
  updateKeepPlayingOnAppDismissed,
  updateTrackRatingState,
  updateTrackStarredState,
} from "@/services/player";
import * as songCache from "@/services/songCache";
import {
  clearPlayerSession,
  getKeepPlayingOnAppDismissed,
  getPlayerSession,
  savePlayerSession,
  setKeepPlayingOnAppDismissed,
  updateSongCacheLastAccessed,
  addPendingScrobble,
} from "@/services/db";
import { syncPendingScrobbles } from "@/services/scrobbleQueue";
import { Child } from "@/types";

let stateListenerCb: ((status: any) => void) | null = null;
let trackEndedCb: (() => void) | null = null;
let playbackStoppedCb: (() => void) | null = null;
let nextTrackCb: (() => void) | null = null;
let prevTrackCb: (() => void) | null = null;
let mediaItemTransitionCb: ((data: any) => void) | null = null;
let playbackErrorCb: ((err: any) => void) | null = null;
let repeatModeCb: ((data: any) => void) | null = null;
let songCacheCb: ((data: any) => void) | null = null;
let appStateCb: ((state: string) => void) | null = null;

jest.spyOn(AppState, "addEventListener").mockImplementation(((event: string, cb: any) => {
  if (event === "change") {
    appStateCb = cb;
  }
  return { remove: jest.fn() };
}) as any);

jest.mock("@/services/connectivity", () => ({
  getConnectivityState: jest.fn().mockReturnValue({
    isEffectivelyOffline: false,
    manualOfflineMode: false,
    isServerReachable: true,
  }),
  reportServerNetworkError: jest.fn(),
  reportServerSuccess: jest.fn(),
}));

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
  loadTrack: jest.fn(),
  play: jest.fn(),
  pause: jest.fn(),
  stop: jest.fn(),
  seekTo: jest.fn(),
  setVolume: jest.fn(),
  setRepeatMode: jest.fn(),
  setPlaybackSpeed: jest.fn(),
  setStopOnAppDismissed: jest.fn().mockResolvedValue(undefined),
  playTestSound: jest.fn(),
  stopTestSound: jest.fn(),
  setPlaylist: jest.fn().mockResolvedValue(undefined),
  addPlaylistItem: jest.fn().mockResolvedValue(undefined),
  removePlaylistItem: jest.fn().mockResolvedValue(undefined),
  movePlaylistItem: jest.fn().mockResolvedValue(undefined),
  clearPlaylist: jest.fn().mockResolvedValue(undefined),
  getCompletedTracks: jest.fn().mockResolvedValue([]),
  clearCompletedTracks: jest.fn().mockResolvedValue(undefined),
  getPendingAutoCacheTracks: jest.fn().mockResolvedValue([]),
  clearPendingAutoCacheTracks: jest.fn().mockResolvedValue(undefined),
  setAutoCacheEnabled: jest.fn().mockResolvedValue(undefined),
  setDownloadWifiOnly: jest.fn().mockResolvedValue(undefined),
  seekToTrack: jest.fn().mockResolvedValue(undefined),
  updatePlaylistItemUri: jest.fn().mockResolvedValue(undefined),
  setShuffleModeEnabled: jest.fn().mockResolvedValue(undefined),
  getPlaylistState: jest.fn().mockResolvedValue(null),
  addMediaItemTransitionListener: jest.fn((cb) => {
    mediaItemTransitionCb = cb;
  }),
  getPlaybackStatus: jest.fn().mockResolvedValue({
    isPlaying: false,
    isBuffering: false,
    duration: 100,
    position: 10,
    repeatMode: "off",
    playbackSpeed: 1.0,
  }),
  addPlaybackStateListener: jest.fn((cb) => {
    stateListenerCb = cb;
  }),
  addPlaybackStoppedListener: jest.fn((cb) => {
    playbackStoppedCb = cb;
  }),
  addTrackEndedListener: jest.fn((cb) => {
    trackEndedCb = cb;
  }),
  addNextTrackListener: jest.fn((cb) => {
    nextTrackCb = cb;
  }),
  addPreviousTrackListener: jest.fn((cb) => {
    prevTrackCb = cb;
  }),
  addPlaybackErrorListener: jest.fn((cb) => {
    playbackErrorCb = cb;
  }),
  addRepeatModeListener: jest.fn((cb) => {
    repeatModeCb = cb;
  }),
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
  getCachedSongPlaybackUri: jest.fn(),
  subscribeSongCache: jest.fn((cb) => {
    songCacheCb = cb;
  }),
}));

describe("player service", () => {
  const sampleSong1: Child = {
    id: "song-1",
    title: "Song One",
    artist: "Artist 1",
    album: "Album 1",
    coverArt: "art-1",
    duration: 200,
  };

  const sampleSong2: Child = {
    id: "song-2",
    title: "Song Two",
    artist: "Artist 2",
    album: "Album 2",
    coverArt: "art-2",
    duration: 180,
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    await resetPlayer();
  });

  describe("playback queue and track switching", () => {
    it("playPlaylist should initialize queue and play starting track", async () => {
      await playPlaylist([sampleSong1, sampleSong2], 0);

      expect(getCurrentQueue()).toEqual([sampleSong1, sampleSong2]);
      expect(getCurrentIndex()).toBe(0);
      expect(getCurrentTrack()?.id).toBe("song-1");
      expect(audioPlayback.setPlaylist).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            mediaId: "song-1",
            url: "https://stream/song-1",
            title: "Song One",
            artist: "Artist 1",
            album: "Album 1",
            artworkUrl: "https://art/art-1",
          }),
          expect.objectContaining({
            mediaId: "song-2",
            url: "https://stream/song-2",
            title: "Song Two",
            artist: "Artist 2",
            album: "Album 2",
            artworkUrl: "https://art/art-2",
          }),
        ],
        0,
        0,
      );
      // now-playing ping fires immediately at track load
      expect(api.scrobble).toHaveBeenCalledWith({ id: "song-1", submission: false });
      // scrobbleSong should NOT be called yet (threshold not met)
      expect(api.scrobbleSong).not.toHaveBeenCalled();
    });

    function simulateContinuousPlayback(
      duration: number,
      targetPosition: number,
      step: number = 2,
      repeatMode: "off" | "one" | "all" = "off",
    ) {
      for (let pos = step; pos <= targetPosition; pos += step) {
        stateListenerCb!({
          isPlaying: true,
          isBuffering: false,
          duration,
          position: pos,
          repeatMode,
        });
      }
    }

    it("scrobbleSong should fire when duration threshold is met via continuous playback", async () => {
      await playPlaylist([sampleSong1], 0);
      jest.clearAllMocks();

      simulateContinuousPlayback(300, 241, 2);

      expect(api.scrobbleSong).toHaveBeenCalledWith("song-1", expect.any(Number));
    });

    it("scrobbleSong should fire when percent threshold is met via continuous playback", async () => {
      await playPlaylist([sampleSong1], 0);
      jest.clearAllMocks();

      simulateContinuousPlayback(200, 152, 2);

      expect(api.scrobbleSong).toHaveBeenCalledWith("song-1", expect.any(Number));
    });

    it("scrobbleSong should not fire on seek jump ahead past threshold without listening", async () => {
      await playPlaylist([sampleSong1], 0);
      jest.clearAllMocks();

      await seekToPosition(245);
      stateListenerCb!({
        isPlaying: true,
        isBuffering: false,
        duration: 300,
        position: 245,
        repeatMode: "off",
      });

      expect(api.scrobbleSong).not.toHaveBeenCalled();
    });

    it("scrobbleSong should not fire twice for the same track", async () => {
      await playPlaylist([sampleSong1], 0);
      jest.clearAllMocks();

      simulateContinuousPlayback(300, 241, 2);
      stateListenerCb!({
        isPlaying: true,
        isBuffering: false,
        duration: 300,
        position: 250,
        repeatMode: "off",
      });

      expect(api.scrobbleSong).toHaveBeenCalledTimes(1);
    });

    it("scrobbled label should reset when next track starts after natural track end", async () => {
      await playPlaylist([sampleSong1, sampleSong2], 0);

      // Scrobble song 1 by meeting duration threshold via continuous playback
      simulateContinuousPlayback(300, 241, 2);
      expect(api.scrobbleSong).toHaveBeenCalledWith("song-1", expect.any(Number));
      await Promise.resolve();
      expect(getPlayerState().scrobbled).toBe(true);
      jest.clearAllMocks();

      // Natural track end
      await trackEndedCb!();

      // A stale playback-state callback arrives before loadTrack resolves
      stateListenerCb!({
        isPlaying: true,
        isBuffering: false,
        duration: 300,
        position: 241, // stale high position from song-1
        repeatMode: "off",
      });

      expect(getPlayerState().currentTrack?.id).toBe("song-2");
      // scrobbled must be false — the label should have disappeared
      expect(getPlayerState().scrobbled).toBe(false);
      // scrobbleSong must NOT have fired for song-2 yet
      expect(api.scrobbleSong).not.toHaveBeenCalled();
    });

    it("scrobbleSong failure should queue track into pending_scrobbles and mark scrobbled", async () => {
      await playPlaylist([sampleSong1], 0);
      jest.clearAllMocks();

      (api.scrobbleSong as jest.Mock).mockRejectedValueOnce(new Error("network error"));

      simulateContinuousPlayback(300, 241, 2);
      await Promise.resolve();

      expect(api.scrobbleSong).toHaveBeenCalledWith("song-1", expect.any(Number));
      expect(addPendingScrobble).toHaveBeenCalledWith("song-1", expect.any(Number));
      expect(getPlayerState().scrobbled).toBe(true);
    });

    it("repeat-one mode should reset scrobble guard on loop so each iteration scrobbles", async () => {
      await playPlaylist([sampleSong1], 0);
      await setPlaybackRepeatMode("one");
      jest.clearAllMocks();

      simulateContinuousPlayback(300, 245, 2, "one");
      await Promise.resolve();
      expect(api.scrobbleSong).toHaveBeenCalledWith("song-1", expect.any(Number));
      expect(getPlayerState().scrobbled).toBe(true);

      // Loop occurs: position jumps back near 0
      stateListenerCb!({
        isPlaying: true,
        isBuffering: false,
        duration: 300,
        position: 1,
        repeatMode: "one",
      });
      await Promise.resolve();
      expect(getPlayerState().scrobbled).toBe(false);

      // Next iteration reaches threshold again via continuous playback
      simulateContinuousPlayback(300, 245, 2, "one");
      await Promise.resolve();
      expect(api.scrobbleSong).toHaveBeenCalledTimes(2);
      expect(getPlayerState().scrobbled).toBe(true);
    });

    it("natural track end should scrobble if listened threshold was reached upon completion", async () => {
      await playPlaylist([sampleSong1, sampleSong2], 0);
      jest.clearAllMocks();

      // Listen to 74s of 100s track (target is 75s, within 2s grace at track end)
      simulateContinuousPlayback(100, 74, 2);
      expect(api.scrobbleSong).not.toHaveBeenCalled();

      // Natural track end fires
      await trackEndedCb!();

      expect(api.scrobbleSong).toHaveBeenCalledWith("song-1", expect.any(Number));
    });

    it("app resume should trigger syncPendingScrobbles", async () => {
      expect(appStateCb).toBeDefined();
      await appStateCb!("active");

      expect(syncPendingScrobbles).toHaveBeenCalled();
    });

    it("playSong should play single song in queue", async () => {
      await playSong(sampleSong2);

      expect(getCurrentQueue()).toEqual([sampleSong2]);
      expect(getCurrentIndex()).toBe(0);
      expect(getCurrentTrack()?.id).toBe("song-2");
    });

    it("playPlaylist with empty songs should return early without action", async () => {
      await playPlaylist([]);
      expect(getCurrentQueue()).toEqual([]);
    });

    it("playPlaylist when shuffle is enabled shuffles remaining tracks and starts selected song", async () => {
      await resetPlayer();
      await setPlaybackShuffle(true);

      const song3: Child = {
        id: "song-3",
        title: "Song Three",
        artist: "Artist 3",
        album: "Album 3",
        duration: 220,
      };

      await playPlaylist([sampleSong1, sampleSong2, song3], 2);

      expect(getCurrentIndex()).toBe(0);
      expect(getCurrentTrack()?.id).toBe("song-3");
      expect(getCurrentQueue()[0].id).toBe("song-3");
      expect(getOriginalQueue()).toEqual([sampleSong1, sampleSong2, song3]);
      expect(getCurrentQueue().length).toBe(3);
    });

    it("playTrackAtIndex with invalid index should return early", async () => {
      await playPlaylist([sampleSong1], 0);
      await playTrackAtIndex(5);
      expect(getCurrentIndex()).toBe(0);
    });

    it("should prioritize cached song playback uri when available", async () => {
      (songCache.getCachedSongPlaybackUri as jest.Mock).mockReturnValue(
        "file:///cache/song-1.flac",
      );

      await playPlaylist([sampleSong1], 0);

      expect(audioPlayback.setPlaylist).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            url: "file:///cache/song-1.flac",
          }),
        ],
        0,
        0,
      );
      expect(getPlayerState().isPlayingFromCache).toBe(true);
      expect(songCache.autoCacheSong).not.toHaveBeenCalled();
      expect(updateSongCacheLastAccessed).toHaveBeenCalledWith("song-1");
    });

    it("should kick off autoCacheSong in background when playing streaming track", async () => {
      (songCache.getCachedSongPlaybackUri as jest.Mock).mockReturnValue(null);

      await playPlaylist([sampleSong1], 0);

      expect(audioPlayback.setPlaylist).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            url: "https://stream/song-1",
          }),
        ],
        0,
        0,
      );
      expect(getPlayerState().isPlayingFromCache).toBe(false);
      expect(songCache.autoCacheSong).toHaveBeenCalledWith("song-1");
      expect(updateSongCacheLastAccessed).not.toHaveBeenCalled();
    });
  });

  describe("playNext and playPrevious", () => {
    it("playNext should advance to next song in queue", async () => {
      await playPlaylist([sampleSong1, sampleSong2], 0);
      expect(getCurrentIndex()).toBe(0);

      await playNext();
      expect(getCurrentIndex()).toBe(1);
      expect(getCurrentTrack()?.id).toBe("song-2");
    });

    it("playNext at end of queue with repeatMode=all should loop to start", async () => {
      await playPlaylist([sampleSong1, sampleSong2], 1);
      await setPlaybackRepeatMode("all");

      await playNext();
      expect(getCurrentIndex()).toBe(0);
    });

    it("playPrevious should move to previous song in queue", async () => {
      await playPlaylist([sampleSong1, sampleSong2], 1);

      await playPrevious();
      expect(getCurrentIndex()).toBe(0);
      expect(getCurrentTrack()?.id).toBe("song-1");
    });

    it("playPrevious at start of queue with repeatMode=all should loop to end", async () => {
      await playPlaylist([sampleSong1, sampleSong2], 0);
      await setPlaybackRepeatMode("all");

      await playPrevious();
      expect(getCurrentIndex()).toBe(1);
    });
  });

  describe("dynamic queue operations", () => {
    const song3: Child = {
      id: "song-3",
      title: "Song Three",
      artist: "Artist 3",
      duration: 210,
    };
    const song4: Child = {
      id: "song-4",
      title: "Song Four",
      artist: "Artist 4",
      duration: 240,
    };

    it("playNext(song) should insert track immediately after active track", async () => {
      await playPlaylist([sampleSong1, sampleSong2], 0);
      expect(getCurrentQueue().map((s) => s.id)).toEqual(["song-1", "song-2"]);
      expect(getCurrentIndex()).toBe(0);

      await playNext(song3);
      expect(getCurrentQueue().map((s) => s.id)).toEqual([
        "song-1",
        "song-3",
        "song-2",
      ]);
      expect(getCurrentIndex()).toBe(0);
      expect(getCurrentTrack()?.id).toBe("song-1");
      expect(getPlayerState().hasNext).toBe(true);
    });

    it("playNext(song) on empty queue should immediately start playback", async () => {
      await resetPlayer();
      expect(getCurrentQueue().length).toBe(0);

      await playNext(song3);
      expect(getCurrentQueue().map((s) => s.id)).toEqual(["song-3"]);
      expect(getCurrentTrack()?.id).toBe("song-3");
      expect(audioPlayback.setPlaylist).toHaveBeenCalled();
    });

    it("addToQueue(song) should append track to end of queue", async () => {
      await playPlaylist([sampleSong1, sampleSong2], 0);

      await addToQueue(song3);
      expect(getCurrentQueue().map((s) => s.id)).toEqual([
        "song-1",
        "song-2",
        "song-3",
      ]);
      expect(getCurrentIndex()).toBe(0);
    });

    it("addToQueue(song) on empty queue should start playback", async () => {
      await resetPlayer();
      await addToQueue(song3);

      expect(getCurrentQueue().map((s) => s.id)).toEqual(["song-3"]);
      expect(getCurrentTrack()?.id).toBe("song-3");
      expect(audioPlayback.setPlaylist).toHaveBeenCalled();
    });

    it("addToQueue with array should append multiple tracks", async () => {
      await playPlaylist([sampleSong1], 0);

      await addToQueue([song3, song4]);
      expect(getCurrentQueue().map((s) => s.id)).toEqual([
        "song-1",
        "song-3",
        "song-4",
      ]);
    });

    it("removeFromQueue should remove upcoming track without affecting currentIndex or playback", async () => {
      await playPlaylist([sampleSong1, sampleSong2, song3], 0);
      expect(getCurrentIndex()).toBe(0);

      const removed = removeFromQueue(1);
      expect(removed).toBe(true);
      expect(getCurrentQueue().map((s) => s.id)).toEqual(["song-1", "song-3"]);
      expect(getCurrentIndex()).toBe(0);
      expect(getCurrentTrack()?.id).toBe("song-1");
    });

    it("removeFromQueue should decrement currentIndex when removing track before active track", async () => {
      await playPlaylist([sampleSong1, sampleSong2, song3], 1);
      expect(getCurrentIndex()).toBe(1);
      expect(getCurrentTrack()?.id).toBe("song-2");

      const removed = removeFromQueue(0);
      expect(removed).toBe(true);
      expect(getCurrentQueue().map((s) => s.id)).toEqual(["song-2", "song-3"]);
      expect(getCurrentIndex()).toBe(0);
      expect(getCurrentTrack()?.id).toBe("song-2");
    });

    it("removeFromQueue should adjust index when removing active track without stopping playback", async () => {
      await playPlaylist([sampleSong1, sampleSong2, song3], 0);
      (audioPlayback.stop as jest.Mock).mockClear();
      expect(getCurrentTrack()?.id).toBe("song-1");

      const removed = removeFromQueue(0);
      expect(removed).toBe(true);
      expect(getCurrentQueue().map((s) => s.id)).toEqual(["song-2", "song-3"]);
      // Audio is not stopped
      expect(audioPlayback.stop).not.toHaveBeenCalled();
    });

    it("removeFromQueue should return false for invalid indices", async () => {
      await playPlaylist([sampleSong1], 0);
      expect(removeFromQueue(-1)).toBe(false);
      expect(removeFromQueue(5)).toBe(false);
      expect(getCurrentQueue().length).toBe(1);
    });

    it("clearQueue should remove all upcoming tracks after current track", async () => {
      await playPlaylist([sampleSong1, sampleSong2, song3, song4], 1);
      expect(getCurrentIndex()).toBe(1);
      expect(getCurrentTrack()?.id).toBe("song-2");

      clearQueue();
      expect(getCurrentQueue().map((s) => s.id)).toEqual([
        "song-1",
        "song-2",
      ]);
      expect(getCurrentIndex()).toBe(1);
      expect(getPlayerState().hasNext).toBe(false);
    });

    it("moveQueueItem should reorder items and track currentIndex correctly", async () => {
      await playPlaylist([sampleSong1, sampleSong2, song3], 1);
      expect(getCurrentIndex()).toBe(1);

      // Move active track (index 1) to end (index 2)
      const success = moveQueueItem(1, 2);
      expect(success).toBe(true);
      expect(getCurrentQueue().map((s) => s.id)).toEqual([
        "song-1",
        "song-3",
        "song-2",
      ]);
      expect(getCurrentIndex()).toBe(2);

      // Invalid moves
      expect(moveQueueItem(-1, 0)).toBe(false);
      expect(moveQueueItem(0, 10)).toBe(false);
      expect(moveQueueItem(1, 1)).toBe(false);
    });

    it("setQueue should replace queue and keep currentTrack index synchronized", async () => {
      await playPlaylist([sampleSong1, sampleSong2], 0);

      setQueue([song3, sampleSong1, song4]);
      expect(getCurrentQueue().map((s) => s.id)).toEqual([
        "song-3",
        "song-1",
        "song-4",
      ]);
      expect(getCurrentIndex()).toBe(1);
      expect(getCurrentTrack()?.id).toBe("song-1");
    });
  });

  describe("playback controls", () => {
    it("pausePlayback calls pause", async () => {
      await pausePlayback();
      expect(audioPlayback.pause).toHaveBeenCalled();
    });

    it("resumePlayback calls play", async () => {
      await resumePlayback();
      expect(audioPlayback.play).toHaveBeenCalled();
    });

    it("togglePlayback pauses when playing and resumes when paused", async () => {
      (audioPlayback.getPlaybackStatus as jest.Mock).mockResolvedValueOnce({
        isPlaying: true,
      });
      await togglePlayback();
      expect(audioPlayback.pause).toHaveBeenCalled();

      (audioPlayback.getPlaybackStatus as jest.Mock).mockResolvedValueOnce({
        isPlaying: false,
      });
      await togglePlayback();
      expect(audioPlayback.play).toHaveBeenCalled();
    });

    it("stopPlayback calls stop and clears current track", async () => {
      await playPlaylist([sampleSong1], 0);
      await stopPlayback();

      expect(audioPlayback.stop).toHaveBeenCalled();
      expect(getCurrentTrack()).toBeNull();
    });

    it("seekToPosition calls seekTo", async () => {
      await seekToPosition(45);
      expect(audioPlayback.seekTo).toHaveBeenCalledWith(45);
    });

    it("setPlaybackVolume calls setVolume", async () => {
      await setPlaybackVolume(0.8);
      expect(audioPlayback.setVolume).toHaveBeenCalledWith(0.8);
    });

    it("cycleRepeatMode cycles off -> all -> one -> off", async () => {
      expect(getCurrentRepeatMode()).toBe("off");

      await cycleRepeatMode();
      expect(getCurrentRepeatMode()).toBe("all");

      await cycleRepeatMode();
      expect(getCurrentRepeatMode()).toBe("one");

      await cycleRepeatMode();
      expect(getCurrentRepeatMode()).toBe("off");
    });

    it("toggleShuffle toggles shuffle on and off, preserving originalQueue and updating currentIndex", async () => {
      await resetPlayer();
      const song3: Child = {
        id: "song-3",
        title: "Song Three",
        artist: "Artist 3",
        album: "Album 3",
        duration: 220,
      };
      await playPlaylist([sampleSong1, sampleSong2, song3], 1);

      expect(getCurrentShuffle()).toBe(false);
      expect(getCurrentTrack()?.id).toBe("song-2");
      expect(getOriginalQueue()).toEqual([sampleSong1, sampleSong2, song3]);

      const shuffledState = await toggleShuffle();
      expect(shuffledState).toBe(true);
      expect(getCurrentShuffle()).toBe(true);
      expect(getPlayerState().shuffle).toBe(true);
      expect(getCurrentQueue()[0].id).toBe("song-2");
      expect(getCurrentIndex()).toBe(0);
      expect(getCurrentQueue().length).toBe(3);
      const ids = getCurrentQueue().map((s) => s.id).sort();
      expect(ids).toEqual(["song-1", "song-2", "song-3"]);

      const unShuffledState = await toggleShuffle();
      expect(unShuffledState).toBe(false);
      expect(getCurrentShuffle()).toBe(false);
      expect(getPlayerState().shuffle).toBe(false);
      expect(getCurrentQueue()).toEqual([sampleSong1, sampleSong2, song3]);
      expect(getCurrentIndex()).toBe(1);
      expect(getCurrentTrack()?.id).toBe("song-2");
    });

    it("setPlaybackShuffle sets shuffle explicitly", async () => {
      await resetPlayer();
      await playPlaylist([sampleSong1, sampleSong2], 0);

      await setPlaybackShuffle(true);
      expect(getCurrentShuffle()).toBe(true);

      await setPlaybackShuffle(true);
      expect(getCurrentShuffle()).toBe(true);

      await setPlaybackShuffle(false);
      expect(getCurrentShuffle()).toBe(false);
    });

    it("getStatus updates lastPlaybackStatus and returns it", async () => {
      (audioPlayback.getPlaybackStatus as jest.Mock).mockResolvedValueOnce({
        isPlaying: true,
        isBuffering: false,
        duration: 300,
        position: 150,
        repeatMode: "one",
      });

      const status = await getStatus();
      expect(status.position).toBe(150);
      expect(getPlayerState().position).toBe(150);
    });
  });

  describe("events, failover and state subscriptions", () => {
    it("subscribePlayerState should notify listener immediately and on changes", async () => {
      const listener = jest.fn();
      const unsubscribe = subscribePlayerState(listener);

      expect(listener).toHaveBeenCalled();

      await playPlaylist([sampleSong1], 0);
      expect(listener).toHaveBeenCalledTimes(2);

      unsubscribe();
      await stopPlayback();
      expect(listener).toHaveBeenCalledTimes(2);
    });

    it("should catch listener error in notifyStateChanged", async () => {
      const badListener = jest.fn()
        .mockImplementationOnce(() => {})
        .mockImplementation(() => {
          throw new Error("listener error");
        });
      const unsubscribe = subscribePlayerState(badListener);
      expect(badListener).toHaveBeenCalledTimes(1);

      await stopPlayback();
      expect(badListener).toHaveBeenCalledTimes(2);
      unsubscribe();
    });

    it("track ended and next/prev native listeners should trigger track changes", async () => {
      await playPlaylist([sampleSong1, sampleSong2], 0);

      trackEndedCb?.();
      expect(getCurrentIndex()).toBe(1);

      prevTrackCb?.();
      expect(getCurrentIndex()).toBe(0);

      nextTrackCb?.();
      expect(getCurrentIndex()).toBe(1);
    });

    it("playback state and repeat mode native listeners should update state", async () => {
      await playPlaylist([sampleSong1], 0);

      stateListenerCb?.({
        isPlaying: true,
        isBuffering: false,
        duration: 200,
        position: 50,
        repeatMode: "off",
      });
      expect(getPlayerState().isPlaying).toBe(true);
      expect(getPlayerState().position).toBe(50);

      repeatModeCb?.({ mode: "all" });
      expect(getCurrentRepeatMode()).toBe("all");
    });

    it("should reload track and resume from last position when resumed after notification dismissal (playback stopped)", async () => {
      await playPlaylist([sampleSong1], 0);

      // Playback is playing at position 45
      stateListenerCb?.({
        isPlaying: true,
        isBuffering: false,
        duration: 200,
        position: 45,
        repeatMode: "off",
      });
      expect(getPlayerState().position).toBe(45);
      expect(getPlayerState().isPlaying).toBe(true);

      // System notification is dismissed -> onPlaybackStopped event fired
      playbackStoppedCb?.();

      expect(getPlayerState().isPlaying).toBe(false);
      expect(getPlayerState().position).toBe(45);

      (audioPlayback.setPlaylist as jest.Mock).mockClear();
      (audioPlayback.seekTo as jest.Mock).mockClear();

      // User taps play on mini player
      await togglePlayback();

      // Should reload track and restore position
      expect(audioPlayback.setPlaylist).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            title: "Song One",
          }),
        ]),
        0,
        0,
      );
      expect(audioPlayback.seekTo).toHaveBeenCalledWith(45);
    });

    it("repeat all should wrap around to first track when last track ends", async () => {
      await playPlaylist([sampleSong1, sampleSong2], 1);
      await setPlaybackRepeatMode("all");
      expect(getCurrentIndex()).toBe(1);
      expect(getCurrentTrack()?.id).toBe("song-2");

      jest.clearAllMocks();

      await playNext();

      // Should wrap around to song-1
      expect(getCurrentIndex()).toBe(0);
      expect(getCurrentTrack()?.id).toBe("song-1");
      expect(audioPlayback.seekToTrack).toHaveBeenCalledWith(0, 0);
    });

    it("should recover from cache playback error by switching to remote stream", async () => {
      (songCache.getCachedSongPlaybackUri as jest.Mock).mockReturnValue(
        "file:///cached/song-1.mp3",
      );
      await playPlaylist([sampleSong1], 0);
      expect(getPlayerState().isPlayingFromCache).toBe(true);

      // Simulate playback status with position
      stateListenerCb?.({
        isPlaying: true,
        isBuffering: false,
        duration: 200,
        position: 40,
        repeatMode: "off",
      });

      await playbackErrorCb?.({ errorCode: "LOAD_ERR", message: "disk read error" });

      expect(audioPlayback.loadTrack).toHaveBeenCalledWith(
        expect.objectContaining({
          url: "https://stream/song-1",
        }),
      );
      expect(audioPlayback.seekTo).toHaveBeenCalledWith(40);
    });

    it("should switch to remote stream if cached track is deleted while playing", async () => {
      (songCache.getCachedSongPlaybackUri as jest.Mock).mockReturnValue(
        "file:///cached/song-1.mp3",
      );
      await playPlaylist([sampleSong1], 0);

      await songCacheCb?.({ songId: "song-1", entry: null });

      expect(audioPlayback.loadTrack).toHaveBeenCalledWith(
        expect.objectContaining({
          url: "https://stream/song-1",
        }),
      );
    });
  });

  describe("playTestSound", () => {
    it("should resolve asset and call native playTestSound without affecting currentTrack", async () => {
      jest.spyOn(Image, "resolveAssetSource").mockReturnValue({
        uri: "file:///assets/test.wav",
        width: 0,
        height: 0,
        scale: 1,
      });

      const initialTrack = getCurrentTrack();
      await playTestSound();

      expect(getCurrentTrack()).toBe(initialTrack);
      expect(audioPlayback.playTestSound).toHaveBeenCalledWith(
        "file:///assets/test.wav",
      );
      expect(audioPlayback.loadTrack).not.toHaveBeenCalled();
    });

    it("should catch error in playTestSound gracefully", async () => {
      jest.spyOn(Image, "resolveAssetSource").mockImplementationOnce(() => {
        throw new Error("asset resolve error");
      });
      await expect(playTestSound()).resolves.not.toThrow();
    });

    it("should call native stopTestSound and catch errors gracefully", async () => {
      await stopTestSound();
      expect(audioPlayback.stopTestSound).toHaveBeenCalled();

      (audioPlayback.stopTestSound as jest.Mock).mockRejectedValueOnce(
        new Error("stop test error"),
      );
      await expect(stopTestSound()).resolves.not.toThrow();
    });
  });

  describe("error handling in player service", () => {
    it("should catch stop error during resetPlayer", async () => {
      (audioPlayback.stop as jest.Mock).mockRejectedValueOnce(
        new Error("stop error"),
      );
      await expect(resetPlayer()).resolves.not.toThrow();
    });

    it("should catch track loading error during playTrackAtIndex", async () => {
      (audioPlayback.setPlaylist as jest.Mock).mockRejectedValueOnce(
        new Error("load failed"),
      );
      await expect(playPlaylist([sampleSong1], 0)).resolves.not.toThrow();
    });

    it("should trigger offline snackbar when playTrackAtIndex encounters network error", async () => {
      const snackbarSpy = jest
        .spyOn(snackbarModule, "showOfflineSnackbar")
        .mockImplementation(() => {});
      (audioPlayback.setPlaylist as jest.Mock).mockRejectedValueOnce(
        new TypeError("Network request failed"),
      );
      await expect(playPlaylist([sampleSong1], 0)).resolves.not.toThrow();
      expect(snackbarSpy).toHaveBeenCalledTimes(1);
      snackbarSpy.mockRestore();
    });
  });

  describe("usePlayerState hook", () => {
    it("should initialize and render player state hook", () => {
      function TestHookComponent() {
        const state = usePlayerState();
        return React.createElement("text", null, state.isPlaying ? "playing" : "paused");
      }

      let tree: any;
      renderer.act(() => {
        tree = renderer.create(React.createElement(TestHookComponent));
      });

      expect(tree.toJSON()).toEqual({
        type: "text",
        props: {},
        children: ["paused"],
      });
      renderer.act(() => {
        tree.unmount();
      });
    });

    it("should update state when playback status changes via listener", async () => {
      function TestPlayingComponent() {
        const state = usePlayerState();
        return React.createElement("text", null, `${state.isPlaying}-${state.position}`);
      }

      let tree: any;
      renderer.act(() => {
        tree = renderer.create(React.createElement(TestPlayingComponent));
      });

      expect(tree.toJSON()).toEqual({
        type: "text",
        props: {},
        children: ["false-0"],
      });

      // Simulate playing state update from native listener
      await renderer.act(async () => {
        stateListenerCb?.({
          isPlaying: true,
          isBuffering: false,
          duration: 200,
          position: 10,
          repeatMode: "off",
        });
      });

      expect(tree.toJSON()).toEqual({
        type: "text",
        props: {},
        children: ["true-10"],
      });

      renderer.act(() => {
        tree.unmount();
      });
    });

    it("should return playback queue state and update when queue changes", async () => {
      await playPlaylist([sampleSong1, sampleSong2], 0);

      const qState = getPlaybackQueueState();
      expect(qState.queue).toEqual([sampleSong1, sampleSong2]);
      expect(qState.currentIndex).toBe(0);
      expect(qState.currentTrack?.id).toBe("song-1");

      function TestQueueComponent() {
        const { queue, currentIndex } = usePlaybackQueue();
        return React.createElement("text", null, `${currentIndex}:${queue.map((s) => s.id).join(",")}`);
      }

      let tree: any;
      renderer.act(() => {
        tree = renderer.create(React.createElement(TestQueueComponent));
      });

      expect(tree.toJSON()).toEqual({
        type: "text",
        props: {},
        children: ["0:song-1,song-2"],
      });

      // Move queue item
      renderer.act(() => {
        moveQueueItem(0, 1);
      });

      expect(tree.toJSON()).toEqual({
        type: "text",
        props: {},
        children: ["1:song-2,song-1"],
      });

      // Remove queue item
      renderer.act(() => {
        removeFromQueue(0);
      });

      expect(tree.toJSON()).toEqual({
        type: "text",
        props: {},
        children: ["0:song-1"],
      });

      renderer.act(() => {
        tree.unmount();
      });
    });
  });

  describe("session persistence and hydration", () => {
    it("should persist session when playlist starts", async () => {
      await playPlaylist([sampleSong1, sampleSong2], 0);

      expect(savePlayerSession).toHaveBeenCalledWith(
        expect.objectContaining({
          queue: [sampleSong1, sampleSong2],
          currentIndex: 0,
          position: 0,
          repeatMode: "off",
        }),
      );
    });

    it("should persist session when playback is paused", async () => {
      await playPlaylist([sampleSong1], 0);
      (savePlayerSession as jest.Mock).mockClear();

      stateListenerCb!({
        isPlaying: true,
        isBuffering: false,
        duration: 200,
        position: 45,
        repeatMode: "off",
      });

      await pausePlayback();

      expect(savePlayerSession).toHaveBeenCalledWith(
        expect.objectContaining({
          queue: [sampleSong1],
          currentIndex: 0,
          position: 45,
          repeatMode: "off",
        }),
      );
    });

    it("should persist session when repeat mode is changed", async () => {
      await playPlaylist([sampleSong1], 0);
      (savePlayerSession as jest.Mock).mockClear();

      await setPlaybackRepeatMode("all");

      expect(savePlayerSession).toHaveBeenCalledWith(
        expect.objectContaining({
          repeatMode: "all",
        }),
      );
    });

    it("should persist session periodically (throttled) during playback", async () => {
      await playPlaylist([sampleSong1], 0);
      (savePlayerSession as jest.Mock).mockClear();

      const realDateNow = Date.now;
      try {
        let mockedTime = 100000;
        Date.now = jest.fn(() => mockedTime);

        // First update at mockedTime (100000)
        stateListenerCb!({
          isPlaying: true,
          isBuffering: false,
          duration: 200,
          position: 10,
          repeatMode: "off",
        });
        expect(savePlayerSession).toHaveBeenCalledTimes(1);
        (savePlayerSession as jest.Mock).mockClear();

        // 3 seconds later (< 10s throttle) - should NOT trigger save
        mockedTime += 3000;
        stateListenerCb!({
          isPlaying: true,
          isBuffering: false,
          duration: 200,
          position: 13,
          repeatMode: "off",
        });
        expect(savePlayerSession).not.toHaveBeenCalled();

        // 11 seconds later (total 14s > 10s throttle) - should trigger save
        mockedTime += 11000;
        stateListenerCb!({
          isPlaying: true,
          isBuffering: false,
          duration: 200,
          position: 24,
          repeatMode: "off",
        });
        expect(savePlayerSession).toHaveBeenCalledTimes(1);
        expect(savePlayerSession).toHaveBeenCalledWith(
          expect.objectContaining({
            position: 24,
          }),
        );
      } finally {
        Date.now = realDateNow;
      }
    });

    it("should clear session when player is reset", async () => {
      await playPlaylist([sampleSong1], 0);
      await resetPlayer();

      expect(clearPlayerSession).toHaveBeenCalled();
    });

    it("hydratePlayerSession should restore queue, index, position, and native repeatMode", async () => {
      (getPlayerSession as jest.Mock).mockReturnValueOnce({
        queue: [sampleSong1, sampleSong2],
        currentIndex: 1,
        position: 50,
        repeatMode: "all",
        updatedAt: "2026-09-19T00:00:00.000Z",
      });

      await hydratePlayerSession();

      expect(getCurrentQueue()).toEqual([sampleSong1, sampleSong2]);
      expect(getCurrentIndex()).toBe(1);
      expect(getCurrentTrack()?.id).toBe("song-2");
      expect(getCurrentRepeatMode()).toBe("all");
      expect(audioPlayback.setRepeatMode).toHaveBeenCalledWith("all");
      const state = getPlayerState();
      expect(state.position).toBe(50);
      expect(state.isPlaying).toBe(false);
    });

    it("hydratePlayerSession should restore shuffle and originalQueue", async () => {
      (getPlayerSession as jest.Mock).mockReturnValueOnce({
        queue: [sampleSong2, sampleSong1],
        currentIndex: 0,
        position: 45,
        repeatMode: "off",
        shuffle: true,
        originalQueue: [sampleSong1, sampleSong2],
        updatedAt: "2026-09-19T00:00:00.000Z",
      });

      await hydratePlayerSession();

      expect(getCurrentShuffle()).toBe(true);
      expect(getPlayerState().shuffle).toBe(true);
      expect(getCurrentQueue()).toEqual([sampleSong2, sampleSong1]);
      expect(getOriginalQueue()).toEqual([sampleSong1, sampleSong2]);
    });

    it("resetPlayer clears shuffle and original queue", async () => {
      await playPlaylist([sampleSong1, sampleSong2], 0);
      await setPlaybackShuffle(true);
      expect(getCurrentShuffle()).toBe(true);

      await resetPlayer();
      expect(getCurrentShuffle()).toBe(false);
      expect(getOriginalQueue()).toEqual([]);
      expect(getCurrentQueue()).toEqual([]);
    });

    it("resumePlayback after cold start hydration should load track and seek to saved position", async () => {
      (getPlayerSession as jest.Mock).mockReturnValueOnce({
        queue: [sampleSong1, sampleSong2],
        currentIndex: 1,
        position: 65,
        repeatMode: "off",
        updatedAt: "2026-09-19T00:00:00.000Z",
      });

      await hydratePlayerSession();

      await resumePlayback();

      expect(audioPlayback.setPlaylist).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            title: "Song Two",
          }),
        ]),
        1,
        0,
      );
      expect(audioPlayback.seekTo).toHaveBeenCalledWith(65);
    });

    it("togglePlayback after cold start hydration should call resumePlayback and seek to saved position", async () => {
      (getPlayerSession as jest.Mock).mockReturnValueOnce({
        queue: [sampleSong1, sampleSong2],
        currentIndex: 0,
        position: 30,
        repeatMode: "off",
        updatedAt: "2026-09-19T00:00:00.000Z",
      });

      await hydratePlayerSession();

      await togglePlayback();

      expect(audioPlayback.setPlaylist).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            title: "Song One",
          }),
        ]),
        0,
        0,
      );
      expect(audioPlayback.seekTo).toHaveBeenCalledWith(30);
    });

    it("seekToPosition before track is active should update state position and persist", async () => {
      (getPlayerSession as jest.Mock).mockReturnValueOnce({
        queue: [sampleSong1],
        currentIndex: 0,
        position: 10,
        repeatMode: "off",
        updatedAt: "2026-09-19T00:00:00.000Z",
      });

      await hydratePlayerSession();
      (savePlayerSession as jest.Mock).mockClear();

      await seekToPosition(75);

      expect(getPlayerState().position).toBe(75);
      expect(savePlayerSession).toHaveBeenCalledWith(
        expect.objectContaining({
          position: 75,
        }),
      );
      // Native seekTo should not be called because track is not active yet in ExoPlayer
      expect(audioPlayback.seekTo).not.toHaveBeenCalled();
    });

    it("updateKeepPlayingOnAppDismissed should update db and native audioPlayback", async () => {
      await updateKeepPlayingOnAppDismissed(true);

      expect(setKeepPlayingOnAppDismissed).toHaveBeenCalledWith(true);
      expect(audioPlayback.setStopOnAppDismissed).toHaveBeenCalledWith(false);

      await updateKeepPlayingOnAppDismissed(false);

      expect(setKeepPlayingOnAppDismissed).toHaveBeenCalledWith(false);
      expect(audioPlayback.setStopOnAppDismissed).toHaveBeenCalledWith(true);
    });

    it("hydratePlayerSession should synchronize stopOnAppDismissed from db", () => {
      (getKeepPlayingOnAppDismissed as jest.Mock).mockReturnValueOnce(true);

      hydratePlayerSession();

      expect(audioPlayback.setStopOnAppDismissed).toHaveBeenCalledWith(false);
    });

    describe("toggleStarCurrentTrack and setRatingCurrentTrack", () => {
      it("toggleStarCurrentTrack should toggle star on and call star API and update db", async () => {
        await playSong({ id: "song-10", title: "Song 10" } as Child);
        expect(getPlayerState().currentTrack?.starred).toBeFalsy();

        const res = await toggleStarCurrentTrack();
        expect(res).toBe(true);
        expect(api.star).toHaveBeenCalledWith("song-10");
        expect(getPlayerState().currentTrack?.starred).toBeTruthy();

        // Toggling again should unstar
        const resUnstar = await toggleStarCurrentTrack();
        expect(resUnstar).toBe(false);
        expect(api.unstar).toHaveBeenCalledWith("song-10");
        expect(getPlayerState().currentTrack?.starred).toBeNull();
      });

      it("setRatingCurrentTrack should update rating and call setRating API", async () => {
        await playSong({ id: "song-11", title: "Song 11" } as Child);
        expect(getPlayerState().currentTrack?.userRating).toBeFalsy();

        const rating = await setRatingCurrentTrack(4);
        expect(rating).toBe(4);
        expect(api.setRating).toHaveBeenCalledWith("song-11", 4);
        expect(getPlayerState().currentTrack?.userRating).toBe(4);

        // Clicking same rating should clear it
        const cleared = await setRatingCurrentTrack(4);
        expect(cleared).toBe(0);
        expect(api.setRating).toHaveBeenCalledWith("song-11", 0);
        expect(getPlayerState().currentTrack?.userRating).toBeNull();
      });

      it("setPlaybackSpeed should update speed, persist setting, and call native module", async () => {
        await setPlaybackSpeed(1.25);
        expect(audioPlayback.setPlaybackSpeed).toHaveBeenCalledWith(1.25);
        expect(getPlayerState().playbackSpeed).toBe(1.25);

        // Clamp upper and lower bounds
        await setPlaybackSpeed(5.0);
        expect(audioPlayback.setPlaybackSpeed).toHaveBeenCalledWith(3.0);
        expect(getPlayerState().playbackSpeed).toBe(3.0);

        await setPlaybackSpeed(0.1);
        expect(audioPlayback.setPlaybackSpeed).toHaveBeenCalledWith(0.25);
        expect(getPlayerState().playbackSpeed).toBe(0.25);
      });
    });

    describe("completed tracks dedupe & removeFromQueue scrobble reset", () => {
      const songA: Child = { id: "song-a", title: "Track A", duration: 100 };
      const songB: Child = { id: "song-b", title: "Track B", duration: 100 };

      it("does not double-scrobble when JS transition already scrobbled before AppState active drain", async () => {
        await playPlaylist([songA, songB], 0);

        for (let pos = 0; pos <= 80; pos += 10) {
          stateListenerCb?.({
            isPlaying: true,
            isBuffering: false,
            duration: 100,
            position: pos,
            repeatMode: "off",
          });
        }

        await Promise.resolve();
        expect(api.scrobbleSong).toHaveBeenCalledTimes(1);
        expect(api.scrobbleSong).toHaveBeenCalledWith("song-a", expect.any(Number));

        mediaItemTransitionCb?.({ index: 1, mediaId: "song-b" });
        await Promise.resolve();

        (audioPlayback.getCompletedTracks as jest.Mock).mockResolvedValueOnce([
          { mediaId: "song-a", index: 0, timestamp: Date.now() },
        ]);
        await appStateCb?.("active");

        const songAScrobbles = (api.scrobbleSong as jest.Mock).mock.calls.filter(
          ([id]) => id === "song-a",
        );
        expect(songAScrobbles).toHaveLength(1);
      });

      it("uses native completion timestamp on cold drain without prior JS scrobble", async () => {
        await resetPlayer();
        jest.clearAllMocks();

        const completedTs = 1700000123000;
        (getPlayerSession as jest.Mock).mockReturnValueOnce({
          queue: [songA, songB],
          currentIndex: 0,
          position: 0,
          repeatMode: "off",
          shuffle: false,
          originalQueue: [songA, songB],
          updatedAt: "2026-12-09T00:00:00.000Z",
        });
        (audioPlayback.getCompletedTracks as jest.Mock).mockResolvedValueOnce([
          { mediaId: "song-a", index: 0, timestamp: completedTs },
        ]);

        await hydratePlayerSession();

        expect(api.scrobbleSong).toHaveBeenCalledTimes(1);
        expect(api.scrobbleSong).toHaveBeenCalledWith("song-a", completedTs);
      });

      it("resets currentTrack, activePlaybackTrackId, listening time, and scrobble state when removing playing item", async () => {
        await playPlaylist([songA, songB], 0);

        // Accumulate listening time and scrobble songA
        for (let pos = 0; pos <= 80; pos += 10) {
          stateListenerCb?.({
            isPlaying: true,
            isBuffering: false,
            duration: 100,
            position: pos,
            repeatMode: "off",
          });
        }
        await Promise.resolve();
        expect(getPlayerState().scrobbled).toBe(true);

        (api.scrobbleSong as jest.Mock).mockClear();

        const removed = removeFromQueue(0);
        expect(removed).toBe(true);
        expect(getCurrentIndex()).toBe(0);
        expect(getCurrentTrack()?.id).toBe("song-b");
        expect(getPlayerState().scrobbled).toBe(false);

        // Next playback status for songB should evaluate against songB without carried-over listening time
        stateListenerCb?.({
          isPlaying: true,
          isBuffering: false,
          duration: 100,
          position: 10,
          repeatMode: "off",
        });
        await Promise.resolve();
        expect(api.scrobbleSong).not.toHaveBeenCalled();
      });

      it("passes song suffix (defaulting to mp3) in addPlaylistItem when calling addToQueue", async () => {
        await playPlaylist([songA], 0);
        (audioPlayback.addPlaylistItem as jest.Mock).mockClear();

        await addToQueue({ id: "song-flac", title: "Flac Track", suffix: "flac" } as Child);
        expect(audioPlayback.addPlaylistItem).toHaveBeenCalledWith(
          expect.objectContaining({
            mediaId: "song-flac",
            suffix: "flac",
          }),
        );

        await addToQueue({ id: "song-nosuffix", title: "Default Track" } as Child);
        expect(audioPlayback.addPlaylistItem).toHaveBeenCalledWith(
          expect.objectContaining({
            mediaId: "song-nosuffix",
            suffix: "mp3",
          }),
        );
      });
    });
  });
});
