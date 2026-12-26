import {
  addSongToPlaylists,
  setRating,
  star,
  unstar,
} from "@/services/api";
import {
  getConnectivityState,
  reportServerNetworkError,
} from "@/services/connectivity";
import {
  addPendingMutation,
  appendSongToPlaylistLocal,
  clearPendingMutations as clearPendingMutationsDb,
  getPendingMutations,
  incrementPendingMutationAttempts,
  removePendingMutation as removePendingMutationDb,
  updateAlbumStarred,
  updateArtistStarred,
  updateSongRating,
  updateSongStarred,
} from "@/services/db";
import { logError, logInfo, logWarning } from "@/services/eventLog";
import type {
  AddToPlaylistMutationPayload,
  MutationPayload,
  MutationType,
  PendingMutation,
  SetRatingMutationPayload,
  StarMutationPayload,
} from "@/types";
import { isNetworkError } from "@/utils/network";

let isSyncing = false;
type QueueListener = () => void;
const listeners = new Set<QueueListener>();

export function subscribeMutationQueue(listener: QueueListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyMutationQueueChanged(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch (err) {
      console.error("error in mutation queue listener:", err);
    }
  }
}

export function isMutationSyncInProgress(): boolean {
  return isSyncing;
}

export function deletePendingMutation(id: number): void {
  removePendingMutationDb(id);
  notifyMutationQueueChanged();
}

export function clearAllPendingMutations(): void {
  clearPendingMutationsDb();
  notifyMutationQueueChanged();
}

function normalizeStarPayload(
  paramsOrId: string | StarMutationPayload,
): StarMutationPayload {
  return typeof paramsOrId === "string" ? { id: paramsOrId } : paramsOrId;
}

function applyStarOptimistic(
  payload: StarMutationPayload,
  starredValue: string | null,
): void {
  const applyIds = (
    raw: string | string[] | undefined,
    updater: (id: string, val: string | null) => void,
  ) => {
    if (!raw) return;
    const ids = Array.isArray(raw) ? raw : [raw];
    for (const id of ids) {
      try {
        updater(id, starredValue);
      } catch (err) {
        console.error("failed to apply optimistic starred update:", err);
      }
    }
  };

  applyIds(payload.id, updateSongStarred);
  applyIds(payload.albumId, updateAlbumStarred);
  applyIds(payload.artistId, updateArtistStarred);
}

function enqueueMutation(type: MutationType, payload: MutationPayload): void {
  if (typeof addPendingMutation === "function") {
    addPendingMutation(type, payload);
  }
  notifyMutationQueueChanged();
}

export async function queueableStar(
  paramsOrId: string | StarMutationPayload,
): Promise<{ queued: boolean }> {
  const payload = normalizeStarPayload(paramsOrId);
  applyStarOptimistic(payload, new Date().toISOString());

  if (getConnectivityState().isEffectivelyOffline) {
    enqueueMutation("star", payload);
    return { queued: true };
  }

  try {
    if (typeof paramsOrId === "string") {
      await star(paramsOrId);
    } else {
      await star(paramsOrId);
    }
    return { queued: false };
  } catch (err) {
    if (isNetworkError(err)) {
      reportServerNetworkError();
      enqueueMutation("star", payload);
      return { queued: true };
    }
    throw err;
  }
}

export async function queueableUnstar(
  paramsOrId: string | StarMutationPayload,
): Promise<{ queued: boolean }> {
  const payload = normalizeStarPayload(paramsOrId);
  applyStarOptimistic(payload, null);

  if (getConnectivityState().isEffectivelyOffline) {
    enqueueMutation("unstar", payload);
    return { queued: true };
  }

  try {
    if (typeof paramsOrId === "string") {
      await unstar(paramsOrId);
    } else {
      await unstar(paramsOrId);
    }
    return { queued: false };
  } catch (err) {
    if (isNetworkError(err)) {
      reportServerNetworkError();
      enqueueMutation("unstar", payload);
      return { queued: true };
    }
    throw err;
  }
}

export async function queueableSetRating(
  id: string,
  rating: number,
): Promise<{ queued: boolean }> {
  const targetRating = rating === 0 ? null : rating;
  try {
    updateSongRating(id, targetRating);
  } catch (err) {
    console.error("failed to apply optimistic rating update:", err);
  }

  const payload: SetRatingMutationPayload = { id, rating };
  if (getConnectivityState().isEffectivelyOffline) {
    enqueueMutation("setRating", payload);
    return { queued: true };
  }

  try {
    await setRating(id, rating);
    return { queued: false };
  } catch (err) {
    if (isNetworkError(err)) {
      reportServerNetworkError();
      enqueueMutation("setRating", payload);
      return { queued: true };
    }
    throw err;
  }
}

