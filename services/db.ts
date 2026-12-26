import * as SQLite from "expo-sqlite";

import {
  AlbumID3,
  ArtistID3,
  Child,
  Playlist,
  Search3Counts,
  SongCacheRow,
  SongCacheType,
  PendingScrobble,
  DownloadQueueState,
  DownloadQueueStatus,
  EventLogEntry,
  EventLogLevel,
  FontFamilyKey,
  LyricsCacheRow,
  LyricsCacheStatus,
  LyricsMode,
  LyricsSource,
  MutationPayload,
  MutationType,
  PendingMutation,
} from "@/types";
import {
  DB_NAME,
  DEFAULT_AUTO_CACHE_MAX_BYTES,
  DEFAULT_LYRICS_MODE,
  DEFAULT_SCROBBLE_MIN_DURATION,
  DEFAULT_SCROBBLE_MIN_PERCENT,
} from "@/utils/constants";

let dbInstance: SQLite.SQLiteDatabase | null = null;

export function getDb(): SQLite.SQLiteDatabase {
  if (!dbInstance) {
    dbInstance = SQLite.openDatabaseSync(DB_NAME);
    initDatabase(dbInstance);
  }
  return dbInstance;
}

function createLibraryTablesSql(prefix: string, suffix: string): string {
  return `
    CREATE TABLE IF NOT EXISTS ${prefix}artists${suffix} (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      coverArt TEXT,
      artistImageUrl TEXT,
      albumCount INTEGER,
      starred TEXT,
      userRating INTEGER,
      musicBrainzId TEXT,
      sortName TEXT,
      roles TEXT
    );

    CREATE TABLE IF NOT EXISTS ${prefix}albums${suffix} (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      artist TEXT,
      artistId TEXT,
      coverArt TEXT,
      songCount INTEGER,
      duration INTEGER,
      playCount INTEGER,
      created TEXT,
      played TEXT,
      starred TEXT,
      year INTEGER,
      genre TEXT,
      genres TEXT,
      userRating INTEGER,
      musicBrainzId TEXT,
      isCompilation INTEGER,
      sortName TEXT,
      originalReleaseDate TEXT,
      releaseDate TEXT,
      releaseTypes TEXT,
      recordLabels TEXT,
      artists TEXT,
      displayArtist TEXT,
      explicitStatus TEXT,
      version TEXT
    );

    CREATE TABLE IF NOT EXISTS ${prefix}songs${suffix} (
      id TEXT PRIMARY KEY,
      parent TEXT,
      isDir INTEGER,
      title TEXT NOT NULL,
      album TEXT,
      albumId TEXT,
      artist TEXT,
      artistId TEXT,
      track INTEGER,
      year INTEGER,
      genre TEXT,
      genres TEXT,
      coverArt TEXT,
      size INTEGER,
      contentType TEXT,
      suffix TEXT,
      duration INTEGER,
      bitRate INTEGER,
      path TEXT,
      isVideo INTEGER,
      userRating INTEGER,
      averageRating REAL,
      playCount INTEGER,
      discNumber INTEGER,
      created TEXT,
      played TEXT,
      starred TEXT,
      type TEXT,
      bpm INTEGER,
      comment TEXT,
      sortName TEXT,
      mediaType TEXT,
      musicBrainzId TEXT,
      isrc TEXT,
      channelCount INTEGER,
      samplingRate INTEGER,
      bitDepth INTEGER,
      artists TEXT,
      displayArtist TEXT,
      albumArtists TEXT,
      displayAlbumArtist TEXT,
      contributors TEXT,
      displayComposer TEXT,
      explicitStatus TEXT
    );

    CREATE TABLE IF NOT EXISTS ${prefix}playlists${suffix} (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      comment TEXT,
      owner TEXT,
      public INTEGER,
      songCount INTEGER,
      duration INTEGER,
      created TEXT,
      changed TEXT,
      coverArt TEXT,
      readOnly INTEGER,
      validUntil TEXT
    );

    CREATE TABLE IF NOT EXISTS ${prefix}playlist_songs${suffix} (
      playlistId TEXT NOT NULL,
      position INTEGER NOT NULL,
      songId TEXT NOT NULL,
      PRIMARY KEY (playlistId, position)
    );
  `;
}

function createInitialSchema(db: SQLite.SQLiteDatabase): void {
  db.execSync(`
    CREATE TABLE IF NOT EXISTS sync_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    ${createLibraryTablesSql("", "")}

    CREATE INDEX IF NOT EXISTS idx_artists_name ON artists(name);
    CREATE INDEX IF NOT EXISTS idx_artists_sortName ON artists(sortName);

    CREATE INDEX IF NOT EXISTS idx_albums_name ON albums(name);
    CREATE INDEX IF NOT EXISTS idx_albums_artistId ON albums(artistId);
    CREATE INDEX IF NOT EXISTS idx_albums_artist ON albums(artist);
    CREATE INDEX IF NOT EXISTS idx_albums_year ON albums(year);
    CREATE INDEX IF NOT EXISTS idx_albums_sortName ON albums(sortName);
    CREATE INDEX IF NOT EXISTS idx_albums_created ON albums(created);

    CREATE INDEX IF NOT EXISTS idx_songs_title ON songs(title);
    CREATE INDEX IF NOT EXISTS idx_songs_albumId ON songs(albumId);
    CREATE INDEX IF NOT EXISTS idx_songs_artistId ON songs(artistId);
    CREATE INDEX IF NOT EXISTS idx_songs_artist ON songs(artist);
    CREATE INDEX IF NOT EXISTS idx_songs_album ON songs(album);
    CREATE INDEX IF NOT EXISTS idx_songs_starred ON songs(starred);
    CREATE INDEX IF NOT EXISTS idx_songs_sortName ON songs(sortName);

    CREATE INDEX IF NOT EXISTS idx_playlists_name ON playlists(name);
    CREATE INDEX IF NOT EXISTS idx_playlist_songs_playlistId ON playlist_songs(playlistId);

    CREATE TABLE IF NOT EXISTS song_cache (
      songId TEXT PRIMARY KEY,
      cacheType TEXT NOT NULL CHECK (cacheType IN ('manual','auto')),
      filePath TEXT NOT NULL,
      fileSizeBytes INTEGER NOT NULL,
      addedAt TEXT NOT NULL,
      lastAccessedAt TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_song_cache_cacheType ON song_cache(cacheType);

    CREATE TABLE IF NOT EXISTS player_session (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      queueJson TEXT NOT NULL,
      currentIndex INTEGER NOT NULL,
      position REAL NOT NULL,
      repeatMode TEXT NOT NULL,
      shuffle INTEGER NOT NULL DEFAULT 0,
      originalQueueJson TEXT,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pending_scrobbles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      song_id TEXT NOT NULL,
      timestamp INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_pending_scrobbles_created ON pending_scrobbles(created_at);

    CREATE TABLE IF NOT EXISTS pending_mutations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_pending_mutations_created ON pending_mutations(created_at);

    CREATE TABLE IF NOT EXISTS download_queue (
      songId TEXT PRIMARY KEY,
      status TEXT NOT NULL CHECK (status IN ('pending','active')),
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS download_queue_requesters (
      songId TEXT NOT NULL,
      sourceKey TEXT NOT NULL,
      PRIMARY KEY (songId, sourceKey)
    );

    CREATE TABLE IF NOT EXISTS lyrics_cache (
      songId TEXT NOT NULL,
      source TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('found', 'none', 'instrumental')),
      synced INTEGER NOT NULL DEFAULT 0,
      lang TEXT,
      offsetMs INTEGER,
      linesJson TEXT,
      fetchedAt INTEGER NOT NULL,
      PRIMARY KEY (songId, source)
    );

    CREATE INDEX IF NOT EXISTS idx_lyrics_cache_songId ON lyrics_cache(songId);

    CREATE TABLE IF NOT EXISTS recent_searches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      query TEXT NOT NULL UNIQUE COLLATE NOCASE,
      timestamp INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_recent_searches_timestamp ON recent_searches(timestamp DESC);

    CREATE TABLE IF NOT EXISTS event_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp INTEGER NOT NULL,
      level TEXT NOT NULL CHECK (level IN ('debug', 'info', 'warning', 'error')),
      tag TEXT NOT NULL,
      message TEXT NOT NULL,
      details TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_event_logs_timestamp ON event_logs(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_event_logs_level ON event_logs(level);
  `);
}

type SchemaMigration = (db: SQLite.SQLiteDatabase) => void;

function addPlaylistReadOnlyColumn(db: SQLite.SQLiteDatabase): void {
  const columns = db.getAllSync<{ name: string }>(
    "PRAGMA table_info(playlists)",
  );
  if (!columns.some((col) => col.name === "readOnly")) {
    db.execSync("ALTER TABLE playlists ADD COLUMN readOnly INTEGER;");
  }
}

function addPlaylistValidUntilColumn(db: SQLite.SQLiteDatabase): void {
  const columns = db.getAllSync<{ name: string }>(
    "PRAGMA table_info(playlists)",
  );
  if (!columns.some((col) => col.name === "validUntil")) {
    db.execSync("ALTER TABLE playlists ADD COLUMN validUntil TEXT;");
  }
}

function createPlaylistSongsTable(db: SQLite.SQLiteDatabase): void {
  db.execSync(`
    CREATE TABLE IF NOT EXISTS playlist_songs (
      playlistId TEXT NOT NULL,
      position INTEGER NOT NULL,
      songId TEXT NOT NULL,
      PRIMARY KEY (playlistId, position)
    );
    CREATE INDEX IF NOT EXISTS idx_playlist_songs_playlistId ON playlist_songs(playlistId);
  `);
}

function createEventLogsTable(db: SQLite.SQLiteDatabase): void {
  db.execSync(`
    CREATE TABLE IF NOT EXISTS event_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp INTEGER NOT NULL,
      level TEXT NOT NULL CHECK (level IN ('debug', 'info', 'warning', 'error')),
      tag TEXT NOT NULL,
      message TEXT NOT NULL,
      details TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_event_logs_timestamp ON event_logs(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_event_logs_level ON event_logs(level);
  `);
}

function createPendingMutationsTable(db: SQLite.SQLiteDatabase): void {
  db.execSync(`
    CREATE TABLE IF NOT EXISTS pending_mutations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pending_mutations_created ON pending_mutations(created_at);
  `);
}

/**
 * ordered schema migrations. index + 1 is the `PRAGMA user_version` written
 * after the migration succeeds. never reorder or remove an entry; append new
 * ones so existing databases upgrade incrementally.
 */
const SCHEMA_MIGRATIONS: SchemaMigration[] = [
  createInitialSchema,
  addPlaylistReadOnlyColumn,
  addPlaylistValidUntilColumn,
  createPlaylistSongsTable,
  createEventLogsTable,
  createPendingMutationsTable,
];

