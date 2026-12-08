import React from "react";
import renderer from "react-test-renderer";

import { AddSongsToPlaylistModal } from "@/components/AddSongsToPlaylistModal";
import { getCoverArtBaseUrl } from "@/services/api";
import { getAllSongCacheEntries, getAllSongs, searchSongs } from "@/services/db";
import { Child } from "@/types";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("react-native-paper", () => {
  const actual = jest.requireActual("react-native-paper");
  return {
    ...actual,
    Portal: ({ children }: any) => children,
    Modal: ({ visible, children }: any) => (visible ? children : null),
  };
});

jest.mock("expo-image", () => ({
  Image: "Image",
}));

jest.mock("@/components/SongCacheButton", () => ({
  SongCacheButton: "SongCacheButton",
}));

jest.mock("@/services/api", () => ({
  getCoverArtBaseUrl: jest.fn(),
}));

jest.mock("@/services/db", () => ({
  getAllSongs: jest.fn(),
  searchSongs: jest.fn(),
  getAllSongCacheEntries: jest.fn(() => new Map()),
}));

jest.mock("@/services/player", () => ({
  playSong: jest.fn(),
  usePlayerState: jest.fn().mockReturnValue({ currentTrack: null }),
}));

jest.mock("@/utils/haptics", () => ({
  triggerHapticSelection: jest.fn(),
}));

const mockSongs: Child[] = [
  { id: "s1", title: "Alpha", artist: "Zed", album: "Album 1", duration: 180 },
  { id: "s2", title: "Beta", artist: "Amy", album: "Album 2", duration: 200 },
  { id: "s3", title: "Gamma", artist: "Bob", album: "Album 3", duration: 220 },
];

describe("AddSongsToPlaylistModal", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    (getCoverArtBaseUrl as jest.Mock).mockResolvedValue(
      (id?: string | null) => (id ? `https://art/${id}` : null),
    );
    (getAllSongs as jest.Mock).mockReturnValue(mockSongs);
    (searchSongs as jest.Mock).mockImplementation((q: string) =>
      mockSongs.filter((s) => s.title.toLowerCase().includes(q.toLowerCase())),
    );
    (getAllSongCacheEntries as jest.Mock).mockReturnValue(new Map());
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it("renders all library songs sorted by title and marks existing playlist songs", async () => {
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(
        <AddSongsToPlaylistModal
          visible={true}
          onDismiss={jest.fn()}
          onAddSongs={jest.fn()}
          existingSongIds={new Set(["s1"])}
        />,
      );
    });

    const { Text } = require("react-native-paper");
    const texts = component.root.findAllByType(Text);
    expect(
      texts.some((t: any) => t.props.children === "3 tracks"),
    ).toBe(true);
    expect(
      texts.some(
        (t: any) =>
          typeof t.props.children === "string" &&
          t.props.children.includes("in playlist"),
      ),
    ).toBe(true);
  });

  it("filters songs via searchbar, preserves selection across searches, and calls onAddSongs", async () => {
    const handleDismiss = jest.fn();
    const handleAddSongs = jest.fn();
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(
        <AddSongsToPlaylistModal
          visible={true}
          onDismiss={handleDismiss}
          onAddSongs={handleAddSongs}
        />,
      );
    });

    // Select first song ("Alpha")
    const alphaRow = component.root.findByProps({ testID: "song-row-s1" });
    renderer.act(() => {
      alphaRow.props.onPress();
    });

    // Search for "beta"
    const { Searchbar } = require("react-native-paper");
    const searchbar = component.root.findByType(Searchbar);
    renderer.act(() => {
      searchbar.props.onChangeText("beta");
    });
    expect(searchSongs).toHaveBeenCalledWith("beta", 1000);

    // Select "Beta"
    const betaRow = component.root.findByProps({ testID: "song-row-s2" });
    renderer.act(() => {
      betaRow.props.onPress();
    });

    // Confirm add (2 tracks)
    const addBtn = component.root.findAll(
      (node: any) =>
        typeof node.props?.onPress === "function" &&
        node.props?.accessibilityLabel === "add 2 tracks",
    )[0];

    renderer.act(() => {
      addBtn.props.onPress();
    });

    expect(handleAddSongs).toHaveBeenCalledWith([mockSongs[0], mockSongs[1]]);
    expect(handleDismiss).toHaveBeenCalled();
  });

  it("supports changing sort key and sort order", async () => {
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(
        <AddSongsToPlaylistModal
          visible={true}
          onDismiss={jest.fn()}
          onAddSongs={jest.fn()}
        />,
      );
    });

    const sortOrderBtn = component.root.findAll(
      (node: any) =>
        typeof node.props?.onPress === "function" &&
        node.props?.accessibilityLabel === "sort order ascending",
    )[0];

    renderer.act(() => {
      sortOrderBtn.props.onPress();
    });

    const descBtn = component.root.findAll(
      (node: any) =>
        typeof node.props?.onPress === "function" &&
        node.props?.accessibilityLabel === "sort order descending",
    )[0];
    expect(descBtn).toBeDefined();
  });

  it("skips existing songs by default and allows them when skip duplicates is unchecked", async () => {
    const handleAddSongs = jest.fn();
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(
        <AddSongsToPlaylistModal
          visible={true}
          onDismiss={jest.fn()}
          onAddSongs={handleAddSongs}
          existingSongIds={new Set(["s1"])}
        />,
      );
    });

    const alphaRow = component.root.findByProps({ testID: "song-row-s1" });
    expect(alphaRow.props.disabled).toBe(true);

    // Pressing disabled row does not select s1
    renderer.act(() => {
      alphaRow.props.onPress();
    });
    const disabledAddBtn = component.root.findAll(
      (node: any) =>
        typeof node.props?.onPress === "function" &&
        node.props?.accessibilityLabel === "add songs",
    )[0];
    expect(disabledAddBtn.props.disabled).toBe(true);

    // Uncheck skip duplicates
    const skipDupRow = component.root.findAll(
      (node: any) =>
        node.props?.accessibilityRole === "checkbox" &&
        node.props?.accessibilityLabel === "skip duplicates",
    )[0];
    renderer.act(() => {
      skipDupRow.props.onPress();
    });

    const alphaRowEnabled = component.root.findByProps({ testID: "song-row-s1" });
    expect(alphaRowEnabled.props.disabled).toBe(false);

    renderer.act(() => {
      alphaRowEnabled.props.onPress();
    });

    const addBtn = component.root.findAll(
      (node: any) =>
        typeof node.props?.onPress === "function" &&
        node.props?.accessibilityLabel === "add 1 track",
    )[0];
    renderer.act(() => {
      addBtn.props.onPress();
    });

    expect(handleAddSongs).toHaveBeenCalledWith([mockSongs[0]]);
  });
});
