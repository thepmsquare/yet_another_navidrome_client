import {
  clearDatabase,
  getAlbumById,
  getAllAlbums,
  getMostPlayedAlbums,
  getRecentlyPlayedAlbums,
  getNewlyAddedReleases,
  getRandomSongs,
  getAllArtists,
  getAllPlaylists,
  getAllSongs,
  getStarredAlbums,
  getStarredArtists,
  getStarredSongs,
  getCachedSongs,
  getDb,
  getLocalCounts,
  getPlaylistById,
  deletePlaylistById,
  replacePlaylistSongs,
  getPlaylistSongs,
  hasCachedPlaylistSongs,
  getPlaylistIdsContainingSong,
  appendSongToPlaylist,
  copyPlaylistSongsToStaging,
  getSongById,
  getSongsByIds,
  getSongCacheEntry,
  getAllSongCacheEntries,
  getSongsByAlbumId,
  getSyncMeta,
  initDatabase,
  SCHEMA_VERSION,
  setSyncMeta,
  updateAlbumPlayStats,
  updateSongCacheLastAccessed,
  updateSongPlayStats,
  updateSongRating,
  updateSongStarred,
  upsertAlbumsBatch,
  upsertArtistsBatch,
  upsertPlaylistsBatch,
  upsertSongCacheEntry,
  upsertSongsBatch,
  deleteSongCacheEntry,
  insertSongCacheEntryIfNotExists,
  isCoverArtUsedByOtherCachedSongs,
  getAutoCacheMaxBytes,
  setAutoCacheMaxBytes,
  getAutoCacheTotalSize,
  getLeastRecentlyUsedAutoCacheEntries,
  getAutoCacheEnabled,
  setAutoCacheEnabled,
  deleteAutoSongCacheEntries,
  getAutoCacheSongIds,
  getAutoCacheCount,
  getScrobbleMinDuration,
  setScrobbleMinDuration,
  getScrobbleMinPercent,
  setScrobbleMinPercent,
  getKeepPlayingOnAppDismissed,
  setKeepPlayingOnAppDismissed,
  clearPlayerSession,
  getPlayerSession,
  savePlayerSession,
  PersistedPlayerSession,
  addPendingScrobble,
  getPendingScrobbles,
  removePendingScrobble,
  incrementPendingScrobbleAttempts,
  getPendingScrobblesCount,
  clearPendingScrobbles,
  enqueuePendingDownload,
  getNextPendingDownload,
  markDownloadActive,
  removeFromDownloadQueue,
  getDownloadQueueState,
  revertActiveDownloadsToPending,
  addQueueRequester,
  removeQueueRequester,
  getQueueRequesterCount,
  getRequestersForSource,
  clearAllRequestersForSong,
  getLyricsCacheEntrySync,
  upsertLyricsCacheEntry,
  deleteLyricsCacheForSong,
  clearLyricsCache,
} from "@/services/db";
import { AlbumID3, ArtistID3, Child, LyricsCacheRow, Playlist, SongCacheType } from "@/types";

const mockGetFirstSync = jest.fn();
const mockGetAllSync = jest.fn();
const mockRunSync = jest.fn();
const mockExecSync = jest.fn();
const mockWithTransactionSync = jest.fn((cb: () => void) => cb());
const mockPrepareSync = jest.fn();
const mockStmt = {
  executeSync: jest.fn(),
  finalizeSync: jest.fn(),
};

jest.mock("expo-sqlite", () => ({
  openDatabaseSync: jest.fn(() => ({
    execSync: mockExecSync,
    getFirstSync: mockGetFirstSync,
    getAllSync: mockGetAllSync,
    runSync: mockRunSync,
    withTransactionSync: mockWithTransactionSync,
    prepareSync: mockPrepareSync,
  })),
}));

