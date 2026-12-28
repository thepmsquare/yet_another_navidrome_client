import React from "react";
import { Text } from "react-native-paper";
import renderer from "react-test-renderer";

import HomeScreen from "@/app/(main)/index";
import * as db from "@/services/db";
import * as homeSections from "@/services/homeSections";

const mockPush = jest.fn();
const mockPlayPlaylist = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
  useFocusEffect: jest.fn(),
}));

const playStatsListeners: (() => void)[] = [];
const syncStateListeners: ((isSyncing: boolean) => void)[] = [];
const mockClientAppSync = jest.fn().mockResolvedValue({ synced: true });
jest.mock("@/services/api", () => ({
  client_app_sync: (...args: any[]) => mockClientAppSync(...args),
  getCoverArtBaseUrl: jest.fn().mockResolvedValue((id?: string) => `https://art/${id}`),
  subscribePlayStats: jest.fn((listener: () => void) => {
    playStatsListeners.push(listener);
    return () => {
      const idx = playStatsListeners.indexOf(listener);
      if (idx !== -1) playStatsListeners.splice(idx, 1);
    };
  }),
  subscribeSyncState: jest.fn((listener: (isSyncing: boolean) => void) => {
    syncStateListeners.push(listener);
    return () => {
      const idx = syncStateListeners.indexOf(listener);
      if (idx !== -1) syncStateListeners.splice(idx, 1);
    };
  }),
}));

jest.mock("@/components/SongCacheButton", () => ({
  SongCacheButton: "SongCacheButton",
}));

jest.mock("@/services/player", () => ({
  playPlaylist: (...args: any[]) => mockPlayPlaylist(...args),
  playSong: jest.fn(),
  usePlayerState: jest.fn().mockReturnValue({ currentTrack: null }),
}));

jest.mock("@/services/songCache", () => ({
  subscribeSongCache: jest.fn().mockReturnValue(() => {}),
}));

jest.mock("@/services/db", () => ({
  getMostPlayedAlbums: jest.fn(),
  getRecentlyPlayedAlbums: jest.fn(),
  getNewlyAddedReleases: jest.fn(),
  getRandomAlbums: jest.fn().mockReturnValue([]),
  getRecentlyReleasedAlbums: jest.fn().mockReturnValue([]),
  getRandomSongs: jest.fn(),
  getSongsByAlbumId: jest.fn().mockReturnValue([]),
  getAllSongCacheEntries: jest.fn().mockReturnValue(new Map()),
}));

const mockAlbums = [
  {
    id: "alb-1",
    name: "Abbey Road",
    artist: "The Beatles",
    coverArt: "art-1",
    playCount: 15,
  },
  {
    id: "alb-2",
    name: "Random Access Memories",
    artist: "Daft Punk",
    coverArt: "art-2",
    playCount: 10,
  },
];

const mockRecentAlbums = [
  {
    id: "alb-3",
    name: "Dark Side of the Moon",
    artist: "Pink Floyd",
    coverArt: "art-3",
    played: "2023-10-01T12:00:00Z",
  },
];

const mockNewlyAddedReleases = [
  {
    id: "alb-4",
    name: "Wish You Were Here",
    artist: "Pink Floyd",
    coverArt: "art-4",
    created: "2023-11-01T12:00:00Z",
  },
];

const mockRandomTracks = [
  {
    id: "song-1",
    title: "Time",
    artist: "Pink Floyd",
    album: "Dark Side of the Moon",
    coverArt: "art-3",
  },
  {
    id: "song-2",
    title: "Money",
    artist: "Pink Floyd",
    album: "Dark Side of the Moon",
    coverArt: "art-3",
  },
];

