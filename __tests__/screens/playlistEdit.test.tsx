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

import PlaylistEditScreen from "@/app/(main)/library/playlist/edit/[id]";
import { DraggableList } from "@/components/DraggableList";
import {
  deletePlaylist,
  getCoverArtBaseUrl,
  getPlaylist,
  getStoredCredentials,
  updatePlaylist,
} from "@/services/api";
import {
  getPlaylistById,
  getPlaylistSongs,
  replacePlaylistSongs,
  upsertPlaylistsBatch,
} from "@/services/db";
import { showSnackbar } from "@/services/snackbar";
import { Child, Playlist } from "@/types";

const mockBack = jest.fn();
const mockReplace = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({
    back: mockBack,
    replace: mockReplace,
  }),
  useNavigation: () => ({
    addListener: jest.fn(() => () => {}),
  }),
  useLocalSearchParams: () => ({ id: "playlist-1" }),
}));

jest.mock("react-native-paper", () => {
  const actual = jest.requireActual("react-native-paper");
  return {
    ...actual,
    Portal: ({ children }: any) => children,
  };
});

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("expo-image", () => ({
  Image: "Image",
}));

jest.mock("@/components/SongCacheButton", () => ({
  SongCacheButton: "SongCacheButton",
}));

jest.mock("@/services/api", () => {
  const actual = jest.requireActual("@/services/api");
  return {
    getCoverArtBaseUrl: jest.fn(),
    getPlaylist: jest.fn(),
    getStoredCredentials: jest.fn(),
    updatePlaylist: jest.fn(),
    deletePlaylist: jest.fn(),
    computePlaylistReorderUpdate: actual.computePlaylistReorderUpdate,
  };
});

jest.mock("@/services/db", () => ({
  getPlaylistById: jest.fn(),
  getPlaylistSongs: jest.fn(() => []),
  getAllSongCacheEntries: jest.fn(() => new Map()),
  getAllSongs: jest.fn(() => []),
  searchSongs: jest.fn(() => []),
  replacePlaylistSongs: jest.fn(),
  upsertPlaylistsBatch: jest.fn(),
}));

jest.mock("@/components/AddSongsToPlaylistModal", () => ({
  AddSongsToPlaylistModal: "AddSongsToPlaylistModal",
}));

jest.mock("@/services/player", () => ({
  playSong: jest.fn(),
  usePlayerState: jest.fn().mockReturnValue({ currentTrack: null }),
}));

jest.mock("@/services/snackbar", () => ({
  showSnackbar: jest.fn(),
}));

const mockPlaylist: Playlist = {
  id: "playlist-1",
  name: "my playlist",
  owner: "admin",
  songCount: 2,
  duration: 380,
};

const mockSongs: Child[] = [
  {
    id: "song-10",
    title: "playlist track 1",
    artist: "various",
    album: "compilation",
    coverArt: "cover-10",
    duration: 180,
    size: 5000000,
    contentType: "audio/mp3",
    suffix: "mp3",
  },
  {
    id: "song-11",
    title: "playlist track 2",
    artist: "various",
    album: "compilation",
    coverArt: "cover-11",
    duration: 200,
    size: 6000000,
    contentType: "audio/mp3",
    suffix: "mp3",
  },
];

