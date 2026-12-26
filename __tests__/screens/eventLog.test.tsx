import React from "react";
import * as Clipboard from "expo-clipboard";
import { SafeAreaProvider } from "react-native-safe-area-context";
import renderer, { act } from "react-test-renderer";

jest.mock("@/components/AppBottomBar", () => ({
  AppBottomBar: () => null,
}));

jest.mock("@/components/ConfirmDialog", () => ({
  ConfirmDialog: () => null,
}));

const mockBack = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({
    back: mockBack,
    push: jest.fn(),
  }),
}));

jest.mock("expo-clipboard", () => ({
  setStringAsync: jest.fn().mockResolvedValue(true),
}));

jest.mock("@/services/snackbar", () => ({
  showSnackbar: jest.fn(),
}));

jest.mock("@/services/player", () => ({
  usePlayerState: () => ({ currentTrack: null }),
}));

jest.mock("@/utils/haptics", () => ({
  triggerHapticSelection: jest.fn(),
}));

const mockEntries = [
  {
    id: 1,
    timestamp: Date.UTC(2026, 0, 1, 10, 0, 0),
    level: "error" as const,
    tag: "playlist",
    message: "failed to add song to playlist",
    details: '{\n  "songId": "s1",\n  "playlistId": "p1"\n}',
  },
  {
    id: 2,
    timestamp: Date.UTC(2026, 0, 1, 9, 0, 0),
    level: "info" as const,
    tag: "app",
    message: "app initialized",
    details: null,
  },
];

jest.mock("@/services/eventLog", () => ({
  getEventLogs: jest.fn(() => mockEntries),
  clearEventLogs: jest.fn(),
  exportEventLogsToFile: jest.fn().mockResolvedValue({ success: true }),
  subscribeEventLogs: jest.fn(() => () => {}),
  formatEventLogEntry: jest.fn((e) => `[${e.level}] ${e.message}`),
  formatEventLogsForExport: jest.fn(
    (entries) => `entries: ${entries.length}`,
  ),
}));

import EventLogScreen from "@/app/event-log";
import {
  clearEventLogs,
  exportEventLogsToFile,
  getEventLogs,
} from "@/services/eventLog";
import { showSnackbar } from "@/services/snackbar";

const initialMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

async function renderScreen() {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <SafeAreaProvider initialMetrics={initialMetrics}>
        <EventLogScreen />
      </SafeAreaProvider>,
    );
  });
  return tree;
}

describe("EventLogScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders entries and expands details on press", async () => {
    const tree = await renderScreen();
    const getAllText = () =>
      tree.root
        .findAll(
          (node) =>
            typeof node.children?.[0] === "string" &&
            node.children.length === 1,
        )
        .map((node) => node.children[0] as string)
        .join("\n");

    const textBefore = getAllText();
    expect(textBefore).toContain("failed to add song to playlist");
    expect(textBefore).toContain("app initialized");
    expect(textBefore).not.toContain('"songId": "s1"');

    const entryPressable = tree.root.findByProps({
      testID: "event-log-entry-1",
    });
    await act(async () => {
      entryPressable.props.onPress();
    });

    const textAfter = getAllText();
    expect(textAfter).toContain('"songId": "s1"');
  });

  it("filters by level and search query", async () => {
    const tree = await renderScreen();

    const errorChip = tree.root.findByProps({
      testID: "event-log-filter-error",
    });
    await act(async () => {
      errorChip.props.onPress();
    });
    expect(getEventLogs).toHaveBeenLastCalledWith({
      level: "error",
      search: undefined,
    });

    const searchbar = tree.root.findByProps({ testID: "event-log-search" });
    await act(async () => {
      searchbar.props.onChangeText("playlist");
    });
    expect(getEventLogs).toHaveBeenLastCalledWith({
      level: "error",
      search: "playlist",
    });
  });

  it("copies all formatted logs to clipboard", async () => {
    const tree = await renderScreen();

    const copyButton = tree.root.findByProps({ testID: "event-log-copy-all" });
    await act(async () => {
      await copyButton.props.onPress();
    });

    expect(Clipboard.setStringAsync).toHaveBeenCalledWith("entries: 2");
    expect(showSnackbar).toHaveBeenCalledWith("copied 2 entries to clipboard");
  });

  it("exports logs to file", async () => {
    const tree = await renderScreen();

    const exportButton = tree.root.findByProps({ testID: "event-log-export" });
    await act(async () => {
      await exportButton.props.onPress();
    });

    expect(exportEventLogsToFile).toHaveBeenCalledWith(mockEntries);
    expect(showSnackbar).toHaveBeenCalledWith("debug logs exported");
  });

  it("confirms before clearing logs", async () => {
    const tree = await renderScreen();

    const clearButton = tree.root.findByProps({ testID: "event-log-clear" });
    await act(async () => {
      clearButton.props.onPress();
    });

    const dialog = tree.root.findByProps({ title: "clear event log" });
    expect(dialog.props.visible).toBe(true);

    await act(async () => {
      dialog.props.onConfirm();
    });

    expect(clearEventLogs).toHaveBeenCalledTimes(1);
    expect(showSnackbar).toHaveBeenCalledWith("event log cleared");
  });
});
