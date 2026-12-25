import renderer from "react-test-renderer";

import { AddToPlaylistModal } from "@/components/AddToPlaylistModal";
import { addSongToPlaylists, getStoredCredentials } from "@/services/api";
import {
  getAllPlaylists,
  getPlaylistIdsContainingSong,
} from "@/services/db";
import { showSnackbar } from "@/services/snackbar";
import { Child, Playlist } from "@/types";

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

jest.mock("@/components/CreatePlaylistDialog", () => ({
  CreatePlaylistDialog: "CreatePlaylistDialog",
}));

jest.mock("@/services/api", () => ({
  addSongToPlaylists: jest.fn(),
  getStoredCredentials: jest.fn(),
}));

jest.mock("@/services/db", () => ({
  getAllPlaylists: jest.fn(),
  getPlaylistIdsContainingSong: jest.fn(),
}));

jest.mock("@/services/snackbar", () => ({
  showSnackbar: jest.fn(),
}));

jest.mock("@/utils/haptics", () => ({
  triggerHapticSelection: jest.fn(),
}));

const mockSong: Child = {
  id: "song-1",
  title: "Track One",
  artist: "Artist A",
};

const mockPlaylists: Playlist[] = [
  { id: "pl-1", name: "Roadtrip", owner: "admin", songCount: 5 },
  { id: "pl-2", name: "Chill", owner: "admin", songCount: 1 },
  {
    id: "pl-smart",
    name: "Top Rated",
    owner: "admin",
    readOnly: true,
    validUntil: "2026-11-30T12:00:00Z",
    songCount: 20,
  },
  { id: "pl-other", name: "Shared", owner: "bob", songCount: 3 },
];

