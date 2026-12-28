import React from "react";
import renderer, { act } from "react-test-renderer";
import * as SecureStore from "expo-secure-store";
import { Button, TextInput } from "react-native-paper";

import ConnectScreen from "@/app/(auth)/connect";
import * as api from "@/services/api";
import * as backup from "@/services/backup";
import * as db from "@/services/db";
import * as lyrics from "@/services/lyrics";
import * as player from "@/services/player";
import { BackupData } from "@/types";

const mockReplace = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({
    replace: mockReplace,
  }),
}));

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn().mockResolvedValue(null),
  setItemAsync: jest.fn().mockResolvedValue(undefined),
  deleteItemAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("expo-clipboard", () => ({
  getStringAsync: jest.fn().mockResolvedValue(""),
}));

jest.mock("@/services/api", () => {
  const pingMock = jest.fn().mockResolvedValue({
    version: "1.16.1",
    serverVersion: "0.54.0",
  });
  return {
    ping: pingMock,
    pingFastestServer: jest.fn().mockImplementation(async (candidates: any[]) => {
      const candidate = candidates[0];
      const res = await pingMock(candidate.url);
      return {
        candidate,
        latencyMs: 10,
        version: res.version,
        serverVersion: res.serverVersion,
      };
    }),
    login: jest.fn().mockResolvedValue(undefined),
    notifyAuthState: jest.fn(),
  };
});

jest.mock("@/services/backup", () => ({
  pickProfileFile: jest.fn(),
}));

jest.mock("@/services/db", () => ({
  setAutoCacheEnabled: jest.fn(),
  setAutoCacheMaxBytes: jest.fn(),
  setHapticsEnabled: jest.fn(),
  setScrobbleMinDuration: jest.fn(),
  setScrobbleMinPercent: jest.fn(),
  setSyncMeta: jest.fn(),
}));

jest.mock("@/services/lyrics", () => ({
  setLyricsMode: jest.fn(),
}));

jest.mock("@/services/player", () => ({
  updateKeepPlayingOnAppDismissed: jest.fn().mockResolvedValue(undefined),
}));

describe("ConnectScreen - handleImportProfile", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should import profile and restore settings, credentials and navigate to sync", async () => {
    const mockProfile: BackupData = {
      app_identifier: "navidrome_client_backup",
      server_url: "https://music.example.com",
      username: "testuser",
      password: "password123",
      settings: {
        auto_cache_enabled: true,
        auto_cache_max_bytes: 2147483648,
        scrobble_min_duration: 120,
        scrobble_min_percent: 60,
        keep_playing_on_app_dismissed: true,
        lyrics_mode: "online_first",
        haptics_enabled: false,
      },
      stop_playback_on_task_removed: false,
      home_sections: [
        { id: "most_played", visible: true },
        { id: "random_tracks", visible: false },
      ],
      export_date: "2026-10-09T03:30:00.000000",
      version: 1,
    };

    (backup.pickProfileFile as jest.Mock).mockResolvedValue(mockProfile);

    let component: renderer.ReactTestRenderer;
    await act(async () => {
      component = renderer.create(<ConnectScreen />);
    });

    const root = component!.root;
    // Find import button
    const buttons = root.findAllByType(Button);
    const importButton = buttons.find((b) => b.props.icon === "file-import");

    expect(importButton).toBeDefined();

    await act(async () => {
      await importButton?.props.onPress();
    });

    // Verify ping and login were called
    expect(api.ping).toHaveBeenCalledWith("https://music.example.com");
    expect(api.login).toHaveBeenCalledWith({
      serverUrl: "https://music.example.com",
      username: "testuser",
      password: "password123",
    });

    // Verify credentials saved
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      "username",
      "testuser",
    );
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      "password",
      "password123",
    );
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      "navidromeVersion",
      "0.54.0",
    );

    // Verify settings applied
    expect(db.setAutoCacheEnabled).toHaveBeenCalledWith(true);
    expect(db.setAutoCacheMaxBytes).toHaveBeenCalledWith(2147483648);
    expect(db.setScrobbleMinDuration).toHaveBeenCalledWith(120);
    expect(db.setScrobbleMinPercent).toHaveBeenCalledWith(60);
    expect(player.updateKeepPlayingOnAppDismissed).toHaveBeenCalledWith(true);
    expect(lyrics.setLyricsMode).toHaveBeenCalledWith("online_first");
    expect(db.setHapticsEnabled).toHaveBeenCalledWith(false);

    // Verify legacy & home sections saved
    expect(db.setSyncMeta).toHaveBeenCalledWith(
      "stop_playback_on_task_removed",
      "false",
    );
    expect(db.setSyncMeta).toHaveBeenCalledWith(
      "home_sections",
      JSON.stringify(mockProfile.home_sections),
    );

    // Verify auth state and router redirect
    expect(api.notifyAuthState).toHaveBeenCalledWith(true);
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: "/sync",
      params: { initial: "true" },
    });
  });

  it("should do nothing if file picker was cancelled", async () => {
    (backup.pickProfileFile as jest.Mock).mockResolvedValue(null);

    let component: renderer.ReactTestRenderer;
    await act(async () => {
      component = renderer.create(<ConnectScreen />);
    });

    const root = component!.root;
    const buttons = root.findAllByType(Button);
    const importButton = buttons.find((b) => b.props.icon === "file-import");

    await act(async () => {
      await importButton?.props.onPress();
    });

    expect(api.ping).not.toHaveBeenCalled();
    expect(api.login).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe("ConnectScreen validation and accessibility", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it("shows field-level feedback for an invalid server URL", async () => {
    let component: renderer.ReactTestRenderer;
    await act(async () => {
      component = renderer.create(<ConnectScreen />);
    });

    const serverInput = component!.root
      .findAllByType(TextInput)
      .find((input) => input.props.label === "server url");
    expect(serverInput).toBeDefined();

    await act(async () => {
      serverInput!.props.onChangeText("not a url");
    });

    const connectButton = component!.root
      .findAllByType(Button)
      .find((button) => button.props.children === "connect");
    await act(async () => {
      connectButton?.props.onPress();
    });

    expect(
      component!.root.findAll(
        (node) =>
          node.props.accessibilityRole === "alert" &&
          node.children.join("") === "enter a valid server url",
      ),
    ).toHaveLength(1);
    expect(api.pingFastestServer).not.toHaveBeenCalled();
  });

  it("announces required username and password errors next to their fields", async () => {
    let component: renderer.ReactTestRenderer;
    await act(async () => {
      component = renderer.create(<ConnectScreen />);
    });

    const serverInput = component!.root
      .findAllByType(TextInput)
      .find((input) => input.props.label === "server url");
    await act(async () => {
      serverInput!.props.onChangeText("music.example.com");
      serverInput!.props.onBlur();
    });
    await act(async () => {
      await component!.root
        .findAllByType(Button)
        .find((button) => button.props.children === "connect")
        ?.props.onPress();
    });

    const loginButton = component!.root
      .findAllByType(Button)
      .find((button) => button.props.children === "login");
    expect(loginButton).toBeDefined();

    await act(async () => {
      loginButton?.props.onPress();
    });

    expect(
      component!.root.findAll(
        (node) =>
          node.props.accessibilityRole === "alert" &&
          node.children.join("") === "enter your username",
      ),
    ).toHaveLength(1);
    expect(
      component!.root.findAll(
        (node) =>
          node.props.accessibilityRole === "alert" &&
          node.children.join("") === "enter your password",
      ),
    ).toHaveLength(1);
  });
});
