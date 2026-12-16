import { File } from "expo-file-system";

import { getCoverArtUrl, getSongStreamUrl } from "@/services/api";
import {
  clearAllCachedCoverArt,
  deleteCachedCoverArt,
  getCachedCoverArtUri,
  saveCoverArt,
} from "@/services/coverArtCache";
import {
  clearAllRequestersForSong,
  deleteSongCacheEntry,
  getSongById,
  getSongCacheEntry,
  insertSongCacheEntryIfNotExists,
  isCoverArtUsedByOtherCachedSongs,
  removeFromDownloadQueue,
  updateSongCacheLastAccessed,
  upsertSongCacheEntry,
} from "@/services/db";
import {
  autoCacheSong,
  cacheSongManually,
  cancelSongCaching,
  clearAllAutoCachedSongs,
  clearAllCachedSongs,
  deleteSongFromCache,
  dequeuePendingSong,
  getActiveDownloadSongIds,
  getCachedSongPlaybackUri,
  isSongCaching,
  notifyCacheQueueUpdated,
  notifySongCacheProgress,
  notifySongCacheUpdated,
  resumePendingDownloadsAfterRestart,
  refreshCachedCoverArtForAllSongs,
  STALE_TMP_MAX_AGE_MS,
  subscribeCacheQueue,
  subscribeSongCache,
  subscribeSongCacheProgress,
  sweepStaleTempFiles,
  tryStartNextDownload,
  updateDownloadWifiOnlySetting,
  reconcileNativeAutoCache,
} from "@/services/songCache";
import { SongCacheType } from "@/types";

jest.mock("@/modules/download-service", () => {
  let networkListener: ((isWifi: boolean) => void) | null = null;
  return {
    addDownloadCancelListener: jest.fn(() => ({ remove: jest.fn() })),
    startDownloadForegroundService: jest.fn(),
    updateDownloadProgress: jest.fn(),
    stopDownloadForegroundService: jest.fn(),
    isWifiConnected: jest.fn(() => true),
    addNetworkChangeListener: jest.fn((listener: (isWifi: boolean) => void) => {
      networkListener = listener;
      return { remove: jest.fn() };
    }),
    __triggerNetworkChange: (isWifi: boolean) => {
      if (networkListener) networkListener(isWifi);
    },
  };
});

jest.mock("@/services/coverArtCache", () => ({
  clearAllCachedCoverArt: jest.fn(),
  deleteCachedCoverArt: jest.fn(),
  getCachedCoverArtUri: jest.fn(),
  saveCoverArt: jest.fn(() =>
    Promise.resolve(
      "file:///data/user/0/com.thepmsquare.navidrome_client/files/cover-cache/art.jpg",
    ),
  ),
}));

jest.mock("@/services/api", () => ({
  getCoverArtUrl: jest.fn(() =>
    Promise.resolve("https://example.com/cover.jpg"),
  ),
  getSongStreamUrl: jest.fn(),
}));

jest.mock("@/services/db", () => ({
  clearAllRequestersForSong: jest.fn(),
  deleteAutoSongCacheEntries: jest.fn(),
  deleteSongCacheEntry: jest.fn(),
  dequeuePendingDownload: jest.fn(),
  enqueuePendingDownload: jest.fn(),
  getAutoCacheCount: jest.fn(() => 0),
  getAutoCacheEnabled: jest.fn(() => true),
  getAutoCacheMaxBytes: jest.fn(() => 1024 * 1024 * 1024),
  getAutoCacheSongIds: jest.fn(() => []),
  getAutoCacheTotalSize: jest.fn(() => 0),
  getCachedSongCoverArtTargets: jest.fn(() => []),
  getDownloadQueueState: jest.fn(() => ({ active: null, pending: [] })),
  getDownloadWifiOnlySetting: jest.fn(() => false),
  getLeastRecentlyUsedAutoCacheEntries: jest.fn(() => []),
  getNextPendingDownload: jest.fn(() => null),
  getSongById: jest.fn(),
  getSongCacheEntry: jest.fn(),
  insertSongCacheEntryIfNotExists: jest.fn(),
  isCoverArtUsedByOtherCachedSongs: jest.fn(() => false),
  markDownloadActive: jest.fn(),
  removeFromDownloadQueue: jest.fn(),
  revertActiveDownloadsToPending: jest.fn(() => []),
  setDownloadWifiOnlySetting: jest.fn(),
  updateSongCacheLastAccessed: jest.fn(),
  upsertSongCacheEntry: jest.fn(),
}));

const mockFileDelete = jest.fn();
const mockDirectoryDelete = jest.fn();
const mockDirectoryList = jest.fn((): any[] => []);
const mockDirectoryExists = { current: false };

jest.mock("expo-file-system", () => {
  const mockCreate = jest.fn();
  const mockDownloadFileAsync = jest.fn();

  class MockDirectory {
    get exists() {
      return mockDirectoryExists.current;
    }
    set exists(val: boolean) {
      mockDirectoryExists.current = val;
    }
    create = mockCreate;
    delete = mockDirectoryDelete;
    list = mockDirectoryList;
    uri: string;
    constructor(_parent?: any, name?: string) {
      this.uri = name
        ? `file:///data/user/0/com.thepmsquare.navidrome_client/files/${name}`
        : "file:///data/user/0/com.thepmsquare.navidrome_client/files/manual-cache";
    }
  }

  class MockFile {
    uri: string;
    size = 1048576;
    exists = true;
    delete = mockFileDelete;
    static downloadFileAsync = mockDownloadFileAsync;
    constructor(dirOrUri: any, name?: string) {
      if (name) {
        const base =
          dirOrUri?.uri ||
          "file:///data/user/0/com.thepmsquare.navidrome_client/files/manual-cache";
        this.uri = `${base}/${name}`;
      } else {
        this.uri = typeof dirOrUri === "string" ? dirOrUri : "file:///test/file";
      }
      if (typeof dirOrUri === "string" && dirOrUri.includes("missing")) {
        this.exists = false;
      }
      if (typeof dirOrUri === "string" && dirOrUri.includes("throw_exists")) {
        Object.defineProperty(this, "exists", {
          get: () => {
            throw new Error("exists check failure");
          },
        });
      }
    }
  }

  return {
    Paths: {
      document: new MockDirectory(),
    },
    Directory: MockDirectory,
    File: MockFile,
  };
});