/** current schema version, derived from the migration list. */
export const SCHEMA_VERSION = SCHEMA_MIGRATIONS.length;

/**
 * applies pending schema migrations inside a transaction and records the new
 * version with `PRAGMA user_version`. databases created before versioning was
 * introduced report version 0 and run every migration, which is safe because
 * the initial schema only uses `IF NOT EXISTS`.
 */
export function initDatabase(db: SQLite.SQLiteDatabase = getDb()): void {
  db.execSync("PRAGMA journal_mode = WAL;");

  const row = db.getFirstSync<{ user_version: number }>("PRAGMA user_version");
  const currentVersion = row?.user_version ?? 0;

  for (
    let version = currentVersion;
    version < SCHEMA_MIGRATIONS.length;
    version++
  ) {
    db.withTransactionSync(() => {
      SCHEMA_MIGRATIONS[version](db);
      db.execSync(`PRAGMA user_version = ${version + 1};`);
    });
  }
}

export function getSyncMeta(key: string): string | null {
  const db = getDb();
  const row = db.getFirstSync<{ value: string }>(
    "SELECT value FROM sync_meta WHERE key = ?",
    [key],
  );
  return row ? row.value : null;
}

export function setSyncMeta(key: string, value: string): void {
  const db = getDb();
  db.runSync(
    "INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value],
  );
}

export function upsertArtistsBatch(
  artists: ArtistID3[],
  targetTable: string = "artists",
): void {
  if (artists.length === 0) return;
  const db = getDb();

  db.withTransactionSync(() => {
    const stmt = db.prepareSync(`
      INSERT INTO ${targetTable} (
        id, name, coverArt, artistImageUrl, albumCount,
        starred, userRating, musicBrainzId, sortName, roles
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        coverArt = excluded.coverArt,
        artistImageUrl = excluded.artistImageUrl,
        albumCount = excluded.albumCount,
        starred = excluded.starred,
        userRating = excluded.userRating,
        musicBrainzId = excluded.musicBrainzId,
        sortName = excluded.sortName,
        roles = excluded.roles;
    `);

    try {
      for (const a of artists) {
        stmt.executeSync([
          a.id,
          a.name,
          a.coverArt ?? null,
          a.artistImageUrl ?? null,
          a.albumCount ?? null,
          a.starred ?? null,
          a.userRating ?? null,
          a.musicBrainzId ?? null,
          a.sortName ?? null,
          a.roles ? JSON.stringify(a.roles) : null,
        ]);
      }
    } finally {
      stmt.finalizeSync();
    }
  });
}

export function upsertAlbumsBatch(
  albums: AlbumID3[],
  targetTable: string = "albums",
): void {
  if (albums.length === 0) return;
  const db = getDb();

  db.withTransactionSync(() => {
    const stmt = db.prepareSync(`
      INSERT INTO ${targetTable} (
        id, name, artist, artistId, coverArt,
        songCount, duration, playCount, created, played,
        starred, year, genre, genres, userRating,
        musicBrainzId, isCompilation, sortName,
        originalReleaseDate, releaseDate, releaseTypes,
        recordLabels, artists, displayArtist, explicitStatus, version
      ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?, ?
      )
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        artist = excluded.artist,
        artistId = excluded.artistId,
        coverArt = excluded.coverArt,
        songCount = excluded.songCount,
        duration = excluded.duration,
        playCount = excluded.playCount,
        created = excluded.created,
        played = excluded.played,
        starred = excluded.starred,
        year = excluded.year,
        genre = excluded.genre,
        genres = excluded.genres,
        userRating = excluded.userRating,
        musicBrainzId = excluded.musicBrainzId,
        isCompilation = excluded.isCompilation,
        sortName = excluded.sortName,
        originalReleaseDate = excluded.originalReleaseDate,
        releaseDate = excluded.releaseDate,
        releaseTypes = excluded.releaseTypes,
        recordLabels = excluded.recordLabels,
        artists = excluded.artists,
        displayArtist = excluded.displayArtist,
        explicitStatus = excluded.explicitStatus,
        version = excluded.version;
    `);

    try {
      for (const al of albums) {
        stmt.executeSync([
          al.id,
          al.name,
          al.artist ?? null,
          al.artistId ?? null,
          al.coverArt ?? null,
          al.songCount ?? null,
          al.duration ?? null,
          al.playCount ?? null,
          al.created ?? null,
          al.played ?? null,
          al.starred ?? null,
          al.year ?? null,
          al.genre ?? null,
          al.genres ? JSON.stringify(al.genres) : JSON.stringify([]),
          al.userRating ?? null,
          al.musicBrainzId ?? null,
          al.isCompilation ? 1 : 0,
          al.sortName ?? null,
          al.originalReleaseDate ? JSON.stringify(al.originalReleaseDate) : null,
          al.releaseDate ? JSON.stringify(al.releaseDate) : null,
          al.releaseTypes ? JSON.stringify(al.releaseTypes) : null,
          al.recordLabels ? JSON.stringify(al.recordLabels) : null,
          al.artists ? JSON.stringify(al.artists) : null,
          al.displayArtist ?? null,
          al.explicitStatus ?? null,
          al.version ?? null,
        ]);
      }
    } finally {
      stmt.finalizeSync();
    }
  });
}

export function upsertSongsBatch(
  songs: Child[],
  targetTable: string = "songs",
): void {
  if (songs.length === 0) return;
  const db = getDb();

  db.withTransactionSync(() => {
    const stmt = db.prepareSync(`
      INSERT INTO ${targetTable} (
        id, parent, isDir, title, album,
        albumId, artist, artistId, track, year,
        genre, genres, coverArt, size, contentType,
        suffix, duration, bitRate, path, isVideo,
        userRating, averageRating, playCount, discNumber,
        created, played, starred, type, bpm,
        comment, sortName, mediaType, musicBrainzId, isrc,
        channelCount, samplingRate, bitDepth, artists,
        displayArtist, albumArtists, displayAlbumArtist,
        contributors, displayComposer, explicitStatus
      ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?
      )
      ON CONFLICT(id) DO UPDATE SET
        parent = excluded.parent,
        isDir = excluded.isDir,
        title = excluded.title,
        album = excluded.album,
        albumId = excluded.albumId,
        artist = excluded.artist,
        artistId = excluded.artistId,
        track = excluded.track,
        year = excluded.year,
        genre = excluded.genre,
        genres = excluded.genres,
        coverArt = excluded.coverArt,
        size = excluded.size,
        contentType = excluded.contentType,
        suffix = excluded.suffix,
        duration = excluded.duration,
        bitRate = excluded.bitRate,
        path = excluded.path,
        isVideo = excluded.isVideo,
        userRating = excluded.userRating,
        averageRating = excluded.averageRating,
        playCount = excluded.playCount,
        discNumber = excluded.discNumber,
        created = excluded.created,
        played = excluded.played,
        starred = excluded.starred,
        type = excluded.type,
        bpm = excluded.bpm,
        comment = excluded.comment,
        sortName = excluded.sortName,
        mediaType = excluded.mediaType,
        musicBrainzId = excluded.musicBrainzId,
        isrc = excluded.isrc,
        channelCount = excluded.channelCount,
        samplingRate = excluded.samplingRate,
        bitDepth = excluded.bitDepth,
        artists = excluded.artists,
        displayArtist = excluded.displayArtist,
        albumArtists = excluded.albumArtists,
        displayAlbumArtist = excluded.displayAlbumArtist,
        contributors = excluded.contributors,
        displayComposer = excluded.displayComposer,
        explicitStatus = excluded.explicitStatus;
    `);

    try {
      for (const s of songs) {
        stmt.executeSync([
          s.id,
          s.parent ?? null,
          s.isDir ? 1 : 0,
          s.title,
          s.album ?? null,
          s.albumId ?? null,
          s.artist ?? null,
          s.artistId ?? null,
          s.track ?? null,
          s.year ?? null,
          s.genre ?? null,
          s.genres ? JSON.stringify(s.genres) : JSON.stringify([]),
          s.coverArt ?? null,
          s.size ?? null,
          s.contentType ?? null,
          s.suffix ?? null,
          s.duration ?? null,
          s.bitRate ?? null,
          s.path ?? null,
          s.isVideo ? 1 : 0,
          s.userRating ?? null,
          s.averageRating ?? null,
          s.playCount ?? null,
          s.discNumber ?? null,
          s.created ?? null,
          s.played ?? null,
          s.starred ?? null,
          s.type ?? null,
          s.bpm ?? null,
          s.comment ?? null,
          s.sortName ?? null,
          s.mediaType ?? null,
          s.musicBrainzId ?? null,
          s.isrc ? JSON.stringify(s.isrc) : null,
          s.channelCount ?? null,
          s.samplingRate ?? null,
          s.bitDepth ?? null,
          s.artists ? JSON.stringify(s.artists) : null,
          s.displayArtist ?? null,
          s.albumArtists ? JSON.stringify(s.albumArtists) : null,
          s.displayAlbumArtist ?? null,
          s.contributors ? JSON.stringify(s.contributors) : null,
          s.displayComposer ?? null,
          s.explicitStatus ?? null,
        ]);
      }
    } finally {
      stmt.finalizeSync();
    }
  });
}

