import { Directory, File, Paths } from "expo-file-system";

import {
  type PendingAutoCacheTrackInfo,
  setDownloadWifiOnly as setNativeDownloadWifiOnly,
} from "@/modules/audio-playback";
import {
  addDownloadCancelListener,
  addNetworkChangeListener,
  isWifiConnected,
  stopDownloadForegroundService,
  updateDownloadProgress,
} from "@/modules/download-service";
import { getCoverArtUrl, getSongStreamUrl } from "@/services/api";
import {
  getConnectivityState,
  subscribeConnectivity,
} from "@/services/connectivity";
import {
  clearAllCachedCoverArt,
  deleteCachedCoverArt,
  getCachedCoverArtUri,
  saveCoverArt,
} from "@/services/coverArtCache";
import { logError, logInfo, logWarning } from "@/services/eventLog";
import { ARTWORK_SIZE_LARGE } from "@/utils/constants";
import {
  deleteAutoSongCacheEntries,
  deleteSongCacheEntry,
  getAutoCacheEnabled,
  getAutoCacheMaxBytes,
  getAutoCacheSongIds,
  getAutoCacheTotalSize,
  getCachedSongCoverArtTargets,
  getDownloadWifiOnlySetting,
  getLeastRecentlyUsedAutoCacheEntries,
  getSongById,
  getSongCacheEntry,
  insertSongCacheEntryIfNotExists,
  isCoverArtUsedByOtherCachedSongs,
  setDownloadWifiOnlySetting,
  updateSongCacheLastAccessed,
  upsertSongCacheEntry,
  clearAllRequestersForSong,
  getDownloadQueueState,
  getNextPendingDownload,
  markDownloadActive,
  removeFromDownloadQueue,
  revertActiveDownloadsToPending,
} from "@/services/db";
import { DownloadQueueState, SongCacheRow, SongCacheType } from "@/types";
import { handleNetworkOrOfflineError, isNetworkError } from "@/utils/network";

export {
  clearAllCachedCoverArt,
  deleteCachedCoverArt,
  getCachedCoverArtUri,
  getDownloadQueueState,
  getDownloadWifiOnlySetting,
};

export function getCachedSongPlaybackUri(songId: string): string | null {
  const entry = getSongCacheEntry(songId);
  if (!entry || !entry.filePath) return null;

  try {
    const file = new File(entry.filePath);
    if (!file.exists) {
      return null;
    }
    updateSongCacheLastAccessed(songId);
    return entry.filePath;
  } catch {
    // If file existence check fails or uri is directly usable
    return entry.filePath;
  }
}

type SongCacheListener = (event: {
  songId: string;
  entry: SongCacheRow | null;
}) => void;

type SongCacheProgressListener = (event: {
  songId: string;
  progress: number; // 0 to 1, or -1 if indeterminate
}) => void;

const cacheListeners = new Set<SongCacheListener>();
const progressListeners = new Set<SongCacheProgressListener>();
export type CacheQueueListener = (state: DownloadQueueState) => void;
const cacheQueueListeners = new Set<CacheQueueListener>();

export function subscribeCacheQueue(listener: CacheQueueListener): () => void {
  cacheQueueListeners.add(listener);
  return () => {
    cacheQueueListeners.delete(listener);
  };
}

export function notifyCacheQueueUpdated(): void {
  const state = getDownloadQueueState();
  cacheQueueListeners.forEach((listener) => {
    try {
      listener(state);
    } catch (e) {
      console.error("error in cache queue listener:", e);
    }
  });
}

export function subscribeSongCache(listener: SongCacheListener): () => void {
  cacheListeners.add(listener);
  return () => {
    cacheListeners.delete(listener);
  };
}

export function subscribeSongCacheProgress(
  listener: SongCacheProgressListener,
): () => void {
  progressListeners.add(listener);
  return () => {
    progressListeners.delete(listener);
  };
}

export function notifySongCacheUpdated(
  songId: string,
  entry: SongCacheRow | null,
): void {
  cacheListeners.forEach((listener) => {
    try {
      listener({ songId, entry });
    } catch (e) {
      console.error("error in song cache listener:", e);
    }
  });
}

