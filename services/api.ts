import { Image } from "expo-image";
import * as SecureStore from "expo-secure-store";

import {
  addSyncCancelListener,
  startSyncForegroundService,
  stopSyncForegroundService,
  updateSyncProgress,
} from "@/modules/sync-service";
import { getCachedCoverArtUri } from "@/services/coverArtCache";
import { logError, logInfo, logWarning } from "@/services/eventLog";
import {
  appendSongToPlaylist,
  beginSyncStaging,
  clearSyncStaging,
  commitSyncStaging,
  copyPlaylistSongsToStaging,
  deletePlaylistById,
  getAlbumById,
  getAllPlaylists,
  getDb,
  getLocalCounts,
  getSongById,
  getSyncMeta,
  hasCachedPlaylistSongs,
  replacePlaylistSongs,
  updateAlbumPlayStats,
  updateSongPlayStats,
  upsertAlbumsBatch,
  upsertArtistsBatch,
  upsertPlaylistsBatch,
  upsertSongsBatch,
} from "@/services/db";
import {
  deleteSongFromCache,
  refreshCachedCoverArtForAllSongs,
} from "@/services/songCache";
import {
  AddSongToPlaylistsResult,
  AlbumID3,
  AlbumList2Type,
  AlbumWithSongsID3,
  ArtistInfo,
  CreatePlaylistParams,
  GetAlbumList2Params,
  PingResponse,
  Playlist,
  PlaylistWithEntries,
  RefreshPlayStatsResult,
  ScanStatus,
  ScrobbleParams,
  Search3Params,
  SearchResult3,
  ServerCredentials,
  ServerUrlItem,
  SetRatingParams,
  StarParams,
  StructuredLyrics,
  subsonicGetAlbumList2ResponseWrapperSchema,
  subsonicGetAlbumResponseWrapperSchema,
  subsonicGetArtistInfoResponseWrapperSchema,
  subsonicGetLyricsBySongIdResponseWrapperSchema,
  subsonicGetPlaylistResponseWrapperSchema,
  subsonicGetPlaylistsResponseWrapperSchema,
  subsonicGetScanStatusResponseWrapperSchema,
  subsonicPingResponseWrapperSchema,
  subsonicResponseWrapperSchema,
  subsonicSearch3ResponseWrapperSchema,
  SyncResult,
  UnstarParams,
  UpdatePlaylistParams,
} from "@/types";
import {
  APP_FULL_NAME,
  ARTWORK_SIZE_NATIVE,
  ARTWORK_SIZE_THUMBNAIL,
  ArtworkSize,
} from "@/utils/constants";
import { createAuthToken, generateSalt } from "@/utils/crypto";
import { isSmartPlaylist } from "@/utils/playlist";

function getRestBaseUrl(rawUrl: string): string {
  const cleanUrl = rawUrl.replace(/\/+$/, "");
  return `${cleanUrl}/rest`;
}

function buildDefaultParams(): string {
  const params = new URLSearchParams({
    f: "json",
  });

  return params.toString();
}

async function buildAuthParams(
  credentials: ServerCredentials,
): Promise<string> {
  const { username, password } = credentials;
  const salt = generateSalt(6);
  const token = await createAuthToken(password, salt);
  const subsonicVersion = await SecureStore.getItemAsync("subsonicVersion");
  if (!subsonicVersion) {
    throw new Error("unable to find subsonic version.");
  }
  const params = new URLSearchParams({
    u: username,
    t: token,
    s: salt,
    v: subsonicVersion,
    c: APP_FULL_NAME,
    f: "json",
  });

  return params.toString();
}

export async function getStoredCredentials(): Promise<ServerCredentials> {
  const serverUrl = await SecureStore.getItemAsync("serverUrl");
  const username = await SecureStore.getItemAsync("username");
  const password = await SecureStore.getItemAsync("password");

  if (!serverUrl || !username || !password) {
    throw new Error("missing stored credentials");
  }

  return { serverUrl, username, password };
}

export const DEFAULT_PING_TIMEOUT_MS = 4000;