export function upsertPlaylistsBatch(
  playlists: Playlist[],
  targetTable: string = "playlists",
): void {
  if (playlists.length === 0) return;
  const db = getDb();
  db.withTransactionSync(() => {
    const stmt = db.prepareSync(`
      INSERT OR REPLACE INTO ${targetTable} (
        id, name, comment, owner, public, songCount, duration, created, changed, coverArt, readOnly, validUntil
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    try {
      for (const pl of playlists) {
        const ro = pl.readOnly ?? pl.readonly;
        stmt.executeSync([
          pl.id,
          pl.name,
          pl.comment ?? null,
          pl.owner ?? null,
          pl.public ? 1 : 0,
          pl.songCount ?? 0,
          pl.duration ?? 0,
          pl.created ?? null,
          pl.changed ?? null,
          pl.coverArt ?? null,
          ro === true ? 1 : ro === false ? 0 : null,
          pl.validUntil ?? null,
        ]);
      }
    } finally {
      stmt.finalizeSync();
    }
  });
}

export function beginSyncStaging(): void {
  const db = getDb();
  db.execSync(`
    DROP TABLE IF EXISTS temp.artists_staging;
    DROP TABLE IF EXISTS temp.albums_staging;
    DROP TABLE IF EXISTS temp.songs_staging;
    DROP TABLE IF EXISTS temp.playlists_staging;
    DROP TABLE IF EXISTS temp.playlist_songs_staging;
    ${createLibraryTablesSql("temp.", "_staging")}
  `);
}

export function clearSyncStaging(): void {
  const db = getDb();
  db.execSync(`
    DROP TABLE IF EXISTS temp.artists_staging;
    DROP TABLE IF EXISTS temp.albums_staging;
    DROP TABLE IF EXISTS temp.songs_staging;
    DROP TABLE IF EXISTS temp.playlists_staging;
    DROP TABLE IF EXISTS temp.playlist_songs_staging;
  `);
}

export function commitSyncStaging(options: {
  syncPlaylists: boolean;
  lastScan?: string;
  lastSyncedAt?: string;
}): string[] {
  const db = getDb();
  const deletedIds = new Set<string>();

  db.withTransactionSync(() => {
    const cachedRemoved = db.getAllSync<{ songId: string }>(
      "SELECT songId FROM song_cache WHERE songId NOT IN (SELECT id FROM temp.songs_staging)",
    );
    for (const row of cachedRemoved) {
      deletedIds.add(row.songId);
    }

    const queuedRemoved = db.getAllSync<{ songId: string }>(
      "SELECT songId FROM download_queue WHERE songId NOT IN (SELECT id FROM temp.songs_staging)",
    );
    for (const row of queuedRemoved) {
      deletedIds.add(row.songId);
    }

    db.execSync(`
      DELETE FROM artists;
      INSERT INTO artists SELECT * FROM temp.artists_staging;
      DELETE FROM albums;
      INSERT INTO albums SELECT * FROM temp.albums_staging;
      DELETE FROM songs;
      INSERT INTO songs SELECT * FROM temp.songs_staging;
    `);

    if (options.syncPlaylists) {
      db.execSync(`
        DELETE FROM playlists;
        INSERT INTO playlists SELECT * FROM temp.playlists_staging;
        DELETE FROM playlist_songs;
        INSERT INTO playlist_songs SELECT * FROM temp.playlist_songs_staging;
      `);
    }

    if (options.lastScan) {
      setSyncMeta("lastScan", options.lastScan);
    }
    if (options.lastSyncedAt) {
      setSyncMeta("lastSyncedAt", options.lastSyncedAt);
    }
  });

  clearSyncStaging();
  return Array.from(deletedIds);
}

export function getLocalCounts(): Search3Counts {
  const db = getDb();
  const artistRow = db.getFirstSync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM artists",
  );
  const albumRow = db.getFirstSync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM albums",
  );
  const songRow = db.getFirstSync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM songs",
  );
  const playlistRow = db.getFirstSync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM playlists",
  );

  return {
    artistCount: artistRow?.count ?? 0,
    albumCount: albumRow?.count ?? 0,
    songCount: songRow?.count ?? 0,
    playlistCount: playlistRow?.count ?? 0,
  };
}

export function clearDatabase(): void {
  const db = getDb();
  db.execSync(`
    DELETE FROM artists;
    DELETE FROM albums;
    DELETE FROM songs;
    DELETE FROM playlists;
    DELETE FROM playlist_songs;
    DELETE FROM sync_meta;
    DELETE FROM song_cache;
    DELETE FROM player_session;
    DELETE FROM pending_scrobbles;
    DELETE FROM pending_mutations;
    DELETE FROM download_queue;
    DELETE FROM download_queue_requesters;
    DELETE FROM lyrics_cache;
  `);
}

const CACHED_SONG_EXISTS_SQL =
  "EXISTS (SELECT 1 FROM song_cache sc WHERE sc.songId = songs.id)";
const CACHED_ALBUM_EXISTS_SQL =
  "EXISTS (SELECT 1 FROM songs s INNER JOIN song_cache sc ON s.id = sc.songId WHERE s.albumId = albums.id)";
const CACHED_ARTIST_EXISTS_SQL =
  "EXISTS (SELECT 1 FROM songs s INNER JOIN song_cache sc ON s.id = sc.songId WHERE s.artistId = artists.id)";
const CACHED_PLAYLIST_EXISTS_SQL =
  "EXISTS (SELECT 1 FROM playlist_songs ps INNER JOIN song_cache sc ON ps.songId = sc.songId WHERE ps.playlistId = playlists.id)";

export function getAllArtists(cachedOnly: boolean = false): ArtistID3[] {
  const db = getDb();
  const where = cachedOnly ? ` WHERE ${CACHED_ARTIST_EXISTS_SQL}` : "";
  return db.getAllSync<ArtistID3>(
    `SELECT * FROM artists${where} ORDER BY name COLLATE NOCASE ASC`,
  );
}

export function getStarredArtists(cachedOnly: boolean = false): ArtistID3[] {
  const db = getDb();
  const cachedClause = cachedOnly ? ` AND ${CACHED_ARTIST_EXISTS_SQL}` : "";
  return db.getAllSync<ArtistID3>(
    `SELECT * FROM artists WHERE starred IS NOT NULL AND starred != ''${cachedClause} ORDER BY name COLLATE NOCASE ASC`,
  );
}

export function getAllAlbums(cachedOnly: boolean = false): AlbumID3[] {
  const db = getDb();
  const where = cachedOnly ? ` WHERE ${CACHED_ALBUM_EXISTS_SQL}` : "";
  return db.getAllSync<AlbumID3>(
    `SELECT * FROM albums${where} ORDER BY name COLLATE NOCASE ASC`,
  );
}

export function getStarredAlbums(cachedOnly: boolean = false): AlbumID3[] {
  const db = getDb();
  const cachedClause = cachedOnly ? ` AND ${CACHED_ALBUM_EXISTS_SQL}` : "";
  return db.getAllSync<AlbumID3>(
    `SELECT * FROM albums WHERE starred IS NOT NULL AND starred != ''${cachedClause} ORDER BY name COLLATE NOCASE ASC`,
  );
}

export function getMostPlayedAlbums(
  limit: number = 20,
  cachedOnly: boolean = false,
): AlbumID3[] {
  const db = getDb();
  const cachedClause = cachedOnly ? ` AND ${CACHED_ALBUM_EXISTS_SQL}` : "";
  return db.getAllSync<AlbumID3>(
    `SELECT * FROM albums WHERE COALESCE(playCount, 0) > 0${cachedClause} ORDER BY playCount DESC, name COLLATE NOCASE ASC LIMIT ?`,
    [limit],
  );
}

export function getRecentlyPlayedAlbums(
  limit: number = 20,
  cachedOnly: boolean = false,
): AlbumID3[] {
  const db = getDb();
  const cachedClause = cachedOnly ? ` AND ${CACHED_ALBUM_EXISTS_SQL}` : "";
  return db.getAllSync<AlbumID3>(
    `SELECT * FROM albums WHERE played IS NOT NULL AND TRIM(played) != ''${cachedClause} ORDER BY played DESC, name COLLATE NOCASE ASC LIMIT ?`,
    [limit],
  );
}

export function getNewlyAddedReleases(
  limit: number = 20,
  cachedOnly: boolean = false,
): AlbumID3[] {
  const db = getDb();
  const cachedClause = cachedOnly ? ` AND ${CACHED_ALBUM_EXISTS_SQL}` : "";
  return db.getAllSync<AlbumID3>(
    `SELECT * FROM albums WHERE created IS NOT NULL AND TRIM(created) != ''${cachedClause} ORDER BY created DESC, name COLLATE NOCASE ASC LIMIT ?`,
    [limit],
  );
}

export function getRandomAlbums(
  limit: number = 20,
  cachedOnly: boolean = false,
): AlbumID3[] {
  const db = getDb();
  const where = cachedOnly ? ` WHERE ${CACHED_ALBUM_EXISTS_SQL}` : "";
  return db.getAllSync<AlbumID3>(
    `SELECT * FROM albums${where} ORDER BY RANDOM() LIMIT ?`,
    [limit],
  );
}

export function getRecentlyReleasedAlbums(
  limit: number = 20,
  cachedOnly: boolean = false,
): AlbumID3[] {
  const db = getDb();
  const cachedClause = cachedOnly ? ` AND ${CACHED_ALBUM_EXISTS_SQL}` : "";
  return db.getAllSync<AlbumID3>(
    `SELECT * FROM albums WHERE COALESCE(json_extract(releaseDate, '$.year'), year, 0) > 0${cachedClause} ORDER BY COALESCE(json_extract(releaseDate, '$.year'), year, 0) DESC, COALESCE(json_extract(releaseDate, '$.month'), 0) DESC, COALESCE(json_extract(releaseDate, '$.day'), 0) DESC, name COLLATE NOCASE ASC LIMIT ?`,
    [limit],
  );
}

export function getRandomSongs(
  limit: number = 10,
  cachedOnly: boolean = false,
): Child[] {
  const db = getDb();
  const where = cachedOnly ? ` WHERE ${CACHED_SONG_EXISTS_SQL}` : "";
  return db.getAllSync<Child>(
    `SELECT * FROM songs${where} ORDER BY RANDOM() LIMIT ?`,
    [limit],
  );
}

export function getAllSongs(cachedOnly: boolean = false): Child[] {
  const db = getDb();
  const where = cachedOnly ? ` WHERE ${CACHED_SONG_EXISTS_SQL}` : "";
  return db.getAllSync<Child>(
    `SELECT * FROM songs${where} ORDER BY title COLLATE NOCASE ASC`,
  );
}

export function getStarredSongs(cachedOnly: boolean = false): Child[] {
  const db = getDb();
  const cachedClause = cachedOnly ? ` AND ${CACHED_SONG_EXISTS_SQL}` : "";
  return db.getAllSync<Child>(
    `SELECT * FROM songs WHERE starred IS NOT NULL AND starred != ''${cachedClause} ORDER BY title COLLATE NOCASE ASC`,
  );
}

function mapPlaylistRow(row: any): Playlist {
  return {
    ...row,
    public:
      row.public === null || row.public === undefined
        ? row.public
        : Boolean(row.public),
    readOnly:
      row.readOnly === null || row.readOnly === undefined
        ? row.readOnly
        : Boolean(row.readOnly),
  };
}

export function getAllPlaylists(cachedOnly: boolean = false): Playlist[] {
  const db = getDb();
  const where = cachedOnly ? ` WHERE ${CACHED_PLAYLIST_EXISTS_SQL}` : "";
  return db
    .getAllSync<any>(
      `SELECT * FROM playlists${where} ORDER BY name COLLATE NOCASE ASC`,
    )
    .map(mapPlaylistRow);
}

export function getPlaylistById(id: string): Playlist | null {
  const db = getDb();
  const row = db.getFirstSync<any>("SELECT * FROM playlists WHERE id = ?", [id]);
  return row ? mapPlaylistRow(row) : null;
}

export function deletePlaylistById(id: string): void {
  const db = getDb();
  db.withTransactionSync(() => {
    db.runSync("DELETE FROM playlist_songs WHERE playlistId = ?", [id]);
    db.runSync("DELETE FROM playlists WHERE id = ?", [id]);
  });
}

export function replacePlaylistSongs(
  playlistId: string,
  songs: Child[],
  options?: { playlistSongsTable?: string; songsTable?: string },
): void {
  const playlistSongsTable =
    options?.playlistSongsTable ?? "playlist_songs";
  const songsTable = options?.songsTable ?? "songs";

  if (songs.length > 0) {
    upsertSongsBatch(songs, songsTable);
  }

  const db = getDb();
  db.withTransactionSync(() => {
    db.runSync(
      `DELETE FROM ${playlistSongsTable} WHERE playlistId = ?`,
      [playlistId],
    );

    if (songs.length === 0) return;

    const stmt = db.prepareSync(`
      INSERT INTO ${playlistSongsTable} (playlistId, position, songId)
      VALUES (?, ?, ?)
    `);
    try {
      for (let i = 0; i < songs.length; i++) {
        stmt.executeSync([playlistId, i, songs[i].id]);
      }
    } finally {
      stmt.finalizeSync();
    }
  });
}

export function getPlaylistSongs(
  playlistId: string,
  cachedOnly: boolean = false,
): Child[] {
  const db = getDb();
  const cachedJoin = cachedOnly
    ? "INNER JOIN song_cache sc ON s.id = sc.songId"
    : "";
  return db.getAllSync<Child>(
    `SELECT s.* FROM playlist_songs ps
     INNER JOIN songs s ON ps.songId = s.id
     ${cachedJoin}
     WHERE ps.playlistId = ?
     ORDER BY ps.position ASC`,
    [playlistId],
  );
}

export function hasCachedPlaylistSongs(playlistId: string): boolean {
  const db = getDb();
  const row = db.getFirstSync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM playlist_songs WHERE playlistId = ?",
    [playlistId],
  );
  return (row?.count ?? 0) > 0;
}

export function getPlaylistIdsContainingSong(songId: string): Set<string> {
  if (!songId) return new Set();
  const db = getDb();
  const rows = db.getAllSync<{ playlistId: string }>(
    "SELECT DISTINCT playlistId FROM playlist_songs WHERE songId = ?",
    [songId],
  );
  return new Set(rows.map((row) => row.playlistId));
}

export function appendSongToPlaylist(playlistId: string, songId: string): void {
  if (!playlistId || !songId) return;
  const db = getDb();
  db.withTransactionSync(() => {
    const row = db.getFirstSync<{ nextPos: number }>(
      "SELECT COALESCE(MAX(position), -1) + 1 AS nextPos FROM playlist_songs WHERE playlistId = ?",
      [playlistId],
    );
    const nextPos = row?.nextPos ?? 0;
    db.runSync(
      "INSERT OR REPLACE INTO playlist_songs (playlistId, position, songId) VALUES (?, ?, ?)",
      [playlistId, nextPos, songId],
    );
    db.runSync(
      "UPDATE playlists SET songCount = COALESCE(songCount, 0) + 1 WHERE id = ?",
      [playlistId],
    );
  });
}

export function copyPlaylistSongsToStaging(playlistId: string): void {
  const db = getDb();
  db.runSync(
    "INSERT INTO temp.playlist_songs_staging (playlistId, position, songId) SELECT playlistId, position, songId FROM playlist_songs WHERE playlistId = ?",
    [playlistId],
  );
}

export function getArtistById(id: string): ArtistID3 | null {
  const db = getDb();
  return db.getFirstSync<ArtistID3>("SELECT * FROM artists WHERE id = ?", [id]);
}

export function getAlbumsByArtistId(
  artistId: string,
  artistName?: string,
  cachedOnly: boolean = false,
): AlbumID3[] {
  const db = getDb();
  const cachedClause = cachedOnly ? `AND ${CACHED_ALBUM_EXISTS_SQL}` : "";
  if (artistName) {
    return db.getAllSync<AlbumID3>(
      `SELECT * FROM albums WHERE (artistId = ? OR (artistId IS NULL AND artist = ? COLLATE NOCASE)) ${cachedClause} ORDER BY COALESCE(year, 0) DESC, name COLLATE NOCASE ASC`,
      [artistId, artistName],
    );
  }
  return db.getAllSync<AlbumID3>(
    `SELECT * FROM albums WHERE artistId = ? ${cachedClause} ORDER BY COALESCE(year, 0) DESC, name COLLATE NOCASE ASC`,
    [artistId],
  );
}

export function getSongsByArtistId(
  artistId: string,
  artistName?: string,
  cachedOnly: boolean = false,
): Child[] {
  const db = getDb();
  const cachedClause = cachedOnly ? `AND ${CACHED_SONG_EXISTS_SQL}` : "";
  if (artistName) {
    return db.getAllSync<Child>(
      `SELECT * FROM songs WHERE (artistId = ? OR (artistId IS NULL AND artist = ? COLLATE NOCASE)) ${cachedClause} ORDER BY COALESCE(playCount, 0) DESC, title COLLATE NOCASE ASC`,
      [artistId, artistName],
    );
  }
  return db.getAllSync<Child>(
    `SELECT * FROM songs WHERE artistId = ? ${cachedClause} ORDER BY COALESCE(playCount, 0) DESC, title COLLATE NOCASE ASC`,
    [artistId],
  );
}

export function updateArtistStarred(
  artistId: string,
  starred: string | null,
): void {
  const db = getDb();
  db.runSync("UPDATE artists SET starred = ? WHERE id = ?", [starred, artistId]);
}

export function updateAlbumStarred(
  albumId: string,
  starred: string | null,
): void {
  const db = getDb();
  db.runSync("UPDATE albums SET starred = ? WHERE id = ?", [starred, albumId]);
}

export function getArtistByName(name: string): ArtistID3 | null {
  const db = getDb();
  return db.getFirstSync<ArtistID3>(
    "SELECT * FROM artists WHERE name = ? COLLATE NOCASE LIMIT 1",
    [name],
  );
}

export function getAlbumByName(
  name: string,
  artistIdOrName?: string,
): AlbumID3 | null {
  const db = getDb();
  if (artistIdOrName) {
    const matched = db.getFirstSync<AlbumID3>(
      "SELECT * FROM albums WHERE name = ? COLLATE NOCASE AND (artistId = ? OR artist = ? COLLATE NOCASE) LIMIT 1",
      [name, artistIdOrName, artistIdOrName],
    );
    if (matched) return matched;
  }
  return db.getFirstSync<AlbumID3>(
    "SELECT * FROM albums WHERE name = ? COLLATE NOCASE LIMIT 1",
    [name],
  );
}

export function getAlbumById(id: string): AlbumID3 | null {
  const db = getDb();
  return db.getFirstSync<AlbumID3>("SELECT * FROM albums WHERE id = ?", [id]);
}

export function getSongsByAlbumId(
  albumId: string,
  cachedOnly: boolean = false,
): Child[] {
  const db = getDb();
  const cachedClause = cachedOnly ? ` AND ${CACHED_SONG_EXISTS_SQL}` : "";
  return db.getAllSync<Child>(
    `SELECT * FROM songs WHERE albumId = ?${cachedClause} ORDER BY discNumber ASC, track ASC, title COLLATE NOCASE ASC`,
    [albumId],
  );
}

export function getSongById(id: string): Child | null {
  const db = getDb();
  return db.getFirstSync<Child>("SELECT * FROM songs WHERE id = ?", [id]);
}

export function updateSongStarred(
  songId: string,
  starred: string | null,
): void {
  const db = getDb();
  db.runSync("UPDATE songs SET starred = ? WHERE id = ?", [starred, songId]);
}

export function updateSongRating(
  songId: string,
  userRating: number | null,
): void {
  const db = getDb();
  db.runSync("UPDATE songs SET userRating = ? WHERE id = ?", [
    userRating,
    songId,
  ]);
}

export function updateAlbumPlayStats(
  albumId: string,
  played: string | null,
  playCount: number | null,
): boolean {
  const db = getDb();
  const res = db.runSync(
    "UPDATE albums SET played = ?, playCount = ? WHERE id = ?",
    [played ?? null, playCount ?? null, albumId],
  );
  return res.changes > 0;
}

export function updateSongPlayStats(
  songId: string,
  played: string | null,
  playCount: number | null,
): boolean {
  const db = getDb();
  const res = db.runSync(
    "UPDATE songs SET played = ?, playCount = ? WHERE id = ?",
    [played ?? null, playCount ?? null, songId],
  );
  return res.changes > 0;
}


export function getSongsByIds(ids: string[]): Child[] {
  if (!ids || ids.length === 0) {
    return [];
  }
  const db = getDb();
  const placeholders = ids.map(() => "?").join(", ");
  return db.getAllSync<Child>(
    `SELECT * FROM songs WHERE id IN (${placeholders})`,
    ids,
  );
}

export function getCachedSongs(): Child[] {
  const db = getDb();
  return db.getAllSync<Child>(
    `SELECT s.* FROM songs s
     INNER JOIN song_cache sc ON s.id = sc.songId
     ORDER BY s.title COLLATE NOCASE ASC`,
  );
}

export function upsertSongCacheEntry(
  songId: string,
  cacheType: SongCacheType,
  filePath: string,
  fileSizeBytes: number,
): void {
  const db = getDb();
  const addedAt = new Date().toISOString();
  db.runSync(
    `INSERT OR REPLACE INTO song_cache (
      songId, cacheType, filePath, fileSizeBytes, addedAt, lastAccessedAt
    ) VALUES (?, ?, ?, ?, ?, ?)`,
    [songId, cacheType, filePath, fileSizeBytes, addedAt, null],
  );
}

export function insertSongCacheEntryIfNotExists(
  songId: string,
  cacheType: SongCacheType,
  filePath: string,
  fileSizeBytes: number,
): boolean {
  const db = getDb();
  const existing = getSongCacheEntry(songId);
  if (existing) {
    return false;
  }
  const addedAt = new Date().toISOString();
  db.runSync(
    `INSERT OR IGNORE INTO song_cache (
      songId, cacheType, filePath, fileSizeBytes, addedAt, lastAccessedAt
    ) VALUES (?, ?, ?, ?, ?, ?)`,
    [songId, cacheType, filePath, fileSizeBytes, addedAt, null],
  );
  return true;
}

export function getSongCacheEntry(songId: string): SongCacheRow | null {
  const db = getDb();
  return db.getFirstSync<SongCacheRow>(
    "SELECT * FROM song_cache WHERE songId = ?",
    [songId],
  );
}

export function getCachedAlbumIds(): Set<string> {
  const db = getDb();
  const rows = db.getAllSync<{ albumId: string }>(
    "SELECT DISTINCT s.albumId FROM songs s INNER JOIN song_cache sc ON s.id = sc.songId WHERE s.albumId IS NOT NULL",
  );
  return new Set(rows.map((r) => r.albumId));
}

export function getCachedArtistIds(): Set<string> {
  const db = getDb();
  const rows = db.getAllSync<{ artistId: string }>(
    "SELECT DISTINCT s.artistId FROM songs s INNER JOIN song_cache sc ON s.id = sc.songId WHERE s.artistId IS NOT NULL",
  );
  return new Set(rows.map((r) => r.artistId));
}

export function getCachedPlaylistIds(): Set<string> {
  const db = getDb();
  const rows = db.getAllSync<{ playlistId: string }>(
    "SELECT DISTINCT ps.playlistId FROM playlist_songs ps INNER JOIN song_cache sc ON ps.songId = sc.songId",
  );
  return new Set(rows.map((r) => r.playlistId));
}

export function getAllSongCacheEntries(): Map<string, SongCacheRow> {
  const db = getDb();
  const rows = db.getAllSync<SongCacheRow>("SELECT * FROM song_cache");
  const map = new Map<string, SongCacheRow>();
  for (const row of rows) {
    map.set(row.songId, row);
  }
  return map;
}

export function updateSongCacheLastAccessed(songId: string): void {
  const db = getDb();
  const lastAccessedAt = new Date().toISOString();
  db.runSync(
    "UPDATE song_cache SET lastAccessedAt = ? WHERE songId = ?",
    [lastAccessedAt, songId],
  );
}

export function deleteSongCacheEntry(songId: string): void {
  const db = getDb();
  db.runSync("DELETE FROM song_cache WHERE songId = ?", [songId]);
}

export function isCoverArtUsedByOtherCachedSongs(
  coverArtId: string,
  excludeSongId?: string,
): boolean {
  const db = getDb();
  const sql = excludeSongId
    ? `SELECT COUNT(*) AS count 
       FROM song_cache sc 
       JOIN songs s ON sc.songId = s.id 
       WHERE (s.coverArt = ? OR s.albumId = ? OR s.id = ?) AND sc.songId != ?`
    : `SELECT COUNT(*) AS count 
       FROM song_cache sc 
       JOIN songs s ON sc.songId = s.id 
       WHERE (s.coverArt = ? OR s.albumId = ? OR s.id = ?)`;

  const params = excludeSongId
    ? [coverArtId, coverArtId, coverArtId, excludeSongId]
    : [coverArtId, coverArtId, coverArtId];

  const row = db.getFirstSync<{ count: number }>(sql, params);
  return (row?.count ?? 0) > 0;
}

export function getCachedSongCoverArtTargets(): {
  id: string;
  coverArt: string | null;
  albumId: string | null;
}[] {
  const db = getDb();
  return db.getAllSync<{
    id: string;
    coverArt: string | null;
    albumId: string | null;
  }>(
    `SELECT s.id, s.coverArt, s.albumId
     FROM song_cache sc
     JOIN songs s ON sc.songId = s.id`,
  );
}

export function getAutoCacheMaxBytes(): number {
  const val = getSyncMeta("auto_cache_max_bytes");
  if (!val) {
    return DEFAULT_AUTO_CACHE_MAX_BYTES;
  }
  const parsed = parseInt(val, 10);
  return isNaN(parsed) || parsed <= 0 ? DEFAULT_AUTO_CACHE_MAX_BYTES : parsed;
}

export function setAutoCacheMaxBytes(bytes: number): void {
  const db = getDb();
  db.runSync(
    "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('auto_cache_max_bytes', ?)",
    [String(bytes)],
  );
}

export function getAutoCacheTotalSize(): number {
  const db = getDb();
  const row = db.getFirstSync<{ total: number | null }>(
    "SELECT SUM(fileSizeBytes) AS total FROM song_cache WHERE cacheType = 'auto'",
  );
  return row?.total ?? 0;
}

export function getLeastRecentlyUsedAutoCacheEntries(
  limit: number,
): SongCacheRow[] {
  const db = getDb();
  return db.getAllSync<SongCacheRow>(
    "SELECT * FROM song_cache WHERE cacheType = 'auto' ORDER BY lastAccessedAt ASC LIMIT ?",
    [limit],
  );
}

export function getAutoCacheEnabled(): boolean {
  const val = getSyncMeta("auto_cache_enabled");
  if (val === null) {
    return true;
  }
  return val !== "false";
}

export function setAutoCacheEnabled(enabled: boolean): void {
  const db = getDb();
  db.runSync(
    "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('auto_cache_enabled', ?)",
    [String(enabled)],
  );
}

export function deleteAutoSongCacheEntries(): void {
  const db = getDb();
  db.runSync("DELETE FROM song_cache WHERE cacheType = 'auto'");
}

export function getAutoCacheSongIds(): string[] {
  const db = getDb();
  const rows = db.getAllSync<{ songId: string }>(
    "SELECT songId FROM song_cache WHERE cacheType = 'auto'",
  );
  return rows.map((r) => r.songId);
}

export function getAutoCacheCount(): number {
  const db = getDb();
  const row = db.getFirstSync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM song_cache WHERE cacheType = 'auto'",
  );
  return row?.count ?? 0;
}

export function getScrobbleMinDuration(): number {
  const val = getSyncMeta("scrobble_min_duration");
  if (!val) return DEFAULT_SCROBBLE_MIN_DURATION;
  const parsed = parseInt(val, 10);
  return isNaN(parsed) || parsed < 10 ? DEFAULT_SCROBBLE_MIN_DURATION : parsed;
}

export function setScrobbleMinDuration(seconds: number): void {
  setSyncMeta("scrobble_min_duration", String(Math.max(10, Math.round(seconds))));
}

export function getScrobbleMinPercent(): number {
  const val = getSyncMeta("scrobble_min_percent");
  if (!val) return DEFAULT_SCROBBLE_MIN_PERCENT;
  const parsed = parseInt(val, 10);
  return isNaN(parsed) || parsed < 5 || parsed > 100
    ? DEFAULT_SCROBBLE_MIN_PERCENT
    : parsed;
}

export function setScrobbleMinPercent(percent: number): void {
  setSyncMeta(
    "scrobble_min_percent",
    String(Math.min(100, Math.max(5, Math.round(percent)))),
  );
}

export function getKeepPlayingOnAppDismissed(): boolean {
  const val = getSyncMeta("keep_playing_on_app_dismissed");
  if (val === null) {
    return false;
  }
  return val === "true";
}

export function setKeepPlayingOnAppDismissed(enabled: boolean): void {
  setSyncMeta("keep_playing_on_app_dismissed", String(enabled));
}

export function getHapticsEnabled(): boolean {
  const val = getSyncMeta("haptics_enabled");
  if (val === null) {
    return true;
  }
  return val === "true";
}

export function setHapticsEnabled(enabled: boolean): void {
  setSyncMeta("haptics_enabled", String(enabled));
}

export function getDownloadWifiOnlySetting(): boolean {
  const val = getSyncMeta("download_wifi_only");
  if (val === null) {
    return false;
  }
  return val === "true";
}

export function setDownloadWifiOnlySetting(enabled: boolean): void {
  setSyncMeta("download_wifi_only", String(enabled));
}

export function getManualOfflineModeSetting(): boolean {
  const val = getSyncMeta("manual_offline_mode");
  if (val === null) {
    return false;
  }
  return val === "true";
}

export function setManualOfflineModeSetting(enabled: boolean): void {
  setSyncMeta("manual_offline_mode", String(enabled));
}

export function getPlaybackSpeedSetting(): number {
  const val = getSyncMeta("playback_speed");
  if (val === null) {
    return 1.0;
  }
  const parsed = parseFloat(val);
  return isNaN(parsed) || parsed <= 0 ? 1.0 : parsed;
}

export function setPlaybackSpeedSetting(speed: number): void {
  setSyncMeta("playback_speed", String(speed));
}

function escapeLike(str: string): string {
  return str.replace(/[%_\\]/g, "\\$0");
}

export function searchSongs(query: string, limit: number = 50): Child[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const db = getDb();
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const escapedTrimmed = escapeLike(trimmed);

  // Exact substring & prefix patterns for ranking
  const prefixPattern = `${escapedTrimmed}%`;
  const substringPattern = `%${escapedTrimmed}%`;

  const tokenClauses: string[] = [];
  const queryParams: (string | number)[] = [];

  for (const token of tokens) {
    const escapedToken = `%${escapeLike(token)}%`;
    tokenClauses.push(
      "(title LIKE ? ESCAPE '\\' OR artist LIKE ? ESCAPE '\\' OR album LIKE ? ESCAPE '\\')",
    );
    queryParams.push(escapedToken, escapedToken, escapedToken);
  }

  let whereClause = tokenClauses.join(" AND ");

  // If single token with length >= 2 and <= 15, also include fuzzy character sequence match
  if (tokens.length === 1 && tokens[0].length >= 2 && tokens[0].length <= 15) {
    const clean = tokens[0].replace(/[^a-zA-Z0-9]/g, "");
    if (clean.length >= 2) {
      const fuzzyPattern = `%${clean.split("").map(escapeLike).join("%")}%`;
      whereClause = `(${whereClause}) OR (title LIKE ? ESCAPE '\\' OR artist LIKE ? ESCAPE '\\' OR album LIKE ? ESCAPE '\\')`;
      queryParams.push(fuzzyPattern, fuzzyPattern, fuzzyPattern);
    }
  }

  const sql = `
    SELECT * FROM songs
    WHERE ${whereClause}
    ORDER BY
      CASE
        WHEN title LIKE ? ESCAPE '\\' THEN 1
        WHEN title LIKE ? ESCAPE '\\' THEN 2
        WHEN artist LIKE ? ESCAPE '\\' THEN 3
        WHEN album LIKE ? ESCAPE '\\' THEN 4
        ELSE 5
      END,
      title COLLATE NOCASE ASC
    LIMIT ?
  `;

  queryParams.push(
    prefixPattern,
    substringPattern,
    substringPattern,
    substringPattern,
    limit,
  );

  return db.getAllSync<Child>(sql, queryParams);
}

export function searchStarredSongs(query: string, limit: number = 50): Child[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const db = getDb();
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const escapedTrimmed = escapeLike(trimmed);

  // Exact substring & prefix patterns for ranking
  const prefixPattern = `${escapedTrimmed}%`;
  const substringPattern = `%${escapedTrimmed}%`;

  const tokenClauses: string[] = [];
  const queryParams: (string | number)[] = [];

  for (const token of tokens) {
    const escapedToken = `%${escapeLike(token)}%`;
    tokenClauses.push(
      "(title LIKE ? ESCAPE '\\' OR artist LIKE ? ESCAPE '\\' OR album LIKE ? ESCAPE '\\')",
    );
    queryParams.push(escapedToken, escapedToken, escapedToken);
  }

  let whereClause = tokenClauses.join(" AND ");

  // If single token with length >= 2 and <= 15, also include fuzzy character sequence match
  if (tokens.length === 1 && tokens[0].length >= 2 && tokens[0].length <= 15) {
    const clean = tokens[0].replace(/[^a-zA-Z0-9]/g, "");
    if (clean.length >= 2) {
      const fuzzyPattern = `%${clean.split("").map(escapeLike).join("%")}%`;
      whereClause = `(${whereClause}) OR (title LIKE ? ESCAPE '\\' OR artist LIKE ? ESCAPE '\\' OR album LIKE ? ESCAPE '\\')`;
      queryParams.push(fuzzyPattern, fuzzyPattern, fuzzyPattern);
    }
  }

  const sql = `
    SELECT * FROM songs
    WHERE (${whereClause}) AND starred IS NOT NULL AND starred != ''
    ORDER BY
      CASE
        WHEN title LIKE ? ESCAPE '\\' THEN 1
        WHEN title LIKE ? ESCAPE '\\' THEN 2
        WHEN artist LIKE ? ESCAPE '\\' THEN 3
        WHEN album LIKE ? ESCAPE '\\' THEN 4
        ELSE 5
      END,
      title COLLATE NOCASE ASC
    LIMIT ?
  `;

  queryParams.push(
    prefixPattern,
    substringPattern,
    substringPattern,
    substringPattern,
    limit,
  );

  return db.getAllSync<Child>(sql, queryParams);
}

export function searchCachedSongs(query: string, limit: number = 50): Child[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const db = getDb();
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const escapedTrimmed = escapeLike(trimmed);

  // Exact substring & prefix patterns for ranking
  const prefixPattern = `${escapedTrimmed}%`;
  const substringPattern = `%${escapedTrimmed}%`;

  const tokenClauses: string[] = [];
  const queryParams: (string | number)[] = [];

  for (const token of tokens) {
    const escapedToken = `%${escapeLike(token)}%`;
    tokenClauses.push(
      "(s.title LIKE ? ESCAPE '\\' OR s.artist LIKE ? ESCAPE '\\' OR s.album LIKE ? ESCAPE '\\')",
    );
    queryParams.push(escapedToken, escapedToken, escapedToken);
  }

  let whereClause = tokenClauses.join(" AND ");

  // If single token with length >= 2 and <= 15, also include fuzzy character sequence match
  if (tokens.length === 1 && tokens[0].length >= 2 && tokens[0].length <= 15) {
    const clean = tokens[0].replace(/[^a-zA-Z0-9]/g, "");
    if (clean.length >= 2) {
      const fuzzyPattern = `%${clean.split("").map(escapeLike).join("%")}%`;
      whereClause = `(${whereClause}) OR (s.title LIKE ? ESCAPE '\\' OR s.artist LIKE ? ESCAPE '\\' OR s.album LIKE ? ESCAPE '\\')`;
      queryParams.push(fuzzyPattern, fuzzyPattern, fuzzyPattern);
    }
  }

  const sql = `
    SELECT s.* FROM songs s
    INNER JOIN song_cache sc ON s.id = sc.songId
    WHERE ${whereClause}
    ORDER BY
      CASE
        WHEN s.title LIKE ? ESCAPE '\\' THEN 1
        WHEN s.title LIKE ? ESCAPE '\\' THEN 2
        WHEN s.artist LIKE ? ESCAPE '\\' THEN 3
        WHEN s.album LIKE ? ESCAPE '\\' THEN 4
        ELSE 5
      END,
      s.title COLLATE NOCASE ASC
    LIMIT ?
  `;

  queryParams.push(
    prefixPattern,
    substringPattern,
    substringPattern,
    substringPattern,
    limit,
  );

  return db.getAllSync<Child>(sql, queryParams);
}

export function searchAlbums(query: string, limit: number = 20): AlbumID3[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const db = getDb();
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const escapedTrimmed = escapeLike(trimmed);

  const prefixPattern = `${escapedTrimmed}%`;
  const substringPattern = `%${escapedTrimmed}%`;

  const tokenClauses: string[] = [];
  const queryParams: (string | number)[] = [];

  for (const token of tokens) {
    const escapedToken = `%${escapeLike(token)}%`;
    tokenClauses.push("(name LIKE ? ESCAPE '\\' OR artist LIKE ? ESCAPE '\\')");
    queryParams.push(escapedToken, escapedToken);
  }

  let whereClause = tokenClauses.join(" AND ");

  if (tokens.length === 1 && tokens[0].length >= 2 && tokens[0].length <= 15) {
    const clean = tokens[0].replace(/[^a-zA-Z0-9]/g, "");
    if (clean.length >= 2) {
      const fuzzyPattern = `%${clean.split("").map(escapeLike).join("%")}%`;
      whereClause = `(${whereClause}) OR (name LIKE ? ESCAPE '\\' OR artist LIKE ? ESCAPE '\\')`;
      queryParams.push(fuzzyPattern, fuzzyPattern);
    }
  }

  const sql = `
    SELECT * FROM albums
    WHERE ${whereClause}
    ORDER BY
      CASE
        WHEN name LIKE ? ESCAPE '\\' THEN 1
        WHEN name LIKE ? ESCAPE '\\' THEN 2
        WHEN artist LIKE ? ESCAPE '\\' THEN 3
        ELSE 4
      END,
      name COLLATE NOCASE ASC
    LIMIT ?
  `;

  queryParams.push(prefixPattern, substringPattern, substringPattern, limit);

  return db.getAllSync<AlbumID3>(sql, queryParams);
}

export function searchStarredAlbums(query: string, limit: number = 20): AlbumID3[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const db = getDb();
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const escapedTrimmed = escapeLike(trimmed);

  const prefixPattern = `${escapedTrimmed}%`;
  const substringPattern = `%${escapedTrimmed}%`;

  const tokenClauses: string[] = [];
  const queryParams: (string | number)[] = [];

  for (const token of tokens) {
    const escapedToken = `%${escapeLike(token)}%`;
    tokenClauses.push("(name LIKE ? ESCAPE '\\' OR artist LIKE ? ESCAPE '\\')");
    queryParams.push(escapedToken, escapedToken);
  }

  let whereClause = tokenClauses.join(" AND ");

  if (tokens.length === 1 && tokens[0].length >= 2 && tokens[0].length <= 15) {
    const clean = tokens[0].replace(/[^a-zA-Z0-9]/g, "");
    if (clean.length >= 2) {
      const fuzzyPattern = `%${clean.split("").map(escapeLike).join("%")}%`;
      whereClause = `(${whereClause}) OR (name LIKE ? ESCAPE '\\' OR artist LIKE ? ESCAPE '\\')`;
      queryParams.push(fuzzyPattern, fuzzyPattern);
    }
  }

  const sql = `
    SELECT * FROM albums
    WHERE (${whereClause}) AND starred IS NOT NULL AND starred != ''
    ORDER BY
      CASE
        WHEN name LIKE ? ESCAPE '\\' THEN 1
        WHEN name LIKE ? ESCAPE '\\' THEN 2
        WHEN artist LIKE ? ESCAPE '\\' THEN 3
        ELSE 4
      END,
      name COLLATE NOCASE ASC
    LIMIT ?
  `;

  queryParams.push(prefixPattern, substringPattern, substringPattern, limit);

  return db.getAllSync<AlbumID3>(sql, queryParams);
}

export function searchCachedAlbums(query: string, limit: number = 20): AlbumID3[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const db = getDb();
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const escapedTrimmed = escapeLike(trimmed);

  const prefixPattern = `${escapedTrimmed}%`;
  const substringPattern = `%${escapedTrimmed}%`;

  const tokenClauses: string[] = [];
  const queryParams: (string | number)[] = [];

  for (const token of tokens) {
    const escapedToken = `%${escapeLike(token)}%`;
    tokenClauses.push("(a.name LIKE ? ESCAPE '\\' OR a.artist LIKE ? ESCAPE '\\')");
    queryParams.push(escapedToken, escapedToken);
  }

  let whereClause = tokenClauses.join(" AND ");

  if (tokens.length === 1 && tokens[0].length >= 2 && tokens[0].length <= 15) {
    const clean = tokens[0].replace(/[^a-zA-Z0-9]/g, "");
    if (clean.length >= 2) {
      const fuzzyPattern = `%${clean.split("").map(escapeLike).join("%")}%`;
      whereClause = `(${whereClause}) OR (a.name LIKE ? ESCAPE '\\' OR a.artist LIKE ? ESCAPE '\\')`;
      queryParams.push(fuzzyPattern, fuzzyPattern);
    }
  }

  const sql = `
    SELECT DISTINCT a.* FROM albums a
    INNER JOIN songs s ON (s.albumId = a.id OR (s.albumId IS NULL AND s.album = a.name COLLATE NOCASE))
    INNER JOIN song_cache sc ON s.id = sc.songId
    WHERE ${whereClause}
    ORDER BY
      CASE
        WHEN a.name LIKE ? ESCAPE '\\' THEN 1
        WHEN a.name LIKE ? ESCAPE '\\' THEN 2
        WHEN a.artist LIKE ? ESCAPE '\\' THEN 3
        ELSE 4
      END,
      a.name COLLATE NOCASE ASC
    LIMIT ?
  `;

  queryParams.push(prefixPattern, substringPattern, substringPattern, limit);

  return db.getAllSync<AlbumID3>(sql, queryParams);
}

export function searchArtists(query: string, limit: number = 20): ArtistID3[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const db = getDb();
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const escapedTrimmed = escapeLike(trimmed);

  const prefixPattern = `${escapedTrimmed}%`;
  const substringPattern = `%${escapedTrimmed}%`;

  const tokenClauses: string[] = [];
  const queryParams: (string | number)[] = [];

  for (const token of tokens) {
    const escapedToken = `%${escapeLike(token)}%`;
    tokenClauses.push("name LIKE ? ESCAPE '\\'");
    queryParams.push(escapedToken);
  }

  let whereClause = tokenClauses.join(" AND ");

  if (tokens.length === 1 && tokens[0].length >= 2 && tokens[0].length <= 15) {
    const clean = tokens[0].replace(/[^a-zA-Z0-9]/g, "");
    if (clean.length >= 2) {
      const fuzzyPattern = `%${clean.split("").map(escapeLike).join("%")}%`;
      whereClause = `(${whereClause}) OR (name LIKE ? ESCAPE '\\')`;
      queryParams.push(fuzzyPattern);
    }
  }

  const sql = `
    SELECT * FROM artists
    WHERE ${whereClause}
    ORDER BY
      CASE
        WHEN name LIKE ? ESCAPE '\\' THEN 1
        WHEN name LIKE ? ESCAPE '\\' THEN 2
        ELSE 3
      END,
      name COLLATE NOCASE ASC
    LIMIT ?
  `;

  queryParams.push(prefixPattern, substringPattern, limit);

  return db.getAllSync<ArtistID3>(sql, queryParams);
}

export function searchStarredArtists(query: string, limit: number = 20): ArtistID3[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const db = getDb();
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const escapedTrimmed = escapeLike(trimmed);

  const prefixPattern = `${escapedTrimmed}%`;
  const substringPattern = `%${escapedTrimmed}%`;

  const tokenClauses: string[] = [];
  const queryParams: (string | number)[] = [];

  for (const token of tokens) {
    const escapedToken = `%${escapeLike(token)}%`;
    tokenClauses.push("name LIKE ? ESCAPE '\\'");
    queryParams.push(escapedToken);
  }

  let whereClause = tokenClauses.join(" AND ");

  if (tokens.length === 1 && tokens[0].length >= 2 && tokens[0].length <= 15) {
    const clean = tokens[0].replace(/[^a-zA-Z0-9]/g, "");
    if (clean.length >= 2) {
      const fuzzyPattern = `%${clean.split("").map(escapeLike).join("%")}%`;
      whereClause = `(${whereClause}) OR (name LIKE ? ESCAPE '\\')`;
      queryParams.push(fuzzyPattern);
    }
  }

  const sql = `
    SELECT * FROM artists
    WHERE (${whereClause}) AND starred IS NOT NULL AND starred != ''
    ORDER BY
      CASE
        WHEN name LIKE ? ESCAPE '\\' THEN 1
        WHEN name LIKE ? ESCAPE '\\' THEN 2
        ELSE 3
      END,
      name COLLATE NOCASE ASC
    LIMIT ?
  `;

  queryParams.push(prefixPattern, substringPattern, limit);

  return db.getAllSync<ArtistID3>(sql, queryParams);
}

export function searchCachedArtists(query: string, limit: number = 20): ArtistID3[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const db = getDb();
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const escapedTrimmed = escapeLike(trimmed);

  const prefixPattern = `${escapedTrimmed}%`;
  const substringPattern = `%${escapedTrimmed}%`;

  const tokenClauses: string[] = [];
  const queryParams: (string | number)[] = [];

  for (const token of tokens) {
    const escapedToken = `%${escapeLike(token)}%`;
    tokenClauses.push("ar.name LIKE ? ESCAPE '\\'");
    queryParams.push(escapedToken);
  }

  let whereClause = tokenClauses.join(" AND ");

  if (tokens.length === 1 && tokens[0].length >= 2 && tokens[0].length <= 15) {
    const clean = tokens[0].replace(/[^a-zA-Z0-9]/g, "");
    if (clean.length >= 2) {
      const fuzzyPattern = `%${clean.split("").map(escapeLike).join("%")}%`;
      whereClause = `(${whereClause}) OR (ar.name LIKE ? ESCAPE '\\')`;
      queryParams.push(fuzzyPattern);
    }
  }

  const sql = `
    SELECT DISTINCT ar.* FROM artists ar
    INNER JOIN songs s ON (s.artistId = ar.id OR (s.artistId IS NULL AND s.artist = ar.name COLLATE NOCASE))
    INNER JOIN song_cache sc ON s.id = sc.songId
    WHERE ${whereClause}
    ORDER BY
      CASE
        WHEN ar.name LIKE ? ESCAPE '\\' THEN 1
        WHEN ar.name LIKE ? ESCAPE '\\' THEN 2
        ELSE 3
      END,
      ar.name COLLATE NOCASE ASC
    LIMIT ?
  `;

  queryParams.push(prefixPattern, substringPattern, limit);

  return db.getAllSync<ArtistID3>(sql, queryParams);
}

export function searchPlaylists(
  query: string,
  limit: number = 20,
  cachedOnly: boolean = false,
): Playlist[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const db = getDb();
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const escapedTrimmed = escapeLike(trimmed);

  const prefixPattern = `${escapedTrimmed}%`;
  const substringPattern = `%${escapedTrimmed}%`;

  const tokenClauses: string[] = [];
  const queryParams: (string | number)[] = [];

  for (const token of tokens) {
    const escapedToken = `%${escapeLike(token)}%`;
    tokenClauses.push("name LIKE ? ESCAPE '\\'");
    queryParams.push(escapedToken);
  }

  let whereClause = tokenClauses.join(" AND ");

  if (tokens.length === 1 && tokens[0].length >= 2 && tokens[0].length <= 15) {
    const clean = tokens[0].replace(/[^a-zA-Z0-9]/g, "");
    if (clean.length >= 2) {
      const fuzzyPattern = `%${clean.split("").map(escapeLike).join("%")}%`;
      whereClause = `(${whereClause}) OR (name LIKE ? ESCAPE '\\')`;
      queryParams.push(fuzzyPattern);
    }
  }

  const cachedClause = cachedOnly ? `AND ${CACHED_PLAYLIST_EXISTS_SQL}` : "";
  const sql = `
    SELECT * FROM playlists
    WHERE (${whereClause}) ${cachedClause}
    ORDER BY
      CASE
        WHEN name LIKE ? ESCAPE '\\' THEN 1
        WHEN name LIKE ? ESCAPE '\\' THEN 2
        ELSE 3
      END,
      name COLLATE NOCASE ASC
    LIMIT ?
  `;

  queryParams.push(prefixPattern, substringPattern, limit);

  return db.getAllSync<any>(sql, queryParams).map(mapPlaylistRow);
}

export interface PersistedPlayerSession {
  queue: Child[];
  currentIndex: number;
  position: number;
  repeatMode: "off" | "one" | "all";
  shuffle?: boolean;
  originalQueue?: Child[];
  updatedAt: string;
}

export function savePlayerSession(session: PersistedPlayerSession): void {
  const db = getDb();
  db.runSync(
    `INSERT INTO player_session (id, queueJson, currentIndex, position, repeatMode, shuffle, originalQueueJson, updatedAt)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       queueJson = excluded.queueJson,
       currentIndex = excluded.currentIndex,
       position = excluded.position,
       repeatMode = excluded.repeatMode,
       shuffle = excluded.shuffle,
       originalQueueJson = excluded.originalQueueJson,
       updatedAt = excluded.updatedAt`,
    [
      JSON.stringify(session.queue),
      session.currentIndex,
      session.position,
      session.repeatMode,
      session.shuffle ? 1 : 0,
      session.originalQueue ? JSON.stringify(session.originalQueue) : null,
      session.updatedAt,
    ],
  );
}

export function getPlayerSession(): PersistedPlayerSession | null {
  const db = getDb();
  const row = db.getFirstSync<{
    queueJson: string;
    currentIndex: number;
    position: number;
    repeatMode: string;
    shuffle?: number | null;
    originalQueueJson?: string | null;
    updatedAt: string;
  }>(
    "SELECT queueJson, currentIndex, position, repeatMode, shuffle, originalQueueJson, updatedAt FROM player_session WHERE id = 1",
  );

  if (!row) return null;

  try {
    const queue = JSON.parse(row.queueJson) as Child[];
    const repeatMode =
      row.repeatMode === "one" || row.repeatMode === "all"
        ? row.repeatMode
        : "off";
    let originalQueue: Child[] | undefined = undefined;
    if (row.originalQueueJson) {
      try {
        originalQueue = JSON.parse(row.originalQueueJson) as Child[];
      } catch (error) {
        console.error("failed to parse originalQueueJson:", error);
      }
    }
    return {
      queue,
      currentIndex: row.currentIndex,
      position: row.position,
      repeatMode,
      shuffle: Boolean(row.shuffle),
      originalQueue,
      updatedAt: row.updatedAt,
    };
  } catch (err) {
    console.error("failed to parse player session queueJson:", err);
    return null;
  }
}

export function clearPlayerSession(): void {
  const db = getDb();
  db.runSync("DELETE FROM player_session WHERE id = 1");
}

export function addPendingScrobble(songId: string, timestamp?: number): void {
  const db = getDb();
  const now = Date.now();
  const ts = timestamp ?? now;
  db.runSync(
    "INSERT INTO pending_scrobbles (song_id, timestamp, attempts, created_at) VALUES (?, ?, ?, ?)",
    [songId, ts, 0, now],
  );
}

export function getPendingScrobbles(): PendingScrobble[] {
  const db = getDb();
  const rows = db.getAllSync<{
    id: number;
    song_id: string;
    timestamp: number;
    attempts: number;
    created_at: number;
  }>(
    "SELECT id, song_id, timestamp, attempts, created_at FROM pending_scrobbles ORDER BY created_at ASC",
  );

  return rows.map((r) => ({
    id: r.id,
    songId: r.song_id,
    timestamp: r.timestamp,
    attempts: r.attempts,
    createdAt: r.created_at,
  }));
}

export function removePendingScrobble(id: number): void {
  const db = getDb();
  db.runSync("DELETE FROM pending_scrobbles WHERE id = ?", [id]);
}

export function incrementPendingScrobbleAttempts(id: number): void {
  const db = getDb();
  db.runSync(
    "UPDATE pending_scrobbles SET attempts = attempts + 1 WHERE id = ?",
    [id],
  );
}

export function getPendingScrobblesCount(): number {
  const db = getDb();
  const row = db.getFirstSync<{ count: number }>(
    "SELECT COUNT(*) as count FROM pending_scrobbles",
  );
  return row?.count ?? 0;
}

export function clearPendingScrobbles(): void {
  const db = getDb();
  db.runSync("DELETE FROM pending_scrobbles");
}

export function addPendingMutation(
  type: MutationType,
  payload: MutationPayload,
  createdAt: number = Date.now(),
): void {
  const db = getDb();
  db.runSync(
    "INSERT INTO pending_mutations (type, payload_json, attempts, created_at) VALUES (?, ?, ?, ?)",
    [type, JSON.stringify(payload), 0, createdAt],
  );
}

export function getPendingMutations(): PendingMutation[] {
  const db = getDb();
  const rows = db.getAllSync<{
    id: number;
    type: MutationType;
    payload_json: string;
    attempts: number;
    created_at: number;
  }>(
    "SELECT id, type, payload_json, attempts, created_at FROM pending_mutations ORDER BY created_at ASC, id ASC",
  );

  return rows.map((r) => {
    let payload: MutationPayload = {};
    try {
      payload = JSON.parse(r.payload_json) as MutationPayload;
    } catch (error) {
      console.error("failed to parse pending mutation payload_json:", {
        mutationId: r.id,
        type: r.type,
        error,
      });
      payload = {};
    }
    return {
      id: r.id,
      type: r.type,
      payload,
      attempts: r.attempts,
      createdAt: r.created_at,
    };
  });
}

export function removePendingMutation(id: number): void {
  const db = getDb();
  db.runSync("DELETE FROM pending_mutations WHERE id = ?", [id]);
}

export function incrementPendingMutationAttempts(id: number): void {
  const db = getDb();
  db.runSync(
    "UPDATE pending_mutations SET attempts = attempts + 1 WHERE id = ?",
    [id],
  );
}

export function getPendingMutationsCount(): number {
  const db = getDb();
  const row = db.getFirstSync<{ count: number }>(
    "SELECT COUNT(*) as count FROM pending_mutations",
  );
  return row?.count ?? 0;
}

export function clearPendingMutations(): void {
  const db = getDb();
  db.runSync("DELETE FROM pending_mutations");
}

export function appendSongToPlaylistLocal(
  playlistId: string,
  songId: string,
): void {
  const db = getDb();
  db.withTransactionSync(() => {
    const existing = db.getFirstSync<{ songId: string }>(
      "SELECT songId FROM playlist_songs WHERE playlistId = ? AND songId = ? LIMIT 1",
      [playlistId, songId],
    );
    if (existing) return;

    const maxPosRow = db.getFirstSync<{ maxPos: number | null }>(
      "SELECT MAX(position) AS maxPos FROM playlist_songs WHERE playlistId = ?",
      [playlistId],
    );
    const nextPos = (maxPosRow?.maxPos ?? -1) + 1;
    db.runSync(
      "INSERT INTO playlist_songs (playlistId, position, songId) VALUES (?, ?, ?)",
      [playlistId, nextPos, songId],
    );
    db.runSync(
      "UPDATE playlists SET songCount = COALESCE(songCount, 0) + 1 WHERE id = ?",
      [playlistId],
    );
  });
}

export function enqueuePendingDownload(songId: string): void {
  const db = getDb();
  const createdAt = new Date().toISOString();
  db.runSync(
    "INSERT OR IGNORE INTO download_queue (songId, status, createdAt) VALUES (?, 'pending', ?)",
    [songId, createdAt],
  );
}

export function getNextPendingDownload(): string | null {
  const db = getDb();
  const row = db.getFirstSync<{ songId: string }>(
    "SELECT songId FROM download_queue WHERE status = 'pending' ORDER BY rowid ASC LIMIT 1",
  );
  return row?.songId ?? null;
}

export function markDownloadActive(songId: string): void {
  const db = getDb();
  db.runSync("UPDATE download_queue SET status = 'active' WHERE songId = ?", [
    songId,
  ]);
}

export function removeFromDownloadQueue(songId: string): void {
  const db = getDb();
  db.runSync("DELETE FROM download_queue WHERE songId = ?", [songId]);
}

export function getDownloadQueueState(): DownloadQueueState {
  const db = getDb();
  const rows = db.getAllSync<{ songId: string; status: DownloadQueueStatus }>(
    "SELECT songId, status FROM download_queue ORDER BY rowid ASC",
  );
  const pending: string[] = [];
  let active: string | null = null;
  for (const row of rows) {
    if (row.status === "active") {
      if (!active) {
        active = row.songId;
      }
    } else if (row.status === "pending") {
      pending.push(row.songId);
    }
  }
  return { pending, active };
}

export function revertActiveDownloadsToPending(): string[] {
  const db = getDb();
  const rows = db.getAllSync<{ songId: string }>(
    "SELECT songId FROM download_queue WHERE status = 'active'",
  );
  const songIds = rows.map((r) => r.songId);
  if (songIds.length > 0) {
    db.runSync(
      "UPDATE download_queue SET status = 'pending' WHERE status = 'active'",
    );
  }
  return songIds;
}

export function addQueueRequester(songId: string, sourceKey: string): void {
  const db = getDb();
  db.runSync(
    "INSERT OR IGNORE INTO download_queue_requesters (songId, sourceKey) VALUES (?, ?)",
    [songId, sourceKey],
  );
}

export function removeQueueRequester(songId: string, sourceKey: string): void {
  const db = getDb();
  db.runSync(
    "DELETE FROM download_queue_requesters WHERE songId = ? AND sourceKey = ?",
    [songId, sourceKey],
  );
}

export function getQueueRequesterCount(songId: string): number {
  const db = getDb();
  const row = db.getFirstSync<{ count: number }>(
    "SELECT COUNT(*) as count FROM download_queue_requesters WHERE songId = ?",
    [songId],
  );
  return row?.count ?? 0;
}

export function getRequestersForSource(sourceKey: string): string[] {
  const db = getDb();
  const rows = db.getAllSync<{ songId: string }>(
    "SELECT songId FROM download_queue_requesters WHERE sourceKey = ? ORDER BY rowid ASC",
    [sourceKey],
  );
  return rows.map((r) => r.songId);
}

export function clearAllRequestersForSong(songId: string): void {
  const db = getDb();
  db.runSync("DELETE FROM download_queue_requesters WHERE songId = ?", [
    songId,
  ]);
}

export function getLyricsCacheEntrySync(
  songId: string,
  source: LyricsSource = "server",
): LyricsCacheRow | null {
  const db = getDb();
  const row = db.getFirstSync<LyricsCacheRow>(
    "SELECT * FROM lyrics_cache WHERE songId = ? AND source = ?",
    [songId, source],
  );
  return row ?? null;
}

export function upsertLyricsCacheEntry(entry: {
  songId: string;
  source: LyricsSource;
  status: LyricsCacheStatus;
  synced?: boolean | number;
  lang?: string | null;
  offsetMs?: number | null;
  linesJson?: string | null;
  fetchedAt?: number;
}): void {
  const db = getDb();
  const syncedVal = entry.synced ? 1 : 0;
  const langVal = entry.lang ?? null;
  const offsetVal = typeof entry.offsetMs === "number" ? entry.offsetMs : null;
  const linesVal = entry.linesJson ?? null;
  const fetchedAtVal = entry.fetchedAt ?? Date.now();

  db.runSync(
    `INSERT INTO lyrics_cache (
      songId, source, status, synced, lang, offsetMs, linesJson, fetchedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(songId, source) DO UPDATE SET
      status = excluded.status,
      synced = excluded.synced,
      lang = excluded.lang,
      offsetMs = excluded.offsetMs,
      linesJson = excluded.linesJson,
      fetchedAt = excluded.fetchedAt;`,
    [
      entry.songId,
      entry.source,
      entry.status,
      syncedVal,
      langVal,
      offsetVal,
      linesVal,
      fetchedAtVal,
    ],
  );
}

export function deleteLyricsCacheForSong(songId: string): void {
  const db = getDb();
  db.runSync("DELETE FROM lyrics_cache WHERE songId = ?", [songId]);
}

export function clearLyricsCache(): void {
  const db = getDb();
  db.runSync("DELETE FROM lyrics_cache");
}

export function getLyricsModeSetting(): LyricsMode {
  const val = getSyncMeta("lyrics_mode");
  if (val === "file_first" || val === "online_first" || val === "file_only") {
    return val;
  }
  return DEFAULT_LYRICS_MODE;
}

export function setLyricsModeSetting(mode: LyricsMode): void {
  setSyncMeta("lyrics_mode", mode);
}

const VALID_FONT_FAMILIES: readonly FontFamilyKey[] = [
  "system",
  "inter",
  "roboto",
  "poppins",
  "outfit",
  "plus_jakarta_sans",
];

export function getFontFamilySetting(): FontFamilyKey {
  const val = getSyncMeta("font_family");
  if (val && (VALID_FONT_FAMILIES as readonly string[]).includes(val)) {
    return val as FontFamilyKey;
  }
  return "system";
}

export function setFontFamilySetting(fontFamily: FontFamilyKey): void {
  setSyncMeta("font_family", fontFamily);
}

export function getRecentSearches(limit: number = 20): string[] {
  const db = getDb();
  const rows = db.getAllSync<{ query: string }>(
    "SELECT query FROM recent_searches ORDER BY timestamp DESC LIMIT ?",
    [limit],
  );
  return rows.map((r) => r.query);
}

export function addRecentSearch(query: string): void {
  const trimmed = query.trim();
  if (!trimmed) return;

  const db = getDb();
  db.runSync(
    `INSERT INTO recent_searches (query, timestamp) VALUES (?, ?)
     ON CONFLICT(query) DO UPDATE SET timestamp = excluded.timestamp, query = excluded.query`,
    [trimmed, Date.now()],
  );

  db.runSync(
    `DELETE FROM recent_searches WHERE id NOT IN (
       SELECT id FROM recent_searches ORDER BY timestamp DESC LIMIT 50
     )`,
  );
}

export function removeRecentSearch(query: string): void {
  const db = getDb();
  db.runSync("DELETE FROM recent_searches WHERE query = ?", [query]);
}

export function clearRecentSearches(): void {
  const db = getDb();
  db.runSync("DELETE FROM recent_searches");
}

export const EVENT_LOG_DEFAULT_MAX_ROWS = 500;

export function insertEventLog(
  entry: {
    timestamp: number;
    level: EventLogLevel;
    tag: string;
    message: string;
    details?: string | null;
  },
  maxRows: number = EVENT_LOG_DEFAULT_MAX_ROWS,
): number {
  const db = getDb();
  const result = db.runSync(
    `INSERT INTO event_logs (timestamp, level, tag, message, details)
     VALUES (?, ?, ?, ?, ?)`,
    [
      entry.timestamp,
      entry.level,
      entry.tag,
      entry.message,
      entry.details ?? null,
    ],
  );

  if (maxRows > 0) {
    db.runSync(
      `DELETE FROM event_logs WHERE id NOT IN (
         SELECT id FROM event_logs ORDER BY timestamp DESC, id DESC LIMIT ?
       )`,
      [maxRows],
    );
  }

  return Number(result.lastInsertRowId);
}

export function getEventLogs(options?: {
  level?: EventLogLevel;
  search?: string;
  limit?: number;
}): EventLogEntry[] {
  const db = getDb();
  const clauses: string[] = [];
  const params: (string | number)[] = [];

  if (options?.level) {
    clauses.push("level = ?");
    params.push(options.level);
  }

  const search = options?.search?.trim();
  if (search) {
    const likePattern = `%${search}%`;
    clauses.push(
      "(message LIKE ? COLLATE NOCASE OR tag LIKE ? COLLATE NOCASE OR COALESCE(details, '') LIKE ? COLLATE NOCASE)",
    );
    params.push(likePattern, likePattern, likePattern);
  }

  const where = clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
  const limit = options?.limit ?? EVENT_LOG_DEFAULT_MAX_ROWS;
  params.push(limit);

  return db.getAllSync<EventLogEntry>(
    `SELECT id, timestamp, level, tag, message, details
     FROM event_logs${where}
     ORDER BY timestamp DESC, id DESC
     LIMIT ?`,
    params,
  );
}

export function getEventLogsCount(): number {
  const db = getDb();
  const row = db.getFirstSync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM event_logs",
  );
  return row?.count ?? 0;
}

export function clearEventLogs(): void {
  const db = getDb();
  db.runSync("DELETE FROM event_logs");
}

