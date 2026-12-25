import { Image } from "expo-image";
import * as SecureStore from "expo-secure-store";

import { notifyAuthState } from "@/services/api";
import { clearDatabase, clearLyricsCache } from "@/services/db";
import { logError, logInfo } from "@/services/eventLog";
import { resetLyricsMode } from "@/services/lyrics";
import { resetPlayer } from "@/services/player";
import { clearAllCachedSongs } from "@/services/songCache";

export async function logout(): Promise<void> {
  // 1. Stop audio playback and reset in-memory player state
  try {
    await resetPlayer();
  } catch (error) {
    console.error("failed to reset player on logout:", error);
    logError("session", "failed to reset player on logout", error);
  }

  // 2. Cancel in-flight caching operations and delete cached songs on disk
  try {
    await clearAllCachedSongs();
  } catch (error) {
    console.error("failed to clear song cache on logout:", error);
    logError("session", "failed to clear song cache on logout", error);
  }

  // 2b. Clear expo-image memory and disk caches
  try {
    await Image.clearDiskCache?.();
  } catch (error) {
    console.error("failed to clear image disk cache on logout:", error);
    logError("session", "failed to clear image disk cache on logout", error);
  }
  try {
    await Image.clearMemoryCache?.();
  } catch (error) {
    console.error("failed to clear image memory cache on logout:", error);
    logError("session", "failed to clear image memory cache on logout", error);
  }

  // 3. Clear SQLite database tables, lyrics cache, and in-memory lyrics mode
  try {
    clearLyricsCache();
    clearDatabase();
    resetLyricsMode();
  } catch (error) {
    console.error("failed to clear database on logout:", error);
    logError("session", "failed to clear database on logout", error);
  }

  // 4. Delete all auth credentials & stored preferences in parallel
  const keysToDelete = [
    "subsonicVersion",
    "navidromeVersion",
    "serverUrl",
    "username",
    "password",
  ];
  await Promise.allSettled(
    keysToDelete.map((key) => SecureStore.deleteItemAsync(key)),
  );

  // 5. Notify auth state listeners
  notifyAuthState(false);
  logInfo("session", "user logged out");
}