export async function deleteSongFromCache(songId: string): Promise<void> {
  const song = getSongById(songId);
  const coverArtId = song?.coverArt || song?.albumId || song?.id;

  const entry = getSongCacheEntry(songId);
  if (entry?.filePath) {
    try {
      const file = new File(entry.filePath);
      if (file.exists) {
        file.delete();
      }
    } catch (e) {
      console.error("failed to delete cached file from disk:", e);
    }
  }

  deleteSongCacheEntry(songId);
  removeFromDownloadQueue(songId);
  clearAllRequestersForSong(songId);

  if (coverArtId && !isCoverArtUsedByOtherCachedSongs(coverArtId)) {
    deleteCachedCoverArt(coverArtId);
  }

  notifyCacheQueueUpdated();
  notifySongCacheUpdated(songId, null);
}

async function cacheSongCoverArt(
  song: { coverArt?: string | null; albumId?: string | null; id: string },
  signal?: AbortSignal,
  force: boolean = false,
): Promise<string | null> {
  const coverArtId = song.coverArt || song.albumId || song.id;
  if (!coverArtId) {
    return null;
  }
  try {
    const coverUrl = await getCoverArtUrl(coverArtId, ARTWORK_SIZE_LARGE);
    if (!coverUrl) {
      return null;
    }
    return force
      ? await saveCoverArt(coverArtId, coverUrl, signal, true)
      : await saveCoverArt(coverArtId, coverUrl, signal);
  } catch (error) {
    console.warn("failed to cache cover art for song:", song.id, error);
    logWarning("cache", "failed to cache cover art for track", {
      songId: song.id,
      error,
    });
    return null;
  }
}

