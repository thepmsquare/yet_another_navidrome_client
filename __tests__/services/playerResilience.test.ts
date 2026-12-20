import {
  getCachedSongPlaybackUri,
} from "@/services/songCache";
import {
  getPlayerState,
  playPlaylist,
  resetPlayer,
  retryCurrentStream,
  skipToNextCachedTrack,
} from "@/services/player";
import * as audioPlayback from "@/modules/audio-playback";
import * as api from "@/services/api";
import type { Child } from "@/types";

let playbackErrorCb: ((err: { errorCode?: string; message: string }) => void) | null = null;

jest.mock("@/modules/audio-playback", () => ({
  loadTrack: jest.fn().mockResolvedValue(undefined),
  play: jest.fn().mockResolvedValue(undefined),
  pause: jest.fn().mockResolvedValue(undefined),
  stop: jest.fn().mockResolvedValue(undefined),
  seekTo: jest.fn().mockResolvedValue(undefined),
  seekToTrack: jest.fn().mockResolvedValue(undefined),
  setVolume: jest.fn().mockResolvedValue(undefined),
  setRepeatMode: jest.fn().mockResolvedValue(undefined),
  setShuffleModeEnabled: jest.fn().mockResolvedValue(undefined),
  setPlaybackSpeed: jest.fn().mockResolvedValue(undefined),
  setStopOnAppDismissed: jest.fn().mockResolvedValue(undefined),
  setPlaylist: jest.fn().mockResolvedValue(undefined),
  playTrackAtIndex: jest.fn().mockResolvedValue(undefined),
  updatePlaylistItemUri: jest.fn().mockResolvedValue(undefined),
  getPlaylistState: jest.fn().mockResolvedValue(null),
  drainPendingNativeAutoCache: jest.fn().mockResolvedValue([]),
  addPlaybackStatusListener: jest.fn(() => ({ remove: jest.fn() })),
  addPlaybackStateListener: jest.fn(() => ({ remove: jest.fn() })),
  addPlaybackStoppedListener: jest.fn(() => ({ remove: jest.fn() })),
  addMediaItemTransitionListener: jest.fn(() => ({ remove: jest.fn() })),
  addTrackEndedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNextTrackListener: jest.fn(() => ({ remove: jest.fn() })),
  addPreviousTrackListener: jest.fn(() => ({ remove: jest.fn() })),
  addPlaybackErrorListener: jest.fn((cb) => {
    playbackErrorCb = cb;
    return { remove: jest.fn() };
  }),
  addRepeatModeListener: jest.fn(() => ({ remove: jest.fn() })),
  addShuffleListener: jest.fn(() => ({ remove: jest.fn() })),
}));

const mockCheckServerReachability = jest.fn();
const mockGetConnectivityState = jest.fn();

jest.mock("@/services/connectivity", () => ({
  checkServerReachability: (...args: unknown[]) =>
    mockCheckServerReachability(...args),
  getConnectivityState: () => mockGetConnectivityState(),
  subscribeConnectivity: jest.fn(() => () => {}),
}));

jest.mock("@/services/api", () => ({
  getCoverArtBaseUrl: jest.fn().mockResolvedValue(() => "https://example.com/art"),
  getSongStreamUrl: jest.fn().mockResolvedValue("https://example.com/stream/1"),
  scrobble: jest.fn().mockResolvedValue(true),
  scrobbleSong: jest.fn().mockResolvedValue(true),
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
  getPlaybackSpeedSetting: jest.fn().mockReturnValue(1.0),
  setPlaybackSpeedSetting: jest.fn(),
  getAutoCacheEnabled: jest.fn().mockReturnValue(false),
  getDownloadWifiOnlySetting: jest.fn().mockReturnValue(false),
}));

jest.mock("@/services/songCache", () => ({
  autoCacheSong: jest.fn().mockResolvedValue(undefined),
  getCachedCoverArtUri: jest.fn().mockReturnValue(null),
  getCachedSongPlaybackUri: jest.fn().mockReturnValue(null),
  reconcileNativeAutoCache: jest.fn().mockResolvedValue(undefined),
  subscribeSongCache: jest.fn(() => () => {}),
}));

jest.mock("@/services/scrobbleQueue", () => ({
  syncPendingScrobbles: jest.fn().mockResolvedValue({ synced: 0, failed: 0 }),
  notifyScrobbleQueueChanged: jest.fn(),
}));

jest.mock("@/services/mutationQueue", () => ({
  queueableStar: jest.fn().mockResolvedValue({ queued: false }),
  queueableUnstar: jest.fn().mockResolvedValue({ queued: false }),
  queueableSetRating: jest.fn().mockResolvedValue({ queued: false }),
}));

jest.mock("@/services/snackbar", () => ({
  showSnackbar: jest.fn(),
  showOfflineSnackbar: jest.fn(),
}));

describe("player mid-stream resilience", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockGetConnectivityState.mockReturnValue({
      isEffectivelyOffline: false,
      manualOfflineMode: false,
      isServerReachable: true,
      activeUrl: "https://example.com",
    });
    mockCheckServerReachability.mockResolvedValue(false);
    (getCachedSongPlaybackUri as jest.Mock).mockReturnValue(null);
    await resetPlayer();
  });

  it("pauses and sets streamError with hasNextCached when stream drops and next cached track exists", async () => {
    const queue: Child[] = [
      { id: "s1", title: "uncached 1", isDir: false },
      { id: "s2", title: "cached 2", isDir: false },
    ];
    (getCachedSongPlaybackUri as jest.Mock).mockImplementation((id: string) =>
      id === "s2" ? "file:///cache/s2.mp3" : null,
    );

    await playPlaylist(queue, 0);
    expect(playbackErrorCb).toBeTruthy();

    await playbackErrorCb!({
      errorCode: "ERROR_CODE_IO_NETWORK_CONNECTION_FAILED",
      message: "network error",
    });
    await new Promise((r) => setTimeout(r, 0));

    expect(audioPlayback.pause).toHaveBeenCalled();
    const state = getPlayerState();
    expect(state.streamError).toEqual({
      songId: "s1",
      message: "stream interrupted — connection lost",
      hasNextCached: true,
    });

    const skipped = await skipToNextCachedTrack();
    expect(skipped).toBe(true);
    expect(getPlayerState().currentTrack?.id).toBe("s2");
    expect(getPlayerState().streamError).toBeNull();
  });

  it("retries current stream when server becomes reachable again", async () => {
    const queue: Child[] = [{ id: "s1", title: "uncached 1", isDir: false }];
    await playPlaylist(queue, 0);

    await playbackErrorCb!({
      errorCode: "ERROR_CODE_IO_NETWORK_CONNECTION_FAILED",
      message: "network error",
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(getPlayerState().streamError).not.toBeNull();

    mockCheckServerReachability.mockResolvedValueOnce(true);
    (api.getSongStreamUrl as jest.Mock).mockResolvedValueOnce(
      "https://backup.example.com/stream/1",
    );

    const retried = await retryCurrentStream();
    expect(retried).toBe(true);
    expect(getPlayerState().streamError).toBeNull();
    expect(audioPlayback.loadTrack).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "https://backup.example.com/stream/1",
        playWhenReady: true,
      }),
    );
  });
});