describe("songCache service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should throw error when song is not found", async () => {
    (getSongById as jest.Mock).mockReturnValue(null);

    await expect(cacheSongManually("unknown-song-id")).rejects.toThrow(
      "song with id unknown-song-id not found",
    );
  });

  it("should download song stream to manual-cache folder and record in db", async () => {
    (getSongById as jest.Mock).mockReturnValue({
      id: "song-123",
      title: "Test Track",
      suffix: "flac",
    });
    (getSongStreamUrl as jest.Mock).mockResolvedValue(
      "https://example.com/rest/stream.view?id=song-123",
    );
    (File.downloadFileAsync as jest.Mock).mockResolvedValue({
      uri: "file:///data/user/0/com.thepmsquare.navidrome_client/files/manual-cache/song-123.flac",
      size: 15728640,
    });

    await cacheSongManually("song-123");

    expect(getSongStreamUrl).toHaveBeenCalledWith("song-123");
    expect(File.downloadFileAsync).toHaveBeenCalledWith(
      "https://example.com/rest/stream.view?id=song-123",
      expect.objectContaining({
        uri: "file:///data/user/0/com.thepmsquare.navidrome_client/files/manual-cache/song-123.flac",
      }),
      expect.objectContaining({ idempotent: true }),
    );
    expect(upsertSongCacheEntry).toHaveBeenCalledWith(
      "song-123",
      SongCacheType.Manual,
      "file:///data/user/0/com.thepmsquare.navidrome_client/files/manual-cache/song-123.flac",
      15728640,
    );
    expect(saveCoverArt).toHaveBeenCalledWith(
      "song-123",
      "https://example.com/cover.jpg",
      expect.any(Object),
    );
  });

  it("should download cover art alongside manual song cache when coverArt is present", async () => {
    (getSongById as jest.Mock).mockReturnValue({
      id: "song-with-cover",
      coverArt: "al-42",
      suffix: "mp3",
    });
    (getSongStreamUrl as jest.Mock).mockResolvedValue("https://example.com/stream");
    (getCoverArtUrl as jest.Mock).mockResolvedValue("https://example.com/cover-42.jpg");
    (File.downloadFileAsync as jest.Mock).mockResolvedValue({
      uri: "file:///manual-cache/song-with-cover.mp3",
      size: 1000,
    });

    await cacheSongManually("song-with-cover");

    expect(getCoverArtUrl).toHaveBeenCalledWith("al-42", 600);
    expect(saveCoverArt).toHaveBeenCalledWith(
      "al-42",
      "https://example.com/cover-42.jpg",
      expect.any(Object),
    );
  });

  it("should not fail manual song cache if cover art download fails", async () => {
    (getSongById as jest.Mock).mockReturnValue({
      id: "song-cover-fail",
      coverArt: "al-fail",
      suffix: "mp3",
    });
    (getSongStreamUrl as jest.Mock).mockResolvedValue("https://example.com/stream");
    (getCoverArtUrl as jest.Mock).mockRejectedValue(new Error("cover art 404"));
    (File.downloadFileAsync as jest.Mock).mockResolvedValue({
      uri: "file:///manual-cache/song-cover-fail.mp3",
      size: 1000,
    });

    await expect(cacheSongManually("song-cover-fail")).resolves.not.toThrow();
    expect(upsertSongCacheEntry).toHaveBeenCalledWith(
      "song-cover-fail",
      SongCacheType.Manual,
      "file:///manual-cache/song-cover-fail.mp3",
      1000,
    );
  });

  it("should default suffix to mp3 if song suffix is missing", async () => {
    (getSongById as jest.Mock).mockReturnValue({
      id: "song-no-suffix",
      title: "No Suffix Track",
    });
    (getSongStreamUrl as jest.Mock).mockResolvedValue(
      "https://example.com/rest/stream.view?id=song-no-suffix",
    );
    (File.downloadFileAsync as jest.Mock).mockResolvedValue({
      uri: "file:///data/user/0/com.thepmsquare.navidrome_client/files/manual-cache/song-no-suffix.mp3",
      size: 5000000,
    });

    await cacheSongManually("song-no-suffix");

    expect(upsertSongCacheEntry).toHaveBeenCalledWith(
      "song-no-suffix",
      SongCacheType.Manual,
      "file:///data/user/0/com.thepmsquare.navidrome_client/files/manual-cache/song-no-suffix.mp3",
      5000000,
    );
  });

  it("should notify subscribers when song is cached", async () => {
    const mockListener = jest.fn();
    const unsubscribe = subscribeSongCache(mockListener);

    const mockEntry = {
      songId: "song-sub",
      cacheType: SongCacheType.Manual,
      filePath: "file:///test/path.mp3",
      fileSizeBytes: 1000,
      addedAt: "2026-09-06T12:00:00.000Z",
      lastAccessedAt: null,
    };

    (getSongById as jest.Mock).mockReturnValue({
      id: "song-sub",
      title: "Subscribed Track",
      suffix: "mp3",
    });
    (getSongStreamUrl as jest.Mock).mockResolvedValue("https://example.com/stream");
    (File.downloadFileAsync as jest.Mock).mockResolvedValue({
      uri: "file:///test/path.mp3",
      size: 1000,
    });
    (getSongCacheEntry as jest.Mock).mockReturnValue(mockEntry);

    await cacheSongManually("song-sub");

    expect(mockListener).toHaveBeenCalledWith({
      songId: "song-sub",
      entry: mockEntry,
    });

    unsubscribe();
  });

  describe("getCachedSongPlaybackUri", () => {
    it("should return null if cache entry does not exist", () => {
      (getSongCacheEntry as jest.Mock).mockReturnValue(null);
      const uri = getCachedSongPlaybackUri("uncached-song");
      expect(uri).toBeNull();
      expect(updateSongCacheLastAccessed).not.toHaveBeenCalled();
    });

    it("should return null if cache file does not exist on disk", () => {
      (getSongCacheEntry as jest.Mock).mockReturnValue({
        songId: "missing-song",
        cacheType: SongCacheType.Manual,
        filePath: "file:///missing/track.mp3",
      });
      const uri = getCachedSongPlaybackUri("missing-song");
      expect(uri).toBeNull();
      expect(updateSongCacheLastAccessed).not.toHaveBeenCalled();
    });

    it("should return file uri and update lastAccessedAt when cached file exists", () => {
      (getSongCacheEntry as jest.Mock).mockReturnValue({
        songId: "cached-song",
        cacheType: SongCacheType.Auto,
        filePath: "file:///cached/track.mp3",
      });
      const uri = getCachedSongPlaybackUri("cached-song");
      expect(uri).toBe("file:///cached/track.mp3");
      expect(updateSongCacheLastAccessed).toHaveBeenCalledWith("cached-song");
    });
  });

  describe("progress tracking", () => {
    it("should notify progress listeners and onProgress callback", async () => {
      const mockProgressListener = jest.fn();
      const { subscribeSongCacheProgress } = jest.requireActual(
        "@/services/songCache",
      );
      const unsubscribe = subscribeSongCacheProgress(mockProgressListener);
      const onProgressCallback = jest.fn();

      (getSongById as jest.Mock).mockReturnValue({
        id: "song-progress",
        title: "Progress Track",
        suffix: "mp3",
      });
      (getSongStreamUrl as jest.Mock).mockResolvedValue("https://example.com/stream");
      (File.downloadFileAsync as jest.Mock).mockImplementation(
        async (_url, _dest, options) => {
          options?.onProgress?.({ bytesWritten: 50, totalBytes: 100 });
          return { uri: "file:///test/path.mp3", size: 100 };
        },
      );

      await cacheSongManually("song-progress", onProgressCallback);

      expect(onProgressCallback).toHaveBeenCalledWith(0);
      expect(onProgressCallback).toHaveBeenCalledWith(0.5);
      expect(mockProgressListener).toHaveBeenCalledWith({
        songId: "song-progress",
        progress: 0.5,
      });

      unsubscribe();
    });
  });

  describe("cancellation", () => {
    it("should abort download and clean up file when cancelled", async () => {
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-cancel",
        title: "Cancel Track",
        suffix: "mp3",
      });
      (getSongStreamUrl as jest.Mock).mockResolvedValue("https://example.com/stream");

      let receivedSignal: AbortSignal | undefined;
      (File.downloadFileAsync as jest.Mock).mockImplementation(
        async (_url, _dest, options) => {
          receivedSignal = options?.signal;
          return new Promise((_resolve, reject) => {
            options?.signal?.addEventListener("abort", () => {
              const abortErr = new Error("The user aborted a request.");
              abortErr.name = "AbortError";
              reject(abortErr);
            });
          });
        },
      );

      const downloadPromise = cacheSongManually("song-cancel");

      // Yield event loop so downloadFileAsync gets invoked and receives signal
      await new Promise<void>((r) => {
        setImmediate(() => r());
      });

      expect(isSongCaching("song-cancel")).toBe(true);

      const cancelled = cancelSongCaching("song-cancel");
      expect(cancelled).toBe(true);
      expect(receivedSignal?.aborted).toBe(true);

      await expect(downloadPromise).rejects.toThrow("aborted");
      expect(isSongCaching("song-cancel")).toBe(false);
    });

    it("returns active song IDs via getActiveDownloadSongIds while downloading", async () => {
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-active-1",
        title: "Active Song",
      });
      (getSongStreamUrl as jest.Mock).mockResolvedValue("https://example.com/stream");
      (File.downloadFileAsync as jest.Mock).mockImplementation(
        async (_url, _dest, options) =>
          new Promise((_resolve, reject) => {
            options?.signal?.addEventListener("abort", () => {
              const abortErr = new Error("aborted");
              abortErr.name = "AbortError";
              reject(abortErr);
            });
          }),
      );

      const downloadPromise = cacheSongManually("song-active-1");
      await new Promise<void>((r) => setImmediate(() => r()));

      expect(getActiveDownloadSongIds()).toContain("song-active-1");

      cancelSongCaching("song-active-1");
      await expect(downloadPromise).rejects.toThrow("aborted");

      expect(getActiveDownloadSongIds()).not.toContain("song-active-1");
    });

    it("cancelling a cacheSongManually upgrade mid-download preserves existing Auto row", async () => {
      const autoEntry = {
        songId: "song-upgrade-cancel",
        cacheType: SongCacheType.Auto,
        filePath: "file:///data/user/0/auto-cache/song-upgrade-cancel.mp3",
        fileSizeBytes: 1048576,
        addedAt: "2026-09-01T00:00:00.000Z",
        lastAccessedAt: null,
      };
      (getSongCacheEntry as jest.Mock).mockReturnValue(autoEntry);
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-upgrade-cancel",
        title: "Upgrade Cancel Track",
        suffix: "mp3",
      });
      (getSongStreamUrl as jest.Mock).mockResolvedValue("https://example.com/stream");

      (File.downloadFileAsync as jest.Mock).mockImplementation(
        async (_url, _dest, options) => {
          return new Promise((_resolve, reject) => {
            options?.signal?.addEventListener("abort", () => {
              const abortErr = new Error("aborted");
              abortErr.name = "AbortError";
              reject(abortErr);
            });
          });
        },
      );

      const downloadPromise = cacheSongManually("song-upgrade-cancel");
      await new Promise<void>((r) => setImmediate(() => r()));

      cancelSongCaching("song-upgrade-cancel");
      await expect(downloadPromise).rejects.toThrow("aborted");

      expect(deleteSongCacheEntry).not.toHaveBeenCalledWith("song-upgrade-cancel");
      const currentEntry = getSongCacheEntry("song-upgrade-cancel");
      expect(currentEntry).toEqual(autoEntry);
      expect(currentEntry?.cacheType).toBe(SongCacheType.Auto);
      expect(currentEntry?.filePath).toBe(autoEntry.filePath);
    });

    it("calls notifySongCacheUpdated with current DB entry when cancelled", async () => {
      const listener = jest.fn();
      const unsubscribe = subscribeSongCache(listener);

      // Case A: Song had no prior entry (getSongCacheEntry returns null)
      (getSongCacheEntry as jest.Mock).mockReturnValue(null);
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-cancel-uncached",
        title: "Uncached Cancel Track",
      });
      (getSongStreamUrl as jest.Mock).mockResolvedValue("https://example.com/stream");
      (File.downloadFileAsync as jest.Mock).mockImplementation(
        async (_url, _dest, options) => {
          return new Promise((_resolve, reject) => {
            options?.signal?.addEventListener("abort", () => {
              const abortErr = new Error("aborted");
              abortErr.name = "AbortError";
              reject(abortErr);
            });
          });
        },
      );

      const downloadPromiseA = cacheSongManually("song-cancel-uncached");
      await new Promise<void>((r) => setImmediate(() => r()));

      cancelSongCaching("song-cancel-uncached");
      expect(listener).toHaveBeenCalledWith({
        songId: "song-cancel-uncached",
        entry: null,
      });
      await expect(downloadPromiseA).rejects.toThrow("aborted");

      // Case B: Song had an existing Auto entry
      const autoEntry = {
        songId: "song-cancel-auto",
        cacheType: SongCacheType.Auto,
        filePath: "file:///path/auto.mp3",
        fileSizeBytes: 5000,
        addedAt: "2026-09-01T00:00:00.000Z",
        lastAccessedAt: null,
      };
      (getSongCacheEntry as jest.Mock).mockReturnValue(autoEntry);
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-cancel-auto",
        title: "Auto Cancel Track",
      });

      const downloadPromiseB = cacheSongManually("song-cancel-auto");
      await new Promise<void>((r) => setImmediate(() => r()));

      cancelSongCaching("song-cancel-auto");
      expect(listener).toHaveBeenCalledWith({
        songId: "song-cancel-auto",
        entry: autoEntry,
      });
      await expect(downloadPromiseB).rejects.toThrow("aborted");

      unsubscribe();
    });
  });

  describe("deleteSongFromCache", () => {
    it("should delete cached file from disk and remove db record", async () => {
      const mockEntry = {
        songId: "song-del",
        cacheType: SongCacheType.Manual,
        filePath: "file:///data/user/0/manual-cache/song-del.mp3",
        fileSizeBytes: 2048,
        addedAt: "2026-09-06T12:00:00.000Z",
        lastAccessedAt: null,
      };

      (getSongCacheEntry as jest.Mock).mockReturnValue(mockEntry);
      const mockListener = jest.fn();
      const unsubscribe = subscribeSongCache(mockListener);

      await deleteSongFromCache("song-del");

      expect(mockFileDelete).toHaveBeenCalled();
      expect(deleteSongCacheEntry).toHaveBeenCalledWith("song-del");
      expect(removeFromDownloadQueue).toHaveBeenCalledWith("song-del");
      expect(clearAllRequestersForSong).toHaveBeenCalledWith("song-del");
      expect(mockListener).toHaveBeenCalledWith({
        songId: "song-del",
        entry: null,
      });

      unsubscribe();
    });

    it("should catch file deletion error gracefully", async () => {
      const mockEntry = {
        songId: "song-del-err",
        cacheType: SongCacheType.Manual,
        filePath: "file:///data/user/0/manual-cache/song-del-err.mp3",
        fileSizeBytes: 2048,
        addedAt: "2026-09-06T12:00:00.000Z",
        lastAccessedAt: null,
      };
      (getSongCacheEntry as jest.Mock).mockReturnValue(mockEntry);
      mockFileDelete.mockImplementationOnce(() => {
        throw new Error("delete permission denied");
      });

      await expect(deleteSongFromCache("song-del-err")).resolves.not.toThrow();
      expect(deleteSongCacheEntry).toHaveBeenCalledWith("song-del-err");
    });

    it("should delete cover art when song is deleted and no other song uses it", async () => {
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-del-cover",
        coverArt: "al-del-cover",
      });
      (getSongCacheEntry as jest.Mock).mockReturnValue({
        songId: "song-del-cover",
        cacheType: SongCacheType.Manual,
        filePath: "file:///manual-cache/song-del-cover.mp3",
      });
      (isCoverArtUsedByOtherCachedSongs as jest.Mock).mockReturnValue(false);

      await deleteSongFromCache("song-del-cover");

      expect(deleteSongCacheEntry).toHaveBeenCalledWith("song-del-cover");
      expect(deleteCachedCoverArt).toHaveBeenCalledWith("al-del-cover");
    });

    it("should preserve cover art when song is deleted but another cached song uses it", async () => {
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-del-shared",
        coverArt: "al-shared",
      });
      (getSongCacheEntry as jest.Mock).mockReturnValue({
        songId: "song-del-shared",
        cacheType: SongCacheType.Manual,
        filePath: "file:///manual-cache/song-del-shared.mp3",
      });
      (isCoverArtUsedByOtherCachedSongs as jest.Mock).mockReturnValue(true);

      await deleteSongFromCache("song-del-shared");

      expect(deleteSongCacheEntry).toHaveBeenCalledWith("song-del-shared");
      expect(deleteCachedCoverArt).not.toHaveBeenCalled();
    });
  });

  describe("listeners and progress handling", () => {
    it("should return cached URI even if file.exists check throws", () => {
      (getSongCacheEntry as jest.Mock).mockReturnValue({
        songId: "song-throw",
        filePath: "file:///throw_exists.mp3",
      });

      const uri = getCachedSongPlaybackUri("song-throw");
      expect(uri).toBe("file:///throw_exists.mp3");
    });

    it("should catch listener error in notifySongCacheUpdated", () => {
      const badListener = jest.fn(() => {
        throw new Error("listener fail");
      });
      const unsubscribe = subscribeSongCache(badListener);
      expect(() => notifySongCacheUpdated("s-1", null)).not.toThrow();
      unsubscribe();
    });

    it("should catch listener error in notifySongCacheProgress", () => {
      const badListener = jest.fn(() => {
        throw new Error("progress listener fail");
      });
      const unsubscribe = subscribeSongCacheProgress(badListener);
      expect(() => notifySongCacheProgress("s-1", 0.5)).not.toThrow();
      unsubscribe();
    });

    it("should handle external signal and indeterminate progress in cacheSongManually", async () => {
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-progress",
        title: "Progress Track",
        suffix: "mp3",
      });
      (getSongStreamUrl as jest.Mock).mockResolvedValue("https://example.com/stream");

      let onProgressCb: ((e: any) => void) | undefined;
      (File.downloadFileAsync as jest.Mock).mockImplementation(
        async (_url, _dest, options) => {
          onProgressCb = options?.onProgress;
          onProgressCb?.({ totalBytes: 0, bytesWritten: 100 });
          return { uri: "file:///cached/song-progress.mp3", size: 100 };
        },
      );

      const abortController = new AbortController();
      const progressFn = jest.fn();
      await cacheSongManually("song-progress", progressFn, abortController.signal);

      expect(progressFn).toHaveBeenCalledWith(-1);
    });
  });

  describe("autoCacheSong", () => {
    it("should return early if autoCache is disabled", async () => {
      const { getAutoCacheEnabled } = require("@/services/db");
      (getAutoCacheEnabled as jest.Mock).mockReturnValueOnce(false);

      await autoCacheSong("song-disabled");
      expect(File.downloadFileAsync).not.toHaveBeenCalled();
      expect(getSongById).not.toHaveBeenCalled();
    });

    it("should return early if song does not exist", async () => {
      (getSongById as jest.Mock).mockReturnValue(null);
      await autoCacheSong("nonexistent-song");
      expect(File.downloadFileAsync).not.toHaveBeenCalled();
      expect(insertSongCacheEntryIfNotExists).not.toHaveBeenCalled();
    });

    it("should return early if song is already cached in db", async () => {
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-already-cached",
        title: "Cached Track",
        suffix: "mp3",
      });
      (getSongCacheEntry as jest.Mock).mockReturnValue({
        songId: "song-already-cached",
        cacheType: SongCacheType.Manual,
        filePath: "file:///path/to/manual.mp3",
        fileSizeBytes: 1234,
        addedAt: "2026-09-01T00:00:00.000Z",
        lastAccessedAt: null,
      });

      await autoCacheSong("song-already-cached");
      expect(File.downloadFileAsync).not.toHaveBeenCalled();
      expect(insertSongCacheEntryIfNotExists).not.toHaveBeenCalled();
    });

    it("should download to auto-cache directory and insert with cacheType Auto on success", async () => {
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-auto-1",
        title: "Auto Song 1",
        suffix: "flac",
      });
      (getSongCacheEntry as jest.Mock)
        .mockReturnValueOnce(null) // initial check
        .mockReturnValueOnce(null) // post-download check
        .mockReturnValueOnce({
          songId: "song-auto-1",
          cacheType: SongCacheType.Auto,
          filePath:
            "file:///data/user/0/com.thepmsquare.navidrome_client/files/auto-cache/song-auto-1.flac",
          fileSizeBytes: 1048576,
          addedAt: "2026-09-13T00:00:00.000Z",
          lastAccessedAt: null,
        });
      (getSongStreamUrl as jest.Mock).mockResolvedValue(
        "https://example.com/stream?id=song-auto-1",
      );
      (File.downloadFileAsync as jest.Mock).mockResolvedValue({
        uri: "file:///data/user/0/com.thepmsquare.navidrome_client/files/auto-cache/song-auto-1.flac",
        size: 1048576,
      });
      (insertSongCacheEntryIfNotExists as jest.Mock).mockReturnValue(true);

      const progressSpy = jest.fn();
      const unsubProgress = subscribeSongCacheProgress(progressSpy);

      const listenerSpy = jest.fn();
      const unsubCache = subscribeSongCache(listenerSpy);

      await autoCacheSong("song-auto-1");

      unsubProgress();
      unsubCache();

      expect(File.downloadFileAsync).toHaveBeenCalledWith(
        "https://example.com/stream?id=song-auto-1",
        expect.objectContaining({
          uri: "file:///data/user/0/com.thepmsquare.navidrome_client/files/auto-cache/song-auto-1.flac",
        }),
        expect.objectContaining({
          idempotent: true,
        }),
      );

      // Auto caching should NOT emit progress events (invisible to user)
      expect(progressSpy).not.toHaveBeenCalled();

      expect(insertSongCacheEntryIfNotExists).toHaveBeenCalledWith(
        "song-auto-1",
        SongCacheType.Auto,
        "file:///data/user/0/com.thepmsquare.navidrome_client/files/auto-cache/song-auto-1.flac",
        1048576,
      );

      expect(listenerSpy).toHaveBeenCalledWith({
        songId: "song-auto-1",
        entry: expect.objectContaining({
          songId: "song-auto-1",
          cacheType: SongCacheType.Auto,
        }),
      });
    });

    it("should clean up auto file and not overwrite if existing entry appears after download", async () => {
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-concurrent-manual",
        title: "Concurrent Song",
        suffix: "mp3",
      });
      // Initial check returns null, but post-download check returns manual row
      (getSongCacheEntry as jest.Mock)
        .mockReturnValueOnce(null)
        .mockReturnValueOnce({
          songId: "song-concurrent-manual",
          cacheType: SongCacheType.Manual,
          filePath: "file:///path/to/manual.mp3",
          fileSizeBytes: 1234,
          addedAt: "2026-09-01T00:00:00.000Z",
          lastAccessedAt: null,
        });
      (getSongStreamUrl as jest.Mock).mockResolvedValue(
        "https://example.com/stream?id=song-concurrent-manual",
      );
      (File.downloadFileAsync as jest.Mock).mockResolvedValue({
        uri: "file:///data/user/0/com.thepmsquare.navidrome_client/files/auto-cache/song-concurrent-manual.mp3",
        size: 500000,
      });

      mockFileDelete.mockClear();
      await autoCacheSong("song-concurrent-manual");

      expect(insertSongCacheEntryIfNotExists).not.toHaveBeenCalled();
      expect(mockFileDelete).toHaveBeenCalled();
    });

    it("should clean up partial file on download failure", async () => {
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-fail",
        title: "Fail Track",
        suffix: "mp3",
      });
      (getSongCacheEntry as jest.Mock).mockReturnValue(null);
      (getSongStreamUrl as jest.Mock).mockResolvedValue("https://example.com/stream");
      (File.downloadFileAsync as jest.Mock).mockRejectedValue(
        new Error("network failure"),
      );

      mockFileDelete.mockClear();
      await expect(autoCacheSong("song-fail")).resolves.not.toThrow();
      expect(mockFileDelete).toHaveBeenCalled();
    });

    it("should evict least-recently-used auto entries when limit is exceeded", async () => {
      const {
        getAutoCacheMaxBytes,
        getAutoCacheTotalSize,
        getLeastRecentlyUsedAutoCacheEntries,
      } = require("@/services/db");

      (getSongById as jest.Mock).mockReturnValue({
        id: "song-new",
        title: "New Song",
        suffix: "flac",
      });
      (getSongCacheEntry as jest.Mock)
        .mockReturnValueOnce(null)
        .mockReturnValueOnce(null)
        .mockReturnValueOnce({
          songId: "song-new",
          cacheType: SongCacheType.Auto,
          filePath: "file:///auto-cache/song-new.flac",
          fileSizeBytes: 300,
          addedAt: "2026-09-13T00:00:00.000Z",
          lastAccessedAt: null,
        });

      (getSongStreamUrl as jest.Mock).mockResolvedValue("https://example.com/stream");
      (File.downloadFileAsync as jest.Mock).mockResolvedValue({
        uri: "file:///data/user/0/com.thepmsquare.navidrome_client/files/auto-cache/song-new.flac",
        size: 300,
      });

      (getAutoCacheMaxBytes as jest.Mock).mockReturnValue(1000);
      (getAutoCacheTotalSize as jest.Mock).mockReturnValue(800); // 800 + 300 = 1100 > 1000

      const victim = {
        songId: "song-lru-victim",
        cacheType: SongCacheType.Auto,
        filePath: "file:///data/user/0/com.thepmsquare.navidrome_client/files/auto-cache/victim.mp3",
        fileSizeBytes: 400,
        addedAt: "2026-09-01T00:00:00.000Z",
        lastAccessedAt: "2026-09-02T00:00:00.000Z",
      };

      (getLeastRecentlyUsedAutoCacheEntries as jest.Mock)
        .mockReturnValueOnce([victim])
        .mockReturnValue([]);

      (insertSongCacheEntryIfNotExists as jest.Mock).mockReturnValue(true);

      mockFileDelete.mockClear();
      await autoCacheSong("song-new");

      expect(mockFileDelete).toHaveBeenCalled();
      expect(deleteSongCacheEntry).toHaveBeenCalledWith("song-lru-victim");
      expect(insertSongCacheEntryIfNotExists).toHaveBeenCalledWith(
        "song-new",
        SongCacheType.Auto,
        "file:///data/user/0/com.thepmsquare.navidrome_client/files/auto-cache/song-new.flac",
        300,
      );
    });

    it("should skip caching and clean up destination if single file exceeds maxBytes alone", async () => {
      const {
        getAutoCacheMaxBytes,
        getAutoCacheTotalSize,
        getLeastRecentlyUsedAutoCacheEntries,
      } = require("@/services/db");

      (getSongById as jest.Mock).mockReturnValue({
        id: "song-giant",
        title: "Giant Song",
        suffix: "flac",
      });
      (getSongCacheEntry as jest.Mock)
        .mockReturnValueOnce(null)
        .mockReturnValueOnce(null);

      (getSongStreamUrl as jest.Mock).mockResolvedValue("https://example.com/stream");
      (File.downloadFileAsync as jest.Mock).mockResolvedValue({
        uri: "file:///data/user/0/com.thepmsquare.navidrome_client/files/auto-cache/song-giant.flac",
        size: 2000,
      });

      (getAutoCacheMaxBytes as jest.Mock).mockReturnValue(1000);
      (getAutoCacheTotalSize as jest.Mock).mockReturnValue(0);
      (getLeastRecentlyUsedAutoCacheEntries as jest.Mock).mockReturnValue([]);

      mockFileDelete.mockClear();
      await autoCacheSong("song-giant");

      expect(mockFileDelete).toHaveBeenCalled();
      expect(insertSongCacheEntryIfNotExists).not.toHaveBeenCalled();
    });
  });

  describe("clearAllAutoCachedSongs", () => {
    it("should abort auto-caching, delete auto directory, and delete db auto rows", async () => {
      const {
        getAutoCacheSongIds,
        deleteAutoSongCacheEntries,
      } = require("@/services/db");

      (getAutoCacheSongIds as jest.Mock).mockReturnValue(["auto-song-1", "auto-song-2"]);
      mockDirectoryExists.current = true;
      mockDirectoryDelete.mockClear();

      const listenerSpy = jest.fn();
      const unsub = subscribeSongCache(listenerSpy);

      await clearAllAutoCachedSongs();

      unsub();

      expect(mockDirectoryDelete).toHaveBeenCalled();
      expect(deleteAutoSongCacheEntries).toHaveBeenCalled();
      expect(listenerSpy).toHaveBeenCalledWith({
        songId: "auto-song-1",
        entry: null,
      });
      expect(listenerSpy).toHaveBeenCalledWith({
        songId: "auto-song-2",
        entry: null,
      });
    });

    it("should handle missing auto-cache directory without error", async () => {
      mockDirectoryExists.current = false;
      mockDirectoryDelete.mockClear();
      await expect(clearAllAutoCachedSongs()).resolves.not.toThrow();
    });
  });

  describe("clearAllCachedSongs", () => {
    it("should abort in-flight caching operations and delete cache directory if exists", async () => {
      mockDirectoryExists.current = true;
      await clearAllCachedSongs();
      expect(mockDirectoryDelete).toHaveBeenCalled();
      expect(clearAllCachedCoverArt).toHaveBeenCalled();
    });

    it("should not crash if cache directory does not exist", async () => {
      mockDirectoryExists.current = false;
      mockDirectoryDelete.mockClear();
      await clearAllCachedSongs();
      expect(mockDirectoryDelete).not.toHaveBeenCalled();
    });

    it("should catch directory delete error gracefully", async () => {
      mockDirectoryExists.current = true;
      mockDirectoryDelete.mockImplementationOnce(() => {
        throw new Error("dir delete error");
      });
      await expect(clearAllCachedSongs()).resolves.not.toThrow();
    });
  });

  describe("download queue worker and pub-sub", () => {
    const {
      clearAllRequestersForSong,
      dequeuePendingDownload,
      getDownloadQueueState,
      getNextPendingDownload,
      markDownloadActive,
      removeFromDownloadQueue,
    } = require("@/services/db");

    beforeEach(() => {
      jest.clearAllMocks();
      (getDownloadQueueState as jest.Mock).mockReturnValue({
        active: null,
        pending: [],
      });
    });

    it("should allow subscribing to queue updates and broadcast on notifyCacheQueueUpdated", () => {
      (getDownloadQueueState as jest.Mock).mockReturnValue({
        active: "song-1",
        pending: ["song-2"],
      });
      const listener = jest.fn();
      const unsub = subscribeCacheQueue(listener);

      expect(listener).not.toHaveBeenCalled();

      notifyCacheQueueUpdated();
      expect(listener).toHaveBeenCalledWith({
        active: "song-1",
        pending: ["song-2"],
      });

      unsub();
      notifyCacheQueueUpdated();
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("should remove pending song and broadcast queue change via dequeuePendingSong", () => {
      const listener = jest.fn();
      const unsub = subscribeCacheQueue(listener);

      dequeuePendingSong("song-pending-1");

      expect(removeFromDownloadQueue).toHaveBeenCalledWith("song-pending-1");
      expect(clearAllRequestersForSong).toHaveBeenCalledWith("song-pending-1");
      expect(listener).toHaveBeenCalled();

      unsub();
    });

    it("should do nothing in tryStartNextDownload if no pending download", () => {
      (getNextPendingDownload as jest.Mock).mockReturnValue(null);

      tryStartNextDownload();

      expect(markDownloadActive).not.toHaveBeenCalled();
    });

    it("should revert active downloads to pending, clean partial files, and resume queue on app restart", () => {
      const {
        revertActiveDownloadsToPending,
        getSongById,
      } = require("@/services/db");

      (revertActiveDownloadsToPending as jest.Mock).mockReturnValue(["song-reverted-1"]);
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-reverted-1",
        suffix: "flac",
      });
      (getNextPendingDownload as jest.Mock)
        .mockReturnValueOnce("song-reverted-1")
        .mockReturnValue(null);

      const listener = jest.fn();
      const unsub = subscribeCacheQueue(listener);

      const reverted = resumePendingDownloadsAfterRestart();

      expect(revertActiveDownloadsToPending).toHaveBeenCalled();
      expect(reverted).toEqual(["song-reverted-1"]);
      expect(listener).toHaveBeenCalled();
      expect(markDownloadActive).toHaveBeenCalledWith("song-reverted-1");

      unsub();
    });

    it("should stop foreground service and clear queue on cancelAllDownloads", () => {
      const {
        cancelAllDownloads,
      } = require("@/services/songCache");
      const {
        getDownloadQueueState,
        removeFromDownloadQueue,
        clearAllRequestersForSong,
      } = require("@/services/db");
      const {
        stopDownloadForegroundService,
      } = require("@/modules/download-service");

      (getDownloadQueueState as jest.Mock).mockReturnValue({
        active: "active-1",
        pending: ["pending-1", "pending-2"],
      });

      cancelAllDownloads();

      expect(removeFromDownloadQueue).toHaveBeenCalledWith("active-1");
      expect(clearAllRequestersForSong).toHaveBeenCalledWith("active-1");
      expect(removeFromDownloadQueue).toHaveBeenCalledWith("pending-1");
      expect(removeFromDownloadQueue).toHaveBeenCalledWith("pending-2");
      expect(stopDownloadForegroundService).toHaveBeenCalled();
    });

    it("should update foreground service progress when download starts and stop when queue completes", async () => {
      const {
        updateDownloadProgress,
        stopDownloadForegroundService,
      } = require("@/modules/download-service");
      const {
        getNextPendingDownload,
        getDownloadQueueState,
        getSongById,
      } = require("@/services/db");

      (getNextPendingDownload as jest.Mock)
        .mockReturnValueOnce("song-fg-1")
        .mockReturnValue(null);
      (getDownloadQueueState as jest.Mock).mockReturnValue({
        active: "song-fg-1",
        pending: [],
      });
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-fg-1",
        title: "Test Song",
        artist: "Test Artist",
      });

      tryStartNextDownload();

      expect(updateDownloadProgress).toHaveBeenCalledWith(
        "downloading track",
        "Test Song • Test Artist",
        0,
        100
      );

      // Wait for async worker IIFE to finish and advance to empty queue
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(stopDownloadForegroundService).toHaveBeenCalled();
    });

    it("should pause downloads with 'paused: waiting for wi-fi' when download_wifi_only is enabled and on cellular", () => {
      const {
        updateDownloadProgress,
      } = require("@/modules/download-service");
      const {
        getNextPendingDownload,
        getDownloadQueueState,
        getDownloadWifiOnlySetting,
      } = require("@/services/db");
      const { isWifiConnected } = require("@/modules/download-service");

      (getDownloadWifiOnlySetting as jest.Mock).mockReturnValue(true);
      (isWifiConnected as jest.Mock).mockReturnValue(false);
      (getNextPendingDownload as jest.Mock).mockReturnValue("song-cellular-1");
      (getDownloadQueueState as jest.Mock).mockReturnValue({
        active: null,
        pending: ["song-cellular-1"],
      });

      tryStartNextDownload();

      expect(updateDownloadProgress).toHaveBeenCalledWith(
        "paused: waiting for wi-fi",
        "1 track waiting",
        0,
        0,
      );
    });

    it("should resume queued downloads when wi-fi reconnects", () => {
      const {
        updateDownloadProgress,
        __triggerNetworkChange,
      } = require("@/modules/download-service");
      const {
        getNextPendingDownload,
        getDownloadQueueState,
        getDownloadWifiOnlySetting,
        getSongById,
      } = require("@/services/db");
      const { isWifiConnected } = require("@/modules/download-service");

      (getDownloadWifiOnlySetting as jest.Mock).mockReturnValue(true);
      (isWifiConnected as jest.Mock).mockReturnValue(false);
      (getNextPendingDownload as jest.Mock).mockReturnValue("song-resumed-1");
      (getDownloadQueueState as jest.Mock).mockReturnValue({
        active: null,
        pending: ["song-resumed-1"],
      });

      // Pause first
      tryStartNextDownload();

      // Now Wi-Fi reconnects
      (isWifiConnected as jest.Mock).mockReturnValue(true);
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-resumed-1",
        title: "Resumed Song",
      });

      __triggerNetworkChange(true);

      expect(updateDownloadProgress).toHaveBeenCalledWith(
        "downloading track",
        expect.any(String),
        0,
        100,
      );
    });

    it("should not auto-cache song when download_wifi_only is enabled and on cellular", async () => {
      const {
        getDownloadWifiOnlySetting,
        getSongById,
      } = require("@/services/db");
      const { isWifiConnected } = require("@/modules/download-service");

      (getDownloadWifiOnlySetting as jest.Mock).mockReturnValue(true);
      (isWifiConnected as jest.Mock).mockReturnValue(false);
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-auto-cellular",
        title: "Song",
      });

      (File.downloadFileAsync as jest.Mock).mockClear();
      await autoCacheSong("song-auto-cellular");

      expect(File.downloadFileAsync).not.toHaveBeenCalled();
    });

    it("updateDownloadWifiOnlySetting immediately updates and resumes if turned off", () => {
      const {
        setDownloadWifiOnlySetting,
        getNextPendingDownload,
        getDownloadQueueState,
      } = require("@/services/db");
      const { isWifiConnected } = require("@/modules/download-service");

      (isWifiConnected as jest.Mock).mockReturnValue(true);
      (getNextPendingDownload as jest.Mock).mockReturnValue(null);
      (getDownloadQueueState as jest.Mock).mockReturnValue({ active: null, pending: [] });

      updateDownloadWifiOnlySetting(false);
      expect(setDownloadWifiOnlySetting).toHaveBeenCalledWith(false);
    });
  });

  describe("reconcileNativeAutoCache", () => {
    it("should do nothing if autoCache is disabled", async () => {
      const { getAutoCacheEnabled } = require("@/services/db");
      (getAutoCacheEnabled as jest.Mock).mockReturnValue(false);

      await reconcileNativeAutoCache([
        {
          mediaId: "song-native-1",
          index: 0,
          timestamp: 1000,
          status: "completed",
          filePath: "file:///cache/auto/song-native-1.mp3",
        },
      ]);

      expect(insertSongCacheEntryIfNotExists).not.toHaveBeenCalled();
    });

    it("should reconcile completed native download into cache and notify listeners", async () => {
      const {
        getAutoCacheEnabled,
        getAutoCacheMaxBytes,
        getAutoCacheTotalSize,
        getSongCacheEntry,
        getSongById,
      } = require("@/services/db");
      (getAutoCacheEnabled as jest.Mock).mockReturnValue(true);
      (getAutoCacheMaxBytes as jest.Mock).mockReturnValue(1024 * 1024 * 1024);
      (getAutoCacheTotalSize as jest.Mock).mockReturnValue(0);
      (getSongCacheEntry as jest.Mock).mockReturnValue(null);
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-native-2",
        title: "Native Song",
        coverArt: "cover-2",
      });
      (insertSongCacheEntryIfNotExists as jest.Mock).mockReturnValue(true);

      const listener = jest.fn();
      const unsub = subscribeSongCache(listener);

      await reconcileNativeAutoCache([
        {
          mediaId: "song-native-2",
          index: 1,
          timestamp: 1500,
          status: "completed",
          filePath: "file:///cache/auto/song-native-2.mp3",
          fileSizeBytes: 5000000,
        },
      ]);

      expect(insertSongCacheEntryIfNotExists).toHaveBeenCalledWith(
        "song-native-2",
        SongCacheType.Auto,
        "file:///cache/auto/song-native-2.mp3",
        5000000,
      );
      unsub();
    });

    it("should fall back to autoCacheSong if native status is failed", async () => {
      const {
        getAutoCacheEnabled,
        getSongCacheEntry,
        getSongById,
        getDownloadWifiOnlySetting,
      } = require("@/services/db");
      const { isWifiConnected } = require("@/modules/download-service");
      (getAutoCacheEnabled as jest.Mock).mockReturnValue(true);
      (getSongCacheEntry as jest.Mock).mockReturnValue(null);
      (getDownloadWifiOnlySetting as jest.Mock).mockReturnValue(false);
      (isWifiConnected as jest.Mock).mockReturnValue(true);
      (getSongById as jest.Mock).mockReturnValue({
        id: "song-native-failed",
        title: "Failed Song",
        suffix: "mp3",
      });
      (getSongStreamUrl as jest.Mock).mockResolvedValue("https://stream/failed");
      (File.downloadFileAsync as jest.Mock).mockResolvedValue({
        uri: "file:///cache/auto/song-native-failed.mp3",
        size: 3000000,
      });

      await reconcileNativeAutoCache([
        {
          mediaId: "song-native-failed",
          index: 2,
          timestamp: 2000,
          status: "failed",
        },
      ]);

      expect(File.downloadFileAsync).toHaveBeenCalled();
    });

    it("awaits deduplicated cover art caching for newly reconciled tracks", async () => {
      const {
        getCachedSongCoverArtTargets,
        insertSongCacheEntryIfNotExists,
        getSongById,
      } = require("@/services/db");
      const { saveCoverArt } = require("@/services/coverArtCache");
      const { getCoverArtUrl } = require("@/services/api");

      (insertSongCacheEntryIfNotExists as jest.Mock).mockReturnValue(true);
      (getSongById as jest.Mock).mockImplementation((id: string) => ({
        id,
        coverArt: "al-shared",
        albumId: "al-shared",
      }));
      (getCoverArtUrl as jest.Mock).mockResolvedValue("https://example.com/shared.jpg");
      (saveCoverArt as jest.Mock).mockResolvedValue("file:///cover-cache/al-shared.jpg");

      await reconcileNativeAutoCache([
        {
          mediaId: "s-1",
          index: 0,
          timestamp: 1000,
          status: "completed",
          filePath: "file:///cache/auto/s-1.mp3",
          fileSizeBytes: 1000,
        },
        {
          mediaId: "s-2",
          index: 1,
          timestamp: 1001,
          status: "completed",
          filePath: "file:///cache/auto/s-2.mp3",
          fileSizeBytes: 1000,
        },
      ]);

      expect(saveCoverArt).toHaveBeenCalledTimes(1);
      expect(getCachedSongCoverArtTargets).toBeDefined();
    });
  });

  describe("refreshCachedCoverArtForAllSongs", () => {
    it("deduplicates coverArtIds and refreshes with force=true", async () => {
      const {
        getCachedSongCoverArtTargets,
        isCoverArtUsedByOtherCachedSongs,
      } = require("@/services/db");
      const { saveCoverArt } = require("@/services/coverArtCache");
      const { getCoverArtUrl } = require("@/services/api");

      (getCachedSongCoverArtTargets as jest.Mock).mockReturnValue([
        { id: "s1", coverArt: "al-1", albumId: "al-1" },
        { id: "s2", coverArt: "al-1", albumId: "al-1" },
        { id: "s3", coverArt: null, albumId: "al-2" },
      ]);
      (isCoverArtUsedByOtherCachedSongs as jest.Mock).mockReturnValue(true);
      (getCoverArtUrl as jest.Mock).mockImplementation(async (id: string) => `https://example.com/${id}.jpg`);
      (saveCoverArt as jest.Mock).mockResolvedValue("file:///cover-cache/ok.jpg");

      await refreshCachedCoverArtForAllSongs();

      expect(saveCoverArt).toHaveBeenCalledTimes(2);
      expect(saveCoverArt).toHaveBeenCalledWith("al-1", "https://example.com/al-1.jpg", undefined, true);
      expect(saveCoverArt).toHaveBeenCalledWith("al-2", "https://example.com/al-2.jpg", undefined, true);
    });
  });

  describe("sweepStaleTempFiles", () => {
    const now = 1_700_000_000_000;
    const staleMtime = now - STALE_TMP_MAX_AGE_MS - 10_000;
    const freshMtime = now - 60_000;

    function makeMockFile(
      name: string,
      lastModified: number | null,
      deleteImpl?: () => void,
    ) {
      return {
        name,
        uri: `file:///data/user/0/com.thepmsquare.navidrome_client/files/${name}`,
        lastModified,
        delete: jest.fn(deleteImpl),
      };
    }

    beforeEach(() => {
      mockDirectoryExists.current = true;
      mockDirectoryList.mockReset();
    });

    it("deletes stale .tmp files in manual-cache, auto-cache, and cover-cache while keeping fresh, unknown-mtime, and non-tmp files", () => {
      const staleManual = makeMockFile("s1.mp3.tmp", staleMtime);
      const freshManual = makeMockFile("s2.mp3.tmp", freshMtime);
      const regularManual = makeMockFile("s3.mp3", staleMtime);
      const staleAuto = makeMockFile("s4.flac.tmp", staleMtime);
      const nullMtimeAuto = makeMockFile("s5.mp3.tmp", null);
      const staleCover = makeMockFile("al-1.jpg.js-123.tmp", staleMtime);
      const subDir = { list: jest.fn(), name: "nested" };

      mockDirectoryList
        .mockReturnValueOnce([staleManual, freshManual, regularManual, subDir])
        .mockReturnValueOnce([staleAuto, nullMtimeAuto])
        .mockReturnValueOnce([staleCover]);

      const deleted = sweepStaleTempFiles(STALE_TMP_MAX_AGE_MS, now);

      expect(deleted).toBe(3);
      expect(staleManual.delete).toHaveBeenCalledTimes(1);
      expect(freshManual.delete).not.toHaveBeenCalled();
      expect(regularManual.delete).not.toHaveBeenCalled();
      expect(staleAuto.delete).toHaveBeenCalledTimes(1);
      expect(nullMtimeAuto.delete).not.toHaveBeenCalled();
      expect(staleCover.delete).toHaveBeenCalledTimes(1);
    });

    it("skips stale .tmp files belonging to an active download", async () => {
      (getSongById as jest.Mock).mockReturnValue({
        id: "active-song",
        suffix: "mp3",
      });

      let resolveUrl!: (url: string) => void;
      (getSongStreamUrl as jest.Mock).mockImplementation(
        () =>
          new Promise<string>((resolve) => {
            resolveUrl = resolve;
          }),
      );

      const downloadPromise = cacheSongManually("active-song");

      const activeTmp = makeMockFile("active-song.mp3.tmp", staleMtime);
      const otherTmp = makeMockFile("other-song.mp3.tmp", staleMtime);
      mockDirectoryList
        .mockReturnValueOnce([activeTmp, otherTmp])
        .mockReturnValueOnce([])
        .mockReturnValueOnce([]);

      const deleted = sweepStaleTempFiles(STALE_TMP_MAX_AGE_MS, now);

      expect(deleted).toBe(1);
      expect(activeTmp.delete).not.toHaveBeenCalled();
      expect(otherTmp.delete).toHaveBeenCalledTimes(1);

      cancelSongCaching("active-song");
      resolveUrl("https://example.com/stream/active-song");
      await downloadPromise.catch(() => {});
    });

    it("skips missing directories and handles delete errors gracefully", () => {
      mockDirectoryExists.current = false;
      expect(sweepStaleTempFiles(STALE_TMP_MAX_AGE_MS, now)).toBe(0);
      expect(mockDirectoryList).not.toHaveBeenCalled();

      mockDirectoryExists.current = true;
      const failingFile = makeMockFile("broken.tmp", staleMtime, () => {
        throw new Error("permission denied");
      });
      const goodFile = makeMockFile("ok.tmp", staleMtime);

      mockDirectoryList
        .mockReturnValueOnce([failingFile, goodFile])
        .mockReturnValueOnce([])
        .mockReturnValueOnce([]);

      const deleted = sweepStaleTempFiles(STALE_TMP_MAX_AGE_MS, now);
      expect(deleted).toBe(1);
      expect(goodFile.delete).toHaveBeenCalledTimes(1);
    });
  });
});