export async function queueableAddSongToPlaylists(
  songId: string,
  playlistIds: string[],
): Promise<{
  queued: boolean;
  succeeded: string[];
  failed: { playlistId: string; error: unknown }[];
}> {
  const uniqueIds = Array.from(new Set(playlistIds.filter(Boolean)));
  for (const playlistId of uniqueIds) {
    try {
      appendSongToPlaylistLocal(playlistId, songId);
    } catch (err) {
      console.error("failed to apply optimistic local db mutation:", err);
    }
  }

  if (uniqueIds.length === 0) {
    return { queued: false, succeeded: [], failed: [] };
  }

  const payload: AddToPlaylistMutationPayload = {
    songId,
    playlistIds: uniqueIds,
  };

  if (getConnectivityState().isEffectivelyOffline) {
    enqueueMutation("addToPlaylist", payload);
    return { queued: true, succeeded: uniqueIds, failed: [] };
  }

  try {
    const res = await addSongToPlaylists(songId, uniqueIds);
    return { queued: false, ...res };
  } catch (err) {
    if (isNetworkError(err)) {
      reportServerNetworkError();
      enqueueMutation("addToPlaylist", payload);
      return { queued: true, succeeded: uniqueIds, failed: [] };
    }
    throw err;
  }
}

async function executeMutation(item: PendingMutation): Promise<void> {
  switch (item.type) {
    case "star": {
      await star(item.payload as StarMutationPayload);
      return;
    }
    case "unstar": {
      await unstar(item.payload as StarMutationPayload);
      return;
    }
    case "setRating": {
      const { id, rating } = item.payload as SetRatingMutationPayload;
      await setRating(id, rating);
      return;
    }
    case "addToPlaylist": {
      const { songId, playlistIds } =
        item.payload as AddToPlaylistMutationPayload;
      const result = await addSongToPlaylists(songId, playlistIds);
      if (result.failed.length > 0 && result.succeeded.length > 0) {
        logWarning("mutation", "queued addToPlaylist partially failed", {
          mutationId: item.id,
          songId,
          succeeded: result.succeeded.length,
          failed: result.failed.length,
        });
      }
      if (result.failed.length > 0 && result.succeeded.length === 0) {
        throw new Error(
          String(result.failed[0].error || "failed to add to playlists"),
        );
      }
      return;
    }
  }
}

export async function syncSinglePendingMutation(id: number): Promise<boolean> {
  if (isSyncing) {
    return false;
  }

  const pending = getPendingMutations();
  const item = pending.find((p) => p.id === id);
  if (!item) {
    return false;
  }

  try {
    await executeMutation(item);
    removePendingMutationDb(item.id);
    notifyMutationQueueChanged();
    return true;
  } catch (err) {
    console.error(`failed to sync pending mutation ${item.id}:`, err);
    logError("mutation", "failed to sync pending mutation", {
      mutationId: item.id,
      type: item.type,
      attempts: item.attempts + 1,
      error: err,
    });
    incrementPendingMutationAttempts(item.id);
    notifyMutationQueueChanged();
    return false;
  }
}

export async function syncPendingMutations(): Promise<{
  synced: number;
  failed: number;
}> {
  if (isSyncing) {
    return { synced: 0, failed: 0 };
  }

  isSyncing = true;
  notifyMutationQueueChanged();
  let synced = 0;
  let failed = 0;

  try {
    const pending = getPendingMutations();
    for (const item of pending) {
      try {
        await executeMutation(item);
        removePendingMutationDb(item.id);
        synced++;
        notifyMutationQueueChanged();
      } catch (err) {
        console.error(`failed to sync pending mutation ${item.id}:`, err);
        logError("mutation", "failed to sync pending mutation", {
          mutationId: item.id,
          type: item.type,
          attempts: item.attempts + 1,
          error: err,
        });
        incrementPendingMutationAttempts(item.id);
        failed++;
        notifyMutationQueueChanged();
      }
    }
  } finally {
    isSyncing = false;
    notifyMutationQueueChanged();
  }

  if (synced > 0 || failed > 0) {
    logInfo("mutation", "pending mutation sync finished", { synced, failed });
  }

  return { synced, failed };
}
