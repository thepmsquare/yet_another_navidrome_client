import {
  addSongToPlaylists,
  client_app_sync,
  computePlaylistReorderUpdate,
  createPlaylist,
  deletePlaylist,
  getCoverArtBaseUrl,
  getCoverArtUrl,
  getPlaylist,
  getPlaylists,
  getScanStatus,
  getSongDownloadUrl,
  getSongStreamUrl,
  getStoredCredentials,
  login,
  notifyAuthState,
  ping,
  scrobble,
  scrobbleSong,
  search3,
  setRating,
  star,
  subscribeAuthState,
  unstar,
  updatePlaylist,
} from "@/services/api";
import * as db from "@/services/db";
import * as SecureStore from "expo-secure-store";
import { getCachedCoverArtUri } from "@/services/coverArtCache";

declare let global: any;

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

jest.mock("@/utils/crypto", () => ({
  generateSalt: jest.fn(() => "mockSalt123"),
  createAuthToken: jest.fn(async () => "mockAuthToken456"),
}));

jest.mock("@/services/coverArtCache", () => ({
  getCachedCoverArtUri: jest.fn(() => null),
}));

jest.mock("@/services/player", () => ({
  resetPlayer: jest.fn(),
}));

jest.mock("@/services/songCache", () => ({
  clearAllCachedSongs: jest.fn(),
  deleteSongFromCache: jest.fn().mockResolvedValue(undefined),
  refreshCachedCoverArtForAllSongs: jest.fn().mockResolvedValue(undefined),
}));

const mockStartSyncForegroundService = jest.fn();
const mockUpdateSyncProgress = jest.fn();
const mockStopSyncForegroundService = jest.fn();
let mockCancelCallback: (() => void) | null = null;
const mockAddSyncCancelListener = jest.fn((listener: () => void) => {
  mockCancelCallback = listener;
  return {
    remove: jest.fn(() => {
      mockCancelCallback = null;
    }),
  };
});

jest.mock("@/modules/sync-service", () => ({
  startSyncForegroundService: jest.fn((title?: string, text?: string, progress?: number, max?: number) =>
    mockStartSyncForegroundService(title, text, progress, max)
  ),
  updateSyncProgress: jest.fn((title?: string, text?: string, progress?: number, max?: number) =>
    mockUpdateSyncProgress(title, text, progress, max)
  ),
  stopSyncForegroundService: jest.fn(() => mockStopSyncForegroundService()),
  addSyncCancelListener: jest.fn((listener: () => void) => mockAddSyncCancelListener(listener)),
}));

jest.mock("@/services/db", () => ({
  beginSyncStaging: jest.fn(),
  clearDatabase: jest.fn(),
  clearSyncStaging: jest.fn(),
  commitSyncStaging: jest.fn(() => []),
  getLocalCounts: jest.fn(() => ({
    artistCount: 1,
    albumCount: 2,
    songCount: 3,
    playlistCount: 4,
  })),
  getSyncMeta: jest.fn(),
  setSyncMeta: jest.fn(),
  upsertAlbumsBatch: jest.fn(),
  upsertArtistsBatch: jest.fn(),
  upsertPlaylistsBatch: jest.fn(),
  deletePlaylistById: jest.fn(),
  upsertSongsBatch: jest.fn(),
  getAllPlaylists: jest.fn(() => []),
  hasCachedPlaylistSongs: jest.fn(() => false),
  copyPlaylistSongsToStaging: jest.fn(),
  replacePlaylistSongs: jest.fn(),
  appendSongToPlaylist: jest.fn(),
  getDb: jest.fn(() => ({
    withTransactionSync: jest.fn((cb: () => void) => cb()),
  })),
  getAlbumById: jest.fn(),
  getSongById: jest.fn(),
  updateAlbumPlayStats: jest.fn(),
  updateSongPlayStats: jest.fn(),
}));

