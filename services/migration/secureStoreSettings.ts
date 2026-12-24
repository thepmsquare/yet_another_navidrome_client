import * as SecureStore from "expo-secure-store";

import { getSyncMeta, setSyncMeta } from "@/services/db";

/**
 * non-secret preference keys that previously lived in `expo-secure-store` and
 * are now stored in sqlite `sync_meta`.
 */
export const NON_SECRET_SECURE_STORE_KEYS = [
  "home_sections",
  "last_seen_version_code",
  "legacy_cache_prompt_dismissed",
  "legacy_cache_cleared_bytes",
  "stop_playback_on_task_removed",
] as const;

export type NonSecretSecureStoreKey =
  (typeof NON_SECRET_SECURE_STORE_KEYS)[number];

/**
 * secure store key marking that the one-time move of non-secret settings into
 * sqlite `sync_meta` has finished. kept in secure store so `logout()` wiping
 * `sync_meta` does not trigger a re-run.
 */
export const SECURE_STORE_SETTINGS_MIGRATION_KEY =
  "migration.secureStoreSettings";
export const SECURE_STORE_SETTINGS_MIGRATION_VALUE = "1";

export type SecureStoreSettingsMigrationResult =
  | { status: "already-complete" }
  | { status: "migrated"; migrated: NonSecretSecureStoreKey[] }
  | { status: "failed"; error: unknown };

/**
 * one-time migration that copies any existing non-secret preference keys from
 * `expo-secure-store` into sqlite `sync_meta` and removes the old secure store
 * entries. existing `sync_meta` values are preserved so retries or newer
 * writes are never overwritten.
 */
export async function migrateSecureStoreSettingsToSyncMeta(): Promise<SecureStoreSettingsMigrationResult> {
  try {
    const done = await SecureStore.getItemAsync(
      SECURE_STORE_SETTINGS_MIGRATION_KEY,
    );
    if (done === SECURE_STORE_SETTINGS_MIGRATION_VALUE) {
      return { status: "already-complete" };
    }
  } catch (error) {
    console.error("failed to read secure store settings migration flag:", error);
    return { status: "failed", error };
  }

  const migrated: NonSecretSecureStoreKey[] = [];

  try {
    for (const key of NON_SECRET_SECURE_STORE_KEYS) {
      const value = await SecureStore.getItemAsync(key);
      if (value !== null) {
        if (getSyncMeta(key) === null) {
          setSyncMeta(key, value);
        }
        await SecureStore.deleteItemAsync(key);
        migrated.push(key);
      }
    }

    await SecureStore.setItemAsync(
      SECURE_STORE_SETTINGS_MIGRATION_KEY,
      SECURE_STORE_SETTINGS_MIGRATION_VALUE,
    );
  } catch (error) {
    console.error(
      "failed to migrate non-secret settings to sync_meta:",
      error,
    );
    return { status: "failed", error };
  }

  return { status: "migrated", migrated };
}
