import { Image } from "expo-image";
import * as SecureStore from "expo-secure-store";

import { notifyAuthState } from "@/services/api";
import { clearDatabase, clearLyricsCache } from "@/services/db";
import { resetLyricsMode } from "@/services/lyrics";
import { resetPlayer } from "@/services/player";
import { logout } from "@/services/session";
import { clearAllCachedSongs } from "@/services/songCache";

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/services/api", () => ({
  notifyAuthState: jest.fn(),
}));

jest.mock("@/services/db", () => ({
  clearDatabase: jest.fn(),
  clearLyricsCache: jest.fn(),
}));

jest.mock("@/services/lyrics", () => ({
  resetLyricsMode: jest.fn(),
}));

jest.mock("@/services/player", () => ({
  resetPlayer: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/services/songCache", () => ({
  clearAllCachedSongs: jest.fn().mockResolvedValue(undefined),
}));

describe("session service: logout", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("should reset player, clear song cache, clear lyrics cache, clear database, reset lyrics mode, delete keys, and notify auth", async () => {
    const clearDiskSpy = jest
      .spyOn(Image, "clearDiskCache")
      .mockResolvedValueOnce(true);
    const clearMemorySpy = jest
      .spyOn(Image, "clearMemoryCache")
      .mockResolvedValueOnce(true);

    await logout();

    expect(resetPlayer).toHaveBeenCalled();
    expect(clearAllCachedSongs).toHaveBeenCalled();
    expect(clearDiskSpy).toHaveBeenCalled();
    expect(clearMemorySpy).toHaveBeenCalled();
    expect(clearLyricsCache).toHaveBeenCalled();
    expect(clearDatabase).toHaveBeenCalled();
    expect(resetLyricsMode).toHaveBeenCalled();

    const expectedKeys = [
      "subsonicVersion",
      "navidromeVersion",
      "serverUrl",
      "username",
      "password",
    ];
    for (const key of expectedKeys) {
      expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(key);
    }
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalledWith("stop_playback_on_task_removed");
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalledWith("home_sections");
    expect(notifyAuthState).toHaveBeenCalledWith(false);
  });

  it("should handle errors gracefully during logout teardown", async () => {
    (resetPlayer as jest.Mock).mockRejectedValueOnce(new Error("player error"));
    (clearAllCachedSongs as jest.Mock).mockRejectedValueOnce(new Error("cache error"));
    (clearLyricsCache as jest.Mock).mockImplementationOnce(() => {
      throw new Error("lyrics cache clear error");
    });
    (clearDatabase as jest.Mock).mockImplementationOnce(() => {
      throw new Error("db clear error");
    });

    await expect(logout()).resolves.not.toThrow();
    expect(notifyAuthState).toHaveBeenCalledWith(false);
  });

  it("should still clear memory cache if clearing disk cache fails", async () => {
    jest
      .spyOn(Image, "clearDiskCache")
      .mockRejectedValueOnce(new Error("disk cache error"));
    const clearMemorySpy = jest
      .spyOn(Image, "clearMemoryCache")
      .mockResolvedValueOnce(true);

    await expect(logout()).resolves.not.toThrow();
    expect(clearMemorySpy).toHaveBeenCalled();
    expect(notifyAuthState).toHaveBeenCalledWith(false);
  });
});
