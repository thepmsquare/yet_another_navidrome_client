import React from "react";
import renderer, { act } from "react-test-renderer";

jest.mock("react-native-reanimated", () => {
  const { View } = require("react-native");
  return {
    __esModule: true,
    default: {
      View,
    },
    useSharedValue: (init: any) => ({ value: init }),
    useAnimatedStyle: (fn: any) => fn(),
    withTiming: (val: any, _cfg: any, cb?: any) => {
      if (cb) cb(true);
      return val;
    },
    withSpring: (val: any, _cfg?: any, cb?: any) => {
      if (cb) cb(true);
      return val;
    },
    runOnJS: (fn: any) => fn,
    interpolate: (_v: any, _inR: any, outR: any) => outR[0],
  };
});

let capturedPan: any = null;
let capturedQueueExpandPan: any = null;
let capturedQueueCollapsePan: any = null;

jest.mock("react-native-gesture-handler", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    GestureDetector: ({ children, gesture }: any) => {
      return React.createElement(View, { testID: "gesture-detector", gesture }, children);
    },
    Gesture: {
      Pan: () => {
        const panObj: any = {
          enabled: () => panObj,
          activeOffsetX: () => {
            capturedPan = panObj;
            return panObj;
          },
          activeOffsetY: (offsets: [number, number]) => {
            if (offsets[0] === -999) {
              capturedQueueCollapsePan = panObj;
            } else {
              capturedQueueExpandPan = panObj;
            }
            return panObj;
          },
          failOffsetX: () => panObj,
          failOffsetY: () => panObj,
          onUpdate: (cb: any) => {
            panObj._onUpdate = cb;
            return panObj;
          },
          onEnd: (cb: any) => {
            panObj._onEnd = cb;
            return panObj;
          },
        };
        return panObj;
      },
    },
  };
});

import PlayerScreen, { PlayerContent } from "@/app/player";
import { getCoverArtBaseUrl } from "@/services/api";
import {
  cycleRepeatMode,
  playNext,
  playPrevious,
  seekToPosition,
  setPlaybackSpeed,
  setRatingCurrentTrack,
  togglePlayback,
  toggleShuffle,
  toggleStarCurrentTrack,
  usePlayerState,
} from "@/services/player";
import {
  getCachedLyricsSync,
  resolveLyricsForSong,
} from "@/services/lyrics";

