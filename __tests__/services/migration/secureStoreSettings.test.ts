import * as SecureStore from "expo-secure-store";

import { getSyncMeta, setSyncMeta } from "@/services/db";
import {
  migrateSecureStoreSettingsToSyncMeta,
  NON_SECRET_SECURE_STORE_KEYS,
  SECURE_STORE_SETTINGS_MIGRATION_KEY,
  SECURE_STORE_SETTINGS_MIGRATION_VALUE,
} from "@/services/migration/secureStoreSettings";

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

jest.mock("@/services/db", () => ({
  getSyncMeta: jest.fn(),
  setSyncMeta: jest.fn(),
}));

const mockGetItem = SecureStore.getItemAsync as jest.Mock;
const mockSetItem = SecureStore.setItemAsync as jest.Mock;
const mockDeleteItem = SecureStore.deleteItemAsync as jest.Mock;
const mockGetSyncMeta = getSyncMeta as jest.Mock;
const mockSetSyncMeta = setSyncMeta as jest.Mock;

describe("migrateSecureStoreSettingsToSyncMeta", () => {
  beforeEach(() => {
    mockGetItem.mockReset().mockResolvedValue(null);
    mockSetItem.mockReset().mockResolvedValue(undefined);
    mockDeleteItem.mockReset().mockResolvedValue(undefined);
    mockGetSyncMeta.mockReset().mockReturnValue(null);
    mockSetSyncMeta.mockReset();
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("skips when already completed", async () => {
    mockGetItem.mockResolvedValueOnce(SECURE_STORE_SETTINGS_MIGRATION_VALUE);

    await expect(migrateSecureStoreSettingsToSyncMeta()).resolves.toEqual({
      status: "already-complete",
    });
    expect(mockSetSyncMeta).not.toHaveBeenCalled();
    expect(mockDeleteItem).not.toHaveBeenCalled();
  });

  it("moves present keys into sync_meta, deletes from secure store, and marks complete", async () => {
    const store: Record<string, string> = {
      home_sections: '[{"id":"most_played","visible":true}]',
      last_seen_version_code: "100",
      stop_playback_on_task_removed: "true",
    };
    mockGetItem.mockImplementation(async (key: string) => store[key] ?? null);

    await expect(migrateSecureStoreSettingsToSyncMeta()).resolves.toEqual({
      status: "migrated",
      migrated: [
        "home_sections",
        "last_seen_version_code",
        "stop_playback_on_task_removed",
      ],
    });

    expect(mockSetSyncMeta).toHaveBeenCalledWith(
      "home_sections",
      '[{"id":"most_played","visible":true}]',
    );
    expect(mockSetSyncMeta).toHaveBeenCalledWith("last_seen_version_code", "100");
    expect(mockSetSyncMeta).toHaveBeenCalledWith(
      "stop_playback_on_task_removed",
      "true",
    );
    expect(mockDeleteItem).toHaveBeenCalledWith("home_sections");
    expect(mockDeleteItem).toHaveBeenCalledWith("last_seen_version_code");
    expect(mockDeleteItem).toHaveBeenCalledWith(
      "stop_playback_on_task_removed",
    );
    expect(mockDeleteItem).toHaveBeenCalledTimes(3);
    expect(mockSetItem).toHaveBeenCalledWith(
      SECURE_STORE_SETTINGS_MIGRATION_KEY,
      SECURE_STORE_SETTINGS_MIGRATION_VALUE,
    );
  });

  it("does not overwrite existing sync_meta values, still cleans up secure store", async () => {
    mockGetItem.mockImplementation(async (key: string) =>
      key === "home_sections" ? '[{"id":"old","visible":false}]' : null,
    );
    mockGetSyncMeta.mockImplementation((key: string) =>
      key === "home_sections" ? '[{"id":"new","visible":true}]' : null,
    );

    const result = await migrateSecureStoreSettingsToSyncMeta();
    expect(result).toEqual({
      status: "migrated",
      migrated: ["home_sections"],
    });
    expect(mockSetSyncMeta).not.toHaveBeenCalled();
    expect(mockDeleteItem).toHaveBeenCalledWith("home_sections");
  });

  it("returns failed and does not mark complete when a write throws", async () => {
    const error = new Error("disk full");
    mockGetItem.mockImplementation(async (key: string) =>
      key === NON_SECRET_SECURE_STORE_KEYS[0] ? "val" : null,
    );
    mockSetSyncMeta.mockImplementation(() => {
      throw error;
    });

    await expect(migrateSecureStoreSettingsToSyncMeta()).resolves.toEqual({
      status: "failed",
      error,
    });
    expect(mockSetItem).not.toHaveBeenCalled();
    expect(mockDeleteItem).not.toHaveBeenCalled();
  });
});