export async function refreshCachedCoverArtForAllSongs(
  signal?: AbortSignal,
): Promise<void> {
  const targets = getCachedSongCoverArtTargets();
  const uniqueIds = Array.from(
    new Set(
      targets
        .map((song) => song.coverArt || song.albumId || song.id)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  let failedCount = 0;
  const batchSize = 5;
  for (let i = 0; i < uniqueIds.length; i += batchSize) {
    if (signal?.aborted) {
      break;
    }
    const batch = uniqueIds.slice(i, i + batchSize);
    const results = await Promise.allSettled(
      batch.map(async (coverArtId) => {
        if (signal?.aborted) {
          return;
        }
        // Re-check in case the song was deleted while refresh was running
        if (!isCoverArtUsedByOtherCachedSongs(coverArtId)) {
          return;
        }
        const coverUrl = await getCoverArtUrl(coverArtId, ARTWORK_SIZE_LARGE);
        if (!coverUrl) {
          throw new Error(`missing cover art url for ${coverArtId}`);
        }
        const saved = await saveCoverArt(coverArtId, coverUrl, signal, true);
        if (!saved) {
          throw new Error(`failed to save cover art for ${coverArtId}`);
        }
      }),
    );
    for (const result of results) {
      if (result.status === "rejected") {
        failedCount++;
      }
    }
  }

  if (failedCount > 0) {
    console.warn(`failed to refresh ${failedCount} cached cover art item(s)`);
    logWarning("cache", "failed to refresh cached cover art items", {
      failedCount,
    });
  }
}

export function notifySongCacheProgress(
  songId: string,
  progress: number,
): void {
  progressListeners.forEach((listener) => {
    try {
      listener({ songId, progress });
    } catch (e) {
      console.error("error in song cache progress listener:", e);
    }
  });
}

const activeControllers = new Map<string, AbortController>();
const activeAutoControllers = new Map<string, AbortController>();
const manuallyCancelledIds = new Set<string>();
let isQueueAdvancing = false;
let isWaitingForWifi = false;
let isWaitingForConnection = false;

export function isDownloadWaitingForWifi(): boolean {
  return isWaitingForWifi;
}

export function isDownloadWaitingForConnection(): boolean {
  return isWaitingForConnection;
}

let lastNotificationUpdateTime = 0;
let lastReportedPercent = -1;

function syncWaitingForWifiNotification(): void {
  const queueState = getDownloadQueueState();
  const totalRemaining =
    (queueState.active ? 1 : 0) + queueState.pending.length;

  if (totalRemaining === 0) {
    isWaitingForWifi = false;
    stopDownloadForegroundService();
    return;
  }

  const text =
    totalRemaining === 1
      ? "1 track waiting"
      : `${totalRemaining} tracks waiting`;

  updateDownloadProgress("paused: waiting for wi-fi", text, 0, 0);
}

function syncWaitingForConnectionNotification(): void {
  const queueState = getDownloadQueueState();
  const totalRemaining =
    (queueState.active ? 1 : 0) + queueState.pending.length;

  if (totalRemaining === 0) {
    isWaitingForConnection = false;
    stopDownloadForegroundService();
    return;
  }

  const text =
    totalRemaining === 1
      ? "1 track waiting"
      : `${totalRemaining} tracks waiting`;

  updateDownloadProgress("paused: waiting for connection", text, 0, 0);
}

function syncDownloadNotification(
  songId: string,
  progressFraction: number,
): void {
  const song = getSongById(songId);
  const queueState = getDownloadQueueState();
  const totalRemaining =
    (queueState.active ? 1 : 0) + queueState.pending.length;

  const title =
    totalRemaining > 1
      ? `downloading ${totalRemaining} tracks`
      : "downloading track";

  const songTitle = song?.title || "track";
  const artist = song?.artist ? ` • ${song.artist}` : "";
  const text = `${songTitle}${artist}`;

  const progress =
    progressFraction >= 0 ? Math.round(progressFraction * 100) : 0;
  const max = progressFraction >= 0 ? 100 : 0;

  updateDownloadProgress(title, text, progress, max);
}

function updateForegroundProgressThrottled(
  songId: string,
  progressFraction: number,
): void {
  const now = Date.now();
  const percent =
    progressFraction >= 0 ? Math.floor(progressFraction * 100) : -1;

  if (
    now - lastNotificationUpdateTime < 500 &&
    Math.abs(percent - lastReportedPercent) < 5
  ) {
    return;
  }

  lastNotificationUpdateTime = now;
  lastReportedPercent = percent;
  syncDownloadNotification(songId, progressFraction);
}

export function cancelAllDownloads(): void {
  isWaitingForWifi = false;
  isWaitingForConnection = false;
  for (const songId of Array.from(activeControllers.keys())) {
    cancelSongCaching(songId);
  }
  const queueState = getDownloadQueueState();
  if (queueState.active) {
    removeFromDownloadQueue(queueState.active);
    clearAllRequestersForSong(queueState.active);
  }
  for (const songId of queueState.pending) {
    removeFromDownloadQueue(songId);
    clearAllRequestersForSong(songId);
  }
  stopDownloadForegroundService();
  notifyCacheQueueUpdated();
}

addDownloadCancelListener(() => {
  cancelAllDownloads();
});

export function dequeuePendingSong(songId: string): void {
  removeFromDownloadQueue(songId);
  clearAllRequestersForSong(songId);
  notifyCacheQueueUpdated();
  const queueState = getDownloadQueueState();
  if (!queueState.active && queueState.pending.length === 0) {
    isWaitingForWifi = false;
    isWaitingForConnection = false;
    stopDownloadForegroundService();
  } else if (isWaitingForWifi) {
    syncWaitingForWifiNotification();
  } else if (isWaitingForConnection) {
    syncWaitingForConnectionNotification();
  }
}

export function tryStartNextDownload(): void {
  ensureConnectivitySubscribed();
  if (activeControllers.size > 0 || isQueueAdvancing) {
    return;
  }
  const nextSongId = getNextPendingDownload();
  if (!nextSongId) {
    isWaitingForWifi = false;
    stopDownloadForegroundService();
    return;
  }

  if (getConnectivityState().isEffectivelyOffline) {
    isWaitingForConnection = true;
    syncWaitingForConnectionNotification();
    return;
  }
  isWaitingForConnection = false;

  if (getDownloadWifiOnlySetting() && !isWifiConnected()) {
    isWaitingForWifi = true;
    syncWaitingForWifiNotification();
    return;
  }
  isWaitingForWifi = false;

  isQueueAdvancing = true;
  manuallyCancelledIds.delete(nextSongId);
  markDownloadActive(nextSongId);
  notifyCacheQueueUpdated();

  lastNotificationUpdateTime = 0;
  lastReportedPercent = -1;
  syncDownloadNotification(nextSongId, 0);

  (async () => {
    let pausedForOffline = false;
    try {
      await cacheSongManually(nextSongId);
    } catch (err) {
      const wasManualCancel = manuallyCancelledIds.delete(nextSongId);
      if (
        !wasManualCancel &&
        (isNetworkError(err) || getConnectivityState().isEffectivelyOffline)
      ) {
        pausedForOffline = true;
        revertActiveDownloadsToPending();
        isWaitingForConnection = true;
        syncWaitingForConnectionNotification();
      } else {
        handleNetworkOrOfflineError(err);
      }
    } finally {
      manuallyCancelledIds.delete(nextSongId);
      if (!pausedForOffline) {
        removeFromDownloadQueue(nextSongId);
        clearAllRequestersForSong(nextSongId);
      }
      notifyCacheQueueUpdated();
      isQueueAdvancing = false;
      if (!pausedForOffline && !isWaitingForWifi && !isWaitingForConnection) {
        tryStartNextDownload();
      }
    }
  })();
}

export function updateDownloadWifiOnlySetting(enabled: boolean): void {
  setDownloadWifiOnlySetting(enabled);
  try {
    setNativeDownloadWifiOnly?.(enabled)?.catch?.(() => {});
  } catch {}
  if (!enabled) {
    if (isWaitingForWifi) {
      isWaitingForWifi = false;
      tryStartNextDownload();
    }
  } else {
    if (!isWifiConnected()) {
      const queueState = getDownloadQueueState();
      if (queueState.active || queueState.pending.length > 0) {
        isWaitingForWifi = true;
        if (activeControllers.size > 0) {
          for (const songId of Array.from(activeControllers.keys())) {
            cancelSongCaching(songId, { keepInQueue: true });
          }
          revertActiveDownloadsToPending();
          notifyCacheQueueUpdated();
        }
        syncWaitingForWifiNotification();
      }
    }
  }
}

addNetworkChangeListener((isWifi) => {
  if (getDownloadWifiOnlySetting()) {
    if (isWifi) {
      if (isWaitingForWifi) {
        isWaitingForWifi = false;
        tryStartNextDownload();
      }
    } else {
      const queueState = getDownloadQueueState();
      if (queueState.active || queueState.pending.length > 0) {
        isWaitingForWifi = true;
        if (activeControllers.size > 0) {
          for (const songId of Array.from(activeControllers.keys())) {
            cancelSongCaching(songId, { keepInQueue: true });
          }
          revertActiveDownloadsToPending();
          notifyCacheQueueUpdated();
        }
        syncWaitingForWifiNotification();
      }
    }
  }
});

export function pauseActiveDownloadsForOffline(): void {
  const queueState = getDownloadQueueState();
  if (
    activeControllers.size === 0 &&
    !queueState.active &&
    queueState.pending.length === 0
  ) {
    return;
  }
  isWaitingForConnection = true;
  if (activeControllers.size > 0) {
    for (const songId of Array.from(activeControllers.keys())) {
      cancelSongCaching(songId, { keepInQueue: true });
    }
    revertActiveDownloadsToPending();
    notifyCacheQueueUpdated();
  }
  syncWaitingForConnectionNotification();
}

let isConnectivitySubscribed = false;

function ensureConnectivitySubscribed(): void {
  if (isConnectivitySubscribed) return;
  if (typeof subscribeConnectivity !== "function") return;
  isConnectivitySubscribed = true;
  subscribeConnectivity((conn) => {
    if (conn.isEffectivelyOffline) {
      pauseActiveDownloadsForOffline();
    } else if (isWaitingForConnection) {
      isWaitingForConnection = false;
      tryStartNextDownload();
    }
  });
}

export function resumePendingDownloadsAfterRestart(): string[] {
  ensureConnectivitySubscribed();
  const revertedIds = revertActiveDownloadsToPending();
  const cacheDir = new Directory(Paths.document, "manual-cache");

  for (const songId of revertedIds) {
    try {
      const song = getSongById(songId);
      const suffix = song?.suffix || "mp3";
      const file = new File(cacheDir, `${songId}.${suffix}`);
      if (file.exists) {
        file.delete();
      }
    } catch (e) {
      console.error("failed to clean up partial file for reverted download:", e);
    }
  }

  notifyCacheQueueUpdated();
  tryStartNextDownload();
  return revertedIds;
}

export function cancelSongCaching(
  songId: string,
  options?: { keepInQueue?: boolean },
): boolean {
  const controller = activeControllers.get(songId);
  if (controller) {
    if (!options?.keepInQueue) {
      manuallyCancelledIds.add(songId);
    }
    controller.abort();
    activeControllers.delete(songId);
    notifySongCacheProgress(songId, 0);
    notifySongCacheUpdated(songId, getSongCacheEntry(songId));
    return true;
  }
  return false;
}

export function isSongCaching(songId: string): boolean {
  return activeControllers.has(songId);
}

export function getActiveDownloadSongIds(): string[] {
  return Array.from(activeControllers.keys());
}

export async function cacheSongManually(
  songId: string,
  onProgress?: (progress: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const song = getSongById(songId);
  if (!song) {
    throw new Error(`song with id ${songId} not found`);
  }

  // Cancel any existing active download for this song
  cancelSongCaching(songId);

  const autoController = activeAutoControllers.get(songId);
  if (autoController) {
    autoController.abort();
    activeAutoControllers.delete(songId);
  }

  const controller = new AbortController();
  activeControllers.set(songId, controller);

  if (signal) {
    signal.addEventListener("abort", () => {
      controller.abort();
    });
  }

  const suffix = song.suffix || "mp3";
  const streamUrl = await getSongStreamUrl(songId);

  const cacheDir = new Directory(Paths.document, "manual-cache");
  if (!cacheDir.exists) {
    cacheDir.create({ idempotent: true });
  }

  notifySongCacheProgress(songId, 0);
  onProgress?.(0);

  const destination = new File(cacheDir, `${songId}.${suffix}`);
  const coverPromise = cacheSongCoverArt(song, controller.signal);

  try {
    const downloadedFile = await File.downloadFileAsync(
      streamUrl,
      destination,
      {
        idempotent: true,
        signal: controller.signal,
        onProgress: (event) => {
          let progressFraction = 0;
          if (event.totalBytes > 0) {
            progressFraction = Math.min(
              1,
              Math.max(0, event.bytesWritten / event.totalBytes),
            );
          } else {
            // If content-length header was not provided
            progressFraction = -1;
          }
          notifySongCacheProgress(songId, progressFraction);
          onProgress?.(progressFraction);
          updateForegroundProgressThrottled(songId, progressFraction);
        },
      },
    );

    const fileSizeBytes = downloadedFile.size || destination.size || 0;
    const filePath = downloadedFile.uri || destination.uri;

    const oldEntry = getSongCacheEntry(songId);
    if (oldEntry?.filePath && oldEntry.filePath !== filePath) {
      try {
        const oldFile = new File(oldEntry.filePath);
        if (oldFile.exists) {
          oldFile.delete();
        }
      } catch {
        // Ignore file deletion error
      }
    }

    upsertSongCacheEntry(songId, SongCacheType.Manual, filePath, fileSizeBytes);

    try {
      await coverPromise;
    } catch {
      // Cover art failure does not fail manual song caching
    }

    const entry = getSongCacheEntry(songId);
    if (entry) {
      notifySongCacheUpdated(songId, entry);
    }
  } catch (error: any) {
    // If download was aborted or cancelled, clean up partial destination file
    try {
      if (destination.exists) {
        destination.delete();
      }
    } catch {
      // Ignore file deletion error
    }
    throw error;
  } finally {
    if (activeControllers.get(songId) === controller) {
      activeControllers.delete(songId);
    }
  }
}

export async function autoCacheSong(songId: string): Promise<void> {
  if (!getAutoCacheEnabled()) {
    return;
  }
  if (getConnectivityState().isEffectivelyOffline) {
    return;
  }
  if (getDownloadWifiOnlySetting() && !isWifiConnected()) {
    return;
  }

  const song = getSongById(songId);
  if (!song) {
    return;
  }

  // Do not auto-cache if an entry already exists in song_cache or already auto-caching
  if (getSongCacheEntry(songId) || activeAutoControllers.has(songId)) {
    return;
  }

  const controller = new AbortController();
  activeAutoControllers.set(songId, controller);

  const suffix = song.suffix || "mp3";
  let destination: File | null = null;
  const coverPromise = cacheSongCoverArt(song, controller.signal);

  try {
    const streamUrl = await getSongStreamUrl(songId);

    const cacheDir = new Directory(Paths.document, "auto-cache");
    if (!cacheDir.exists) {
      cacheDir.create({ idempotent: true });
    }

    destination = new File(cacheDir, `${songId}.${suffix}`);

    const downloadedFile = await File.downloadFileAsync(
      streamUrl,
      destination,
      {
        idempotent: true,
        signal: controller.signal,
      },
    );

    // Guard: only insert if no existing row for that song already
    // (don't overwrite a manually cached song with an auto entry)
    const existingEntry = getSongCacheEntry(songId);
    if (existingEntry) {
      try {
        if (destination.exists) {
          destination.delete();
        }
      } catch {
        // Ignore file deletion error
      }
      return;
    }

    const fileSizeBytes = downloadedFile.size || destination.size || 0;
    const filePath = downloadedFile.uri || destination.uri;

    const maxBytes = getAutoCacheMaxBytes();
    let currentTotal = getAutoCacheTotalSize();

    if (currentTotal + fileSizeBytes > maxBytes) {
      while (currentTotal + fileSizeBytes > maxBytes) {
        const lruEntries = getLeastRecentlyUsedAutoCacheEntries(1);
        if (!lruEntries || lruEntries.length === 0) {
          break;
        }
        const victim = lruEntries[0];
        try {
          const victimFile = new File(victim.filePath);
          if (victimFile.exists) {
            victimFile.delete();
          }
        } catch (e) {
          console.error("failed to delete evicted auto-cache file:", e);
          logError("cache", "failed to delete evicted auto-cache file", e);
        }
        const victimSong = getSongById(victim.songId);
        const victimCoverId = victimSong?.coverArt || victimSong?.albumId || victimSong?.id;
        deleteSongCacheEntry(victim.songId);
        if (victimCoverId && !isCoverArtUsedByOtherCachedSongs(victimCoverId)) {
          deleteCachedCoverArt(victimCoverId);
        }
        notifySongCacheUpdated(victim.songId, null);
        currentTotal -= victim.fileSizeBytes;
      }

      // Edge case: if maxBytes is smaller than this single file, stop once bucket is empty and skip caching
      if (currentTotal + fileSizeBytes > maxBytes) {
        try {
          if (destination.exists) {
            destination.delete();
          }
        } catch {
          // Ignore file deletion error
        }
        return;
      }
    }

    const inserted = insertSongCacheEntryIfNotExists(
      songId,
      SongCacheType.Auto,
      filePath,
      fileSizeBytes,
    );

    if (inserted) {
      try {
        await coverPromise;
      } catch {
        // Ignore cover art failure
      }
      const entry = getSongCacheEntry(songId);
      if (entry) {
        notifySongCacheUpdated(songId, entry);
      }
    } else {
      try {
        if (destination.exists) {
          destination.delete();
        }
      } catch {
        // Ignore file deletion error
      }
    }
  } catch (error: any) {
    const isAbort =
      controller.signal.aborted ||
      error?.name === "AbortError" ||
      error?.message?.toLowerCase?.().includes("abort");
    if (!isAbort) {
      console.error("failed to auto-cache track:", songId, error);
      logError("cache", "failed to auto-cache track", { songId, error });
    }
    // If download was aborted or failed, clean up partial destination file
    try {
      if (destination && destination.exists) {
        destination.delete();
      }
    } catch (deleteErr) {
      console.error("failed to delete partial auto-cache file:", deleteErr);
    }
  } finally {
    if (activeAutoControllers.get(songId) === controller) {
      activeAutoControllers.delete(songId);
    }
  }
}

export async function reconcileNativeAutoCache(
  items: PendingAutoCacheTrackInfo[],
): Promise<void> {
  if (!getAutoCacheEnabled()) {
    return;
  }

  const reconciledCoverSongs = new Map<
    string,
    { coverArt?: string | null; albumId?: string | null; id: string }
  >();

  for (const item of items) {
    const songId = item.mediaId;
    if (!songId) continue;

    const existingEntry = getSongCacheEntry(songId);
    if (existingEntry) {
      continue;
    }

    if (item.status === "completed" && item.filePath) {
      try {
        const file = new File(item.filePath);
        if (file.exists) {
          const fileSizeBytes = item.fileSizeBytes || file.size || 0;
          const maxBytes = getAutoCacheMaxBytes();
          let currentTotal = getAutoCacheTotalSize();

          if (currentTotal + fileSizeBytes > maxBytes) {
            while (currentTotal + fileSizeBytes > maxBytes) {
              const lruEntries = getLeastRecentlyUsedAutoCacheEntries(1);
              if (!lruEntries || lruEntries.length === 0) break;
              const victim = lruEntries[0];
              try {
                const victimFile = new File(victim.filePath);
                if (victimFile.exists) victimFile.delete();
              } catch (e) {
                console.error("failed to delete evicted auto-cache file:", e);
          logError("cache", "failed to delete evicted auto-cache file", e);
              }
              const victimSong = getSongById(victim.songId);
              const victimCoverId = victimSong?.coverArt || victimSong?.albumId || victimSong?.id;
              deleteSongCacheEntry(victim.songId);
              if (victimCoverId && !isCoverArtUsedByOtherCachedSongs(victimCoverId)) {
                deleteCachedCoverArt(victimCoverId);
              }
              notifySongCacheUpdated(victim.songId, null);
              currentTotal -= victim.fileSizeBytes;
            }
          }

          if (currentTotal + fileSizeBytes <= maxBytes) {
            const inserted = insertSongCacheEntryIfNotExists(
              songId,
              SongCacheType.Auto,
              item.filePath,
              fileSizeBytes,
            );
            if (inserted) {
              const song = getSongById(songId);
              if (song) {
                const coverKey = song.coverArt || song.albumId || song.id;
                if (coverKey && !reconciledCoverSongs.has(coverKey)) {
                  reconciledCoverSongs.set(coverKey, song);
                }
              }
              const entry = getSongCacheEntry(songId);
              if (entry) {
                notifySongCacheUpdated(songId, entry);
              }
              continue;
            }
          } else {
            try {
              if (file.exists) file.delete();
            } catch {}
          }
        }
      } catch (err) {
        console.error("failed to reconcile native auto-cached file:", err);
        logError("cache", "failed to reconcile native auto-cached file", {
          songId,
          error: err,
        });
      }
    }

    // Fallback: native auto-cache failed or incomplete
    try {
      await autoCacheSong(songId);
    } catch (err) {
      console.error("failed fallback auto-cache for track:", songId, err);
      logError("cache", "failed fallback auto-cache for track", {
        songId,
        error: err,
      });
    }
  }

  if (reconciledCoverSongs.size > 0) {
    await Promise.allSettled(
      Array.from(reconciledCoverSongs.values()).map((song) =>
        cacheSongCoverArt(song).catch(() => {}),
      ),
    );
  }
}

export async function clearAllAutoCachedSongs(): Promise<void> {
  // Abort and clear all in-flight auto caching operations
  activeAutoControllers.forEach((controller) => {
    try {
      controller.abort();
    } catch {
      // Ignore abort errors
    }
  });
  activeAutoControllers.clear();

  // Get all auto-cached song IDs before deletion to notify listeners
  let autoSongIds: string[] = [];
  try {
    autoSongIds = getAutoCacheSongIds();
  } catch (error) {
    console.error("failed to get auto-cached song ids:", error);
  }

  // Delete auto-cache directory and its contents
  try {
    const autoCacheDir = new Directory(Paths.document, "auto-cache");
    if (autoCacheDir.exists) {
      autoCacheDir.delete();
    }
  } catch (error) {
    console.error("failed to delete auto cache directory:", error);
  }

  // Delete all auto-cache rows from database
  try {
    deleteAutoSongCacheEntries();
  } catch (error) {
    console.error("failed to delete auto song cache entries from db:", error);
  }

  // Clean up any cover art files that are no longer used by remaining manual cache songs
  for (const songId of autoSongIds) {
    try {
      const song = getSongById(songId);
      const coverArtId = song?.coverArt || song?.albumId || song?.id;
      if (coverArtId && !isCoverArtUsedByOtherCachedSongs(coverArtId)) {
        deleteCachedCoverArt(coverArtId);
      }
    } catch {
      // Ignore
    }
  }

  // Notify listeners that songs were removed from cache
  autoSongIds.forEach((songId) => {
    notifySongCacheUpdated(songId, null);
  });
}

export async function clearAllCachedSongs(): Promise<void> {
  stopDownloadForegroundService();
  // Cancel and abort all in-flight caching operations
  activeControllers.forEach((controller) => {
    try {
      controller.abort();
    } catch {
      // Ignore abort errors
    }
  });
  activeControllers.clear();

  activeAutoControllers.forEach((controller) => {
    try {
      controller.abort();
    } catch {
      // Ignore abort errors
    }
  });
  activeAutoControllers.clear();

  // Delete manual cache folder and its contents
  try {
    const cacheDir = new Directory(Paths.document, "manual-cache");
    if (cacheDir.exists) {
      cacheDir.delete();
    }
  } catch (error) {
    console.error("failed to delete manual cache directory:", error);
  }

  // Delete auto cache folder and its contents
  try {
    const autoCacheDir = new Directory(Paths.document, "auto-cache");
    if (autoCacheDir.exists) {
      autoCacheDir.delete();
    }
  } catch (error) {
    console.error("failed to delete auto cache directory:", error);
  }

  // Delete cover art cache folder and its contents
  clearAllCachedCoverArt();
}

export const STALE_TMP_MAX_AGE_MS = 60 * 60 * 1000;

const TEMP_SWEEP_DIRS = ["manual-cache", "auto-cache", "cover-cache"] as const;

function isActiveDownloadTempFile(
  fileName: string,
  activeSongIds: Set<string>,
): boolean {
  for (const songId of activeSongIds) {
    if (fileName.startsWith(`${songId}.`)) {
      return true;
    }
  }
  return false;
}

/**
 * Deletes stale `.tmp` files in `manual-cache`, `auto-cache`, and `cover-cache`
 * that are older than `maxAgeMs` and do not belong to an active download.
 */
export function sweepStaleTempFiles(
  maxAgeMs: number = STALE_TMP_MAX_AGE_MS,
  now: number = Date.now(),
): number {
  const activeSongIds = new Set<string>([
    ...activeControllers.keys(),
    ...activeAutoControllers.keys(),
  ]);
  let deletedCount = 0;

  for (const dirName of TEMP_SWEEP_DIRS) {
    try {
      const dir = new Directory(Paths.document, dirName);
      if (!dir.exists) {
        continue;
      }

      const entries = dir.list();
      for (const entry of entries) {
        if (
          entry instanceof Directory ||
          typeof (entry as any).list === "function"
        ) {
          continue;
        }

        const file = entry as File;
        const fileName = file.name ?? file.uri?.split("/").pop() ?? "";
        if (!fileName.endsWith(".tmp")) {
          continue;
        }

        if (
          dirName !== "cover-cache" &&
          isActiveDownloadTempFile(fileName, activeSongIds)
        ) {
          continue;
        }

        const lastModified = file.lastModified;
        if (typeof lastModified !== "number") {
          continue;
        }

        if (now - lastModified > maxAgeMs) {
          try {
            file.delete();
            deletedCount++;
          } catch (e) {
            console.error(`failed to delete stale temp file ${fileName}:`, e);
            logError("cache", "failed to delete stale temp file", {
              dirName,
              fileName,
              error: e,
            });
          }
        }
      }
    } catch (e) {
      console.error(`failed to sweep stale temp files in ${dirName}:`, e);
      logError("cache", "failed to sweep stale temp files", {
        dirName,
        error: e,
      });
    }
  }

  if (deletedCount > 0) {
    logInfo("cache", "swept stale temp files", { deletedCount });
  }

  return deletedCount;
}