export async function ping(
  serverUrl: string,
  timeoutMs: number = DEFAULT_PING_TIMEOUT_MS,
): Promise<PingResponse> {
  // supposed to be used during connect screen.
  // ignoring the status from response as that api needs username version and more.
  const restBase = getRestBaseUrl(serverUrl);
  const defaultQuery = buildDefaultParams();
  const url = `${restBase}/ping?${defaultQuery}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    throw new Error(`http error: ${response.status}`);
  }

  const data = await response.json();
  const parsed = subsonicPingResponseWrapperSchema.parse(data);
  const res = parsed["subsonic-response"];

  if (res.type !== "navidrome") {
    throw new Error("server is not navidrome compatible.");
  }

  return res;
}

export interface PingServerResult {
  candidate: ServerUrlItem;
  latencyMs: number;
  version: string;
  serverVersion?: string;
}

export async function pingFastestServer(
  candidates: ServerUrlItem[],
  timeoutMs: number = DEFAULT_PING_TIMEOUT_MS,
): Promise<PingServerResult> {
  if (candidates.length === 0) {
    throw new Error("no server urls provided");
  }

  if (candidates.length === 1) {
    const candidate = candidates[0];
    const start = Date.now();
    const res = await ping(candidate.url, timeoutMs);
    return {
      candidate,
      latencyMs: Date.now() - start,
      version: res.version,
      ...(res.serverVersion ? { serverVersion: res.serverVersion } : {}),
    };
  }

  const pingResults = await Promise.allSettled(
    candidates.map(async (candidate) => {
      const start = Date.now();
      const res = await ping(candidate.url, timeoutMs);
      return {
        candidate,
        latencyMs: Date.now() - start,
        version: res.version,
        ...(res.serverVersion ? { serverVersion: res.serverVersion } : {}),
      };
    }),
  );

  const successful = pingResults
    .filter(
      (r): r is PromiseFulfilledResult<PingServerResult> =>
        r.status === "fulfilled",
    )
    .map((r) => r.value)
    .sort((a, b) => a.latencyMs - b.latencyMs);

  if (successful.length === 0) {
    throw new Error("could not connect to any of the specified server urls");
  }

  return successful[0];
}

export async function login(credentials: ServerCredentials) {
  const restBase = getRestBaseUrl(credentials.serverUrl);
  const authQuery = await buildAuthParams(credentials);
  const url = `${restBase}/ping.view?${authQuery}`;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`http error: ${response.status}`);
  }

  const data = await response.json();
  console.log(data);
  const parsed = subsonicPingResponseWrapperSchema.parse(data);
  const res = parsed["subsonic-response"];

  if (res.status !== "ok") {
    throw new Error(res.error?.message || "login failed: invalid credentials");
  }

  return res;
}

type AuthStateListener = (isLoggedIn: boolean) => void;
const authStateListeners = new Set<AuthStateListener>();

export function subscribeAuthState(listener: AuthStateListener): () => void {
  authStateListeners.add(listener);
  return () => {
    authStateListeners.delete(listener);
  };
}

export function notifyAuthState(isLoggedIn: boolean): void {
  authStateListeners.forEach((listener) => {
    try {
      listener(isLoggedIn);
    } catch (e) {
      console.error("error in auth state listener:", e);
    }
  });
}

export type SyncStateListener = (isSyncing: boolean) => void;
const syncStateListeners = new Set<SyncStateListener>();
let _isSyncing = false;

export function isSyncInProgress(): boolean {
  return _isSyncing;
}

export function subscribeSyncState(listener: SyncStateListener): () => void {
  syncStateListeners.add(listener);
  return () => {
    syncStateListeners.delete(listener);
  };
}

function notifySyncState(isSyncing: boolean): void {
  _isSyncing = isSyncing;
  syncStateListeners.forEach((listener) => {
    try {
      listener(isSyncing);
    } catch (e) {
      console.error("error in sync state listener:", e);
    }
  });
}

export type PlayStatsListener = () => void;
const playStatsListeners = new Set<PlayStatsListener>();

export function subscribePlayStats(listener: PlayStatsListener): () => void {
  playStatsListeners.add(listener);
  return () => {
    playStatsListeners.delete(listener);
  };
}

export function notifyPlayStatsUpdated(): void {
  playStatsListeners.forEach((listener) => {
    try {
      listener();
    } catch (e) {
      console.error("error in play stats listener:", e);
    }
  });
}

export async function search3(params: Search3Params): Promise<SearchResult3> {
  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);

  const queryParams = new URLSearchParams();
  queryParams.append("query", params.query);

  if (params.artistCount !== undefined) {
    queryParams.append("artistCount", params.artistCount.toString());
  }
  if (params.artistOffset !== undefined) {
    queryParams.append("artistOffset", params.artistOffset.toString());
  }
  if (params.albumCount !== undefined) {
    queryParams.append("albumCount", params.albumCount.toString());
  }
  if (params.albumOffset !== undefined) {
    queryParams.append("albumOffset", params.albumOffset.toString());
  }
  if (params.songCount !== undefined) {
    queryParams.append("songCount", params.songCount.toString());
  }
  if (params.songOffset !== undefined) {
    queryParams.append("songOffset", params.songOffset.toString());
  }
  if (params.musicFolderId !== undefined) {
    queryParams.append("musicFolderId", params.musicFolderId);
  }

  const url = `${restBase}/search3.view?${authQuery}&${queryParams.toString()}`;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`http error: ${response.status}`);
  }

  const data = await response.json();
  const parsed = subsonicSearch3ResponseWrapperSchema.parse(data);
  const res = parsed["subsonic-response"];

  if (res.status !== "ok") {
    throw new Error(res.error?.message || "search failed");
  }

  return res.searchResult3 || {};
}

export async function getScanStatus(): Promise<ScanStatus> {
  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);
  const url = `${restBase}/getScanStatus.view?${authQuery}`;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`http error: ${response.status}`);
  }

  const data = await response.json();
  const parsed = subsonicGetScanStatusResponseWrapperSchema.parse(data);
  const res = parsed["subsonic-response"];

  if (res.status !== "ok") {
    throw new Error(res.error?.message || "failed to get scan status");
  }

  if (!res.scanStatus) {
    throw new Error("missing scan status in response");
  }

  return res.scanStatus;
}

export async function client_app_sync(
  force: boolean = false,
): Promise<SyncResult> {
  if (_isSyncing) {
    // a sync is already running — return current local counts optimistically
    const localCounts = getLocalCounts();
    return {
      synced: false,
      artistCount: localCounts.artistCount,
      albumCount: localCounts.albumCount,
      songCount: localCounts.songCount,
      playlistCount: localCounts.playlistCount,
      lastSyncedAt: getSyncMeta("lastSyncedAt") ?? undefined,
    };
  }

  notifySyncState(true);
  const syncStartedAt = Date.now();
  logInfo("sync", `library sync started (force=${force})`);
  startSyncForegroundService(
    "syncing library",
    "checking for updates...",
    0,
    0,
  );

  let isCancelled = false;
  const cancelSub = addSyncCancelListener(() => {
    isCancelled = true;
  });

  try {
    const scanStatus = await getScanStatus();

    let playStatsRefreshed = false;
    if (!force) {
      try {
        updateSyncProgress("syncing library", "refreshing play stats...", 0, 0);
        const statsRes = await refreshPlayStats();
        if (
          statsRes.refreshed &&
          (statsRes.albumsUpdated > 0 || statsRes.songsUpdated > 0)
        ) {
          playStatsRefreshed = true;
        }
      } catch (error) {
        console.error("failed to refresh play stats during sync:", error);
        logError("sync", "failed to refresh play stats during sync", error);
      }
    }

    const storedLastScan = getSyncMeta("lastScan");
    const currentLastScan = scanStatus.lastScan ?? "";
    const lastSyncedAt = getSyncMeta("lastSyncedAt");

    if (!force && scanStatus.scanning && lastSyncedAt) {
      const localCounts = getLocalCounts();
      logInfo("sync", "library sync skipped (server scan in progress)", {
        durationMs: Date.now() - syncStartedAt,
        playStatsRefreshed,
      });
      return {
        synced: false,
        playStatsRefreshed,
        artistCount: localCounts.artistCount,
        albumCount: localCounts.albumCount,
        songCount: localCounts.songCount,
        playlistCount: localCounts.playlistCount,
        lastScan: storedLastScan ?? undefined,
        lastSyncedAt,
      };
    }

    if (
      !force &&
      storedLastScan &&
      currentLastScan &&
      storedLastScan === currentLastScan
    ) {
      const localCounts = getLocalCounts();
      logInfo("sync", "library sync skipped (up to date)", {
        durationMs: Date.now() - syncStartedAt,
        playStatsRefreshed,
      });
      return {
        synced: false,
        playStatsRefreshed,
        artistCount: localCounts.artistCount,
        albumCount: localCounts.albumCount,
        songCount: localCounts.songCount,
        playlistCount: localCounts.playlistCount,
        lastScan: storedLastScan,
        lastSyncedAt: lastSyncedAt ?? undefined,
      };
    }

    beginSyncStaging();
    let stagingActive = true;

    try {
      const batchSize = 500;
      let artistOffset = 0;
      let albumOffset = 0;
      let songOffset = 0;

      let totalArtists = 0;
      let totalAlbums = 0;
      let totalSongs = 0;

      let fetchArtists = true;
      let fetchAlbums = true;
      let fetchSongs = true;

      while (fetchArtists || fetchAlbums || fetchSongs) {
        if (isCancelled) {
          break;
        }

        const res = await search3({
          query: "",
          artistCount: fetchArtists ? batchSize : 0,
          artistOffset,
          albumCount: fetchAlbums ? batchSize : 0,
          albumOffset,
          songCount: fetchSongs ? batchSize : 0,
          songOffset,
        });

        if (isCancelled) {
          break;
        }

        const artists = res.artist || [];
        const albums = res.album || [];
        const songs = res.song || [];

        if (fetchArtists) {
          if (artists.length > 0) {
            upsertArtistsBatch(artists, "temp.artists_staging");
            totalArtists += artists.length;
            artistOffset += artists.length;
          }
          if (artists.length < batchSize) {
            fetchArtists = false;
          }
        }

        if (fetchAlbums) {
          if (albums.length > 0) {
            upsertAlbumsBatch(albums, "temp.albums_staging");
            totalAlbums += albums.length;
            albumOffset += albums.length;
          }
          if (albums.length < batchSize) {
            fetchAlbums = false;
          }
        }

        if (fetchSongs) {
          if (songs.length > 0) {
            upsertSongsBatch(songs, "temp.songs_staging");
            totalSongs += songs.length;
            songOffset += songs.length;
          }
          if (songs.length < batchSize) {
            fetchSongs = false;
          }
        }

        const progressText =
          totalSongs > 0
            ? `synced ${totalSongs} tracks`
            : totalAlbums > 0
              ? `synced ${totalAlbums} albums`
              : totalArtists > 0
                ? `synced ${totalArtists} artists`
                : "syncing library...";
        updateSyncProgress("syncing library", progressText, 0, 0);
      }

      let totalPlaylists = 0;
      let playlistsSynced = false;
      if (!isCancelled) {
        updateSyncProgress("syncing library", "syncing playlists...", 0, 0);
        try {
          const prevPlaylistsById = new Map(
            getAllPlaylists().map((p) => [p.id, p]),
          );
          const playlists = await getPlaylists();
          playlistsSynced = true;
          if (playlists.length > 0) {
            upsertPlaylistsBatch(playlists, "temp.playlists_staging");
            totalPlaylists = playlists.length;

            const toFetch: Playlist[] = [];
            for (const pl of playlists) {
              if ((pl.songCount ?? 0) === 0) continue;
              const prev = prevPlaylistsById.get(pl.id);
              const isUnchanged =
                !force &&
                !isSmartPlaylist(pl) &&
                Boolean(prev?.changed) &&
                pl.changed === prev?.changed &&
                hasCachedPlaylistSongs(pl.id);

              if (isUnchanged) {
                copyPlaylistSongsToStaging(pl.id);
              } else {
                toFetch.push(pl);
              }
            }

            const concurrency = 3;
            let completed = 0;
            for (
              let i = 0;
              i < toFetch.length && !isCancelled;
              i += concurrency
            ) {
              const chunk = toFetch.slice(i, i + concurrency);
              await Promise.all(
                chunk.map(async (pl) => {
                  if (isCancelled) return;
                  try {
                    const full = await getPlaylist(pl.id, { skipCache: true });
                    replacePlaylistSongs(full.id, full.entry ?? [], {
                      playlistSongsTable: "temp.playlist_songs_staging",
                      songsTable: "temp.songs_staging",
                    });
                  } catch (plErr) {
                    console.error(
                      `failed to sync tracks for playlist ${pl.id}:`,
                      plErr,
                    );
                    logError("sync", "failed to sync playlist tracks", {
                      playlistId: pl.id,
                      error: plErr,
                    });
                    copyPlaylistSongsToStaging(pl.id);
                  } finally {
                    completed++;
                    updateSyncProgress(
                      "syncing library",
                      `syncing playlist tracks (${completed}/${toFetch.length})...`,
                      completed,
                      toFetch.length,
                    );
                  }
                }),
              );
            }
          }
        } catch (error) {
          console.error("failed to sync playlists:", error);
          logError("sync", "failed to sync playlists", error);
        }
      }

      if (isCancelled) {
        clearSyncStaging();
        stagingActive = false;
        logWarning("sync", "library sync cancelled");
        const localCounts = getLocalCounts();
        return {
          synced: false,
          playStatsRefreshed,
          artistCount: localCounts.artistCount,
          albumCount: localCounts.albumCount,
          songCount: localCounts.songCount,
          playlistCount: localCounts.playlistCount,
          lastScan: storedLastScan ?? undefined,
          lastSyncedAt: lastSyncedAt ?? undefined,
        };
      }

      let effectiveLastScan: string | undefined = currentLastScan || undefined;
      if (currentLastScan) {
        try {
          const postScan = await getScanStatus();
          if (
            postScan.scanning ||
            (postScan.lastScan && postScan.lastScan !== currentLastScan)
          ) {
            effectiveLastScan = undefined;
          }
        } catch (err) {
          console.error("failed to check post-sync scan status:", err);
        }
      }

      const now = new Date().toISOString();
      const deletedSongIds = commitSyncStaging({
        syncPlaylists: playlistsSynced,
        lastScan: effectiveLastScan,
        lastSyncedAt: now,
      });
      stagingActive = false;

      if (Array.isArray(deletedSongIds) && deletedSongIds.length > 0) {
        for (const songId of deletedSongIds) {
          try {
            await deleteSongFromCache(songId);
          } catch (error) {
            console.error("failed to clean up deleted cached song:", error);
            logError("sync", "failed to clean up deleted cached song", {
              songId,
              error,
            });
          }
        }
      }

      if (force) {
        updateSyncProgress(
          "syncing library",
          "refreshing cached artwork...",
          0,
          0,
        );
        const artRefreshController = new AbortController();
        const artCancelSub = addSyncCancelListener(() => {
          artRefreshController.abort();
        });
        try {
          await refreshCachedCoverArtForAllSongs(artRefreshController.signal);
        } catch (error) {
          console.error("failed to refresh cached cover art:", error);
          logError("sync", "failed to refresh cached cover art", error);
        } finally {
          artCancelSub.remove();
        }

        try {
          await Image.clearDiskCache?.();
        } catch (error) {
          console.error("failed to clear image disk cache:", error);
          logError("sync", "failed to clear image disk cache", error);
        }
        try {
          await Image.clearMemoryCache?.();
        } catch (error) {
          console.error("failed to clear image memory cache:", error);
          logError("sync", "failed to clear image memory cache", error);
        }
      }

      logInfo("sync", "library sync completed", {
        force,
        durationMs: Date.now() - syncStartedAt,
        artists: totalArtists,
        albums: totalAlbums,
        songs: totalSongs,
        playlists: totalPlaylists,
        deletedCachedSongs: Array.isArray(deletedSongIds)
          ? deletedSongIds.length
          : 0,
      });

      return {
        synced: true,
        playStatsRefreshed,
        artistCount: totalArtists,
        albumCount: totalAlbums,
        songCount: totalSongs,
        playlistCount: totalPlaylists,
        lastScan: effectiveLastScan ?? currentLastScan,
        lastSyncedAt: now,
      };
    } finally {
      if (stagingActive) {
        try {
          clearSyncStaging();
        } catch (err) {
          console.error("failed to clear sync staging tables:", err);
        }
      }
    }
  } finally {
    cancelSub.remove();
    stopSyncForegroundService();
    notifySyncState(false);
  }
}

export async function getCoverArtUrl(
  id: string,
  size: number = 600,
): Promise<string | null> {
  if (!id) return null;
  try {
    const creds = await getStoredCredentials();
    const restBase = getRestBaseUrl(creds.serverUrl);
    const authQuery = await buildAuthParams(creds);
    return `${restBase}/getCoverArt.view?${authQuery}&id=${encodeURIComponent(id)}&size=${size}`;
  } catch (err) {
    console.error("failed to build cover art url:", err);
    return null;
  }
}

export async function getCoverArtBaseUrl(
  defaultSize: ArtworkSize = ARTWORK_SIZE_THUMBNAIL,
): Promise<(id?: string | null, size?: ArtworkSize) => string | null> {
  let restBase: string | null = null;
  let authQuery: string | null = null;

  try {
    const creds = await getStoredCredentials();
    restBase = getRestBaseUrl(creds.serverUrl);
    authQuery = await buildAuthParams(creds);
  } catch {
    // Offline or credentials unavailable
  }

  return (id?: string | null, size?: ArtworkSize) => {
    if (!id) return null;
    const targetSize = size === undefined ? defaultSize : size;
    const cachedUri = getCachedCoverArtUri(id);
    if (targetSize !== ARTWORK_SIZE_NATIVE && cachedUri) {
      return cachedUri;
    }
    if (!restBase || !authQuery) {
      return cachedUri;
    }
    if (targetSize === ARTWORK_SIZE_NATIVE) {
      return `${restBase}/getCoverArt.view?${authQuery}&id=${encodeURIComponent(id)}`;
    }
    return `${restBase}/getCoverArt.view?${authQuery}&id=${encodeURIComponent(id)}&size=${targetSize}`;
  };
}

export async function getSongStreamUrl(songId: string): Promise<string> {
  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);
  return `${restBase}/stream.view?${authQuery}&id=${encodeURIComponent(songId)}`;
}

export async function getSongDownloadUrl(songId: string): Promise<string> {
  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);
  return `${restBase}/download.view?${authQuery}&id=${encodeURIComponent(songId)}`;
}

export async function scrobble(params: ScrobbleParams): Promise<boolean> {
  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);

  const queryParams = new URLSearchParams();
  queryParams.append("id", params.id);
  if (params.time !== undefined) {
    queryParams.append("time", params.time.toString());
  }
  if (params.submission !== undefined) {
    queryParams.append("submission", params.submission.toString());
  }

  const url = `${restBase}/scrobble.view?${authQuery}&${queryParams.toString()}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`scrobble request failed with status ${response.status}`);
  }

  try {
    const data = await response.json();
    const subResponse = data?.["subsonic-response"];
    if (subResponse?.status === "failed" || subResponse?.error) {
      throw new Error(subResponse.error?.message || "scrobble failed");
    }
  } catch (err: any) {
    if (err.message && !err.message.includes("JSON")) {
      throw err;
    }
  }
  if (params.submission) {
    try {
      const song = getSongById(params.id);
      if (song) {
        const playedTime =
          typeof params.time === "number" && !isNaN(params.time)
            ? new Date(params.time).toISOString()
            : new Date().toISOString();
        updateSongPlayStats(song.id, playedTime, (song.playCount ?? 0) + 1);
        if (song.albumId) {
          const album = getAlbumById(song.albumId);
          if (album) {
            updateAlbumPlayStats(
              album.id,
              playedTime,
              (album.playCount ?? 0) + 1,
            );
          }
        }
        notifyPlayStatsUpdated();
      }
    } catch (e) {
      console.error("failed to bump local play stats on scrobble:", e);
    }
  }

  return true;
}