describe("db service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrepareSync.mockReturnValue(mockStmt);
    mockGetAllSync.mockReturnValue([]);
  });

  describe("initDatabase and getDb", () => {
    it("should initialize database tables with PRAGMA journal_mode = WAL", () => {
      const db = getDb();
      expect(db).toBeDefined();
      expect(mockExecSync).toHaveBeenCalledWith(
        expect.stringContaining("PRAGMA journal_mode = WAL;"),
      );
      expect(mockExecSync).toHaveBeenCalledWith(
        expect.stringContaining("CREATE TABLE IF NOT EXISTS sync_meta"),
      );
      expect(mockExecSync).toHaveBeenCalledWith(
        `PRAGMA user_version = ${SCHEMA_VERSION};`,
      );
      expect(mockWithTransactionSync).toHaveBeenCalled();
    });

    it("should skip migrations when the schema is already current", () => {
      const fakeDb = {
        execSync: jest.fn(),
        getFirstSync: jest.fn().mockReturnValue({
          user_version: SCHEMA_VERSION,
        }),
        withTransactionSync: jest.fn(),
      };

      initDatabase(fakeDb as unknown as ReturnType<typeof getDb>);

      expect(fakeDb.execSync).toHaveBeenCalledTimes(1);
      expect(fakeDb.execSync).toHaveBeenCalledWith(
        "PRAGMA journal_mode = WAL;",
      );
      expect(fakeDb.withTransactionSync).not.toHaveBeenCalled();
    });

    it("should apply pending migrations from an older schema", () => {
      const fakeDb = {
        execSync: jest.fn(),
        getFirstSync: jest.fn().mockReturnValue({ user_version: 0 }),
        getAllSync: jest.fn().mockReturnValue([]),
        withTransactionSync: jest.fn((cb: () => void) => cb()),
      };

      initDatabase(fakeDb as unknown as ReturnType<typeof getDb>);

      expect(fakeDb.withTransactionSync).toHaveBeenCalledTimes(SCHEMA_VERSION);
      expect(fakeDb.execSync).toHaveBeenCalledWith(
        `PRAGMA user_version = ${SCHEMA_VERSION};`,
      );
    });
  });

  describe("sync_meta", () => {
    it("getSyncMeta should return value if row exists", () => {
      mockGetFirstSync.mockReturnValue({ value: "scan-123" });
      const val = getSyncMeta("lastScan");
      expect(mockGetFirstSync).toHaveBeenCalledWith(
        "SELECT value FROM sync_meta WHERE key = ?",
        ["lastScan"],
      );
      expect(val).toBe("scan-123");
    });

    it("getSyncMeta should return null if row does not exist", () => {
      mockGetFirstSync.mockReturnValue(null);
      const val = getSyncMeta("missingKey");
      expect(val).toBeNull();
    });

    it("setSyncMeta should insert or update key-value pair", () => {
      setSyncMeta("lastScan", "scan-456");
      expect(mockRunSync).toHaveBeenCalledWith(
        "INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ["lastScan", "scan-456"],
      );
    });
  });

  describe("upsertArtistsBatch", () => {
    it("should return early if empty array provided", () => {
      upsertArtistsBatch([]);
      expect(mockWithTransactionSync).not.toHaveBeenCalled();
    });

    it("should execute statement for each artist and finalize statement", () => {
      const artists: ArtistID3[] = [
        {
          id: "art-1",
          name: "Artist One",
          coverArt: "cover-1",
          artistImageUrl: "img-1",
          albumCount: 2,
          starred: "2026-01-01",
          userRating: 5,
          musicBrainzId: "mbid-1",
          sortName: "One, Artist",
          roles: ["Main"],
        },
        {
          id: "art-2",
          name: "Artist Two",
        },
      ];

      upsertArtistsBatch(artists);

      expect(mockWithTransactionSync).toHaveBeenCalledTimes(1);
      expect(mockPrepareSync).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO artists"),
      );
      expect(mockStmt.executeSync).toHaveBeenCalledTimes(2);
      expect(mockStmt.executeSync).toHaveBeenNthCalledWith(1, [
        "art-1",
        "Artist One",
        "cover-1",
        "img-1",
        2,
        "2026-01-01",
        5,
        "mbid-1",
        "One, Artist",
        JSON.stringify(["Main"]),
      ]);
      expect(mockStmt.executeSync).toHaveBeenNthCalledWith(2, [
        "art-2",
        "Artist Two",
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
      ]);
      expect(mockStmt.finalizeSync).toHaveBeenCalledTimes(1);
    });
  });

  describe("upsertAlbumsBatch", () => {
    it("should return early if empty array provided", () => {
      upsertAlbumsBatch([]);
      expect(mockWithTransactionSync).not.toHaveBeenCalled();
    });

    it("should execute statement for each album with parsed json fields and finalize", () => {
      const albums: AlbumID3[] = [
        {
          id: "alb-1",
          name: "Album One",
          artist: "Artist One",
          artistId: "art-1",
          coverArt: "cov-1",
          songCount: 10,
          duration: 3600,
          playCount: 15,
          created: "2026-01-01",
          played: "2026-01-02",
          starred: "2026-01-03",
          year: 2026,
          genre: "Rock",
          genres: [{ name: "Rock" }],
          userRating: 4,
          musicBrainzId: "mb-alb-1",
          isCompilation: true,
          sortName: "One, Album",
          originalReleaseDate: { year: 2025, month: 12, day: 25 },
          releaseDate: { year: 2026, month: 1, day: 1 },
          releaseTypes: ["Album"],
          recordLabels: [{ name: "Record Co" }],
          artists: [{ id: "art-1", name: "Artist One" }],
          displayArtist: "Artist One",
          explicitStatus: "clean",
          version: "Deluxe",
        },
        {
          id: "alb-2",
          name: "Album Two",
        },
      ];

      upsertAlbumsBatch(albums);

      expect(mockWithTransactionSync).toHaveBeenCalledTimes(1);
      expect(mockPrepareSync).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO albums"),
      );
      expect(mockStmt.executeSync).toHaveBeenCalledTimes(2);
      expect(mockStmt.executeSync).toHaveBeenNthCalledWith(
        1,
        expect.arrayContaining([
          "alb-1",
          "Album One",
          "Artist One",
          "art-1",
          "cov-1",
          10,
          3600,
          15,
          "2026-01-01",
          "2026-01-02",
          "2026-01-03",
          2026,
          "Rock",
          JSON.stringify([{ name: "Rock" }]),
          4,
          "mb-alb-1",
          1,
          "One, Album",
          JSON.stringify({ year: 2025, month: 12, day: 25 }),
          JSON.stringify({ year: 2026, month: 1, day: 1 }),
          JSON.stringify(["Album"]),
          JSON.stringify([{ name: "Record Co" }]),
          JSON.stringify([{ id: "art-1", name: "Artist One" }]),
          "Artist One",
          "clean",
          "Deluxe",
        ]),
      );
      expect(mockStmt.finalizeSync).toHaveBeenCalledTimes(1);
    });
  });

  describe("upsertSongsBatch", () => {
    it("should return early if empty array provided", () => {
      upsertSongsBatch([]);
      expect(mockWithTransactionSync).not.toHaveBeenCalled();
    });

    it("should execute statement for each song and finalize", () => {
      const songs: Child[] = [
        {
          id: "s-1",
          parent: "parent-1",
          isDir: false,
          title: "Song One",
          album: "Album One",
          albumId: "alb-1",
          artist: "Artist One",
          artistId: "art-1",
          track: 1,
          year: 2026,
          genre: "Pop",
          genres: [{ name: "Pop" }],
          coverArt: "art-1",
          size: 1024,
          contentType: "audio/flac",
          suffix: "flac",
          duration: 240,
          bitRate: 1411,
          path: "/music/s1.flac",
          isVideo: false,
          userRating: 5,
          averageRating: 4.8,
          playCount: 12,
          discNumber: 1,
          created: "2026-01-01",
          played: "2026-01-02",
          starred: "2026-01-03",
          type: "music",
          bpm: 120,
          comment: "favorite",
          sortName: "One, Song",
          mediaType: "song",
          musicBrainzId: "mb-s-1",
          isrc: ["US123"],
          channelCount: 2,
          samplingRate: 44100,
          bitDepth: 16,
          artists: [{ id: "art-1", name: "Artist One" }],
          displayArtist: "Artist One",
          albumArtists: [{ id: "art-1", name: "Artist One" }],
          displayAlbumArtist: "Artist One",
          contributors: [{ role: "Producer", artist: { id: "p1", name: "Producer" } }],
          displayComposer: "Composer",
          explicitStatus: "clean",
        },
      ];

      upsertSongsBatch(songs);

      expect(mockWithTransactionSync).toHaveBeenCalledTimes(1);
      expect(mockPrepareSync).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO songs"),
      );
      expect(mockStmt.executeSync).toHaveBeenCalledTimes(1);
      expect(mockStmt.finalizeSync).toHaveBeenCalledTimes(1);
    });
  });

  describe("upsertPlaylistsBatch", () => {
    it("should return early if empty array provided", () => {
      upsertPlaylistsBatch([]);
      expect(mockWithTransactionSync).not.toHaveBeenCalled();
    });

    it("should execute statement for each playlist and finalize", () => {
      const playlists: Playlist[] = [
        {
          id: "pl-1",
          name: "Playlist One",
          comment: "Best tracks",
          owner: "admin",
          public: true,
          songCount: 25,
          duration: 5000,
          created: "2026-01-01",
          changed: "2026-01-02",
          coverArt: "pl-cov-1",
        },
      ];

      upsertPlaylistsBatch(playlists);

      expect(mockWithTransactionSync).toHaveBeenCalledTimes(1);
      expect(mockPrepareSync).toHaveBeenCalledWith(
        expect.stringContaining("INSERT OR REPLACE INTO playlists"),
      );
      expect(mockStmt.executeSync).toHaveBeenCalledWith([
        "pl-1",
        "Playlist One",
        "Best tracks",
        "admin",
        1,
        25,
        5000,
        "2026-01-01",
        "2026-01-02",
        "pl-cov-1",
        null,
        null,
      ]);
      expect(mockStmt.finalizeSync).toHaveBeenCalledTimes(1);
    });
  });

  describe("getLocalCounts", () => {
    it("should return counts from tables", () => {
      mockGetFirstSync
        .mockReturnValueOnce({ count: 5 })
        .mockReturnValueOnce({ count: 10 })
        .mockReturnValueOnce({ count: 100 })
        .mockReturnValueOnce({ count: 3 });

      const counts = getLocalCounts();
      expect(counts).toEqual({
        artistCount: 5,
        albumCount: 10,
        songCount: 100,
        playlistCount: 3,
      });
    });

    it("should fallback to 0 if count rows are null", () => {
      mockGetFirstSync.mockReturnValue(null);
      const counts = getLocalCounts();
      expect(counts).toEqual({
        artistCount: 0,
        albumCount: 0,
        songCount: 0,
        playlistCount: 0,
      });
    });
  });

  describe("clearDatabase", () => {
    it("should delete records from all tables", () => {
      clearDatabase();
      expect(mockExecSync).toHaveBeenCalledWith(
        expect.stringContaining("DELETE FROM artists;"),
      );
      expect(mockExecSync).toHaveBeenCalledWith(
        expect.stringContaining("DELETE FROM download_queue;"),
      );
      expect(mockExecSync).toHaveBeenCalledWith(
        expect.stringContaining("DELETE FROM download_queue_requesters;"),
      );
      expect(mockExecSync).toHaveBeenCalledWith(
        expect.stringContaining("DELETE FROM lyrics_cache;"),
      );
    });
  });

  describe("query helpers", () => {
    it("getAllArtists should query artists sorted", () => {
      mockGetAllSync.mockReturnValue([{ id: "art-1", name: "A" }]);
      const res = getAllArtists();
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT * FROM artists ORDER BY name COLLATE NOCASE ASC",
      );
      expect(res).toHaveLength(1);
    });

    it("getAllAlbums should query albums sorted", () => {
      mockGetAllSync.mockReturnValue([{ id: "alb-1", name: "B" }]);
      const res = getAllAlbums();
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT * FROM albums ORDER BY name COLLATE NOCASE ASC",
      );
      expect(res).toHaveLength(1);
    });

    it("getMostPlayedAlbums should query albums with playCount > 0 ordered by playCount desc", () => {
      mockGetAllSync.mockReturnValue([{ id: "alb-1", name: "B", playCount: 10 }]);
      const res = getMostPlayedAlbums(10);
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT * FROM albums WHERE COALESCE(playCount, 0) > 0 ORDER BY playCount DESC, name COLLATE NOCASE ASC LIMIT ?",
        [10],
      );
      expect(res).toHaveLength(1);
    });

    it("getRecentlyPlayedAlbums should query albums with played not null ordered by played desc", () => {
      mockGetAllSync.mockReturnValue([{ id: "alb-1", name: "B", played: "2023-01-01" }]);
      const res = getRecentlyPlayedAlbums(15);
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT * FROM albums WHERE played IS NOT NULL AND TRIM(played) != '' ORDER BY played DESC, name COLLATE NOCASE ASC LIMIT ?",
        [15],
      );
      expect(res).toHaveLength(1);
    });

    it("getNewlyAddedReleases should query albums with created not null ordered by created desc", () => {
      mockGetAllSync.mockReturnValue([{ id: "alb-1", name: "B", created: "2023-01-01" }]);
      const res = getNewlyAddedReleases(15);
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT * FROM albums WHERE created IS NOT NULL AND TRIM(created) != '' ORDER BY created DESC, name COLLATE NOCASE ASC LIMIT ?",
        [15],
      );
      expect(res).toHaveLength(1);
    });

    it("getRandomSongs should query songs with random order", () => {
      mockGetAllSync.mockReturnValue([{ id: "s-1", title: "Random Track" }]);
      const res = getRandomSongs(10);
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT * FROM songs ORDER BY RANDOM() LIMIT ?",
        [10],
      );
      expect(res).toHaveLength(1);
    });

    it("getAllSongs should query songs sorted", () => {
      mockGetAllSync.mockReturnValue([{ id: "s-1", title: "C" }]);
      const res = getAllSongs();
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT * FROM songs ORDER BY title COLLATE NOCASE ASC",
      );
      expect(res).toHaveLength(1);
    });

    it("getStarredSongs should query starred songs", () => {
      mockGetAllSync.mockReturnValue([{ id: "s-1", title: "C", starred: "2026-01-01" }]);
      const res = getStarredSongs();
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT * FROM songs WHERE starred IS NOT NULL AND starred != '' ORDER BY title COLLATE NOCASE ASC",
      );
      expect(res).toHaveLength(1);
    });

    it("getStarredAlbums should query starred albums", () => {
      mockGetAllSync.mockReturnValue([{ id: "a-1", name: "A", starred: "2026-01-01" }]);
      const res = getStarredAlbums();
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT * FROM albums WHERE starred IS NOT NULL AND starred != '' ORDER BY name COLLATE NOCASE ASC",
      );
      expect(res).toHaveLength(1);
    });

    it("getStarredArtists should query starred artists", () => {
      mockGetAllSync.mockReturnValue([{ id: "ar-1", name: "Ar", starred: "2026-01-01" }]);
      const res = getStarredArtists();
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT * FROM artists WHERE starred IS NOT NULL AND starred != '' ORDER BY name COLLATE NOCASE ASC",
      );
      expect(res).toHaveLength(1);
    });

    it("getCachedSongs should query songs joined with song_cache", () => {
      mockGetAllSync.mockReturnValue([{ id: "s-1", title: "C" }]);
      const res = getCachedSongs();
      expect(mockGetAllSync).toHaveBeenCalledWith(
        expect.stringContaining("INNER JOIN song_cache"),
      );
      expect(res).toHaveLength(1);
    });

    it("getAllPlaylists should query playlists sorted", () => {
      mockGetAllSync.mockReturnValue([{ id: "pl-1", name: "D" }]);
      const res = getAllPlaylists();
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT * FROM playlists ORDER BY name COLLATE NOCASE ASC",
      );
      expect(res).toHaveLength(1);
    });

    it("getPlaylistById should query playlist by id", () => {
      mockGetFirstSync.mockReturnValue({ id: "pl-1", name: "D" });
      const res = getPlaylistById("pl-1");
      expect(mockGetFirstSync).toHaveBeenCalledWith(
        "SELECT * FROM playlists WHERE id = ?",
        ["pl-1"],
      );
      expect(res?.id).toBe("pl-1");
    });

    it("replacePlaylistSongs should upsert songs and insert ordered positions", () => {
      const songs = [
        { id: "s1", title: "Track 1" },
        { id: "s1", title: "Track 1" },
      ] as Child[];
      replacePlaylistSongs("pl-1", songs);
      expect(mockRunSync).toHaveBeenCalledWith(
        "DELETE FROM playlist_songs WHERE playlistId = ?",
        ["pl-1"],
      );
      expect(mockStmt.executeSync).toHaveBeenCalledWith(["pl-1", 0, "s1"]);
      expect(mockStmt.executeSync).toHaveBeenCalledWith(["pl-1", 1, "s1"]);
    });

    it("getPlaylistSongs should query joined songs ordered by position", () => {
      mockGetAllSync.mockReturnValue([{ id: "s1", title: "Track 1" }]);
      const res = getPlaylistSongs("pl-1");
      expect(mockGetAllSync).toHaveBeenCalledWith(
        expect.stringContaining("INNER JOIN songs s ON ps.songId = s.id"),
        ["pl-1"],
      );
      expect(res).toHaveLength(1);
    });

    it("hasCachedPlaylistSongs and copyPlaylistSongsToStaging should query/copy playlist_songs", () => {
      mockGetFirstSync.mockReturnValue({ count: 3 });
      expect(hasCachedPlaylistSongs("pl-1")).toBe(true);
      copyPlaylistSongsToStaging("pl-1");
      expect(mockRunSync).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO temp.playlist_songs_staging"),
        ["pl-1"],
      );
    });

    it("getPlaylistIdsContainingSong should return Set of playlistIds and handle empty songId", () => {
      expect(getPlaylistIdsContainingSong("")).toEqual(new Set());
      expect(mockGetAllSync).not.toHaveBeenCalled();

      mockGetAllSync.mockReturnValue([
        { playlistId: "pl-1" },
        { playlistId: "pl-3" },
      ]);
      const result = getPlaylistIdsContainingSong("song-1");
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT DISTINCT playlistId FROM playlist_songs WHERE songId = ?",
        ["song-1"],
      );
      expect(result).toEqual(new Set(["pl-1", "pl-3"]));
    });

    it("appendSongToPlaylist should insert at next position and increment songCount", () => {
      appendSongToPlaylist("", "song-1");
      expect(mockWithTransactionSync).not.toHaveBeenCalled();

      mockGetFirstSync.mockReturnValue({ nextPos: 4 });
      appendSongToPlaylist("pl-1", "song-9");

      expect(mockWithTransactionSync).toHaveBeenCalledTimes(1);
      expect(mockRunSync).toHaveBeenCalledWith(
        "INSERT OR REPLACE INTO playlist_songs (playlistId, position, songId) VALUES (?, ?, ?)",
        ["pl-1", 4, "song-9"],
      );
      expect(mockRunSync).toHaveBeenCalledWith(
        "UPDATE playlists SET songCount = COALESCE(songCount, 0) + 1 WHERE id = ?",
        ["pl-1"],
      );
    });

    it("deletePlaylistById should delete from playlist_songs and playlists", () => {
      deletePlaylistById("pl-1");
      expect(mockRunSync).toHaveBeenCalledWith(
        "DELETE FROM playlist_songs WHERE playlistId = ?",
        ["pl-1"],
      );
      expect(mockRunSync).toHaveBeenCalledWith(
        "DELETE FROM playlists WHERE id = ?",
        ["pl-1"],
      );
    });

    it("getAlbumById should query album by id", () => {
      mockGetFirstSync.mockReturnValue({ id: "alb-1", name: "Alb" });
      const res = getAlbumById("alb-1");
      expect(mockGetFirstSync).toHaveBeenCalledWith(
        "SELECT * FROM albums WHERE id = ?",
        ["alb-1"],
      );
      expect(res?.id).toBe("alb-1");
    });

    it("getSongsByAlbumId should query songs by albumId", () => {
      mockGetAllSync.mockReturnValue([{ id: "s-1", title: "Track" }]);
      const res = getSongsByAlbumId("alb-1");
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT * FROM songs WHERE albumId = ? ORDER BY discNumber ASC, track ASC, title COLLATE NOCASE ASC",
        ["alb-1"],
      );
      expect(res).toHaveLength(1);
    });

    it("getSongById should query songs by id", () => {
      mockGetFirstSync.mockReturnValue({ id: "track-1", title: "Song One" });
      const result = getSongById("track-1");
      expect(mockGetFirstSync).toHaveBeenCalledWith(
        "SELECT * FROM songs WHERE id = ?",
        ["track-1"],
      );
      expect(result).toEqual({ id: "track-1", title: "Song One" });
    });

    it("getSongsByIds should return empty array if empty array provided", () => {
      const result = getSongsByIds([]);
      expect(result).toEqual([]);
      expect(mockGetAllSync).not.toHaveBeenCalled();
    });

    it("getSongsByIds should query songs with IN clause", () => {
      const mockSongs = [
        { id: "track-1", title: "Song One" },
        { id: "track-2", title: "Song Two" },
      ];
      mockGetAllSync.mockReturnValue(mockSongs);
      const result = getSongsByIds(["track-1", "track-2"]);
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT * FROM songs WHERE id IN (?, ?)",
        ["track-1", "track-2"],
      );
      expect(result).toEqual(mockSongs);
    });

    it("updateSongStarred should run UPDATE songs SET starred", () => {
      updateSongStarred("track-1", "2026-09-26T10:00:00Z");
      expect(mockRunSync).toHaveBeenCalledWith(
        "UPDATE songs SET starred = ? WHERE id = ?",
        ["2026-09-26T10:00:00Z", "track-1"],
      );
    });

    it("updateSongRating should run UPDATE songs SET userRating", () => {
      updateSongRating("track-1", 5);
      expect(mockRunSync).toHaveBeenCalledWith(
        "UPDATE songs SET userRating = ? WHERE id = ?",
        [5, "track-1"],
      );
    });

    it("updateAlbumPlayStats should run UPDATE albums SET played, playCount", () => {
      mockRunSync.mockReturnValue({ changes: 1 });
      const res = updateAlbumPlayStats("alb-1", "2026-10-02T10:00:00Z", 42);
      expect(mockRunSync).toHaveBeenCalledWith(
        "UPDATE albums SET played = ?, playCount = ? WHERE id = ?",
        ["2026-10-02T10:00:00Z", 42, "alb-1"],
      );
      expect(res).toBe(true);
    });

    it("updateAlbumPlayStats should return false if album does not exist", () => {
      mockRunSync.mockReturnValue({ changes: 0 });
      const res = updateAlbumPlayStats("alb-unknown", "2026-10-02T10:00:00Z", 42);
      expect(mockRunSync).toHaveBeenCalledWith(
        "UPDATE albums SET played = ?, playCount = ? WHERE id = ?",
        ["2026-10-02T10:00:00Z", 42, "alb-unknown"],
      );
      expect(res).toBe(false);
    });

    it("updateAlbumPlayStats should leave other columns untouched by only setting played and playCount", () => {
      mockRunSync.mockReturnValue({ changes: 1 });
      updateAlbumPlayStats("alb-1", null, null);
      expect(mockRunSync).toHaveBeenCalledWith(
        "UPDATE albums SET played = ?, playCount = ? WHERE id = ?",
        [null, null, "alb-1"],
      );
    });

    it("updateSongPlayStats should run UPDATE songs SET played, playCount", () => {
      mockRunSync.mockReturnValue({ changes: 1 });
      const res = updateSongPlayStats("track-1", "2026-10-02T10:00:00Z", 15);
      expect(mockRunSync).toHaveBeenCalledWith(
        "UPDATE songs SET played = ?, playCount = ? WHERE id = ?",
        ["2026-10-02T10:00:00Z", 15, "track-1"],
      );
      expect(res).toBe(true);
    });

    it("updateSongPlayStats should return false if song does not exist", () => {
      mockRunSync.mockReturnValue({ changes: 0 });
      const res = updateSongPlayStats("track-unknown", null, 5);
      expect(mockRunSync).toHaveBeenCalledWith(
        "UPDATE songs SET played = ?, playCount = ? WHERE id = ?",
        [null, 5, "track-unknown"],
      );
      expect(res).toBe(false);
    });

    it("updateSongPlayStats should leave other columns untouched by only setting played and playCount", () => {
      mockRunSync.mockReturnValue({ changes: 1 });
      updateSongPlayStats("track-1", null, null);
      expect(mockRunSync).toHaveBeenCalledWith(
        "UPDATE songs SET played = ?, playCount = ? WHERE id = ?",
        [null, null, "track-1"],
      );
    });
  });


  describe("song_cache helpers", () => {
    it("upsertSongCacheEntry should run INSERT OR REPLACE INTO song_cache", () => {
      upsertSongCacheEntry(
        "track-1",
        SongCacheType.Manual,
        "file:///path/to/song.flac",
        123456,
      );
      expect(mockRunSync).toHaveBeenCalledWith(
        expect.stringContaining("INSERT OR REPLACE INTO song_cache"),
        expect.arrayContaining([
          "track-1",
          SongCacheType.Manual,
          "file:///path/to/song.flac",
          123456,
          expect.any(String),
          null,
        ]),
      );
    });

    it("insertSongCacheEntryIfNotExists should insert when entry does not exist", () => {
      mockGetFirstSync.mockReturnValue(null);
      const inserted = insertSongCacheEntryIfNotExists(
        "track-auto-1",
        SongCacheType.Auto,
        "file:///path/to/auto.flac",
        456789,
      );
      expect(inserted).toBe(true);
      expect(mockRunSync).toHaveBeenCalledWith(
        expect.stringContaining("INSERT OR IGNORE INTO song_cache"),
        expect.arrayContaining([
          "track-auto-1",
          SongCacheType.Auto,
          "file:///path/to/auto.flac",
          456789,
          expect.any(String),
          null,
        ]),
      );
    });

    it("insertSongCacheEntryIfNotExists should return false and not insert when entry already exists", () => {
      mockGetFirstSync.mockReturnValue({
        songId: "track-auto-1",
        cacheType: SongCacheType.Manual,
        filePath: "file:///path/to/manual.flac",
        fileSizeBytes: 123456,
        addedAt: "2026-09-06T12:00:00.000Z",
        lastAccessedAt: null,
      });
      const inserted = insertSongCacheEntryIfNotExists(
        "track-auto-1",
        SongCacheType.Auto,
        "file:///path/to/auto.flac",
        456789,
      );
      expect(inserted).toBe(false);
      expect(mockRunSync).not.toHaveBeenCalledWith(
        expect.stringContaining("INSERT OR IGNORE INTO song_cache"),
        expect.anything(),
      );
    });

    it("getSongCacheEntry should query song_cache by songId", () => {
      const mockRow = {
        songId: "track-1",
        cacheType: SongCacheType.Manual,
        filePath: "file:///path/to/song.flac",
        fileSizeBytes: 123456,
        addedAt: "2026-09-06T12:00:00.000Z",
        lastAccessedAt: null,
      };
      mockGetFirstSync.mockReturnValue(mockRow);

      const result = getSongCacheEntry("track-1");
      expect(mockGetFirstSync).toHaveBeenCalledWith(
        "SELECT * FROM song_cache WHERE songId = ?",
        ["track-1"],
      );
      expect(result).toEqual(mockRow);
    });

    it("getSongCacheEntry should return null if not found", () => {
      mockGetFirstSync.mockReturnValue(null);
      const result = getSongCacheEntry("track-nonexistent");
      expect(result).toBeNull();
    });

    it("getAllSongCacheEntries should return map of all rows keyed by songId", () => {
      const mockRows = [
        {
          songId: "track-1",
          cacheType: SongCacheType.Manual,
          filePath: "file:///path/to/song1.flac",
          fileSizeBytes: 1000,
          addedAt: "2026-09-06T12:00:00.000Z",
          lastAccessedAt: null,
        },
        {
          songId: "track-2",
          cacheType: SongCacheType.Auto,
          filePath: "file:///path/to/song2.flac",
          fileSizeBytes: 2000,
          addedAt: "2026-09-06T13:00:00.000Z",
          lastAccessedAt: "2026-09-06T14:00:00.000Z",
        },
      ];
      mockGetAllSync.mockReturnValue(mockRows);

      const result = getAllSongCacheEntries();
      expect(mockGetAllSync).toHaveBeenCalledWith("SELECT * FROM song_cache");
      expect(result.size).toBe(2);
      expect(result.get("track-1")).toEqual(mockRows[0]);
      expect(result.get("track-2")).toEqual(mockRows[1]);
    });

    it("getAllSongCacheEntries should return empty map when table is empty", () => {
      mockGetAllSync.mockReturnValue([]);
      const result = getAllSongCacheEntries();
      expect(result.size).toBe(0);
    });

    it("updateSongCacheLastAccessed should update lastAccessedAt in song_cache", () => {
      updateSongCacheLastAccessed("track-1");
      expect(mockRunSync).toHaveBeenCalledWith(
        "UPDATE song_cache SET lastAccessedAt = ? WHERE songId = ?",
        [expect.any(String), "track-1"],
      );
    });

    it("deleteSongCacheEntry should delete song from song_cache", () => {
      deleteSongCacheEntry("track-1");
      expect(mockRunSync).toHaveBeenCalledWith(
        "DELETE FROM song_cache WHERE songId = ?",
        ["track-1"],
      );
    });

    it("isCoverArtUsedByOtherCachedSongs should return true if count > 0", () => {
      mockGetFirstSync.mockReturnValue({ count: 2 });
      const result = isCoverArtUsedByOtherCachedSongs("al-1", "track-1");
      expect(result).toBe(true);
      expect(mockGetFirstSync).toHaveBeenCalledWith(
        expect.stringContaining("WHERE (s.coverArt = ? OR s.albumId = ? OR s.id = ?) AND sc.songId != ?"),
        ["al-1", "al-1", "al-1", "track-1"],
      );
    });

    it("isCoverArtUsedByOtherCachedSongs should return false if count is 0", () => {
      mockGetFirstSync.mockReturnValue({ count: 0 });
      const result = isCoverArtUsedByOtherCachedSongs("al-unused");
      expect(result).toBe(false);
      expect(mockGetFirstSync).toHaveBeenCalledWith(
        expect.stringContaining("WHERE (s.coverArt = ? OR s.albumId = ? OR s.id = ?)"),
        ["al-unused", "al-unused", "al-unused"],
      );
    });

    it("getAutoCacheMaxBytes should return default 1 GiB when no row in sync_meta", () => {
      mockGetFirstSync.mockReturnValue(null);
      const result = getAutoCacheMaxBytes();
      expect(result).toBe(1024 * 1024 * 1024);
    });

    it("getAutoCacheMaxBytes should return parsed bytes when stored in sync_meta", () => {
      mockGetFirstSync.mockReturnValue({ value: "2147483648" });
      const result = getAutoCacheMaxBytes();
      expect(result).toBe(2147483648);
    });

    it("setAutoCacheMaxBytes should insert or replace in sync_meta", () => {
      setAutoCacheMaxBytes(1073741824);
      expect(mockRunSync).toHaveBeenCalledWith(
        "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('auto_cache_max_bytes', ?)",
        ["1073741824"],
      );
    });

    it("getAutoCacheTotalSize should sum fileSizeBytes for auto cacheType", () => {
      mockGetFirstSync.mockReturnValue({ total: 52428800 });
      const total = getAutoCacheTotalSize();
      expect(mockGetFirstSync).toHaveBeenCalledWith(
        "SELECT SUM(fileSizeBytes) AS total FROM song_cache WHERE cacheType = 'auto'",
      );
      expect(total).toBe(52428800);
    });

    it("getAutoCacheTotalSize should return 0 if sum is null", () => {
      mockGetFirstSync.mockReturnValue({ total: null });
      const total = getAutoCacheTotalSize();
      expect(total).toBe(0);
    });

    it("getLeastRecentlyUsedAutoCacheEntries should query song_cache ordered by lastAccessedAt ASC", () => {
      const mockEntries = [
        {
          songId: "track-old",
          cacheType: SongCacheType.Auto,
          filePath: "file:///path/old.mp3",
          fileSizeBytes: 1000,
          addedAt: "2026-09-01T00:00:00.000Z",
          lastAccessedAt: "2026-09-02T00:00:00.000Z",
        },
      ];
      mockGetAllSync.mockReturnValue(mockEntries);
      const result = getLeastRecentlyUsedAutoCacheEntries(1);
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT * FROM song_cache WHERE cacheType = 'auto' ORDER BY lastAccessedAt ASC LIMIT ?",
        [1],
      );
      expect(result).toEqual(mockEntries);
    });

    it("getAutoCacheEnabled should return true by default when unset", () => {
      mockGetFirstSync.mockReturnValue(null);
      expect(getAutoCacheEnabled()).toBe(true);
    });

    it("getAutoCacheEnabled should return false when set to 'false'", () => {
      mockGetFirstSync.mockReturnValue({ value: "false" });
      expect(getAutoCacheEnabled()).toBe(false);
    });

    it("getAutoCacheEnabled should return true when set to 'true'", () => {
      mockGetFirstSync.mockReturnValue({ value: "true" });
      expect(getAutoCacheEnabled()).toBe(true);
    });

    it("setAutoCacheEnabled should insert or replace in sync_meta", () => {
      setAutoCacheEnabled(false);
      expect(mockRunSync).toHaveBeenCalledWith(
        "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('auto_cache_enabled', ?)",
        ["false"],
      );
    });

    it("deleteAutoSongCacheEntries should delete auto cache rows", () => {
      deleteAutoSongCacheEntries();
      expect(mockRunSync).toHaveBeenCalledWith(
        "DELETE FROM song_cache WHERE cacheType = 'auto'",
      );
    });

    it("getAutoCacheSongIds should return list of auto-cached songIds", () => {
      mockGetAllSync.mockReturnValue([
        { songId: "auto-1" },
        { songId: "auto-2" },
      ]);
      const ids = getAutoCacheSongIds();
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT songId FROM song_cache WHERE cacheType = 'auto'",
      );
      expect(ids).toEqual(["auto-1", "auto-2"]);
    });

    it("getAutoCacheCount should return count of auto-cached rows", () => {
      mockGetFirstSync.mockReturnValue({ count: 5 });
      const count = getAutoCacheCount();
      expect(mockGetFirstSync).toHaveBeenCalledWith(
        "SELECT COUNT(*) AS count FROM song_cache WHERE cacheType = 'auto'",
      );
      expect(count).toBe(5);
    });
  });

  describe("scrobble settings", () => {
    it("getScrobbleMinDuration should return default when not set", () => {
      mockGetFirstSync.mockReturnValue(null);
      expect(getScrobbleMinDuration()).toBe(240);
    });

    it("getScrobbleMinDuration should return parsed value if >= 10", () => {
      mockGetFirstSync.mockReturnValue({ value: "180" });
      expect(getScrobbleMinDuration()).toBe(180);
    });

    it("getScrobbleMinDuration should return default if value < 10 or invalid", () => {
      mockGetFirstSync.mockReturnValue({ value: "5" });
      expect(getScrobbleMinDuration()).toBe(240);
      mockGetFirstSync.mockReturnValue({ value: "abc" });
      expect(getScrobbleMinDuration()).toBe(240);
    });

    it("setScrobbleMinDuration should clamp to minimum 10 seconds", () => {
      setScrobbleMinDuration(300);
      expect(mockRunSync).toHaveBeenCalledWith(
        "INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ["scrobble_min_duration", "300"],
      );
      setScrobbleMinDuration(3);
      expect(mockRunSync).toHaveBeenCalledWith(
        "INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ["scrobble_min_duration", "10"],
      );
    });

    it("getScrobbleMinPercent should return default when not set", () => {
      mockGetFirstSync.mockReturnValue(null);
      expect(getScrobbleMinPercent()).toBe(75);
    });

    it("getScrobbleMinPercent should return parsed value if between 5 and 100", () => {
      mockGetFirstSync.mockReturnValue({ value: "50" });
      expect(getScrobbleMinPercent()).toBe(50);
    });

    it("getScrobbleMinPercent should return default if value < 5 or > 100", () => {
      mockGetFirstSync.mockReturnValue({ value: "2" });
      expect(getScrobbleMinPercent()).toBe(75);
      mockGetFirstSync.mockReturnValue({ value: "120" });
      expect(getScrobbleMinPercent()).toBe(75);
    });

    it("setScrobbleMinPercent should clamp between 5 and 100", () => {
      setScrobbleMinPercent(80);
      expect(mockRunSync).toHaveBeenCalledWith(
        "INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ["scrobble_min_percent", "80"],
      );
      setScrobbleMinPercent(2);
      expect(mockRunSync).toHaveBeenCalledWith(
        "INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ["scrobble_min_percent", "5"],
      );
      setScrobbleMinPercent(150);
      expect(mockRunSync).toHaveBeenCalledWith(
        "INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ["scrobble_min_percent", "100"],
      );
    });

    it("getKeepPlayingOnAppDismissed should return false by default", () => {
      mockGetFirstSync.mockReturnValue(null);
      expect(getKeepPlayingOnAppDismissed()).toBe(false);
    });

    it("getKeepPlayingOnAppDismissed should return true when set to 'true'", () => {
      mockGetFirstSync.mockReturnValue({ value: "true" });
      expect(getKeepPlayingOnAppDismissed()).toBe(true);
    });

    it("getKeepPlayingOnAppDismissed should return false when set to 'false'", () => {
      mockGetFirstSync.mockReturnValue({ value: "false" });
      expect(getKeepPlayingOnAppDismissed()).toBe(false);
    });

    it("setKeepPlayingOnAppDismissed should store boolean string in sync_meta", () => {
      setKeepPlayingOnAppDismissed(true);
      expect(mockRunSync).toHaveBeenCalledWith(
        "INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ["keep_playing_on_app_dismissed", "true"],
      );
      setKeepPlayingOnAppDismissed(false);
      expect(mockRunSync).toHaveBeenCalledWith(
        "INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ["keep_playing_on_app_dismissed", "false"],
      );
    });
  });

  describe("player_session", () => {
    const mockSession: PersistedPlayerSession = {
      queue: [
        {
          id: "song-1",
          title: "Song 1",
          artist: "Artist 1",
          album: "Album 1",
          coverArt: "art-1",
          duration: 180,
        },
      ],
      currentIndex: 0,
      position: 42,
      repeatMode: "all",
      shuffle: false,
      originalQueue: undefined,
      updatedAt: "2026-09-19T00:00:00.000Z",
    };

    it("savePlayerSession should insert/update player session row", () => {
      savePlayerSession(mockSession);
      expect(mockRunSync).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO player_session"),
        [
          JSON.stringify(mockSession.queue),
          0,
          42,
          "all",
          0,
          null,
          "2026-09-19T00:00:00.000Z",
        ],
      );
    });

    it("getPlayerSession should return null when row does not exist", () => {
      mockGetFirstSync.mockReturnValue(null);
      const result = getPlayerSession();
      expect(result).toBeNull();
      expect(mockGetFirstSync).toHaveBeenCalledWith(
        expect.stringContaining("SELECT queueJson, currentIndex, position, repeatMode, shuffle, originalQueueJson, updatedAt FROM player_session WHERE id = 1"),
      );
    });

    it("getPlayerSession should parse and return saved session", () => {
      mockGetFirstSync.mockReturnValue({
        queueJson: JSON.stringify(mockSession.queue),
        currentIndex: 0,
        position: 42,
        repeatMode: "all",
        shuffle: 0,
        originalQueueJson: null,
        updatedAt: "2026-09-19T00:00:00.000Z",
      });

      const result = getPlayerSession();
      expect(result).toEqual(mockSession);
    });

    it("getPlayerSession should parse shuffle and originalQueue when present", () => {
      const origQueue = [mockSession.queue[0]];
      mockGetFirstSync.mockReturnValue({
        queueJson: JSON.stringify(mockSession.queue),
        currentIndex: 0,
        position: 42,
        repeatMode: "all",
        shuffle: 1,
        originalQueueJson: JSON.stringify(origQueue),
        updatedAt: "2026-09-19T00:00:00.000Z",
      });

      const result = getPlayerSession();
      expect(result?.shuffle).toBe(true);
      expect(result?.originalQueue).toEqual(origQueue);
    });

    it("getPlayerSession should default repeatMode to off if unknown", () => {
      mockGetFirstSync.mockReturnValue({
        queueJson: JSON.stringify(mockSession.queue),
        currentIndex: 0,
        position: 42,
        repeatMode: "invalid_mode",
        updatedAt: "2026-09-19T00:00:00.000Z",
      });

      const result = getPlayerSession();
      expect(result?.repeatMode).toBe("off");
    });

    it("getPlayerSession should return null and catch JSON parse error on corrupted queueJson", () => {
      const spyError = jest.spyOn(console, "error").mockImplementation(() => {});
      mockGetFirstSync.mockReturnValue({
        queueJson: "{corrupted json",
        currentIndex: 0,
        position: 0,
        repeatMode: "off",
        updatedAt: "2026-09-19T00:00:00.000Z",
      });

      const result = getPlayerSession();
      expect(result).toBeNull();
      expect(spyError).toHaveBeenCalled();
      spyError.mockRestore();
    });

    it("clearPlayerSession should delete session row", () => {
      clearPlayerSession();
      expect(mockRunSync).toHaveBeenCalledWith("DELETE FROM player_session WHERE id = 1");
    });
  });

  describe("pending_scrobbles", () => {
    it("addPendingScrobble should insert row with provided timestamp", () => {
      const ts = 1700000000000;
      addPendingScrobble("song-123", ts);

      expect(mockRunSync).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO pending_scrobbles"),
        expect.arrayContaining(["song-123", ts, 0]),
      );
    });

    it("addPendingScrobble should default timestamp to now if not provided", () => {
      const before = Date.now();
      addPendingScrobble("song-123");
      const after = Date.now();

      expect(mockRunSync).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO pending_scrobbles"),
        expect.arrayContaining(["song-123"]),
      );
      const callArgs = mockRunSync.mock.calls[0][1];
      expect(callArgs[0]).toBe("song-123");
      expect(callArgs[1]).toBeGreaterThanOrEqual(before);
      expect(callArgs[1]).toBeLessThanOrEqual(after);
    });

    it("getPendingScrobbles should query pending scrobbles ordered by createdAt ASC", () => {
      const mockRows = [
        { id: 1, song_id: "s-1", timestamp: 100, attempts: 0, created_at: 100 },
        { id: 2, song_id: "s-2", timestamp: 200, attempts: 1, created_at: 200 },
      ];
      mockGetAllSync.mockReturnValue(mockRows);

      const result = getPendingScrobbles();
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT id, song_id, timestamp, attempts, created_at FROM pending_scrobbles ORDER BY created_at ASC",
      );
      expect(result).toEqual([
        { id: 1, songId: "s-1", timestamp: 100, attempts: 0, createdAt: 100 },
        { id: 2, songId: "s-2", timestamp: 200, attempts: 1, createdAt: 200 },
      ]);
    });

    it("removePendingScrobble should delete row by id", () => {
      removePendingScrobble(42);
      expect(mockRunSync).toHaveBeenCalledWith(
        "DELETE FROM pending_scrobbles WHERE id = ?",
        [42],
      );
    });

    it("incrementPendingScrobbleAttempts should update attempts by id", () => {
      incrementPendingScrobbleAttempts(42);
      expect(mockRunSync).toHaveBeenCalledWith(
        "UPDATE pending_scrobbles SET attempts = attempts + 1 WHERE id = ?",
        [42],
      );
    });

    it("getPendingScrobblesCount should return count from table", () => {
      mockGetFirstSync.mockReturnValue({ count: 5 });
      const count = getPendingScrobblesCount();
      expect(mockGetFirstSync).toHaveBeenCalledWith(
        "SELECT COUNT(*) as count FROM pending_scrobbles",
      );
      expect(count).toBe(5);
    });

    it("getPendingScrobblesCount should return 0 if null returned", () => {
      mockGetFirstSync.mockReturnValue(null);
      const count = getPendingScrobblesCount();
      expect(count).toBe(0);
    });

    it("clearPendingScrobbles should delete all rows", () => {
      clearPendingScrobbles();
      expect(mockRunSync).toHaveBeenCalledWith("DELETE FROM pending_scrobbles");
    });
  });

  describe("download_queue", () => {
    it("enqueuePendingDownload should insert song with pending status and ignore if exists", () => {
      enqueuePendingDownload("song-1");
      expect(mockRunSync).toHaveBeenCalledWith(
        "INSERT OR IGNORE INTO download_queue (songId, status, createdAt) VALUES (?, 'pending', ?)",
        ["song-1", expect.any(String)],
      );
    });

    it("getNextPendingDownload should return first pending songId in insert order", () => {
      mockGetFirstSync.mockReturnValue({ songId: "song-123" });
      const next = getNextPendingDownload();
      expect(mockGetFirstSync).toHaveBeenCalledWith(
        "SELECT songId FROM download_queue WHERE status = 'pending' ORDER BY rowid ASC LIMIT 1",
      );
      expect(next).toBe("song-123");
    });

    it("getNextPendingDownload should return null if no pending song exists", () => {
      mockGetFirstSync.mockReturnValue(null);
      const next = getNextPendingDownload();
      expect(next).toBeNull();
    });

    it("markDownloadActive should update status to active for songId", () => {
      markDownloadActive("song-123");
      expect(mockRunSync).toHaveBeenCalledWith(
        "UPDATE download_queue SET status = 'active' WHERE songId = ?",
        ["song-123"],
      );
    });

    it("removeFromDownloadQueue should delete song by songId", () => {
      removeFromDownloadQueue("song-123");
      expect(mockRunSync).toHaveBeenCalledWith(
        "DELETE FROM download_queue WHERE songId = ?",
        ["song-123"],
      );
    });

    it("getDownloadQueueState should split items by active and pending", () => {
      mockGetAllSync.mockReturnValue([
        { songId: "song-active", status: "active" },
        { songId: "song-pending-1", status: "pending" },
        { songId: "song-pending-2", status: "pending" },
      ]);
      const state = getDownloadQueueState();
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT songId, status FROM download_queue ORDER BY rowid ASC",
      );
      expect(state).toEqual({
        active: "song-active",
        pending: ["song-pending-1", "song-pending-2"],
      });
    });

    it("getDownloadQueueState should return empty pending and null active when queue is empty", () => {
      mockGetAllSync.mockReturnValue([]);
      const state = getDownloadQueueState();
      expect(state).toEqual({
        active: null,
        pending: [],
      });
    });

    it("revertActiveDownloadsToPending should revert active rows and return their songIds", () => {
      mockGetAllSync.mockReturnValue([
        { songId: "song-active-1" },
        { songId: "song-active-2" },
      ]);
      const songIds = revertActiveDownloadsToPending();
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT songId FROM download_queue WHERE status = 'active'",
      );
      expect(mockRunSync).toHaveBeenCalledWith(
        "UPDATE download_queue SET status = 'pending' WHERE status = 'active'",
      );
      expect(songIds).toEqual(["song-active-1", "song-active-2"]);
    });

    it("revertActiveDownloadsToPending should return empty array and not update if no active rows", () => {
      mockGetAllSync.mockReturnValue([]);
      const songIds = revertActiveDownloadsToPending();
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT songId FROM download_queue WHERE status = 'active'",
      );
      expect(mockRunSync).not.toHaveBeenCalled();
      expect(songIds).toEqual([]);
    });
  });

  describe("download_queue_requesters", () => {
    it("addQueueRequester should insert requester with INSERT OR IGNORE", () => {
      addQueueRequester("song-1", "album:123");
      expect(mockRunSync).toHaveBeenCalledWith(
        "INSERT OR IGNORE INTO download_queue_requesters (songId, sourceKey) VALUES (?, ?)",
        ["song-1", "album:123"],
      );
    });

    it("removeQueueRequester should delete by songId and sourceKey", () => {
      removeQueueRequester("song-1", "album:123");
      expect(mockRunSync).toHaveBeenCalledWith(
        "DELETE FROM download_queue_requesters WHERE songId = ? AND sourceKey = ?",
        ["song-1", "album:123"],
      );
    });

    it("getQueueRequesterCount should return count for songId", () => {
      mockGetFirstSync.mockReturnValue({ count: 3 });
      const count = getQueueRequesterCount("song-1");
      expect(mockGetFirstSync).toHaveBeenCalledWith(
        "SELECT COUNT(*) as count FROM download_queue_requesters WHERE songId = ?",
        ["song-1"],
      );
      expect(count).toBe(3);
    });

    it("getQueueRequesterCount should return 0 if null returned", () => {
      mockGetFirstSync.mockReturnValue(null);
      const count = getQueueRequesterCount("song-1");
      expect(count).toBe(0);
    });

    it("getRequestersForSource should return list of songIds requested by sourceKey", () => {
      mockGetAllSync.mockReturnValue([
        { songId: "song-1" },
        { songId: "song-2" },
      ]);
      const songIds = getRequestersForSource("album:123");
      expect(mockGetAllSync).toHaveBeenCalledWith(
        "SELECT songId FROM download_queue_requesters WHERE sourceKey = ? ORDER BY rowid ASC",
        ["album:123"],
      );
      expect(songIds).toEqual(["song-1", "song-2"]);
    });

    it("clearAllRequestersForSong should delete all requesters for songId", () => {
      clearAllRequestersForSong("song-1");
      expect(mockRunSync).toHaveBeenCalledWith(
        "DELETE FROM download_queue_requesters WHERE songId = ?",
        ["song-1"],
      );
    });
  });

  describe("lyrics_cache", () => {
    it("getLyricsCacheEntrySync should return row if exists", () => {
      const mockRow: LyricsCacheRow = {
        songId: "song-1",
        source: "server",
        status: "found",
        synced: 1,
        lang: "eng",
        offsetMs: 150,
        linesJson: JSON.stringify([{ text: "hello" }]),
        fetchedAt: 12345678,
      };
      mockGetFirstSync.mockReturnValue(mockRow);

      const result = getLyricsCacheEntrySync("song-1", "server");
      expect(mockGetFirstSync).toHaveBeenCalledWith(
        "SELECT * FROM lyrics_cache WHERE songId = ? AND source = ?",
        ["song-1", "server"],
      );
      expect(result).toEqual(mockRow);
    });

    it("getLyricsCacheEntrySync should return null if not found", () => {
      mockGetFirstSync.mockReturnValue(null);
      const result = getLyricsCacheEntrySync("song-none", "server");
      expect(result).toBeNull();
    });

    it("upsertLyricsCacheEntry should insert or update lyrics entry", () => {
      upsertLyricsCacheEntry({
        songId: "song-1",
        source: "server",
        status: "found",
        synced: true,
        lang: "eng",
        offsetMs: 200,
        linesJson: JSON.stringify([{ text: "line 1" }]),
        fetchedAt: 1000000,
      });

      expect(mockRunSync).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO lyrics_cache"),
        [
          "song-1",
          "server",
          "found",
          1,
          "eng",
          200,
          JSON.stringify([{ text: "line 1" }]),
          1000000,
        ],
      );
    });

    it("deleteLyricsCacheForSong should delete rows for songId", () => {
      deleteLyricsCacheForSong("song-1");
      expect(mockRunSync).toHaveBeenCalledWith(
        "DELETE FROM lyrics_cache WHERE songId = ?",
        ["song-1"],
      );
    });

    it("clearLyricsCache should delete all rows from lyrics_cache", () => {
      clearLyricsCache();
      expect(mockRunSync).toHaveBeenCalledWith(
        "DELETE FROM lyrics_cache",
      );
    });
  });
});