describe("PlaylistEditScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getCoverArtBaseUrl as jest.Mock).mockResolvedValue((id?: string | null) =>
      id ? `https://art/${id}` : null,
    );
    (getStoredCredentials as jest.Mock).mockResolvedValue({
      username: "admin",
      serverUrl: "https://example.com",
      password: "pw",
    });
    (getPlaylistById as jest.Mock).mockReturnValue(mockPlaylist);
    (getPlaylistSongs as jest.Mock).mockReturnValue([]);
    (getPlaylist as jest.Mock).mockResolvedValue({
      ...mockPlaylist,
      entry: mockSongs,
    });
    (updatePlaylist as jest.Mock).mockResolvedValue(true);
    (deletePlaylist as jest.Mock).mockResolvedValue(true);
  });

  it("disables save and shows owner message when user does not own playlist", async () => {
    (getStoredCredentials as jest.Mock).mockResolvedValue({
      username: "other_user",
      serverUrl: "https://example.com",
      password: "pw",
    });

    let component: any;
    await renderer.act(async () => {
      component = renderer.create(<PlaylistEditScreen />);
    });

    const { Appbar, Text } = require("react-native-paper");
    const saveAction = component.root
      .findAllByType(Appbar.Action)
      .find((a: any) => a.props.accessibilityLabel === "save changes");
    expect(saveAction.props.disabled).toBe(true);

    const texts = component.root.findAllByType(Text);
    expect(
      texts.some(
        (t: any) =>
          t.props.children === "only the playlist owner can edit this playlist",
      ),
    ).toBe(true);

    renderer.act(() => {
      component.unmount();
    });
  });

  it("prompts on cancel with unsaved changes and discards without calling updatePlaylist", async () => {
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(<PlaylistEditScreen />);
    });

    const draggableList = component.root.findByType(DraggableList);
    renderer.act(() => {
      draggableList.props.onReorder(0, 1);
    });

    const { Appbar, Dialog } = require("react-native-paper");
    const cancelAction = component.root
      .findAllByType(Appbar.Action)
      .find((a: any) => a.props.accessibilityLabel === "cancel edit");

    renderer.act(() => {
      cancelAction.props.onPress();
    });

    const dialog = component.root.findAllByType(Dialog)[0];
    expect(dialog.props.visible).toBe(true);
    expect(mockBack).not.toHaveBeenCalled();

    const discardBtn = component.root.findAll(
      (node: any) =>
        typeof node.props?.onPress === "function" &&
        node.props?.accessibilityLabel === "discard changes",
    )[0];

    renderer.act(() => {
      discardBtn.props.onPress();
    });

    expect(updatePlaylist).not.toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalled();

    renderer.act(() => {
      component.unmount();
    });
  });

  it("saves reordered playlist via updatePlaylist, navigates back, and shows no snackbar", async () => {
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(<PlaylistEditScreen />);
    });

    const { Appbar } = require("react-native-paper");
    const initialSaveAction = component.root
      .findAllByType(Appbar.Action)
      .find((a: any) => a.props.accessibilityLabel === "save changes");
    expect(initialSaveAction.props.disabled).toBe(true);

    const draggableList = component.root.findByType(DraggableList);
    renderer.act(() => {
      draggableList.props.onReorder(0, 1);
    });

    const saveAction = component.root
      .findAllByType(Appbar.Action)
      .find((a: any) => a.props.accessibilityLabel === "save changes");
    expect(saveAction.props.disabled).toBe(false);

    await renderer.act(async () => {
      await saveAction.props.onPress();
    });

    expect(updatePlaylist).toHaveBeenCalledWith({
      playlistId: "playlist-1",
      songIndexToRemove: [0, 1],
      songIdToAdd: ["song-11", "song-10"],
    });
    expect(replacePlaylistSongs).toHaveBeenCalledWith("playlist-1", [
      mockSongs[1],
      mockSongs[0],
    ]);
    expect(mockBack).toHaveBeenCalled();
    expect(showSnackbar).not.toHaveBeenCalled();

    renderer.act(() => {
      component.unmount();
    });
  });

  it("shows error snackbar and stays on screen when updatePlaylist fails", async () => {
    (updatePlaylist as jest.Mock).mockRejectedValue(new Error("network error"));

    let component: any;
    await renderer.act(async () => {
      component = renderer.create(<PlaylistEditScreen />);
    });

    const draggableList = component.root.findByType(DraggableList);
    renderer.act(() => {
      draggableList.props.onReorder(0, 1);
    });

    const { Appbar } = require("react-native-paper");
    const saveAction = component.root
      .findAllByType(Appbar.Action)
      .find((a: any) => a.props.accessibilityLabel === "save changes");

    await renderer.act(async () => {
      await saveAction.props.onPress();
    });

    expect(showSnackbar).toHaveBeenCalledWith("failed to update playlist");
    expect(mockBack).not.toHaveBeenCalled();

    renderer.act(() => {
      component.unmount();
    });
  });

  it("disables save and shows read-only message for smart playlists", async () => {
    (getPlaylistById as jest.Mock).mockReturnValue({
      ...mockPlaylist,
      readOnly: true,
    });
    (getPlaylist as jest.Mock).mockResolvedValue({
      ...mockPlaylist,
      readOnly: true,
      entry: mockSongs,
    });

    let component: any;
    await renderer.act(async () => {
      component = renderer.create(<PlaylistEditScreen />);
    });

    const { Appbar, Text } = require("react-native-paper");
    const saveAction = component.root
      .findAllByType(Appbar.Action)
      .find((a: any) => a.props.accessibilityLabel === "save changes");
    expect(saveAction.props.disabled).toBe(true);

    const texts = component.root.findAllByType(Text);
    expect(
      texts.some(
        (t: any) =>
          t.props.children === "smart or read-only playlists cannot be edited",
      ),
    ).toBe(true);

    renderer.act(() => {
      component.unmount();
    });
  });

  it("appends songs from AddSongsToPlaylistModal and saves via updatePlaylist", async () => {
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(<PlaylistEditScreen />);
    });

    const { Appbar } = require("react-native-paper");
    const addSongsAction = component.root
      .findAllByType(Appbar.Action)
      .find((a: any) => a.props.accessibilityLabel === "add songs");
    expect(addSongsAction).toBeDefined();

    renderer.act(() => {
      addSongsAction.props.onPress();
    });

    const pickerModal = component.root.findByType(
      "AddSongsToPlaylistModal" as any,
    );
    expect(pickerModal.props.visible).toBe(true);

    renderer.act(() => {
      pickerModal.props.onAddSongs([
        { id: "song-99", title: "new track", artist: "artist" },
      ]);
    });

    const saveAction = component.root
      .findAllByType(Appbar.Action)
      .find((a: any) => a.props.accessibilityLabel === "save changes");

    await renderer.act(async () => {
      await saveAction.props.onPress();
    });

    expect(updatePlaylist).toHaveBeenCalledWith({
      playlistId: "playlist-1",
      songIndexToRemove: [],
      songIdToAdd: ["song-99"],
    });
    expect(mockBack).toHaveBeenCalled();

    renderer.act(() => {
      component.unmount();
    });
  });

  it("opens AddSongsToPlaylistModal from the extended FAB and saves from unsaved dialog", async () => {
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(<PlaylistEditScreen />);
    });

    const fab = component.root.findAll(
      (node: any) =>
        typeof node.props?.onPress === "function" &&
        node.props?.accessibilityLabel === "add songs floating button",
    )[0];
    expect(fab).toBeDefined();

    renderer.act(() => {
      fab.props.onPress();
    });

    const pickerModal = component.root.findByType(
      "AddSongsToPlaylistModal" as any,
    );
    expect(pickerModal.props.visible).toBe(true);

    renderer.act(() => {
      pickerModal.props.onAddSongs([
        { id: "song-99", title: "new track", artist: "artist" },
      ]);
      pickerModal.props.onDismiss();
    });

    const { Appbar } = require("react-native-paper");
    const cancelAction = component.root
      .findAllByType(Appbar.Action)
      .find((a: any) => a.props.accessibilityLabel === "cancel edit");

    renderer.act(() => {
      cancelAction.props.onPress();
    });

    const saveFromDialogBtn = component.root.findAll(
      (node: any) =>
        typeof node.props?.onPress === "function" &&
        node.props?.accessibilityLabel === "save from dialog",
    )[0];

    await renderer.act(async () => {
      await saveFromDialogBtn.props.onPress();
    });

    expect(updatePlaylist).toHaveBeenCalledWith({
      playlistId: "playlist-1",
      songIndexToRemove: [],
      songIdToAdd: ["song-99"],
    });
    expect(mockBack).toHaveBeenCalled();

    renderer.act(() => {
      component.unmount();
    });
  });

  it("removes a track via rightActions and saves removal via updatePlaylist", async () => {
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(<PlaylistEditScreen />);
    });

    const { IconButton } = require("react-native-paper");
    const removeBtn = component.root
      .findAllByType(IconButton)
      .find(
        (b: any) => b.props.accessibilityLabel === "remove playlist track 1",
      );
    expect(removeBtn).toBeDefined();

    renderer.act(() => {
      removeBtn.props.onPress();
    });

    const { Appbar } = require("react-native-paper");
    const saveAction = component.root
      .findAllByType(Appbar.Action)
      .find((a: any) => a.props.accessibilityLabel === "save changes");
    expect(saveAction.props.disabled).toBe(false);

    await renderer.act(async () => {
      await saveAction.props.onPress();
    });

    expect(updatePlaylist).toHaveBeenCalledWith({
      playlistId: "playlist-1",
      songIndexToRemove: [0, 1],
      songIdToAdd: ["song-11"],
    });
    expect(mockBack).toHaveBeenCalled();

    renderer.act(() => {
      component.unmount();
    });
  });

  it("allows removing the only track from a 1-track playlist", async () => {
    (getPlaylist as jest.Mock).mockResolvedValue({
      ...mockPlaylist,
      songCount: 1,
      entry: [mockSongs[0]],
    });

    let component: any;
    await renderer.act(async () => {
      component = renderer.create(<PlaylistEditScreen />);
    });

    const { IconButton } = require("react-native-paper");
    const removeBtn = component.root
      .findAllByType(IconButton)
      .find(
        (b: any) => b.props.accessibilityLabel === "remove playlist track 1",
      );
    expect(removeBtn).toBeDefined();

    renderer.act(() => {
      removeBtn.props.onPress();
    });

    const { Appbar } = require("react-native-paper");
    const saveAction = component.root
      .findAllByType(Appbar.Action)
      .find((a: any) => a.props.accessibilityLabel === "save changes");
    expect(saveAction.props.disabled).toBe(false);

    await renderer.act(async () => {
      await saveAction.props.onPress();
    });

    expect(updatePlaylist).toHaveBeenCalledWith({
      playlistId: "playlist-1",
      songIndexToRemove: [0],
      songIdToAdd: [],
    });
    expect(mockBack).toHaveBeenCalled();

    renderer.act(() => {
      component.unmount();
    });
  });

  it("prompts confirmation and deletes playlist from edit screen", async () => {
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(<PlaylistEditScreen />);
    });

    const { Appbar } = require("react-native-paper");
    const deleteAction = component.root
      .findAllByType(Appbar.Action)
      .find((a: any) => a.props.accessibilityLabel === "delete playlist");
    expect(deleteAction).toBeDefined();

    renderer.act(() => {
      deleteAction.props.onPress();
    });

    const confirmBtn = component.root.findAll(
      (node: any) =>
        typeof node.props?.onPress === "function" &&
        node.props?.accessibilityLabel === "confirm delete playlist",
    )[0];

    await renderer.act(async () => {
      await confirmBtn.props.onPress();
    });

    expect(deletePlaylist).toHaveBeenCalledWith("playlist-1");
    expect(mockReplace).toHaveBeenCalledWith("/(main)/library/playlists");

    renderer.act(() => {
      component.unmount();
    });
  });

  it("edits playlist metadata (name, comment, public) and saves via updatePlaylist + upsertPlaylistsBatch", async () => {
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(<PlaylistEditScreen />);
    });

    const nameInput = component.root.findByProps({
      accessibilityLabel: "playlist name",
    });
    const commentInput = component.root.findByProps({
      accessibilityLabel: "playlist comment",
    });
    const publicSwitch = component.root.findByProps({
      accessibilityLabel: "public playlist",
    });

    renderer.act(() => {
      nameInput.props.onChangeText("Renamed Mix");
      commentInput.props.onChangeText("updated notes");
      publicSwitch.props.onValueChange(true);
    });

    const { Appbar } = require("react-native-paper");
    const saveAction = component.root
      .findAllByType(Appbar.Action)
      .find((a: any) => a.props.accessibilityLabel === "save changes");
    expect(saveAction.props.disabled).toBe(false);

    await renderer.act(async () => {
      await saveAction.props.onPress();
    });

    expect(updatePlaylist).toHaveBeenCalledWith({
      playlistId: "playlist-1",
      name: "Renamed Mix",
      comment: "updated notes",
      public: true,
      songIndexToRemove: undefined,
      songIdToAdd: undefined,
    });
    expect(upsertPlaylistsBatch).toHaveBeenCalledWith([
      expect.objectContaining({
        id: "playlist-1",
        name: "Renamed Mix",
        comment: "updated notes",
        public: true,
      }),
    ]);
    expect(mockBack).toHaveBeenCalled();

    renderer.act(() => {
      component.unmount();
    });
  });
});