export async function scrobbleSong(
  songId: string,
  time?: number,
): Promise<void> {
  await scrobble({ id: songId, submission: true, time: time ?? Date.now() });
}

export async function getPlaylists(username?: string): Promise<Playlist[]> {
  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);

  let url = `${restBase}/getPlaylists.view?${authQuery}`;
  if (username) {
    url += `&username=${encodeURIComponent(username)}`;
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `getPlaylists request failed with status ${response.status}`,
    );
  }

  const data = await response.json();
  const parsed = subsonicGetPlaylistsResponseWrapperSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("failed to parse getPlaylists response");
  }

  const res = parsed.data["subsonic-response"];
  if (res.status !== "ok") {
    throw new Error(res.error?.message || "getPlaylists failed");
  }

  return res.playlists?.playlist ?? [];
}

export async function getPlaylist(
  playlistId: string,
  options?: { skipCache?: boolean },
): Promise<PlaylistWithEntries> {
  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);

  const url = `${restBase}/getPlaylist.view?${authQuery}&id=${encodeURIComponent(playlistId)}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `getPlaylist request failed with status ${response.status}`,
    );
  }

  const data = await response.json();
  const parsed = subsonicGetPlaylistResponseWrapperSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("failed to parse getPlaylist response");
  }

  const res = parsed.data["subsonic-response"];
  if (res.status !== "ok") {
    throw new Error(res.error?.message || "getPlaylist failed");
  }

  if (!res.playlist) {
    throw new Error("playlist not found in response");
  }

  if (!options?.skipCache) {
    try {
      upsertPlaylistsBatch([res.playlist]);
      replacePlaylistSongs(res.playlist.id, res.playlist.entry ?? []);
    } catch (cacheErr) {
      console.error("failed to cache playlist details:", cacheErr);
    }
  }

  return res.playlist;
}

export async function createPlaylist(
  params: CreatePlaylistParams,
): Promise<Playlist | null> {
  const trimmedName = params?.name?.trim();
  if (!trimmedName) {
    throw new Error("playlist name is required");
  }

  const bodyParams = new URLSearchParams();
  bodyParams.append("name", trimmedName);

  if (params.songIds) {
    for (const songId of params.songIds) {
      if (typeof songId === "string" && songId.trim() !== "") {
        bodyParams.append("songId", songId);
      }
    }
  }

  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);

  const url = `${restBase}/createPlaylist.view?${authQuery}`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: bodyParams.toString(),
  });

  if (!response.ok) {
    throw new Error(
      `createPlaylist request failed with status ${response.status}`,
    );
  }

  const data = await response.json();
  const parsed = subsonicGetPlaylistResponseWrapperSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("failed to parse createPlaylist response");
  }

  const res = parsed.data["subsonic-response"];
  if (res.status !== "ok") {
    throw new Error(res.error?.message || "createPlaylist failed");
  }

  if (!res.playlist) {
    return null;
  }

  let created: Playlist = res.playlist;
  const trimmedComment = params.comment?.trim();
  const hasComment = Boolean(trimmedComment);
  const hasPublic = typeof params.public === "boolean" && params.public;

  if (hasComment || hasPublic) {
    await updatePlaylist({
      playlistId: created.id,
      comment: hasComment ? trimmedComment : undefined,
      public: typeof params.public === "boolean" ? params.public : undefined,
    });
    created = {
      ...created,
      ...(hasComment ? { comment: trimmedComment } : {}),
      ...(typeof params.public === "boolean" ? { public: params.public } : {}),
    };
  }

  upsertPlaylistsBatch([created]);
  if (res.playlist.entry && res.playlist.entry.length > 0) {
    replacePlaylistSongs(created.id, res.playlist.entry);
  }
  return created;
}

export async function deletePlaylist(playlistId: string): Promise<boolean> {
  if (
    !playlistId ||
    typeof playlistId !== "string" ||
    playlistId.trim() === ""
  ) {
    throw new Error("playlistId is required");
  }

  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);

  const url = `${restBase}/deletePlaylist.view?${authQuery}&id=${encodeURIComponent(playlistId)}`;
  const response = await fetch(url, {
    method: "POST",
  });

  if (!response.ok) {
    throw new Error(
      `deletePlaylist request failed with status ${response.status}`,
    );
  }

  const data = await response.json();
  const parsed = subsonicResponseWrapperSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("failed to parse deletePlaylist response");
  }

  const res = parsed.data["subsonic-response"];
  if (res.status !== "ok") {
    throw new Error(res.error?.message || "deletePlaylist failed");
  }

  deletePlaylistById(playlistId);
  return true;
}

export function computePlaylistReorderUpdate(
  originalSongIds: string[],
  reorderedSongIds: string[],
): { songIndexToRemove: number[]; songIdToAdd: string[] } | null {
  const minLen = Math.min(originalSongIds.length, reorderedSongIds.length);
  let firstDiff = 0;
  while (
    firstDiff < minLen &&
    originalSongIds[firstDiff] === reorderedSongIds[firstDiff]
  ) {
    firstDiff++;
  }

  if (
    firstDiff === originalSongIds.length &&
    firstDiff === reorderedSongIds.length
  ) {
    return null;
  }

  const songIndexToRemove: number[] = [];
  for (let i = firstDiff; i < originalSongIds.length; i++) {
    songIndexToRemove.push(i);
  }

  const songIdToAdd = reorderedSongIds.slice(firstDiff);

  return { songIndexToRemove, songIdToAdd };
}

export async function updatePlaylist(
  params: UpdatePlaylistParams,
): Promise<boolean> {
  if (
    !params ||
    typeof params.playlistId !== "string" ||
    params.playlistId.trim() === ""
  ) {
    throw new Error("playlistId is required");
  }

  const bodyParams = new URLSearchParams();
  bodyParams.append("playlistId", params.playlistId);

  if (params.name !== undefined) {
    bodyParams.append("name", params.name);
  }
  if (params.comment !== undefined) {
    bodyParams.append("comment", params.comment);
  }
  if (typeof params.public === "boolean") {
    bodyParams.append("public", params.public ? "true" : "false");
  }
  if (params.songIdToAdd) {
    for (const songId of params.songIdToAdd) {
      if (typeof songId === "string" && songId.trim() !== "") {
        bodyParams.append("songIdToAdd", songId);
      }
    }
  }
  if (params.songIndexToRemove) {
    for (const idx of params.songIndexToRemove) {
      if (Number.isInteger(idx) && idx >= 0) {
        bodyParams.append("songIndexToRemove", String(idx));
      }
    }
  }

  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);

  const url = `${restBase}/updatePlaylist.view?${authQuery}`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: bodyParams.toString(),
  });

  if (!response.ok) {
    throw new Error(
      `updatePlaylist request failed with status ${response.status}`,
    );
  }

  const data = await response.json();
  const parsed = subsonicResponseWrapperSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("failed to parse updatePlaylist response");
  }

  const res = parsed.data["subsonic-response"];
  if (res.status !== "ok") {
    throw new Error(res.error?.message || "updatePlaylist failed");
  }

  return true;
}

export async function addSongToPlaylists(
  songId: string,
  playlistIds: string[],
  concurrency: number = 3,
): Promise<AddSongToPlaylistsResult> {
  if (!songId || typeof songId !== "string" || songId.trim() === "") {
    throw new Error("songId is required");
  }
  const uniqueIds = Array.from(
    new Set(
      playlistIds.filter((id) => typeof id === "string" && id.trim() !== ""),
    ),
  );
  if (uniqueIds.length === 0) {
    return { succeeded: [], failed: [] };
  }

  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const batchSize = Math.max(1, Math.floor(concurrency));

  const succeeded: string[] = [];
  const failed: { playlistId: string; error: unknown }[] = [];

  for (let i = 0; i < uniqueIds.length; i += batchSize) {
    const chunk = uniqueIds.slice(i, i + batchSize);
    const settled = await Promise.allSettled(
      chunk.map(async (playlistId) => {
        const authQuery = await buildAuthParams(creds);
        const bodyParams = new URLSearchParams();
        bodyParams.append("playlistId", playlistId);
        bodyParams.append("songIdToAdd", songId);

        const url = `${restBase}/updatePlaylist.view?${authQuery}`;
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: bodyParams.toString(),
        });

        if (!response.ok) {
          throw new Error(
            `updatePlaylist request failed with status ${response.status}`,
          );
        }

        const data = await response.json();
        const parsed = subsonicResponseWrapperSchema.safeParse(data);
        if (!parsed.success) {
          throw new Error("failed to parse updatePlaylist response");
        }

        const res = parsed.data["subsonic-response"];
        if (res.status !== "ok") {
          throw new Error(res.error?.message || "updatePlaylist failed");
        }
      }),
    );

    settled.forEach((outcome, idx) => {
      const playlistId = chunk[idx];
      if (outcome.status === "fulfilled") {
        appendSongToPlaylist(playlistId, songId);
        succeeded.push(playlistId);
      } else {
        logError("api", "addSongToPlaylists item failed", {
          songId,
          playlistId,
          error: outcome.reason,
        });
        failed.push({ playlistId, error: outcome.reason });
      }
    });
  }

  return { succeeded, failed };
}

export async function setRating(params: SetRatingParams): Promise<boolean>;
export async function setRating(id: string, rating: number): Promise<boolean>;
export async function setRating(
  idOrParams: string | SetRatingParams,
  ratingArg?: number,
): Promise<boolean> {
  let id: string;
  let rating: number;

  if (typeof idOrParams === "object" && idOrParams !== null) {
    id = idOrParams.id;
    rating = idOrParams.rating;
  } else {
    id = idOrParams;
    rating = ratingArg!;
  }

  if (!id || typeof id !== "string" || id.trim() === "") {
    throw new Error("id is required");
  }

  if (
    typeof rating !== "number" ||
    !Number.isFinite(rating) ||
    rating < 0 ||
    rating > 5 ||
    !Number.isInteger(rating)
  ) {
    throw new Error("rating must be an integer between 0 and 5");
  }

  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);

  const queryParams = new URLSearchParams();
  queryParams.append("id", id);
  queryParams.append("rating", rating.toString());

  const url = `${restBase}/setRating.view?${authQuery}&${queryParams.toString()}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`setRating request failed with status ${response.status}`);
  }

  try {
    const data = await response.json();
    const parsed = subsonicResponseWrapperSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error("failed to parse setRating response");
    }

    const res = parsed.data["subsonic-response"];
    if (res.status !== "ok") {
      throw new Error(res.error?.message || "setRating failed");
    }
  } catch (err: any) {
    if (err.message && !err.message.toLowerCase().includes("json")) {
      throw err;
    }
  }

  return true;
}