describe("AddToPlaylistModal", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    (getAllPlaylists as jest.Mock).mockReturnValue(mockPlaylists);
    (getPlaylistIdsContainingSong as jest.Mock).mockReturnValue(new Set());
    (getStoredCredentials as jest.Mock).mockResolvedValue({
      username: "admin",
      serverUrl: "https://example.com",
      password: "pw",
    });
    (addSongToPlaylists as jest.Mock).mockResolvedValue({
      succeeded: ["pl-1", "pl-2"],
      failed: [],
    });
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it("filters out smart/readOnly and non-owned playlists", async () => {
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(
        <AddToPlaylistModal
          visible={true}
          onDismiss={jest.fn()}
          song={mockSong}
        />,
      );
    });

    const { TouchableRipple } = require("react-native-paper");
    const checkboxes = component.root.findAll(
      (node: any) =>
        node.type === TouchableRipple &&
        node.props?.accessibilityRole === "checkbox" &&
        Boolean(node.props?.accessibilityLabel) &&
        node.props?.accessibilityLabel !== "skip duplicates",
    );
    expect(checkboxes.length).toBe(2);
    expect(checkboxes[0].props.accessibilityLabel).toBe("roadtrip, 5 tracks");
    expect(checkboxes[1].props.accessibilityLabel).toBe("chill, 1 track");
  });

  it("selects multiple playlists, dismisses immediately, and shows success snackbar after background dispatch", async () => {
    const handleDismiss = jest.fn();
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(
        <AddToPlaylistModal
          visible={true}
          onDismiss={handleDismiss}
          song={mockSong}
        />,
      );
    });

    const { TouchableRipple } = require("react-native-paper");
    const checkboxes = component.root.findAll(
      (node: any) =>
        node.type === TouchableRipple &&
        node.props?.accessibilityRole === "checkbox" &&
        Boolean(node.props?.accessibilityLabel) &&
        node.props?.accessibilityLabel !== "skip duplicates",
    );

    renderer.act(() => {
      checkboxes[0].props.onPress();
      checkboxes[1].props.onPress();
    });

    const addBtn = component.root.findAll(
      (node: any) =>
        typeof node.props?.onPress === "function" &&
        node.props?.accessibilityLabel === "add to 2 playlists",
    )[0];

    await renderer.act(async () => {
      addBtn.props.onPress();
    });

    expect(handleDismiss).toHaveBeenCalled();
    expect(addSongToPlaylists).toHaveBeenCalledWith("song-1", ["pl-1", "pl-2"]);
    expect(showSnackbar).toHaveBeenCalledWith("added to 2 playlists");
  });

  it("shows error snackbar with retry on partial failure", async () => {
    (addSongToPlaylists as jest.Mock).mockResolvedValue({
      succeeded: ["pl-1"],
      failed: [{ playlistId: "pl-2", error: new Error("timeout") }],
    });

    const handleDismiss = jest.fn();
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(
        <AddToPlaylistModal
          visible={true}
          onDismiss={handleDismiss}
          song={mockSong}
        />,
      );
    });

    const { TouchableRipple } = require("react-native-paper");
    const checkboxes = component.root.findAll(
      (node: any) =>
        node.type === TouchableRipple &&
        node.props?.accessibilityRole === "checkbox" &&
        Boolean(node.props?.accessibilityLabel) &&
        node.props?.accessibilityLabel !== "skip duplicates",
    );

    renderer.act(() => {
      checkboxes[0].props.onPress();
      checkboxes[1].props.onPress();
    });

    const addBtn = component.root.findAll(
      (node: any) =>
        typeof node.props?.onPress === "function" &&
        node.props?.accessibilityLabel === "add to 2 playlists",
    )[0];

    await renderer.act(async () => {
      await addBtn.props.onPress();
    });

    expect(showSnackbar).toHaveBeenCalledWith(
      "added to 1 playlist, failed for 1 (see event log)",
      expect.objectContaining({
        actionLabel: "retry",
        onAction: expect.any(Function),
      }),
    );
  });

  it("opens CreatePlaylistDialog with current song id when new playlist is pressed", async () => {
    const handleDismiss = jest.fn();
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(
        <AddToPlaylistModal visible={true} onDismiss={handleDismiss} song={mockSong} />,
      );
    });

    const newBtn = component.root.findAll(
      (node: any) =>
        typeof node.props?.onPress === "function" &&
        node.props?.accessibilityLabel === "new playlist",
    )[0];
    expect(newBtn).toBeDefined();

    renderer.act(() => {
      newBtn.props.onPress();
    });

    const dialog = component.root.findByType("CreatePlaylistDialog" as any);
    expect(dialog.props.visible).toBe(true);
    expect(dialog.props.initialSongIds).toEqual(["song-1"]);

    renderer.act(() => {
      dialog.props.onCreated({ id: "pl-new", name: "Fresh" });
    });

    expect(showSnackbar).toHaveBeenCalledWith("added to 1 playlist");
    expect(handleDismiss).toHaveBeenCalled();
  });

  it("shows already in playlist indicator and skips duplicates by default", async () => {
    (getPlaylistIdsContainingSong as jest.Mock).mockReturnValue(
      new Set(["pl-1"]),
    );

    let component: any;
    await renderer.act(async () => {
      component = renderer.create(
        <AddToPlaylistModal visible={true} onDismiss={jest.fn()} song={mockSong} />,
      );
    });

    const { Text } = require("react-native-paper");
    const texts = component.root.findAllByType(Text);
    expect(
      texts.some(
        (t: any) =>
          typeof t.props.children === "string" &&
          t.props.children.includes("already in playlist"),
      ),
    ).toBe(true);

    const pl1Row = component.root.findAll(
      (node: any) =>
        node.props?.accessibilityRole === "checkbox" &&
        typeof node.props?.accessibilityLabel === "string" &&
        node.props.accessibilityLabel.includes("roadtrip"),
    )[0];
    expect(pl1Row.props.disabled).toBe(true);

    // Uncheck skip duplicates -> pl-1 becomes selectable
    const skipDupRow = component.root.findAll(
      (node: any) =>
        node.props?.accessibilityRole === "checkbox" &&
        node.props?.accessibilityLabel === "skip duplicates",
    )[0];
    renderer.act(() => {
      skipDupRow.props.onPress();
    });

    const pl1RowAfter = component.root.findAll(
      (node: any) =>
        node.props?.accessibilityRole === "checkbox" &&
        typeof node.props?.accessibilityLabel === "string" &&
        node.props.accessibilityLabel.includes("roadtrip"),
    )[0];
    expect(pl1RowAfter.props.disabled).toBe(false);

    renderer.act(() => {
      pl1RowAfter.props.onPress();
    });

    const addBtn = component.root.findAll(
      (node: any) =>
        typeof node.props?.onPress === "function" &&
        node.props?.accessibilityLabel === "add to 1 playlist",
    )[0];
    renderer.act(() => {
      addBtn.props.onPress();
    });

    expect(addSongToPlaylists).toHaveBeenCalledWith("song-1", ["pl-1"]);
  });
});