describe("api service", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    (SecureStore.getItemAsync as jest.Mock).mockImplementation(
      async (key: string) => {
        if (key === "serverUrl") return "https://music.example.com/";
        if (key === "username") return "demo_user";
        if (key === "password") return "demo_pass";
        if (key === "subsonicVersion") return "1.16.1";
        return null;
      },
    );
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  describe("getStoredCredentials", () => {
    it("should return credentials if all are found", async () => {
      const creds = await getStoredCredentials();
      expect(creds).toEqual({
        serverUrl: "https://music.example.com/",
        username: "demo_user",
        password: "demo_pass",
      });
    });

    it("should throw error if any credential is missing", async () => {
      (SecureStore.getItemAsync as jest.Mock).mockResolvedValue(null);
      await expect(getStoredCredentials()).rejects.toThrow(
        "missing stored credentials",
      );
    });
  });

  describe("ping", () => {
    it("should return ping response for valid navidrome server", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
          },
        }),
      });

      const res = await ping("https://music.example.com");
      expect(res.status).toBe("ok");
      expect(res.type).toBe("navidrome");
      expect(global.fetch).toHaveBeenCalledWith(
        "https://music.example.com/rest/ping?f=json",
        { signal: expect.any(AbortSignal) },
      );
    });

    it("should throw error if fetch response is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 500,
      });

      await expect(ping("https://music.example.com")).rejects.toThrow(
        "http error: 500",
      );
    });

    it("should throw error if server is not navidrome compatible", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
            type: "other_server",
            serverVersion: "1.0",
          },
        }),
      });

      await expect(ping("https://music.example.com")).rejects.toThrow(
        "server is not navidrome compatible.",
      );
    });
  });

  describe("login", () => {
    it("should throw if subsonicVersion is missing in SecureStore", async () => {
      (SecureStore.getItemAsync as jest.Mock).mockImplementation(
        async (key: string) => (key === "subsonicVersion" ? null : "val"),
      );

      await expect(
        login({
          serverUrl: "https://music.example.com",
          username: "user",
          password: "pass",
        }),
      ).rejects.toThrow("unable to find subsonic version.");
    });

    it("should succeed with valid response", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
          },
        }),
      });

      const res = await login({
        serverUrl: "https://music.example.com",
        username: "user",
        password: "pass",
      });
      expect(res.status).toBe("ok");
    });

    it("should throw if response is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 401,
      });

      await expect(
        login({
          serverUrl: "https://music.example.com",
          username: "user",
          password: "pass",
        }),
      ).rejects.toThrow("http error: 401");
    });

    it("should throw error message from subsonic response if status is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "failed",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
            error: {
              code: 40,
              message: "Wrong username or password",
            },
          },
        }),
      });

      await expect(
        login({
          serverUrl: "https://music.example.com",
          username: "user",
          password: "wrong",
        }),
      ).rejects.toThrow("Wrong username or password");
    });
  });

  describe("auth state subscriber", () => {
    it("should notify subscribed listeners and allow unsubscribe", () => {
      const listener = jest.fn();
      const unsubscribe = subscribeAuthState(listener);

      notifyAuthState(true);
      expect(listener).toHaveBeenCalledWith(true);

      unsubscribe();
      notifyAuthState(false);
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("should safely catch errors in listeners during notifyAuthState", () => {
      const failingListener = jest.fn(() => {
        throw new Error("listener error");
      });
      const unsubscribe = subscribeAuthState(failingListener);
      expect(() => notifyAuthState(true)).not.toThrow();
      unsubscribe();
    });
  });

  describe("search3", () => {
    it("should fetch search results with formatted query params", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
            searchResult3: {
              artist: [{ id: "art-1", name: "Artist 1" }],
              album: [{ id: "alb-1", name: "Album 1" }],
              song: [{ id: "s-1", title: "Song 1" }],
            },
          },
        }),
      });

      const res = await search3({
        query: "rock",
        artistCount: 10,
        artistOffset: 5,
        albumCount: 20,
        albumOffset: 15,
        songCount: 30,
        songOffset: 25,
        musicFolderId: "folder-1",
      });

      expect(res.artist).toHaveLength(1);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("query=rock"),
      );
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("artistCount=10"),
      );
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("musicFolderId=folder-1"),
      );
    });

    it("should throw if response is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 500,
      });

      await expect(search3({ query: "" })).rejects.toThrow("http error: 500");
    });

    it("should throw error message if status is failed", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "failed",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
            error: {
              code: 10,
              message: "Search failed",
            },
          },
        }),
      });

      await expect(search3({ query: "test" })).rejects.toThrow("Search failed");
    });
  });

  describe("getScanStatus", () => {
    it("should return scan status if ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
            scanStatus: {
              scanning: false,
              count: 100,
              lastScan: "2026-09-01T12:00:00Z",
            },
          },
        }),
      });

      const status = await getScanStatus();
      expect(status.scanning).toBe(false);
      expect(status.lastScan).toBe("2026-09-01T12:00:00Z");
    });

    it("should throw if fetch response is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 500,
      });
      await expect(getScanStatus()).rejects.toThrow("http error: 500");
    });

    it("should throw if scanStatus is missing in response", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
          },
        }),
      });
      await expect(getScanStatus()).rejects.toThrow(
        "missing scan status in response",
      );
    });

    it("should throw if response status is failed", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "failed",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
            error: {
              code: 10,
              message: "scan status failed",
            },
          },
        }),
      });
      await expect(getScanStatus()).rejects.toThrow("scan status failed");
    });
  });

  describe("client_app_sync", () => {
    it("should skip sync if force is false and lastScan matches", async () => {
      (db.getSyncMeta as jest.Mock).mockImplementation((key: string) => {
        if (key === "lastScan") return "2026-09-01T12:00:00Z";
        if (key === "lastSyncedAt") return "2026-09-01T12:05:00Z";
        return null;
      });

      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
            scanStatus: {
              scanning: false,
              count: 100,
              lastScan: "2026-09-01T12:00:00Z",
            },
          },
        }),
      });

      const res = await client_app_sync(false);
      expect(res.synced).toBe(false);
      expect(res.artistCount).toBe(1);
      expect(res.lastScan).toBe("2026-09-01T12:00:00Z");
      expect(db.upsertArtistsBatch).not.toHaveBeenCalled();
    });

    it("should perform full sync with pagination and playlists", async () => {
      (db.getSyncMeta as jest.Mock).mockReturnValue(null);

      // 1. scanStatus response
      // 2. search3 batch response
      // 3. getPlaylists response
      global.fetch = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            "subsonic-response": {
              status: "ok",
              version: "1.16.1",
              type: "navidrome",
              serverVersion: "0.54.0",
              scanStatus: {
                scanning: false,
                count: 1,
                lastScan: "2026-09-02T12:00:00Z",
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            "subsonic-response": {
              status: "ok",
              version: "1.16.1",
              type: "navidrome",
              serverVersion: "0.54.0",
              searchResult3: {
                artist: [{ id: "art-1", name: "Artist 1" }],
                album: [{ id: "alb-1", name: "Album 1" }],
                song: [{ id: "s-1", title: "Song 1" }],
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            "subsonic-response": {
              status: "ok",
              version: "1.16.1",
              type: "navidrome",
              serverVersion: "0.54.0",
              playlists: {
                playlist: [
                  {
                    id: "pl-1",
                    name: "Playlist 1",
                    songCount: 1,
                    duration: 120,
                    public: true,
                    created: "2026-01-01",
                    changed: "2026-01-02",
                  },
                ],
              },
            },
          }),
        });

      const res = await client_app_sync(true);

      expect(res.synced).toBe(true);
      expect(res.artistCount).toBe(1);
      expect(res.albumCount).toBe(1);
      expect(res.songCount).toBe(1);
      expect(res.playlistCount).toBe(1);
      expect(db.beginSyncStaging).toHaveBeenCalled();
      expect(db.upsertArtistsBatch).toHaveBeenCalledWith(
        expect.any(Array),
        "temp.artists_staging",
      );
      expect(db.upsertAlbumsBatch).toHaveBeenCalledWith(
        expect.any(Array),
        "temp.albums_staging",
      );
      expect(db.upsertSongsBatch).toHaveBeenCalledWith(
        expect.any(Array),
        "temp.songs_staging",
      );
      expect(db.upsertPlaylistsBatch).toHaveBeenCalledWith(
        expect.any(Array),
        "temp.playlists_staging",
      );
      expect(db.commitSyncStaging).toHaveBeenCalledWith({
        syncPlaylists: true,
        lastScan: "2026-09-02T12:00:00Z",
        lastSyncedAt: expect.any(String),
      });
    });

    it("should handle error when syncing playlists gracefully", async () => {
      (db.getSyncMeta as jest.Mock).mockReturnValue(null);

      global.fetch = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            "subsonic-response": {
              status: "ok",
              version: "1.16.1",
              type: "navidrome",
              serverVersion: "0.54.0",
              scanStatus: {
                scanning: false,
                lastScan: "2026-09-02T12:00:00Z",
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            "subsonic-response": {
              status: "ok",
              version: "1.16.1",
              type: "navidrome",
              serverVersion: "0.54.0",
              searchResult3: {},
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
        });

      const res = await client_app_sync(true);
      expect(res.synced).toBe(true);
      expect(res.playlistCount).toBe(0);
    });

    it("should start and stop foreground sync service during sync", async () => {
      (db.getSyncMeta as jest.Mock).mockReturnValue(null);
      mockStartSyncForegroundService.mockClear();
      mockUpdateSyncProgress.mockClear();
      mockStopSyncForegroundService.mockClear();

      global.fetch = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            "subsonic-response": {
              status: "ok",
              version: "1.16.1",
              type: "navidrome",
              serverVersion: "0.54.0",
              scanStatus: {
                scanning: false,
                lastScan: "2026-09-03T12:00:00Z",
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            "subsonic-response": {
              status: "ok",
              version: "1.16.1",
              type: "navidrome",
              serverVersion: "0.54.0",
              searchResult3: {
                song: [{ id: "song-fg-1", title: "Test Song" }],
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            "subsonic-response": {
              status: "ok",
              version: "1.16.1",
              type: "navidrome",
              serverVersion: "0.54.0",
              playlists: { playlist: [] },
            },
          }),
        });

      await client_app_sync(true);

      expect(mockStartSyncForegroundService).toHaveBeenCalledWith(
        "syncing library",
        "checking for updates...",
        0,
        0,
      );
      expect(mockUpdateSyncProgress).toHaveBeenCalledWith(
        "syncing library",
        "synced 1 tracks",
        0,
        0,
      );
      expect(mockStopSyncForegroundService).toHaveBeenCalledTimes(1);
    });

    it("should stop foreground sync service even when sync throws", async () => {
      mockStartSyncForegroundService.mockClear();
      mockStopSyncForegroundService.mockClear();

      global.fetch = jest.fn().mockRejectedValue(new Error("network failure"));

      await expect(client_app_sync(true)).rejects.toThrow("network failure");
      expect(mockStartSyncForegroundService).toHaveBeenCalled();
      expect(mockStopSyncForegroundService).toHaveBeenCalledTimes(1);
    });

    it("should handle cancellation via cancel listener gracefully", async () => {
      (db.getSyncMeta as jest.Mock).mockReturnValue(null);
      mockStartSyncForegroundService.mockClear();
      mockStopSyncForegroundService.mockClear();

      global.fetch = jest
        .fn()
        .mockImplementationOnce(async () => {
          // Trigger cancellation while fetching scanStatus
          if (mockCancelCallback) {
            mockCancelCallback();
          }
          return {
            ok: true,
            json: async () => ({
              "subsonic-response": {
                status: "ok",
                version: "1.16.1",
                type: "navidrome",
                serverVersion: "0.54.0",
                scanStatus: {
                  scanning: false,
                  lastScan: "2026-09-04T12:00:00Z",
                },
              },
            }),
          };
        })
        .mockResolvedValue({
          ok: true,
          json: async () => ({
            "subsonic-response": {
              status: "ok",
              version: "1.16.1",
              type: "navidrome",
              serverVersion: "0.54.0",
              searchResult3: {},
            },
          }),
        });

      const res = await client_app_sync(true);
      expect(res.synced).toBe(false);
      expect(mockStopSyncForegroundService).toHaveBeenCalledTimes(1);
      expect(db.clearSyncStaging).toHaveBeenCalled();
      expect(db.commitSyncStaging).not.toHaveBeenCalled();
    });

    it("should skip normal sync when server scanStatus.scanning is true and already synced once", async () => {
      (db.getSyncMeta as jest.Mock).mockImplementation((key: string) => {
        if (key === "lastScan") return "2026-09-01T12:00:00Z";
        if (key === "lastSyncedAt") return "2026-09-01T12:05:00Z";
        return null;
      });

      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
            scanStatus: {
              scanning: true,
              count: 100,
              lastScan: "2026-09-02T12:00:00Z",
            },
          },
        }),
      });

      const res = await client_app_sync(false);
      expect(res.synced).toBe(false);
      expect(db.beginSyncStaging).not.toHaveBeenCalled();
    });

    it("should omit lastScan from commitSyncStaging if postScan drifted and clean up pruned cached songs", async () => {
      (db.getSyncMeta as jest.Mock).mockReturnValue(null);
      (db.commitSyncStaging as jest.Mock).mockReturnValueOnce([
        "deleted-song-1",
      ]);

      global.fetch = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            "subsonic-response": {
              status: "ok",
              version: "1.16.1",
              type: "navidrome",
              serverVersion: "0.54.0",
              scanStatus: {
                scanning: false,
                lastScan: "2026-09-02T12:00:00Z",
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            "subsonic-response": {
              status: "ok",
              version: "1.16.1",
              type: "navidrome",
              serverVersion: "0.54.0",
              searchResult3: {
                artist: [{ id: "art-1", name: "Artist 1" }],
                album: [{ id: "alb-1", name: "Album 1" }],
                song: [{ id: "s-1", title: "Song 1" }],
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            "subsonic-response": {
              status: "ok",
              version: "1.16.1",
              type: "navidrome",
              serverVersion: "0.54.0",
              playlists: { playlist: [] },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            "subsonic-response": {
              status: "ok",
              version: "1.16.1",
              type: "navidrome",
              serverVersion: "0.54.0",
              scanStatus: {
                scanning: true,
                lastScan: "2026-09-02T12:05:00Z",
              },
            },
          }),
        });

      const {
        deleteSongFromCache,
        refreshCachedCoverArtForAllSongs,
      } = require("@/services/songCache");
      const { Image } = require("expo-image");
      const clearDiskSpy = jest
        .spyOn(Image, "clearDiskCache")
        .mockResolvedValueOnce(true);
      const clearMemorySpy = jest
        .spyOn(Image, "clearMemoryCache")
        .mockResolvedValueOnce(true);

      const res = await client_app_sync(true);

      expect(res.synced).toBe(true);
      expect(db.commitSyncStaging).toHaveBeenCalledWith({
        syncPlaylists: true,
        lastScan: undefined,
        lastSyncedAt: expect.any(String),
      });
      expect(deleteSongFromCache).toHaveBeenCalledWith("deleted-song-1");
      expect(refreshCachedCoverArtForAllSongs).toHaveBeenCalled();
      expect(clearDiskSpy).toHaveBeenCalled();
      expect(clearMemorySpy).toHaveBeenCalled();

      clearDiskSpy.mockRestore();
      clearMemorySpy.mockRestore();
    });
  });

  describe("getCoverArtBaseUrl and getSongStreamUrl", () => {
    it("getCoverArtBaseUrl returns formatter that handles null, ids, and custom sizes", async () => {
      const getArtUrl = await getCoverArtBaseUrl();
      expect(getArtUrl(null)).toBeNull();
      expect(getArtUrl("cover-123")).toContain(
        "/rest/getCoverArt.view?u=demo_user",
      );
      expect(getArtUrl("cover-123")).toContain("id=cover-123");
      expect(getArtUrl("cover-123")).toContain("size=300");
      expect(getArtUrl("cover-123", 600)).toContain("size=600");

      const get600ArtUrl = await getCoverArtBaseUrl(600);
      expect(get600ArtUrl("cover-123")).toContain("size=600");

      const nativeUrl = getArtUrl("cover-123", null);
      expect(nativeUrl).toContain("id=cover-123");
      expect(nativeUrl).not.toContain("size=");
    });

    it("getCoverArtBaseUrl resolves cached local cover URI before network URL for sized requests, but prefers server native URL when online", async () => {
      (getCachedCoverArtUri as jest.Mock).mockReturnValue(
        "file:///data/user/0/com.thepmsquare.navidrome_client/files/cover-cache/cached-cover.jpg",
      );
      const getArtUrl = await getCoverArtBaseUrl();
      expect(getArtUrl("cached-cover")).toBe(
        "file:///data/user/0/com.thepmsquare.navidrome_client/files/cover-cache/cached-cover.jpg",
      );
      const nativeOnlineUrl = getArtUrl("cached-cover", null);
      expect(nativeOnlineUrl).toContain("/rest/getCoverArt.view?");
      expect(nativeOnlineUrl).not.toContain("size=");
    });

    it("getCoverArtUrl returns formatted subsonic url for given cover id", async () => {
      const url = await getCoverArtUrl("art-999", 500);
      expect(url).toContain("/rest/getCoverArt.view?u=demo_user");
      expect(url).toContain("id=art-999");
      expect(url).toContain("size=500");
    });

    it("getSongStreamUrl returns url with songId", async () => {
      const url = await getSongStreamUrl("song-456");
      expect(url).toContain("/rest/stream.view?u=demo_user");
      expect(url).toContain("id=song-456");
    });

    it("getSongDownloadUrl returns url with songId", async () => {
      const url = await getSongDownloadUrl("song-456");
      expect(url).toContain("/rest/download.view?u=demo_user");
      expect(url).toContain("id=song-456");
    });
  });

  describe("scrobble and scrobbleSong", () => {
    it("scrobble should return true on success", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
          },
        }),
      });

      const res = await scrobble({
        id: "song-1",
        time: 12345,
        submission: true,
      });
      expect(res).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("id=song-1"),
      );
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("submission=true"),
      );
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("time=12345"),
      );
    });

    it("scrobble should throw if fetch is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 500,
      });
      await expect(scrobble({ id: "s-1" })).rejects.toThrow(
        "scrobble request failed with status 500",
      );
    });

    it("scrobble should throw if response has error", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "failed",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
            error: { code: 10, message: "scrobble err" },
          },
        }),
      });
      await expect(scrobble({ id: "s-1" })).rejects.toThrow("scrobble err");
    });

    it("scrobbleSong should invoke scrobble with submission true", async () => {
      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
          },
        }),
      });

      await scrobbleSong("song-1");
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("submission=true"),
      );
    });

    it("scrobbleSong should invoke scrobble with explicit timestamp if provided", async () => {
      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
          },
        }),
      });

      await scrobbleSong("song-1", 1600000000000);
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("time=1600000000000"),
      );
    });

    it("scrobble should return true on 200 even if response body is empty or non-json", async () => {
      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => {
          throw new Error("Unexpected end of JSON input");
        },
      });

      await expect(
        scrobble({ id: "song-1", submission: true }),
      ).resolves.toBe(true);
    });
  });

  describe("getPlaylists and getPlaylist", () => {
    it("getPlaylists should return playlists array with username param if passed", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
            playlists: {
              playlist: [{ id: "pl-1", name: "Favorites" }],
            },
          },
        }),
      });

      const playlists = await getPlaylists("john_doe");
      expect(playlists).toHaveLength(1);
      expect(playlists[0].id).toBe("pl-1");
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("username=john_doe"),
      );
    });

    it("getPlaylists should throw if response is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 500,
      });
      await expect(getPlaylists()).rejects.toThrow(
        "getPlaylists request failed with status 500",
      );
    });

    it("getPlaylists should throw if response fails schema", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          invalid: "data",
        }),
      });
      await expect(getPlaylists()).rejects.toThrow(
        "failed to parse getPlaylists response",
      );
    });

    it("getPlaylists should throw if status is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "failed",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
            error: { code: 10, message: "custom err" },
          },
        }),
      });
      await expect(getPlaylists()).rejects.toThrow("custom err");
    });

    it("getPlaylist should return playlist with entries", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
            playlist: {
              id: "pl-1",
              name: "Pop Hits",
              entry: [{ id: "song-1", title: "Hit 1" }],
            },
          },
        }),
      });

      const pl = await getPlaylist("pl-1");
      expect(pl.id).toBe("pl-1");
      expect(pl.entry).toHaveLength(1);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("id=pl-1"),
      );
    });

    it("getPlaylist should throw if response is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 404,
      });
      await expect(getPlaylist("pl-1")).rejects.toThrow(
        "getPlaylist request failed with status 404",
      );
    });

    it("getPlaylist should throw if schema parse fails", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          invalid: "payload",
        }),
      });
      await expect(getPlaylist("pl-1")).rejects.toThrow(
        "failed to parse getPlaylist response",
      );
    });

    it("getPlaylist should throw if status is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "failed",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
            error: { code: 70, message: "playlist not found" },
          },
        }),
      });
      await expect(getPlaylist("pl-1")).rejects.toThrow("playlist not found");
    });

    it("getPlaylist should throw if playlist missing in response", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
          },
        }),
      });
      await expect(getPlaylist("pl-1")).rejects.toThrow(
        "playlist not found in response",
      );
    });
  });

  describe("setRating", () => {
    it("should set rating successfully with (id, rating) arguments", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
            type: "navidrome",
            serverVersion: "0.54.0",
          },
        }),
      });

      const res = await setRating("song-1", 5);
      expect(res).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/setRating.view?"),
      );
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("id=song-1"),
      );
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("rating=5"),
      );
    });

    it("should set rating successfully with ({ id, rating }) object argument", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
          },
        }),
      });

      const res = await setRating({ id: "song-2", rating: 3 });
      expect(res).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("id=song-2"),
      );
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("rating=3"),
      );
    });

    it("should allow setting rating to 0 to remove rating", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
          },
        }),
      });

      const res = await setRating("song-1", 0);
      expect(res).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("rating=0"),
      );
    });

    it("should throw error if id is missing or empty", async () => {
      await expect(setRating("", 4)).rejects.toThrow("id is required");
      await expect(
        setRating({ id: "   ", rating: 4 }),
      ).rejects.toThrow("id is required");
    });

    it("should throw error if rating is not an integer between 0 and 5", async () => {
      await expect(setRating("song-1", -1)).rejects.toThrow(
        "rating must be an integer between 0 and 5",
      );
      await expect(setRating("song-1", 6)).rejects.toThrow(
        "rating must be an integer between 0 and 5",
      );
      await expect(setRating("song-1", 3.5)).rejects.toThrow(
        "rating must be an integer between 0 and 5",
      );
    });

    it("should throw error if fetch response is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 500,
      });

      await expect(setRating("song-1", 4)).rejects.toThrow(
        "setRating request failed with status 500",
      );
    });

    it("should throw error if subsonic response status is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "failed",
            error: { code: 10, message: "parameter missing" },
          },
        }),
      });

      await expect(setRating("song-1", 4)).rejects.toThrow("parameter missing");
    });

    it("should throw error if response fails schema parsing", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          unexpected: "data",
        }),
      });

      await expect(setRating("song-1", 4)).rejects.toThrow(
        "failed to parse setRating response",
      );
    });

    it("should resolve true on 200 even if body is empty or non-json", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => {
          throw new Error("Unexpected end of JSON input");
        },
      });

      await expect(setRating("song-1", 4)).resolves.toBe(true);
    });
  });

  describe("star", () => {
    it("should star single id passed as string", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
          },
        }),
      });

      const res = await star("song-1");
      expect(res).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/star.view?"),
      );
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("id=song-1"),
      );
    });

    it("should star single id passed in params object", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
          },
        }),
      });

      const res = await star({ id: "song-1" });
      expect(res).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("id=song-1"),
      );
    });

    it("should star multiple ids passed as array", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
          },
        }),
      });

      const res = await star({ id: ["song-1", "song-2"] });
      expect(res).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("id=song-1&id=song-2"),
      );
    });

    it("should star albumId and artistId (single and array)", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
          },
        }),
      });

      const res = await star({
        albumId: ["alb-1", "alb-2"],
        artistId: "art-1",
      });
      expect(res).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("albumId=alb-1&albumId=alb-2"),
      );
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("artistId=art-1"),
      );
    });

    it("should throw error if no id, albumId, or artistId is provided", async () => {
      await expect(star({})).rejects.toThrow(
        "at least one id, albumId, or artistId must be provided",
      );
      await expect(star({ id: [] })).rejects.toThrow(
        "at least one id, albumId, or artistId must be provided",
      );
    });

    it("should throw error if fetch response is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 400,
      });

      await expect(star("song-1")).rejects.toThrow(
        "star request failed with status 400",
      );
    });

    it("should throw error if subsonic response status is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "failed",
            error: { code: 10, message: "item not found" },
          },
        }),
      });

      await expect(star("song-1")).rejects.toThrow("item not found");
    });

    it("should throw error if response fails schema parsing", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          invalid: true,
        }),
      });

      await expect(star("song-1")).rejects.toThrow(
        "failed to parse star response",
      );
    });

    it("should resolve true on 200 even if body is empty or non-json", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => {
          throw new Error("Unexpected end of JSON input");
        },
      });

      await expect(star("song-1")).resolves.toBe(true);
    });
  });

  describe("unstar", () => {
    it("should unstar single id passed as string", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
          },
        }),
      });

      const res = await unstar("song-1");
      expect(res).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/unstar.view?"),
      );
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("id=song-1"),
      );
    });

    it("should unstar single id passed in params object", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
          },
        }),
      });

      const res = await unstar({ id: "song-1" });
      expect(res).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("id=song-1"),
      );
    });

    it("should unstar multiple ids passed as array", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
          },
        }),
      });

      const res = await unstar({ id: ["song-1", "song-2"] });
      expect(res).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("id=song-1&id=song-2"),
      );
    });

    it("should unstar albumId and artistId (single and array)", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
          },
        }),
      });

      const res = await unstar({
        albumId: "alb-1",
        artistId: ["art-1", "art-2"],
      });
      expect(res).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("albumId=alb-1"),
      );
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("artistId=art-1&artistId=art-2"),
      );
    });

    it("should throw error if no id, albumId, or artistId is provided", async () => {
      await expect(unstar({})).rejects.toThrow(
        "at least one id, albumId, or artistId must be provided",
      );
      await expect(unstar({ id: [] })).rejects.toThrow(
        "at least one id, albumId, or artistId must be provided",
      );
    });

    it("should throw error if fetch response is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 403,
      });

      await expect(unstar("song-1")).rejects.toThrow(
        "unstar request failed with status 403",
      );
    });

    it("should throw error if subsonic response status is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "failed",
            error: { code: 10, message: "cannot unstar item" },
          },
        }),
      });

      await expect(unstar("song-1")).rejects.toThrow("cannot unstar item");
    });

    it("should throw error if response fails schema parsing", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          invalid: 123,
        }),
      });

      await expect(unstar("song-1")).rejects.toThrow(
        "failed to parse unstar response",
      );
    });

    it("should resolve true on 200 even if body is empty or non-json", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => {
          throw new Error("Unexpected end of JSON input");
        },
      });

      await expect(unstar("song-1")).resolves.toBe(true);
    });
  });

  describe("computePlaylistReorderUpdate", () => {
    it("should return null when order is unchanged", () => {
      expect(
        computePlaylistReorderUpdate(["s1", "s2", "s3"], ["s1", "s2", "s3"]),
      ).toBeNull();
    });

    it("should compute minimal suffix diff when tail tracks are swapped", () => {
      expect(
        computePlaylistReorderUpdate(
          ["s1", "s2", "s3", "s4"],
          ["s1", "s2", "s4", "s3"],
        ),
      ).toEqual({
        songIndexToRemove: [2, 3],
        songIdToAdd: ["s4", "s3"],
      });
    });

    it("should handle moving first track to last and duplicate song ids", () => {
      expect(
        computePlaylistReorderUpdate(
          ["s1", "s2", "s1", "s3"],
          ["s2", "s1", "s3", "s1"],
        ),
      ).toEqual({
        songIndexToRemove: [0, 1, 2, 3],
        songIdToAdd: ["s2", "s1", "s3", "s1"],
      });
    });
  });

  describe("updatePlaylist", () => {
    it("should throw error if playlistId is missing", async () => {
      await expect(updatePlaylist({ playlistId: "" })).rejects.toThrow(
        "playlistId is required",
      );
    });

    it("should POST form-urlencoded params and resolve true on ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
          },
        }),
      });

      const result = await updatePlaylist({
        playlistId: "pl-1",
        name: "My Mix",
        comment: "updated",
        public: true,
        songIndexToRemove: [1, 2],
        songIdToAdd: ["s3", "s2"],
      });

      expect(result).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining(
          "https://music.example.com/rest/updatePlaylist.view?",
        ),
        expect.objectContaining({
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
        }),
      );

      const [, fetchOpts] = (global.fetch as jest.Mock).mock.calls[0];
      const sentBody = new URLSearchParams(fetchOpts.body);
      expect(sentBody.get("playlistId")).toBe("pl-1");
      expect(sentBody.get("name")).toBe("My Mix");
      expect(sentBody.get("comment")).toBe("updated");
      expect(sentBody.get("public")).toBe("true");
      expect(sentBody.getAll("songIndexToRemove")).toEqual(["1", "2"]);
      expect(sentBody.getAll("songIdToAdd")).toEqual(["s3", "s2"]);
    });

    it("should throw error on non-ok http status", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 500,
      });

      await expect(
        updatePlaylist({ playlistId: "pl-1", name: "fail" }),
      ).rejects.toThrow("updatePlaylist request failed with status 500");
    });

    it("should throw error if subsonic status is failed", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "failed",
            version: "1.16.1",
            error: { code: 50, message: "only owner can update playlist" },
          },
        }),
      });

      await expect(
        updatePlaylist({ playlistId: "pl-1", songIndexToRemove: [0] }),
      ).rejects.toThrow("only owner can update playlist");
    });

    it("should throw error if response fails schema parsing", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ unexpected: true }),
      });

      await expect(
        updatePlaylist({ playlistId: "pl-1", public: false }),
      ).rejects.toThrow("failed to parse updatePlaylist response");
    });
  });

  describe("addSongToPlaylists", () => {
    it("should throw error if songId is missing", async () => {
      await expect(addSongToPlaylists("", ["pl-1"])).rejects.toThrow(
        "songId is required",
      );
    });

    it("should deduplicate playlistIds, fetch credentials once, and report partial failures", async () => {
      global.fetch = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            "subsonic-response": { status: "ok", version: "1.16.1" },
          }),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            "subsonic-response": { status: "ok", version: "1.16.1" },
          }),
        });

      const result = await addSongToPlaylists(
        "song-9",
        ["pl-1", "pl-2", "pl-1", "pl-3"],
        2,
      );

      const serverUrlReads = (
        SecureStore.getItemAsync as jest.Mock
      ).mock.calls.filter(([key]) => key === "serverUrl");
      expect(serverUrlReads).toHaveLength(1);
      expect(global.fetch).toHaveBeenCalledTimes(3);
      expect(result.succeeded).toEqual(["pl-1", "pl-3"]);
      expect(result.failed).toHaveLength(1);
      expect(result.failed[0].playlistId).toBe("pl-2");
      expect(db.appendSongToPlaylist).toHaveBeenCalledWith("pl-1", "song-9");
      expect(db.appendSongToPlaylist).toHaveBeenCalledWith("pl-3", "song-9");
      expect(db.appendSongToPlaylist).not.toHaveBeenCalledWith("pl-2", "song-9");
    });
  });

  describe("createPlaylist", () => {
    it("should throw error if name is empty", async () => {
      await expect(createPlaylist({ name: "   " })).rejects.toThrow(
        "playlist name is required",
      );
    });

    it("should POST name and songIds, upsert created playlist, and chain updatePlaylist for comment/public", async () => {
      const createdPlaylist = {
        id: "pl-new",
        name: "Roadtrip",
        songCount: 2,
        owner: "demo_user",
      };

      global.fetch = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            "subsonic-response": {
              status: "ok",
              version: "1.16.1",
              playlist: createdPlaylist,
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            "subsonic-response": {
              status: "ok",
              version: "1.16.1",
            },
          }),
        });

      const result = await createPlaylist({
        name: "Roadtrip",
        comment: "highway tunes",
        public: true,
        songIds: ["s1", "s2"],
      });

      expect(global.fetch).toHaveBeenCalledTimes(2);
      const [createUrl, createOpts] = (global.fetch as jest.Mock).mock.calls[0];
      expect(createUrl).toContain("createPlaylist.view?");
      const createBody = new URLSearchParams(createOpts.body);
      expect(createBody.get("name")).toBe("Roadtrip");
      expect(createBody.getAll("songId")).toEqual(["s1", "s2"]);

      const [updateUrl, updateOpts] = (global.fetch as jest.Mock).mock.calls[1];
      expect(updateUrl).toContain("updatePlaylist.view?");
      const updateBody = new URLSearchParams(updateOpts.body);
      expect(updateBody.get("playlistId")).toBe("pl-new");
      expect(updateBody.get("comment")).toBe("highway tunes");
      expect(updateBody.get("public")).toBe("true");

      expect(db.upsertPlaylistsBatch).toHaveBeenCalledWith([
        {
          ...createdPlaylist,
          comment: "highway tunes",
          public: true,
        },
      ]);
      expect(result).toEqual({
        ...createdPlaylist,
        comment: "highway tunes",
        public: true,
      });
    });

    it("should return null if server omits playlist object (subsonic < 1.14.0)", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.13.0",
          },
        }),
      });

      const result = await createPlaylist({ name: "Legacy" });
      expect(result).toBeNull();
      expect(db.upsertPlaylistsBatch).not.toHaveBeenCalled();
    });
  });

  describe("deletePlaylist", () => {
    it("should throw error if playlistId is missing", async () => {
      await expect(deletePlaylist("")).rejects.toThrow(
        "playlistId is required",
      );
    });

    it("should POST deletePlaylist.view, delete from sqlite, and return true", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": { status: "ok", version: "1.16.1" },
        }),
      });

      const result = await deletePlaylist("pl-1");

      expect(result).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining(
          "https://music.example.com/rest/deletePlaylist.view?",
        ),
        expect.objectContaining({ method: "POST" }),
      );
      const [calledUrl] = (global.fetch as jest.Mock).mock.calls[0];
      expect(calledUrl).toContain("id=pl-1");
      expect(db.deletePlaylistById).toHaveBeenCalledWith("pl-1");
    });

    it("should throw on failed subsonic response without deleting locally", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "failed",
            version: "1.16.1",
            error: { code: 50, message: "not authorized" },
          },
        }),
      });

      await expect(deletePlaylist("pl-1")).rejects.toThrow("not authorized");
      expect(db.deletePlaylistById).not.toHaveBeenCalled();
    });
  });

  describe("getPlaylist", () => {
    it("should fetch playlist and cache metadata and songs in sqlite", async () => {
      const playlistResponse = {
        id: "pl-1",
        name: "Road Trip",
        songCount: 2,
        duration: 360,
        entry: [
          { id: "s-1", title: "Song One", artist: "Artist A", duration: 180 },
          { id: "s-2", title: "Song Two", artist: "Artist B", duration: 180 },
        ],
      };

      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
            playlist: playlistResponse,
          },
        }),
      });

      const result = await getPlaylist("pl-1");

      expect(result).toEqual(playlistResponse);
      expect(db.upsertPlaylistsBatch).toHaveBeenCalledWith([playlistResponse]);
      expect(db.replacePlaylistSongs).toHaveBeenCalledWith(
        "pl-1",
        playlistResponse.entry,
      );
    });

    it("should skip caching when skipCache is true", async () => {
      const playlistResponse = {
        id: "pl-1",
        name: "Road Trip",
        songCount: 1,
        duration: 180,
        entry: [{ id: "s-1", title: "Song One", artist: "Artist A", duration: 180 }],
      };

      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          "subsonic-response": {
            status: "ok",
            version: "1.16.1",
            playlist: playlistResponse,
          },
        }),
      });

      const result = await getPlaylist("pl-1", { skipCache: true });

      expect(result).toEqual(playlistResponse);
      expect(db.upsertPlaylistsBatch).not.toHaveBeenCalled();
      expect(db.replacePlaylistSongs).not.toHaveBeenCalled();
    });
  });
});

