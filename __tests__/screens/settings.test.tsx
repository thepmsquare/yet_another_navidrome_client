import { Button, Switch, Text } from "react-native-paper";
import renderer from "react-test-renderer";

jest.mock("react-native-reanimated", () => {
  const { View } = require("react-native");
  return {
    __esModule: true,
    default: { View },
    useSharedValue: (init: any) => ({ value: init }),
    useAnimatedStyle: (fn: any) => fn(),
    withTiming: (val: any) => val,
    withSpring: (val: any) => val,
    runOnJS: (fn: any) => fn,
  };
});

jest.mock("react-native-gesture-handler", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    GestureDetector: ({ children, gesture }: any) =>
      React.createElement(
        View,
        { testID: "gesture-detector", gesture },
        children,
      ),
    Gesture: {
      Pan: () => {
        const panObj: any = {
          enabled: () => panObj,
          minDistance: () => panObj,
          onStart: () => panObj,
          onUpdate: () => panObj,
          onFinalize: () => panObj,
        };
        return panObj;
      },
    },
  };
});

import SettingsScreen from "@/app/(main)/settings";
import * as db from "@/services/db";
import * as player from "@/services/player";
import { APP_VERSION, APP_VERSION_CODE } from "@/utils/constants";
import { triggerHapticSelection } from "@/utils/haptics";

const mockReplace = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({
    replace: mockReplace,
  }),
  useFocusEffect: (cb: () => void) => require("react").useEffect(cb, [cb]),
}));

jest.mock("@/utils/haptics", () => ({
  triggerHapticSelection: jest.fn(),
}));

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn().mockImplementation((key: string) => {
    if (key === "username") return Promise.resolve("testuser");
    if (key === "serverUrl") return Promise.resolve("https://example.com");
    if (key === "subsonicVersion") return Promise.resolve("1.16.1");
    if (key === "navidromeVersion") return Promise.resolve("0.54.0");
    return Promise.resolve(null);
  }),
  setItemAsync: jest.fn().mockResolvedValue(undefined),
  deleteItemAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/utils/audioOutput", () => ({
  useAudioOutputDevice: jest.fn().mockReturnValue({
    name: "speaker",
    type: "speaker",
    isHeadphones: false,
  }),
}));

jest.mock("@/services/session", () => ({
  logout: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/services/api", () => ({
  client_app_sync: jest.fn().mockResolvedValue({
    synced: true,
    artistCount: 10,
    albumCount: 20,
    songCount: 100,
    playlistCount: 5,
  }),
}));

jest.mock("@/services/backup", () => ({
  exportBackupToFile: jest.fn().mockResolvedValue({ success: true }),
}));

jest.mock("@/services/songCache", () => ({
  clearAllAutoCachedSongs: jest.fn().mockResolvedValue(undefined),
  updateDownloadWifiOnlySetting: jest.fn(),
}));

jest.mock("@/services/legacyCache", () => ({
  checkLegacyOfflineCache: jest.fn().mockResolvedValue({
    exists: false,
    sizeBytes: 0,
    uri: null,
  }),
  deleteLegacyOfflineCache: jest.fn().mockResolvedValue({ success: true }),
}));

jest.mock("@/services/db", () => ({
  getAutoCacheCount: jest.fn().mockReturnValue(0),
  getAutoCacheEnabled: jest.fn().mockReturnValue(true),
  getAutoCacheMaxBytes: jest.fn().mockReturnValue(1073741824),
  getAutoCacheTotalSize: jest.fn().mockReturnValue(0),
  getDownloadWifiOnlySetting: jest.fn().mockReturnValue(false),
  getFontFamilySetting: jest.fn().mockReturnValue("system"),
  getHapticsEnabled: jest.fn().mockReturnValue(true),
  getKeepPlayingOnAppDismissed: jest.fn().mockReturnValue(false),
  getLocalCounts: jest.fn().mockReturnValue({
    artistCount: 10,
    albumCount: 20,
    songCount: 100,
    playlistCount: 5,
  }),
  getScrobbleMinDuration: jest.fn().mockReturnValue(240),
  getScrobbleMinPercent: jest.fn().mockReturnValue(75),
  setAutoCacheEnabled: jest.fn(),
  setAutoCacheMaxBytes: jest.fn(),
  setFontFamilySetting: jest.fn(),
  setHapticsEnabled: jest.fn(),
  setKeepPlayingOnAppDismissed: jest.fn(),
  setScrobbleMinDuration: jest.fn(),
  setScrobbleMinPercent: jest.fn(),
}));