const mockBack = jest.fn();
const mockPush = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({
    back: mockBack,
    push: mockPush,
  }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("react-native-paper", () => {
  const actual = jest.requireActual("react-native-paper");
  const React = require("react");
  const { View } = require("react-native");
  const MockMenu = ({ visible, children, anchor }: any) => {
    return React.createElement(View, null, anchor, visible ? children : children);
  };
  MockMenu.Item = ({ title, onPress }: any) => {
    return React.createElement(View, { testID: `menu-item-${title}`, onPress, title }, null);
  };
  return {
    ...actual,
    Snackbar: ({ children, visible }: any) => (visible ? children : null),
    Menu: MockMenu,
  };
});



jest.mock("expo-image", () => ({
  Image: "Image",
}));

jest.mock("@/services/api", () => ({
  getCoverArtBaseUrl: jest.fn().mockResolvedValue((id?: string) => `https://art/${id}`),
}));

jest.mock("@/services/player", () => ({
  usePlayerState: jest.fn(),
  usePlaybackQueue: jest.fn().mockReturnValue({
    queue: [],
    currentIndex: 0,
    currentTrack: null,
  }),
  cycleRepeatMode: jest.fn().mockResolvedValue(undefined),
  playNext: jest.fn().mockResolvedValue(undefined),
  playPrevious: jest.fn().mockResolvedValue(undefined),
  seekToPosition: jest.fn().mockResolvedValue(undefined),
  togglePlayback: jest.fn().mockResolvedValue(undefined),
  toggleShuffle: jest.fn().mockResolvedValue(true),
  toggleStarCurrentTrack: jest.fn().mockResolvedValue(true),
  setRatingCurrentTrack: jest.fn().mockResolvedValue(4),
  setPlaybackSpeed: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/components/SongCacheButton", () => ({
  SongCacheButton: "SongCacheButton",
}));

jest.mock("@/components/SongSaveButton", () => ({
  SongSaveButton: "SongSaveButton",
}));

jest.mock("@/components/AddToPlaylistModal", () => ({
  AddToPlaylistModal: "AddToPlaylistModal",
}));

jest.mock("@/components/PlayerSeekBar", () => {
  const React = require("react");
  const { View } = require("react-native");
  const { formatTime } = require("@/utils/time");
  return {
    PlayerSeekBar: ({ position, duration, onSeek }: any) => {
      const [width, setWidth] = React.useState(0);
      return React.createElement(View, {
        accessibilityLabel: "song progress",
        accessibilityRole: "adjustable",
        accessibilityValue: {
          min: 0,
          max: duration,
          now: position,
          text: `${formatTime(position)} of ${formatTime(duration)}`,
        },
        onLayout: (e: any) => setWidth(e.nativeEvent.layout.width),
        onPress: (e: any) => {
          if (width > 0 && duration > 0) {
            const ratio = Math.max(
              0,
              Math.min(1, e.nativeEvent.locationX / width),
            );
            onSeek(Math.round(ratio * duration));
          }
        },
        onAccessibilityAction: (e: any) => {
          if (e.nativeEvent.actionName === "increment") {
            onSeek(Math.min(duration, position + 10));
          } else if (e.nativeEvent.actionName === "decrement") {
            onSeek(Math.max(0, position - 10));
          }
        },
      });
    },
  };
});

jest.mock("@/services/sleepTimer", () => ({
  useSleepTimer: jest.fn().mockReturnValue({
    isActive: false,
    mode: null,
    targetTimestamp: null,
    remainingSeconds: 0,
  }),
  setDurationTimer: jest.fn(),
  setEndOfTrackTimer: jest.fn(),
  cancelSleepTimer: jest.fn(),
}));

let mockLyricsMode = "file_only";
let mockModeListeners: ((mode: string) => void)[] = [];

jest.mock("@/services/lyrics", () => ({
  fetchLyricsForSong: jest.fn().mockResolvedValue(null),
  getCachedLyricsSync: jest.fn().mockReturnValue(null),
  getLyricsMode: jest.fn(() => mockLyricsMode),
  resolveLyricsForSong: jest.fn().mockResolvedValue(null),
  subscribeLyricsMode: jest.fn((cb) => {
    mockModeListeners.push(cb);
    cb(mockLyricsMode);
    return () => {
      mockModeListeners = mockModeListeners.filter((l) => l !== cb);
    };
  }),
}));

jest.mock("@/components/SleepTimerModal", () => ({
  SleepTimerModal: (props: any) =>
    props.visible ? "SleepTimerModalVisible" : null,
}));

jest.mock("@/components/LyricsSheetModal", () => ({
  LyricsSheetModal: (props: any) =>
    props.visible ? "LyricsSheetModalVisible" : null,
}));

describe("PlayerScreen", () => {
  beforeEach(() => {
    mockLyricsMode = "file_only";
    mockModeListeners = [];
    jest.clearAllMocks();
  });

  it("should render empty state when no track is playing", () => {
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: null,
      isPlaying: false,
      isBuffering: false,
      position: 0,
      duration: 0,
      repeatMode: "off",
      hasPrevious: false,
      hasNext: false,
      isPlayingFromCache: false,
      scrobbled: false,
    });

    let tree: any;
    act(() => {
      tree = renderer.create(<PlayerScreen />);
    });

    const str = JSON.stringify(tree.toJSON());
    expect(str).toContain("no track playing");
  });

  it("should render current track with unstarred heart and allow starring", async () => {
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-1",
        title: "Neon Lights",
        artist: "Kraftwerk",
        album: "The Man-Machine",
        coverArt: "art-1",
        duration: 300,
        starred: null,
        userRating: 0,
      },
      isPlaying: true,
      isBuffering: false,
      position: 60,
      duration: 300,
      repeatMode: "off",
      hasPrevious: true,
      hasNext: true,
      isPlayingFromCache: false,
      scrobbled: false,
    });

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    const str = JSON.stringify(root.toJSON());
    expect(str).toContain("Neon Lights");
    expect(str).toContain("Kraftwerk");
    expect(str).toContain("The Man-Machine");

    // Find heart button (accessibilityLabel="star track")
    const heartBtn = root.root.findByProps({ accessibilityLabel: "star track" });
    expect(heartBtn).toBeDefined();

    await act(async () => {
      heartBtn.props.onPress();
    });

    expect(toggleStarCurrentTrack).toHaveBeenCalledTimes(1);
  });

  it("should render starred heart when track is starred and allow unstarring", async () => {
    (toggleStarCurrentTrack as jest.Mock).mockResolvedValueOnce(false);
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-1",
        title: "Neon Lights",
        artist: "Kraftwerk",
        album: "The Man-Machine",
        coverArt: "art-1",
        duration: 300,
        starred: "2026-09-26T10:00:00Z",
        userRating: 3,
      },
      isPlaying: true,
      isBuffering: false,
      position: 60,
      duration: 300,
      repeatMode: "all",
      hasPrevious: true,
      hasNext: true,
      isPlayingFromCache: false,
      scrobbled: true,
    });

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    const heartBtn = root.root.findByProps({ accessibilityLabel: "unstar track" });
    expect(heartBtn).toBeDefined();

    await act(async () => {
      heartBtn.props.onPress();
    });

    expect(toggleStarCurrentTrack).toHaveBeenCalledTimes(1);
  });

  it("should allow setting rating by pressing a star icon", async () => {
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-1",
        title: "Neon Lights",
        artist: "Kraftwerk",
        album: "The Man-Machine",
        coverArt: "art-1",
        duration: 300,
        starred: null,
        userRating: 2,
      },
      isPlaying: false,
      isBuffering: false,
      position: 0,
      duration: 300,
      repeatMode: "off",
      hasPrevious: false,
      hasNext: true,
      isPlayingFromCache: false,
      scrobbled: false,
    });

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    const ratingChip = root.root.findByProps({
      accessibilityLabel: "rating: 2 stars",
    });
    expect(ratingChip).toBeDefined();

    await act(async () => {
      ratingChip.props.onPress();
    });

    const star4 = root.root.findByProps({ accessibilityLabel: "rate 4 stars" });
    expect(star4).toBeDefined();

    await act(async () => {
      star4.props.onPress();
    });

    expect(setRatingCurrentTrack).toHaveBeenCalledWith(4);
  });

  it("should trigger transport controls (play/pause, next, prev, repeat)", async () => {
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-1",
        title: "Neon Lights",
        artist: "Kraftwerk",
        album: "The Man-Machine",
        coverArt: "art-1",
        duration: 300,
        starred: null,
        userRating: 0,
      },
      isPlaying: false,
      isBuffering: false,
      position: 120,
      duration: 300,
      repeatMode: "off",
      hasPrevious: true,
      hasNext: true,
      isPlayingFromCache: false,
      scrobbled: false,
    });

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    // Play button
    const playBtn = root.root.findByProps({ accessibilityLabel: "play" });
    await act(async () => {
      playBtn.props.onPress();
    });
    expect(togglePlayback).toHaveBeenCalledTimes(1);

    // Next track button
    const nextBtn = root.root.findByProps({ accessibilityLabel: "next track" });
    await act(async () => {
      nextBtn.props.onPress();
    });
    expect(playNext).toHaveBeenCalledTimes(1);

    // Previous track button
    const prevBtn = root.root.findByProps({ accessibilityLabel: "previous track" });
    await act(async () => {
      prevBtn.props.onPress();
    });
    expect(playPrevious).toHaveBeenCalledTimes(1);

    // Repeat button
    const repeatBtn = root.root.findByProps({ accessibilityLabel: "repeat off" });
    await act(async () => {
      repeatBtn.props.onPress();
    });
    expect(cycleRepeatMode).toHaveBeenCalledTimes(1);

    // Shuffle button
    const shuffleBtn = root.root.findByProps({ accessibilityLabel: "shuffle off" });
    await act(async () => {
      shuffleBtn.props.onPress();
    });
    expect(toggleShuffle).toHaveBeenCalledTimes(1);
  });

  it("should render shuffle on button when shuffle is active and toggle it", async () => {
    (toggleShuffle as jest.Mock).mockResolvedValueOnce(false);
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-1",
        title: "Neon Lights",
        artist: "Kraftwerk",
        album: "The Man-Machine",
        coverArt: "art-1",
        duration: 300,
        starred: null,
        userRating: 0,
      },
      isPlaying: true,
      isBuffering: false,
      position: 60,
      duration: 300,
      repeatMode: "off",
      shuffle: true,
      hasPrevious: true,
      hasNext: true,
      isPlayingFromCache: false,
      scrobbled: false,
    });

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    const shuffleBtn = root.root.findByProps({ accessibilityLabel: "shuffle on" });
    expect(shuffleBtn).toBeDefined();

    await act(async () => {
      shuffleBtn.props.onPress();
    });
    expect(toggleShuffle).toHaveBeenCalledTimes(1);
  });

  it("should handle shuffle toggle failure gracefully", async () => {
    (toggleShuffle as jest.Mock).mockRejectedValueOnce(new Error("failed"));
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-1",
        title: "Neon Lights",
        artist: "Kraftwerk",
        album: "The Man-Machine",
        coverArt: "art-1",
        duration: 300,
        starred: null,
        userRating: 0,
      },
      isPlaying: true,
      isBuffering: false,
      position: 60,
      duration: 300,
      repeatMode: "off",
      shuffle: false,
      hasPrevious: true,
      hasNext: true,
      isPlayingFromCache: false,
      scrobbled: false,
    });

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    const shuffleBtn = root.root.findByProps({ accessibilityLabel: "shuffle off" });
    await act(async () => {
      shuffleBtn.props.onPress();
    });
    expect(toggleShuffle).toHaveBeenCalledTimes(1);
  });

  it("should open sleep timer modal when sleep timer button is pressed", async () => {
    const { useSleepTimer } = require("@/services/sleepTimer");
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-1",
        title: "Neon Lights",
        artist: "Kraftwerk",
        album: "The Man-Machine",
        coverArt: "art-1",
        duration: 300,
        starred: null,
        userRating: 0,
      },
      isPlaying: true,
      isBuffering: false,
      position: 60,
      duration: 300,
      repeatMode: "off",
      hasPrevious: false,
      hasNext: true,
      isPlayingFromCache: false,
      scrobbled: false,
    });
    (useSleepTimer as jest.Mock).mockReturnValue({
      isActive: false,
      mode: null,
      targetTimestamp: null,
      remainingSeconds: 0,
    });

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    expect(JSON.stringify(root.toJSON())).not.toContain("SleepTimerModalVisible");

    const timerBtn = root.root.findByProps({ accessibilityLabel: "sleep timer" });
    expect(timerBtn).toBeDefined();

    await act(async () => {
      timerBtn.props.onPress();
    });

    expect(JSON.stringify(root.toJSON())).toContain("SleepTimerModalVisible");
  });

  it("should show active sleep timer badge and active button accessibility label", async () => {
    const { useSleepTimer } = require("@/services/sleepTimer");
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-1",
        title: "Neon Lights",
        artist: "Kraftwerk",
        album: "The Man-Machine",
        coverArt: "art-1",
        duration: 300,
        starred: null,
        userRating: 0,
      },
      isPlaying: true,
      isBuffering: false,
      position: 60,
      duration: 300,
      repeatMode: "off",
      hasPrevious: false,
      hasNext: true,
      isPlayingFromCache: false,
      scrobbled: false,
    });
    (useSleepTimer as jest.Mock).mockReturnValue({
      isActive: true,
      mode: "duration",
      targetTimestamp: Date.now() + 900000,
      remainingSeconds: 900,
    });

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    const activeTimerBtn = root.root.findByProps({
      accessibilityLabel: "sleep timer active",
    });
    expect(activeTimerBtn).toBeDefined();

    const str = JSON.stringify(root.toJSON());
    expect(str).toContain("timer: 15m");
  });

  it("should not render lyrics button when song has no lyrics", async () => {
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-no-lyrics",
        title: "Track without lyrics",
        artist: "Artist",
        duration: 200,
      },
      isPlaying: false,
      position: 0,
      duration: 200,
      repeatMode: "off",
      hasPrevious: false,
      hasNext: false,
    });
    (resolveLyricsForSong as jest.Mock).mockResolvedValue(null);
    (getCachedLyricsSync as jest.Mock).mockReturnValue(null);

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    const lyricsButtons = root.root.findAllByProps({
      accessibilityLabel: "lyrics",
    });
    expect(lyricsButtons).toHaveLength(0);
    expect(JSON.stringify(root.toJSON())).not.toContain("LyricsSheetModalVisible");
  });

  it("should render lyrics button when song has lyrics and open modal on press", async () => {
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-with-lyrics",
        title: "Track with lyrics",
        artist: "Artist",
        duration: 200,
      },
      isPlaying: false,
      position: 0,
      duration: 200,
      repeatMode: "off",
      hasPrevious: false,
      hasNext: false,
    });
    (resolveLyricsForSong as jest.Mock).mockResolvedValue({
      synced: true,
      lines: [{ startMs: 500, text: "sing along" }],
    });

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    const lyricsButton = root.root.findByProps({
      accessibilityLabel: "lyrics",
    });
    expect(lyricsButton).toBeDefined();

    expect(JSON.stringify(root.toJSON())).not.toContain("LyricsSheetModalVisible");

    await act(async () => {
      lyricsButton.props.onPress();
    });

    expect(JSON.stringify(root.toJSON())).toContain("LyricsSheetModalVisible");
  });

  it("should render lyrics button immediately on render when getCachedLyricsSync returns lyrics", async () => {
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-cached",
        title: "Cached Track",
        artist: "Artist",
        duration: 200,
      },
      isPlaying: false,
      position: 0,
      duration: 200,
      repeatMode: "off",
      hasPrevious: false,
      hasNext: false,
    });
    (getCachedLyricsSync as jest.Mock).mockReturnValue({
      synced: true,
      lines: [{ startMs: 100, text: "cached line" }],
    });
    (resolveLyricsForSong as jest.Mock).mockResolvedValue({
      synced: true,
      lines: [{ startMs: 100, text: "cached line" }],
    });

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    // The lyrics button should exist immediately on first render
    const lyricsButton = root.root.findByProps({
      accessibilityLabel: "lyrics",
    });
    expect(lyricsButton).toBeDefined();
  });

  it("should re-resolve lyrics when mode changes while player screen is open", async () => {
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-mode-switch",
        title: "Track Switch",
        artist: "Artist",
        duration: 200,
      },
      isPlaying: false,
      position: 0,
      duration: 200,
      repeatMode: "off",
      hasPrevious: false,
      hasNext: false,
    });
    (getCachedLyricsSync as jest.Mock).mockReturnValue(null);
    (resolveLyricsForSong as jest.Mock).mockResolvedValue(null);

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    expect(resolveLyricsForSong).toHaveBeenCalledWith(
      "song-mode-switch",
      expect.objectContaining({ duration: 200, title: "Track Switch" }),
      expect.objectContaining({ mode: "file_only" }),
    );

    (resolveLyricsForSong as jest.Mock).mockResolvedValue({
      synced: true,
      lines: [{ startMs: 500, text: "online synced" }],
    });

    // Notify mode change to online_first
    await act(async () => {
      mockModeListeners.forEach((l) => l("online_first"));
    });

    expect(resolveLyricsForSong).toHaveBeenCalledWith(
      "song-mode-switch",
      expect.objectContaining({ duration: 200, title: "Track Switch" }),
      expect.objectContaining({ mode: "online_first" }),
    );

    const lyricsButton = root.root.findByProps({
      accessibilityLabel: "lyrics",
    });
    expect(lyricsButton).toBeDefined();
  });

  it("should prevent in-flight request from previous mode from overwriting new mode result", async () => {
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-race",
        title: "Track Race",
        artist: "Artist",
        duration: 200,
      },
      isPlaying: false,
      position: 0,
      duration: 200,
      repeatMode: "off",
      hasPrevious: false,
      hasNext: false,
    });

    let resolveFirstMode: any;
    const firstPromise = new Promise((resolve) => {
      resolveFirstMode = resolve;
    });

    let resolveSecondMode: any;
    const secondPromise = new Promise((resolve) => {
      resolveSecondMode = resolve;
    });

    (resolveLyricsForSong as jest.Mock)
      .mockReturnValueOnce(firstPromise)
      .mockReturnValueOnce(secondPromise);

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    // Switch mode to online_first while first request is still in flight
    await act(async () => {
      mockModeListeners.forEach((l) => l("online_first"));
    });

    // Resolve second request first (with online lyrics)
    await act(async () => {
      resolveSecondMode({
        synced: true,
        lines: [{ startMs: 1000, text: "second mode result" }],
      });
    });

    // Now resolve first mode request late with null
    await act(async () => {
      resolveFirstMode(null);
    });

    // The lyrics button should still be present because second mode won and first was cancelled
    const lyricsButton = root.root.findByProps({
      accessibilityLabel: "lyrics",
    });
    expect(lyricsButton).toBeDefined();
  });

  it("should allow seeking by tapping progress bar and via accessibility actions", async () => {
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-1",
        title: "Neon Lights",
        artist: "Kraftwerk",
        album: "The Man-Machine",
        coverArt: "art-1",
        duration: 300,
        starred: null,
        userRating: 0,
      },
      isPlaying: true,
      isBuffering: false,
      position: 60,
      duration: 300,
      repeatMode: "off",
      hasPrevious: true,
      hasNext: true,
      isPlayingFromCache: false,
      scrobbled: false,
    });

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    const progressTouch = root.root.findByProps({
      accessibilityLabel: "song progress",
    });
    expect(progressTouch).toBeDefined();
    expect(progressTouch.props.accessibilityValue).toEqual({
      min: 0,
      max: 300,
      now: 60,
      text: "1:00 of 5:00",
    });

    // Simulate onLayout to set width
    act(() => {
      progressTouch.props.onLayout({
        nativeEvent: { layout: { width: 300 } },
      });
    });

    // Tap at locationX: 150 (50% -> 150 seconds)
    await act(async () => {
      progressTouch.props.onPress({
        nativeEvent: { locationX: 150 },
      });
    });
    expect(seekToPosition).toHaveBeenCalledWith(150);

    // Test accessibility increment
    await act(async () => {
      progressTouch.props.onAccessibilityAction({
        nativeEvent: { actionName: "increment" },
      });
    });
    expect(seekToPosition).toHaveBeenCalledWith(70);

    // Test accessibility decrement
    await act(async () => {
      progressTouch.props.onAccessibilityAction({
        nativeEvent: { actionName: "decrement" },
      });
    });
    expect(seekToPosition).toHaveBeenCalledWith(50);
  });

  it("should navigate to artist details when artist pressable is tapped", async () => {
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-1",
        title: "Neon Lights",
        artist: "Kraftwerk",
        artistId: "artist-1",
        album: "The Man-Machine",
        albumId: "album-1",
        coverArt: "art-1",
        duration: 300,
        starred: null,
        userRating: 0,
      },
      isPlaying: false,
      isBuffering: false,
      position: 60,
      duration: 300,
      repeatMode: "off",
      hasPrevious: true,
      hasNext: true,
      isPlayingFromCache: false,
      scrobbled: false,
    });

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    const artistPressable = root.root.findByProps({
      accessibilityLabel: "artist: Kraftwerk",
    });
    expect(artistPressable).toBeDefined();
    expect(artistPressable.props.accessibilityRole).toBe("button");
    expect(artistPressable.props.accessibilityHint).toBe(
      "navigates to artist details",
    );
    expect(artistPressable.props.accessibilityState).toEqual({
      disabled: false,
    });

    await act(async () => {
      artistPressable.props.onPress();
    });

    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/artist/[id]",
      params: { id: "artist-1" },
    });
  });

  it("should navigate to album details when album pressable is tapped", async () => {
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-1",
        title: "Neon Lights",
        artist: "Kraftwerk",
        artistId: "artist-1",
        album: "The Man-Machine",
        albumId: "album-1",
        coverArt: "art-1",
        duration: 300,
        starred: null,
        userRating: 0,
      },
      isPlaying: false,
      isBuffering: false,
      position: 60,
      duration: 300,
      repeatMode: "off",
      hasPrevious: true,
      hasNext: true,
      isPlayingFromCache: false,
      scrobbled: false,
    });

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    const albumPressable = root.root.findByProps({
      accessibilityLabel: "album: The Man-Machine",
    });
    expect(albumPressable).toBeDefined();
    expect(albumPressable.props.accessibilityRole).toBe("button");
    expect(albumPressable.props.accessibilityHint).toBe(
      "navigates to album details",
    );
    expect(albumPressable.props.accessibilityState).toEqual({
      disabled: false,
    });

    await act(async () => {
      albumPressable.props.onPress();
    });

    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/album/[id]",
      params: { id: "album-1" },
    });
  });

  it("should disable pressable and prevent navigation when id cannot be resolved", async () => {
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-unknown",
        title: "Mystery Song",
        artist: null,
        artistId: null,
        album: null,
        albumId: null,
        coverArt: null,
        duration: 200,
        starred: null,
        userRating: 0,
      },
      isPlaying: false,
      isBuffering: false,
      position: 0,
      duration: 200,
      repeatMode: "off",
      hasPrevious: false,
      hasNext: false,
      isPlayingFromCache: false,
      scrobbled: false,
    });

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    const artistPressable = root.root.findByProps({
      accessibilityLabel: "artist: unknown artist",
    });
    expect(artistPressable).toBeDefined();
    expect(artistPressable.props.disabled).toBe(true);
    expect(artistPressable.props.accessibilityState).toEqual({ disabled: true });

    await act(async () => {
      artistPressable.props.onPress();
    });

    expect(mockPush).not.toHaveBeenCalled();
  });

  it("should switch between player and queue views seamlessly", async () => {
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-1",
        title: "Test Song",
        artist: "Test Artist",
        album: "Test Album",
        coverArt: "art-1",
        duration: 200,
        starred: null,
        userRating: 0,
      },
      isPlaying: false,
      isBuffering: false,
      position: 0,
      duration: 200,
      repeatMode: "off",
      hasPrevious: false,
      hasNext: false,
      isPlayingFromCache: false,
      scrobbled: false,
    });

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    // Find the queue toggle in the header
    const queueBtn = root.root.findByProps({
      accessibilityLabel: "view queue",
    });
    expect(queueBtn).toBeDefined();

    // Tap to enter queue view
    await act(async () => {
      queueBtn.props.onPress();
    });

    // We should now be in queue view (title "playback queue")
    expect(
      root.root.findAll((node: any) => node.props?.title === "playback queue").length,
    ).toBeGreaterThan(0);

    // Tap back in queue view
    const backBtn = root.root.findByProps({
      accessibilityLabel: "back to player",
    });
    await act(async () => {
      backBtn.props.onPress();
    });

    // We should now be back in now playing view
    expect(
      root.root.findAll((node: any) => node.props?.title === "now playing").length,
    ).toBeGreaterThan(0);
  });

  it("renders playback speed chip and triggers setPlaybackSpeed", async () => {
    (usePlayerState as jest.Mock).mockReturnValue({
      currentTrack: {
        id: "song-1",
        title: "Neon Lights",
        artist: "Kraftwerk",
        album: "The Man-Machine",
        coverArt: "art-1",
        duration: 300,
        starred: null,
        userRating: 0,
      },
      isPlaying: true,
      isBuffering: false,
      position: 60,
      duration: 300,
      repeatMode: "off",
      hasPrevious: true,
      hasNext: true,
      isPlayingFromCache: false,
      scrobbled: false,
      playbackSpeed: 1.25,
    });

    let root: any;
    await act(async () => {
      root = renderer.create(<PlayerScreen />);
    });

    const speedChip = root.root.findByProps({
      accessibilityLabel: "playback speed: 1.25x",
    });
    expect(speedChip).toBeDefined();

    // Trigger speed menu opening
    await act(async () => {
      speedChip.props.onPress();
    });

    // Find and select 1.5x speed option
    const speedOption = root.root.findByProps({
      accessibilityLabel: "1.5x speed",
    });
    expect(speedOption).toBeDefined();

    await act(async () => {
      speedOption.props.onPress();
    });

    expect(setPlaybackSpeed).toHaveBeenCalledWith(1.5);
  });

  describe("artwork swipe gestures", () => {
    beforeEach(() => {
      (playNext as jest.Mock).mockClear();
      (playPrevious as jest.Mock).mockClear();
    });

    it("triggers playNext when swiping left past threshold with hasNext=true", async () => {
      (usePlayerState as jest.Mock).mockReturnValue({
        currentTrack: {
          id: "song-1",
          title: "Neon Lights",
          artist: "Kraftwerk",
          album: "The Man-Machine",
          coverArt: "art-1",
          duration: 300,
          starred: null,
          userRating: 0,
        },
        isPlaying: true,
        isBuffering: false,
        position: 60,
        duration: 300,
        repeatMode: "off",
        hasPrevious: true,
        hasNext: true,
        isPlayingFromCache: false,
        scrobbled: false,
        playbackSpeed: 1.0,
      });

      await act(async () => {
        renderer.create(<PlayerScreen />);
      });

      expect(capturedPan).toBeDefined();

      // Swipe left
      act(() => {
        capturedPan._onUpdate({ translationX: -80 });
      });

      act(() => {
        capturedPan._onEnd({ translationX: -80, velocityX: -300 });
      });

      expect(playNext).toHaveBeenCalled();
    });

    it("triggers playPrevious when swiping right past threshold with hasPrevious=true", async () => {
      (usePlayerState as jest.Mock).mockReturnValue({
        currentTrack: {
          id: "song-1",
          title: "Neon Lights",
          artist: "Kraftwerk",
          album: "The Man-Machine",
          coverArt: "art-1",
          duration: 300,
          starred: null,
          userRating: 0,
        },
        isPlaying: true,
        isBuffering: false,
        position: 60,
        duration: 300,
        repeatMode: "off",
        hasPrevious: true,
        hasNext: true,
        isPlayingFromCache: false,
        scrobbled: false,
        playbackSpeed: 1.0,
      });

      await act(async () => {
        renderer.create(<PlayerScreen />);
      });

      expect(capturedPan).toBeDefined();

      // Swipe right
      act(() => {
        capturedPan._onUpdate({ translationX: 80 });
      });

      act(() => {
        capturedPan._onEnd({ translationX: 80, velocityX: 300 });
      });

      expect(playPrevious).toHaveBeenCalled();
    });

    it("does not trigger navigation when swiping below threshold", async () => {
      (usePlayerState as jest.Mock).mockReturnValue({
        currentTrack: {
          id: "song-1",
          title: "Neon Lights",
          artist: "Kraftwerk",
          album: "The Man-Machine",
          coverArt: "art-1",
          duration: 300,
          starred: null,
          userRating: 0,
        },
        isPlaying: true,
        isBuffering: false,
        position: 60,
        duration: 300,
        repeatMode: "off",
        hasPrevious: true,
        hasNext: true,
        isPlayingFromCache: false,
        scrobbled: false,
        playbackSpeed: 1.0,
      });

      await act(async () => {
        renderer.create(<PlayerScreen />);
      });

      expect(capturedPan).toBeDefined();

      act(() => {
        capturedPan._onUpdate({ translationX: -20 });
      });

      act(() => {
        capturedPan._onEnd({ translationX: -20, velocityX: 0 });
      });

      expect(playNext).not.toHaveBeenCalled();
      expect(playPrevious).not.toHaveBeenCalled();
    });
  });

  describe("queue sheet swipe gestures", () => {
    it("opens queue sheet on swipe up past threshold and collapses on swipe down", async () => {
      (usePlayerState as jest.Mock).mockReturnValue({
        currentTrack: {
          id: "song-1",
          title: "Neon Lights",
          artist: "Kraftwerk",
          album: "The Man-Machine",
          coverArt: "art-1",
          duration: 300,
          starred: null,
          userRating: 0,
        },
        isPlaying: true,
        isBuffering: false,
        position: 60,
        duration: 300,
        repeatMode: "off",
        hasPrevious: true,
        hasNext: true,
        isPlayingFromCache: false,
        scrobbled: false,
        playbackSpeed: 1.0,
      });

      const onViewModeChange = jest.fn();
      await act(async () => {
        renderer.create(<PlayerContent onViewModeChange={onViewModeChange} />);
      });

      expect(capturedQueueExpandPan).toBeDefined();
      expect(capturedQueueCollapsePan).toBeDefined();
      expect(onViewModeChange).toHaveBeenCalledWith("player");

      onViewModeChange.mockClear();

      // Sub-threshold swipe up does not open queue
      act(() => {
        capturedQueueExpandPan._onUpdate({ translationY: -20 });
        capturedQueueExpandPan._onEnd({ translationY: -20, velocityY: -50 });
      });
      expect(onViewModeChange).not.toHaveBeenCalledWith("queue");

      // Swipe up past threshold opens queue
      await act(async () => {
        capturedQueueExpandPan._onUpdate({ translationY: -300 });
        capturedQueueExpandPan._onEnd({ translationY: -300, velocityY: -200 });
      });
      expect(onViewModeChange).toHaveBeenCalledWith("queue");

      onViewModeChange.mockClear();

      // Swipe down on queue header past threshold collapses back to player
      await act(async () => {
        capturedQueueCollapsePan._onUpdate({ translationY: 300 });
        capturedQueueCollapsePan._onEnd({ translationY: 300, velocityY: 200 });
      });
      expect(onViewModeChange).toHaveBeenCalledWith("player");
    });

    it("opens queue sheet via swipe up cue and dismisses via backdrop", async () => {
      (usePlayerState as jest.Mock).mockReturnValue({
        currentTrack: {
          id: "song-1",
          title: "Neon Lights",
          artist: "Kraftwerk",
          album: "The Man-Machine",
          coverArt: "art-1",
          duration: 300,
          starred: null,
          userRating: 0,
        },
        isPlaying: true,
        isBuffering: false,
        position: 60,
        duration: 300,
        repeatMode: "off",
        hasPrevious: true,
        hasNext: true,
        isPlayingFromCache: false,
        scrobbled: false,
        playbackSpeed: 1.0,
      });

      const onViewModeChange = jest.fn();
      let root: any;
      await act(async () => {
        root = renderer.create(<PlayerContent onViewModeChange={onViewModeChange} />);
      });

      onViewModeChange.mockClear();

      const hint = root.root.findByProps({ testID: "player-queue-hint" });
      await act(async () => {
        hint.props.onPress();
      });
      expect(onViewModeChange).toHaveBeenCalledWith("queue");

      onViewModeChange.mockClear();

      const backdrop = root.root.findByProps({ testID: "queue-sheet-backdrop" });
      await act(async () => {
        backdrop.props.onPress();
      });
      expect(onViewModeChange).toHaveBeenCalledWith("player");
    });
  });
});