describe("HomeScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (db.getMostPlayedAlbums as jest.Mock).mockReturnValue(mockAlbums);
    (db.getRecentlyPlayedAlbums as jest.Mock).mockReturnValue(mockRecentAlbums);
    (db.getNewlyAddedReleases as jest.Mock).mockReturnValue(mockNewlyAddedReleases);
    (db.getRandomAlbums as jest.Mock).mockReturnValue([]);
    (db.getRecentlyReleasedAlbums as jest.Mock).mockReturnValue([]);
    (db.getRandomSongs as jest.Mock).mockReturnValue(mockRandomTracks);
  });

  it("renders home header and section titles", async () => {
    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<HomeScreen />);
    });

    const root = tree.root;
    const texts = root.findAllByType(Text).map((t: any) => t.props.children);
    expect(texts).toContain("home");
    expect(tree.root.findAllByProps({ accessibilityRole: "header" }).length).toBeGreaterThan(0);
    expect(texts).toContain("most played");
    expect(texts).toContain("recently played");
    expect(texts).toContain("random albums");
    expect(texts).toContain("newly added releases");
    expect(texts).toContain("recently released");
    expect(texts).toContain("random tracks");
  });

  it("offers a settings shortcut when every home section is hidden", async () => {
    jest.spyOn(homeSections, "getHomeSections").mockResolvedValueOnce([
      { id: "most_played", visible: false },
      { id: "random_tracks", visible: false },
      { id: "recently_played", visible: false },
      { id: "random_albums", visible: false },
      { id: "newly_added_releases", visible: false },
      { id: "recently_released", visible: false },
    ]);

    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<HomeScreen />);
      await Promise.resolve();
    });

    const texts = tree.root.findAllByType(Text).map((text: any) => text.props.children);
    expect(texts).toContain("no home sections are visible");
    expect(texts).toContain("choose which sections to show in settings");

    const { Button } = require("react-native-paper");
    const customizeButton = tree.root.findAllByType(Button).find(
      (button: any) => button.props.children === "customize home",
    );
    expect(customizeButton).toBeDefined();
    await renderer.act(async () => {
      customizeButton.props.onPress();
    });
    expect(mockPush).toHaveBeenCalledWith("/(main)/settings");
  });

  it("renders album titles and artists in most played section", async () => {
    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<HomeScreen />);
    });

    const root = tree.root;
    const texts = root.findAllByType(Text).map((t: any) => t.props.children);
    expect(texts).toContain("Abbey Road");
    expect(texts).toContain("The Beatles");
    expect(texts).toContain("Random Access Memories");
    expect(texts).toContain("Daft Punk");
  });

  it("navigates to album detail screen when an album tile is pressed", async () => {
    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<HomeScreen />);
    });

    const root = tree.root;
    const { TouchableRipple } = require("react-native-paper");
    const cards = root
      .findAllByType(TouchableRipple)
      .filter((t: any) =>
        String(t.props.testID ?? "").startsWith("album-card-alb-"),
      );
    // 2 from most played + 1 from recently played + 1 from newly added releases = 4 album cards
    expect(cards.length).toBe(4);

    await renderer.act(async () => {
      cards[0].props.onPress();
    });

    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/album/[id]",
      params: { id: "alb-1" },
    });
  });

  it("renders recently played album and navigates when pressed", async () => {
    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<HomeScreen />);
    });

    const root = tree.root;
    const texts = root.findAllByType(Text).map((t: any) => t.props.children);
    expect(texts).toContain("Dark Side of the Moon");
    expect(texts).toContain("Pink Floyd");

    const { TouchableRipple } = require("react-native-paper");
    const card = root
      .findAllByType(TouchableRipple)
      .find((t: any) => t.props.testID === "album-card-alb-3");
    expect(card).toBeDefined();

    await renderer.act(async () => {
      card.props.onPress();
    });

    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/album/[id]",
      params: { id: "alb-3" },
    });
  });

  it("renders newly added release album and navigates when pressed", async () => {
    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<HomeScreen />);
    });

    const root = tree.root;
    const texts = root.findAllByType(Text).map((t: any) => t.props.children);
    expect(texts).toContain("Wish You Were Here");
    expect(texts).toContain("Pink Floyd");

    const { TouchableRipple } = require("react-native-paper");
    const card = root
      .findAllByType(TouchableRipple)
      .find((t: any) => t.props.testID === "album-card-alb-4");
    expect(card).toBeDefined();

    await renderer.act(async () => {
      card.props.onPress();
    });

    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/album/[id]",
      params: { id: "alb-4" },
    });
  });

  it("renders empty message when no played albums, recently played albums, or newly added releases are available", async () => {
    (db.getMostPlayedAlbums as jest.Mock).mockReturnValue([]);
    (db.getRecentlyPlayedAlbums as jest.Mock).mockReturnValue([]);
    (db.getNewlyAddedReleases as jest.Mock).mockReturnValue([]);

    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<HomeScreen />);
    });

    const root = tree.root;
    const texts = root.findAllByType(Text).map((t: any) => t.props.children);
    expect(texts).toContain("no played albums yet");
    expect(texts).toContain("no recently played albums");
    expect(texts).toContain("no newly added releases");
  });

  it("renders random tracks and plays playlist when track is pressed", async () => {
    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<HomeScreen />);
    });

    const root = tree.root;
    const { SongRow } = require("@/components/SongRow");
    const listItems = root.findAllByType(SongRow);
    expect(listItems.length).toBe(2);
    expect(listItems[0].props.song.title).toBe("Time");
    expect(listItems[1].props.song.title).toBe("Money");

    await renderer.act(async () => {
      listItems[0].props.onPress();
    });

    expect(mockPlayPlaylist).toHaveBeenCalledWith(mockRandomTracks, 0);
  });

  it("refreshes random tracks when shuffle button is pressed", async () => {
    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<HomeScreen />);
    });

    const root = tree.root;
    const { IconButton } = require("react-native-paper");
    const refreshBtn = root.findByProps({ accessibilityLabel: "shuffle random tracks" });
    expect(refreshBtn).toBeDefined();

    const refreshedTracks = [
      {
        id: "song-3",
        title: "Us and Them",
        artist: "Pink Floyd",
        album: "Dark Side of the Moon",
      },
    ];
    (db.getRandomSongs as jest.Mock).mockReturnValue(refreshedTracks);

    await renderer.act(async () => {
      refreshBtn.props.onPress();
    });

    expect(db.getRandomSongs).toHaveBeenCalledWith(10);
    const { SongRow } = require("@/components/SongRow");
    const listItems = root.findAllByType(SongRow);
    expect(listItems.length).toBe(1);
    expect(listItems[0].props.song.title).toBe("Us and Them");
  });

  it("renders empty message when no random tracks are available", async () => {
    (db.getRandomSongs as jest.Mock).mockReturnValue([]);

    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<HomeScreen />);
    });

    const root = tree.root;
    const texts = root.findAllByType(Text).map((t: any) => t.props.children);
    expect(texts).toContain("no tracks found");
  });

  it("re-reads recently played, most played, and newly added albums when playStatsRefreshed or syncState listener triggers", async () => {
    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<HomeScreen />);
    });

    const initialRecentCalls = (db.getRecentlyPlayedAlbums as jest.Mock).mock.calls.length;
    const initialMostCalls = (db.getMostPlayedAlbums as jest.Mock).mock.calls.length;
    const initialNewlyAddedCalls = (db.getNewlyAddedReleases as jest.Mock).mock.calls.length;

    await renderer.act(async () => {
      playStatsListeners.forEach((listener) => listener());
    });

    expect((db.getRecentlyPlayedAlbums as jest.Mock).mock.calls.length).toBeGreaterThan(
      initialRecentCalls,
    );
    expect((db.getMostPlayedAlbums as jest.Mock).mock.calls.length).toBeGreaterThan(
      initialMostCalls,
    );
    expect((db.getNewlyAddedReleases as jest.Mock).mock.calls.length).toBeGreaterThan(
      initialNewlyAddedCalls,
    );

    const callsBeforeSync = (db.getNewlyAddedReleases as jest.Mock).mock.calls.length;
    await renderer.act(async () => {
      syncStateListeners.forEach((listener) => listener(false));
    });
    expect((db.getNewlyAddedReleases as jest.Mock).mock.calls.length).toBeGreaterThan(
      callsBeforeSync,
    );
  });

  it("renders RefreshControl and triggers client_app_sync when pulled down", async () => {
    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<HomeScreen />);
    });

    const { RefreshControl } = require("react-native");
    const refreshControl = tree.root.findByType(RefreshControl);
    expect(refreshControl).toBeDefined();
    expect(refreshControl.props.refreshing).toBe(false);

    await renderer.act(async () => {
      refreshControl.props.onRefresh();
    });

    expect(mockClientAppSync).toHaveBeenCalledWith(false);
  });

  it("handles error during pull to refresh gracefully", async () => {
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    mockClientAppSync.mockRejectedValueOnce(new Error("network error"));

    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(<HomeScreen />);
    });

    const { RefreshControl } = require("react-native");
    const refreshControl = tree.root.findByType(RefreshControl);

    await renderer.act(async () => {
      refreshControl.props.onRefresh();
    });

    expect(mockClientAppSync).toHaveBeenCalledWith(false);
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      "failed to refresh home:",
      expect.any(Error),
    );
    expect(refreshControl.props.refreshing).toBe(false);

    consoleErrorSpy.mockRestore();
  });
});