jest.mock("@/services/player", () => ({
  playTestSound: jest.fn().mockResolvedValue(undefined),
  updateKeepPlayingOnAppDismissed: jest.fn().mockResolvedValue(undefined),
  usePlayerState: jest.fn().mockReturnValue({
    isPlaying: false,
  }),
}));

jest.mock("@/services/lyrics", () => ({
  getLyricsMode: jest.fn(() => "file_only"),
  setLyricsMode: jest.fn(),
  subscribeLyricsMode: jest.fn((cb) => {
    cb("file_only");
    return jest.fn();
  }),
}));

jest.mock("react-native-paper", () => {
  const actual = jest.requireActual("react-native-paper");
  const MockDialog = ({ visible, children }: any) =>
    visible ? children : null;
  MockDialog.Title = ({ children }: any) => children;
  MockDialog.Content = ({ children }: any) => children;
  MockDialog.Actions = ({ children }: any) => children;
  return {
    ...actual,
    Portal: ({ children }: any) => children,
    Dialog: MockDialog,
  };
});

describe("SettingsScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders connection and actions sections", async () => {
    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<SettingsScreen />);
    });

    const root = tree.root;
    const texts = root.findAllByType(Text).map((t: any) => t.props.children);

    expect(texts).toContain("connection");
    expect(texts).toContain("username");
    expect(texts).toContain("server");
    expect(texts).toContain("subsonic version");
    expect(texts).toContain("audio output");
    expect(texts).not.toContain("library");
    expect(texts).toContain("actions");
  });

  it("renders playback settings toggle with default false", async () => {
    (db.getKeepPlayingOnAppDismissed as jest.Mock).mockReturnValue(false);

    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<SettingsScreen />);
    });

    const root = tree.root;
    const switches = root.findAllByType(Switch);
    // There are 4 core switches (autoCache, downloadWifiOnly, playback, haptics) plus 6 home section switches
    expect(switches.length).toBe(10);

    const playbackSwitch = switches[2];
    expect(playbackSwitch.props.value).toBe(false);
  });

  it("renders download over wi-fi only toggle and toggling calls updateDownloadWifiOnlySetting", async () => {
    (db.getDownloadWifiOnlySetting as jest.Mock).mockReturnValue(false);

    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<SettingsScreen />);
    });

    const root = tree.root;
    const switches = root.findAllByType(Switch);
    const wifiSwitch = switches[1];
    expect(wifiSwitch.props.value).toBe(false);

    await renderer.act(async () => {
      wifiSwitch.props.onValueChange(true);
    });

    const { updateDownloadWifiOnlySetting } = require("@/services/songCache");
    expect(updateDownloadWifiOnlySetting).toHaveBeenCalledWith(true);
  });

  it("toggling playback switch calls updateKeepPlayingOnAppDismissed", async () => {
    (db.getKeepPlayingOnAppDismissed as jest.Mock).mockReturnValue(false);

    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<SettingsScreen />);
    });

    const root = tree.root;
    const switches = root.findAllByType(Switch);
    const playbackSwitch = switches[2];

    await renderer.act(async () => {
      playbackSwitch.props.onValueChange(true);
    });

    expect(player.updateKeepPlayingOnAppDismissed).toHaveBeenCalledWith(true);
  });

  it("renders haptics toggle with default value", async () => {
    (db.getHapticsEnabled as jest.Mock).mockReturnValue(true);

    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<SettingsScreen />);
    });

    const root = tree.root;
    const switches = root.findAllByType(Switch);
    const hapticsSwitch = switches[3];
    expect(hapticsSwitch.props.value).toBe(true);
  });

  it("toggling haptics switch calls setHapticsEnabled and triggers haptic on enable", async () => {
    (db.getHapticsEnabled as jest.Mock).mockReturnValue(false);

    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<SettingsScreen />);
    });

    const root = tree.root;
    const switches = root.findAllByType(Switch);
    const hapticsSwitch = switches[3];

    await renderer.act(async () => {
      hapticsSwitch.props.onValueChange(true);
    });

    expect(db.setHapticsEnabled).toHaveBeenCalledWith(true);
    expect(triggerHapticSelection).toHaveBeenCalled();
  });

  it("toggling haptics switch off calls setHapticsEnabled without triggering haptic", async () => {
    (db.getHapticsEnabled as jest.Mock).mockReturnValue(true);

    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<SettingsScreen />);
    });

    const root = tree.root;
    const switches = root.findAllByType(Switch);
    const hapticsSwitch = switches[3];

    await renderer.act(async () => {
      hapticsSwitch.props.onValueChange(false);
    });

    expect(db.setHapticsEnabled).toHaveBeenCalledWith(false);
    expect(triggerHapticSelection).not.toHaveBeenCalled();
  });

  it("renders version number and version code below logout button", async () => {
    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<SettingsScreen />);
    });

    const root = tree.root;
    const texts = root.findAllByType(Text);
    const expectedVersionString = `version ${APP_VERSION} (${APP_VERSION_CODE})`;
    const matchingText = texts.find(
      (t: any) =>
        typeof t.props.children === "string" &&
        t.props.children.includes(expectedVersionString),
    );
    expect(matchingText).toBeDefined();
  });

  it("renders 'automatically make available offline' without the word cache", async () => {
    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<SettingsScreen />);
    });

    const root = tree.root;
    const texts = root.findAllByType(Text).map((t: any) => t.props.children);
    expect(texts).toContain("automatically make available offline");
    expect(texts).toContain(
      "automatically make songs available offline while streaming",
    );
    expect(
      texts.some((t: any) => typeof t === "string" && /cache/i.test(t)),
    ).toBe(false);
  });

  it("prompts confirmation when toggling off auto-offline with cached songs", async () => {
    const { Alert } = require("react-native");
    jest.spyOn(Alert, "alert").mockImplementation(() => {});

    (db.getAutoCacheCount as jest.Mock).mockReturnValue(3);
    (db.getAutoCacheTotalSize as jest.Mock).mockReturnValue(15 * 1024 * 1024);

    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<SettingsScreen />);
    });

    const root = tree.root;
    const switches = root.findAllByType(Switch);
    const autoOfflineSwitch = switches[0];

    await renderer.act(async () => {
      autoOfflineSwitch.props.onValueChange(false);
    });

    expect(Alert.alert).toHaveBeenCalledWith(
      "turn off automatically make available offline",
      expect.stringContaining("remove 3 offline track(s)"),
      expect.any(Array),
      { cancelable: true },
    );
  });

  it("does not render sync and force sync in settings (moved to sync screen)", async () => {
    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<SettingsScreen />);
    });

    const root = tree.root;
    const buttons = root.findAllByType(Button);
    const syncBtn = buttons.find((b: any) => b.props.children === "sync");
    const forceSyncBtn = buttons.find(
      (b: any) => b.props.children === "force sync",
    );

    expect(syncBtn).toBeUndefined();
    expect(forceSyncBtn).toBeUndefined();
  });

  it("renders lyrics mode section with options and handles selection", async () => {
    const { setLyricsMode } = require("@/services/lyrics");
    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<SettingsScreen />);
    });

    const root = tree.root;
    const texts = root.findAllByType(Text).map((t: any) => t.props.children);

    expect(texts).toContain("lyrics");
    expect(texts).toContain("library only");
    expect(texts).toContain("library, then online");
    expect(texts).toContain("online first");
    expect(texts).toContain(
      "online lookups send the track's title, artist, album and duration to lrclib.net.",
    );

    // Find radio item for "online first"
    const onlineFirstPressable = root.findByProps({
      accessibilityLabel: "online first",
    });
    expect(onlineFirstPressable).toBeDefined();

    await renderer.act(async () => {
      onlineFirstPressable.props.onPress();
    });

    expect(setLyricsMode).toHaveBeenCalledWith("online_first");
  });

  it("renders legacy offline downloads section when cache is present", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { checkLegacyOfflineCache } = require("@/services/legacyCache");
    (checkLegacyOfflineCache as jest.Mock).mockResolvedValueOnce({
      exists: true,
      sizeBytes: 104857600,
      uri: "file:///test/offline",
    });

    let component: any;
    await renderer.act(async () => {
      component = renderer.create(<SettingsScreen />);
    });

    const root = component.root;
    const texts = root
      .findAllByType(Text)
      .map((t: any) => t.props.children)
      .flat();

    expect(texts).toContain("legacy offline downloads");

    const deleteBtn = root.findAllByType(Button).find((b: any) => {
      const text = Array.isArray(b.props.children)
        ? b.props.children.join("")
        : b.props.children;
      return text === "delete legacy downloads";
    });
    expect(deleteBtn).toBeDefined();
  });

  it("renders connection section with server urls and allows pinging", async () => {
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(<SettingsScreen />);
    });

    const root = component.root;
    const texts = root
      .findAllByType(Text)
      .map((t: any) => t.props.children)
      .flat();

    expect(texts).toContain("connection");
    expect(texts).toContain("manage server urls and test connectivity");
  });

  it("renders home sections customization card", async () => {
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(<SettingsScreen />);
    });

    const root = component.root;
    const texts = root
      .findAllByType(Text)
      .map((t: any) => t.props.children)
      .flat();

    expect(texts).toContain("home sections");
    expect(texts).toContain(
      "customize order and visibility of sections on the home screen",
    );
    expect(texts).toContain("most played");
    expect(texts).toContain("recently played");
  });

  it("opens font family dialog and persists selection", async () => {
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(<SettingsScreen />);
    });

    const selector = component.root.findByProps({
      testID: "font-family-selector",
    });
    expect(selector).toBeDefined();

    await renderer.act(async () => {
      selector.props.onPress();
    });

    const poppinsOption = component.root.findByProps({
      accessibilityLabel: "poppins",
    });
    expect(poppinsOption).toBeDefined();

    await renderer.act(async () => {
      poppinsOption.props.onPress();
    });

    expect(triggerHapticSelection).toHaveBeenCalled();
    expect(db.setFontFamilySetting).toHaveBeenCalledWith("poppins");
  });

  it("shows plaintext credentials disclosure before exporting profile", async () => {
    const { Alert } = require("react-native");
    const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const { exportBackupToFile } = require("@/services/backup");
    (exportBackupToFile as jest.Mock).mockClear();

    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<SettingsScreen />);
    });

    const buttons = tree.root.findAllByType(Button);
    const exportBtn = buttons.find(
      (b: any) => b.props.children === "export profile",
    );
    expect(exportBtn).toBeDefined();

    await renderer.act(async () => {
      exportBtn.props.onPress();
    });

    expect(exportBackupToFile).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith(
      "export profile",
      expect.stringContaining("plaintext"),
      expect.arrayContaining([
        expect.objectContaining({ text: "cancel", style: "cancel" }),
        expect.objectContaining({ text: "export" }),
      ]),
      { cancelable: true },
    );

    const buttonsArg = alertSpy.mock.calls[0][2] as Array<{
      text: string;
      onPress?: () => void;
    }>;
    const confirmAction = buttonsArg.find((b) => b.text === "export");
    expect(confirmAction?.onPress).toBeDefined();

    await renderer.act(async () => {
      await confirmAction!.onPress!();
    });

    expect(exportBackupToFile).toHaveBeenCalledTimes(1);
    alertSpy.mockRestore();
  });
});