export async function star(params: StarParams): Promise<boolean>;
export async function star(id: string): Promise<boolean>;
export async function star(paramsOrId: string | StarParams): Promise<boolean> {
  const params: StarParams =
    typeof paramsOrId === "string" ? { id: paramsOrId } : paramsOrId;

  if (!params || typeof params !== "object") {
    throw new Error("at least one id, albumId, or artistId must be provided");
  }

  const queryParams = new URLSearchParams();

  const appendParam = (key: string, value?: string | string[]) => {
    if (!value) return;
    if (Array.isArray(value)) {
      value.forEach((v) => {
        if (typeof v === "string" && v.trim() !== "") {
          queryParams.append(key, v);
        }
      });
    } else if (typeof value === "string" && value.trim() !== "") {
      queryParams.append(key, value);
    }
  };

  appendParam("id", params.id);
  appendParam("albumId", params.albumId);
  appendParam("artistId", params.artistId);

  if (queryParams.toString() === "") {
    throw new Error("at least one id, albumId, or artistId must be provided");
  }

  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);

  const url = `${restBase}/star.view?${authQuery}&${queryParams.toString()}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`star request failed with status ${response.status}`);
  }

  try {
    const data = await response.json();
    const parsed = subsonicResponseWrapperSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error("failed to parse star response");
    }

    const res = parsed.data["subsonic-response"];
    if (res.status !== "ok") {
      throw new Error(res.error?.message || "star failed");
    }
  } catch (err: any) {
    if (err.message && !err.message.toLowerCase().includes("json")) {
      throw err;
    }
  }

  return true;
}

export async function unstar(params: UnstarParams): Promise<boolean>;
export async function unstar(id: string): Promise<boolean>;
export async function unstar(
  paramsOrId: string | UnstarParams,
): Promise<boolean> {
  const params: UnstarParams =
    typeof paramsOrId === "string" ? { id: paramsOrId } : paramsOrId;

  if (!params || typeof params !== "object") {
    throw new Error("at least one id, albumId, or artistId must be provided");
  }

  const queryParams = new URLSearchParams();

  const appendParam = (key: string, value?: string | string[]) => {
    if (!value) return;
    if (Array.isArray(value)) {
      value.forEach((v) => {
        if (typeof v === "string" && v.trim() !== "") {
          queryParams.append(key, v);
        }
      });
    } else if (typeof value === "string" && value.trim() !== "") {
      queryParams.append(key, value);
    }
  };

  appendParam("id", params.id);
  appendParam("albumId", params.albumId);
  appendParam("artistId", params.artistId);

  if (queryParams.toString() === "") {
    throw new Error("at least one id, albumId, or artistId must be provided");
  }

  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);

  const url = `${restBase}/unstar.view?${authQuery}&${queryParams.toString()}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`unstar request failed with status ${response.status}`);
  }

  try {
    const data = await response.json();
    const parsed = subsonicResponseWrapperSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error("failed to parse unstar response");
    }

    const res = parsed.data["subsonic-response"];
    if (res.status !== "ok") {
      throw new Error(res.error?.message || "unstar failed");
    }
  } catch (err: any) {
    if (err.message && !err.message.toLowerCase().includes("json")) {
      throw err;
    }
  }

  return true;
}

