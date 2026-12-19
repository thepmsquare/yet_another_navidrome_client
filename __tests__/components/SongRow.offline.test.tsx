import React from "react";
import { TouchableRipple } from "react-native-paper";
import renderer from "react-test-renderer";

import { SongRow } from "@/components/SongRow";
import { type Child, type SongCacheRow, SongCacheType } from "@/types";

const mockUseConnectivity = jest.fn();

jest.mock("@/contexts/ConnectivityContext", () => ({
  useConnectivity: () => mockUseConnectivity(),
}));

jest.mock("@/services/api", () => ({
  getCoverArtBaseUrl: jest.fn().mockResolvedValue(() => null),
}));

jest.mock("@/services/db", () => ({
  getSongCacheEntry: jest.fn(() => null),
}));

jest.mock("@/services/player", () => ({
  playSong: jest.fn().mockResolvedValue(undefined),
  usePlayerState: jest.fn(() => ({ currentTrack: null })),
}));

jest.mock("@/services/songCache", () => ({
  subscribeSongCache: jest.fn(() => () => {}),
}));

const sampleSong: Child = {
  id: "song-1",
  title: "test track",
  artist: "test artist",
  isDir: false,
};

const cachedEntry: SongCacheRow = {
  songId: "song-1",
  cacheType: SongCacheType.Manual,
  filePath: "file:///tmp/song-1.mp3",
  fileSizeBytes: 1024,
  addedAt: "2026-01-01T00:00:00.000Z",
  lastAccessedAt: "2026-01-01T00:00:00.000Z",
};

describe("SongRow offline differentiation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("dims and disables uncached songs when effectively offline", async () => {
    mockUseConnectivity.mockReturnValue({ isEffectivelyOffline: true });

    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(
        <SongRow song={sampleSong} initialCacheEntry={null} />,
      );
    });

    const ripple = tree.root.findByType(TouchableRipple);
    expect(ripple.props.disabled).toBe(true);
  });

  it("keeps cached songs enabled when effectively offline", async () => {
    mockUseConnectivity.mockReturnValue({ isEffectivelyOffline: true });

    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(
        <SongRow song={sampleSong} initialCacheEntry={cachedEntry} />,
      );
    });

    const ripple = tree.root.findByType(TouchableRipple);
    expect(ripple.props.disabled).toBe(false);
  });

  it("keeps uncached songs enabled when online", async () => {
    mockUseConnectivity.mockReturnValue({ isEffectivelyOffline: false });

    let tree: any;
    await renderer.act(async () => {
      tree = renderer.create(
        <SongRow song={sampleSong} initialCacheEntry={null} />,
      );
    });

    const ripple = tree.root.findByType(TouchableRipple);
    expect(ripple.props.disabled).toBe(false);
  });
});