export async function getLyricsBySongId(
  id: string,
): Promise<StructuredLyrics[]> {
  if (!id || typeof id !== "string" || id.trim() === "") {
    return [];
  }

  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);

  const queryParams = new URLSearchParams();
  queryParams.append("id", id);

  const url = `${restBase}/getLyricsBySongId.view?${authQuery}&${queryParams.toString()}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`getLyricsBySongId failed with status ${response.status}`);
  }

  const data = await response.json();
  const parsed = subsonicGetLyricsBySongIdResponseWrapperSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("invalid getLyricsBySongId response format");
  }

  const res = parsed.data["subsonic-response"];
  if (res.status !== "ok") {
    // If the server explicitly says error 70 (not found) or similar Subsonic error:
    if (res.error?.code === 70) {
      return [];
    }
    throw new Error(
      res.error?.message ??
        "subsonic returned non-ok status for getLyricsBySongId",
    );
  }

  const rawList = res.lyricsList?.structuredLyrics;
  if (!rawList) {
    return [];
  }

  return Array.isArray(rawList) ? rawList : [rawList];
}

export type RequestTimeoutOptions = {
  signal?: AbortSignal;
  timeoutMs?: number;
};

export async function getAlbumList2(
  params: GetAlbumList2Params,
  options?: RequestTimeoutOptions,
): Promise<AlbumID3[]>;
export async function getAlbumList2(
  type: AlbumList2Type,
  size?: number,
  offset?: number,
  options?: RequestTimeoutOptions,
): Promise<AlbumID3[]>;
export async function getAlbumList2(
  typeOrParams: AlbumList2Type | GetAlbumList2Params,
  sizeArgOrOptions?: number | RequestTimeoutOptions,
  offsetArg?: number,
  optionsArg?: RequestTimeoutOptions,
): Promise<AlbumID3[]> {
  const options =
    typeof sizeArgOrOptions === "object" ? sizeArgOrOptions : optionsArg;
  const params: GetAlbumList2Params =
    typeof typeOrParams === "string"
      ? {
          type: typeOrParams,
          size:
            typeof sizeArgOrOptions === "number" ? sizeArgOrOptions : undefined,
          offset: offsetArg,
        }
      : typeOrParams;

  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);

  const queryParams = new URLSearchParams();
  queryParams.append("type", params.type);
  if (params.size !== undefined) {
    queryParams.append("size", params.size.toString());
  }
  if (params.offset !== undefined) {
    queryParams.append("offset", params.offset.toString());
  }
  if (params.fromYear !== undefined) {
    queryParams.append("fromYear", params.fromYear.toString());
  }
  if (params.toYear !== undefined) {
    queryParams.append("toYear", params.toYear.toString());
  }
  if (params.genre !== undefined) {
    queryParams.append("genre", params.genre);
  }
  if (params.musicFolderId !== undefined) {
    queryParams.append("musicFolderId", params.musicFolderId);
  }

  const url = `${restBase}/getAlbumList2.view?${authQuery}&${queryParams.toString()}`;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let signal = options?.signal;
  if (options?.timeoutMs) {
    const controller = new AbortController();
    if (options.signal) {
      options.signal.addEventListener("abort", () => controller.abort());
    }
    timer = setTimeout(() => {
      controller.abort();
    }, options.timeoutMs);
    signal = controller.signal;
  }

  try {
    const response = signal ? await fetch(url, { signal }) : await fetch(url);
    if (!response.ok) {
      throw new Error(
        `getAlbumList2 request failed with status ${response.status}`,
      );
    }

    const data = await response.json();
    const parsed = subsonicGetAlbumList2ResponseWrapperSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error("failed to parse getAlbumList2 response");
    }

    const res = parsed.data["subsonic-response"];
    if (res.status !== "ok") {
      throw new Error(res.error?.message || "getAlbumList2 failed");
    }

    const rawList = res.albumList2?.album ?? res.albumList?.album;
    if (!rawList) {
      return [];
    }

    return Array.isArray(rawList) ? rawList : [rawList];
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export async function getAlbum(
  albumId: string,
  options?: RequestTimeoutOptions,
): Promise<AlbumWithSongsID3> {
  if (!albumId || typeof albumId !== "string" || albumId.trim() === "") {
    throw new Error("albumId is required");
  }

  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);

  const url = `${restBase}/getAlbum.view?${authQuery}&id=${encodeURIComponent(albumId)}`;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let signal = options?.signal;
  if (options?.timeoutMs) {
    const controller = new AbortController();
    if (options.signal) {
      options.signal.addEventListener("abort", () => controller.abort());
    }
    timer = setTimeout(() => {
      controller.abort();
    }, options.timeoutMs);
    signal = controller.signal;
  }

  try {
    const response = signal ? await fetch(url, { signal }) : await fetch(url);
    if (!response.ok) {
      throw new Error(`getAlbum request failed with status ${response.status}`);
    }

    const data = await response.json();
    const parsed = subsonicGetAlbumResponseWrapperSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error("failed to parse getAlbum response");
    }

    const res = parsed.data["subsonic-response"];
    if (res.status !== "ok") {
      throw new Error(res.error?.message || "getAlbum failed");
    }

    if (!res.album) {
      throw new Error("album not found in response");
    }

    const rawSong = res.album.song;
    const songList = rawSong
      ? Array.isArray(rawSong)
        ? rawSong
        : [rawSong]
      : [];

    return {
      ...res.album,
      song: songList,
    };
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export async function refreshPlayStats(): Promise<RefreshPlayStatsResult> {
  try {
    const [recentAlbums, frequentAlbums] = await Promise.all([
      getAlbumList2({ type: "recent", size: 30 }, { timeoutMs: 10000 }),
      getAlbumList2({ type: "frequent", size: 30 }, { timeoutMs: 10000 }),
    ]);

    const albumMap = new Map<string, AlbumID3>();
    for (const album of recentAlbums) {
      if (album?.id) {
        albumMap.set(album.id, album);
      }
    }
    for (const album of frequentAlbums) {
      if (album?.id) {
        if (albumMap.has(album.id)) {
          const existing = albumMap.get(album.id)!;
          albumMap.set(album.id, {
            ...existing,
            ...album,
            playCount:
              album.playCount !== undefined && album.playCount !== null
                ? existing.playCount !== undefined &&
                  existing.playCount !== null
                  ? Math.max(existing.playCount, album.playCount)
                  : album.playCount
                : existing.playCount,
            played:
              album.played && existing.played
                ? album.played > existing.played
                  ? album.played
                  : existing.played
                : (album.played ?? existing.played),
          });
        } else {
          albumMap.set(album.id, album);
        }
      }
    }

    interface ChangedAlbum {
      id: string;
      played: string | null;
      playCount: number | null;
    }
    const changedAlbums: ChangedAlbum[] = [];

    for (const remoteAlbum of albumMap.values()) {
      const localAlbum = getAlbumById(remoteAlbum.id);
      if (!localAlbum) {
        // Skip albums that don't exist locally
        continue;
      }

      const remotePlayed = remoteAlbum.played ?? null;
      const remotePlayCount = remoteAlbum.playCount ?? null;
      const localPlayed = localAlbum.played ?? null;
      const localPlayCount = localAlbum.playCount ?? null;

      const hasChanged =
        remotePlayed !== localPlayed || remotePlayCount !== localPlayCount;

      if (hasChanged) {
        changedAlbums.push({
          id: remoteAlbum.id,
          played: remotePlayed,
          playCount: remotePlayCount,
        });
      }
    }

    interface ChangedSong {
      id: string;
      played: string | null;
      playCount: number | null;
    }
    const changedSongsMap = new Map<string, ChangedSong>();

    for (const changedAlbum of changedAlbums) {
      const albumData = await getAlbum(changedAlbum.id, { timeoutMs: 10000 });
      const remoteSongs = albumData.song ?? [];

      for (const remoteSong of remoteSongs) {
        if (!remoteSong?.id) continue;
        const localSong = getSongById(remoteSong.id);
        if (!localSong) {
          // Skip songs that don't exist locally
          continue;
        }

        const remoteSongPlayed = remoteSong.played ?? null;
        const remoteSongPlayCount = remoteSong.playCount ?? null;
        const localSongPlayed = localSong.played ?? null;
        const localSongPlayCount = localSong.playCount ?? null;

        const songChanged =
          remoteSongPlayed !== localSongPlayed ||
          remoteSongPlayCount !== localSongPlayCount;

        if (songChanged) {
          changedSongsMap.set(remoteSong.id, {
            id: remoteSong.id,
            played: remoteSongPlayed,
            playCount: remoteSongPlayCount,
          });
        }
      }
    }

    const db = getDb();
    let albumsUpdated = 0;
    let songsUpdated = 0;

    db.withTransactionSync(() => {
      for (const alb of changedAlbums) {
        const didUpdate = updateAlbumPlayStats(
          alb.id,
          alb.played,
          alb.playCount,
        );
        if (didUpdate) {
          albumsUpdated++;
        }
      }

      for (const song of changedSongsMap.values()) {
        const didUpdate = updateSongPlayStats(
          song.id,
          song.played,
          song.playCount,
        );
        if (didUpdate) {
          songsUpdated++;
        }
      }
    });

    if (albumsUpdated > 0 || songsUpdated > 0) {
      notifyPlayStatsUpdated();
    }

    return {
      refreshed: true,
      albumsUpdated,
      songsUpdated,
    };
  } catch (error) {
    console.error("failed to refresh play stats:", error);
    logError("api", "failed to refresh play stats", error);
    return { refreshed: false };
  }
}

export async function getArtistInfo(
  artistId: string,
  options?: RequestTimeoutOptions,
): Promise<ArtistInfo | null> {
  if (!artistId || typeof artistId !== "string" || artistId.trim() === "") {
    return null;
  }

  const creds = await getStoredCredentials();
  const restBase = getRestBaseUrl(creds.serverUrl);
  const authQuery = await buildAuthParams(creds);

  const url = `${restBase}/getArtistInfo2.view?${authQuery}&id=${encodeURIComponent(artistId)}`;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let signal = options?.signal;
  if (options?.timeoutMs) {
    const controller = new AbortController();
    if (options.signal) {
      options.signal.addEventListener("abort", () => controller.abort());
    }
    timer = setTimeout(() => {
      controller.abort();
    }, options.timeoutMs);
    signal = controller.signal;
  }

  try {
    const response = signal ? await fetch(url, { signal }) : await fetch(url);
    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    const parsed = subsonicGetArtistInfoResponseWrapperSchema.safeParse(data);
    if (!parsed.success) {
      return null;
    }

    const res = parsed.data["subsonic-response"];
    if (res.status !== "ok") {
      return null;
    }

    const info = res.artistInfo2 ?? res.artistInfo;
    if (!info) return null;

    let similar = info.similarArtist;
    if (similar && !Array.isArray(similar)) {
      similar = [similar];
    }

    return {
      ...info,
      similarArtist: similar,
    };
  } catch (e) {
    console.warn("failed to fetch artist info:", e);
    logWarning("api", "failed to fetch artist info", { artistId, error: e });
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
