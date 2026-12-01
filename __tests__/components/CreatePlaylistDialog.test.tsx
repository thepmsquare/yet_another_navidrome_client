import React from "react";
import renderer from "react-test-renderer";

import { CreatePlaylistDialog } from "@/components/CreatePlaylistDialog";
import { createPlaylist } from "@/services/api";
import { showSnackbar } from "@/services/snackbar";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("react-native-paper", () => {
  const actual = jest.requireActual("react-native-paper");
  return {
    ...actual,
    Portal: ({ children }: any) => children,
  };
});

jest.mock("@/services/api", () => ({
  createPlaylist: jest.fn(),
}));

jest.mock("@/services/snackbar", () => ({
  showSnackbar: jest.fn(),
}));

jest.mock("@/utils/haptics", () => ({
  triggerHapticSelection: jest.fn(),
}));

describe("CreatePlaylistDialog", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    (createPlaylist as jest.Mock).mockResolvedValue({
      id: "pl-1",
      name: "My Mix",
      songCount: 0,
    });
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it("disables create until non-empty name is entered, then creates playlist", async () => {
    const handleDismiss = jest.fn();
    const handleCreated = jest.fn();
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(
        <CreatePlaylistDialog
          visible={true}
          onDismiss={handleDismiss}
          initialSongIds={["s1"]}
          onCreated={handleCreated}
        />,
      );
    });

    const createBtnDisabled = component.root.findAll(
      (node: any) =>
        typeof node.props?.onPress === "function" &&
        node.props?.accessibilityLabel === "create playlist confirm",
    )[0];
    expect(createBtnDisabled.props.disabled).toBe(true);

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
      nameInput.props.onChangeText("My Mix");
      commentInput.props.onChangeText("late night");
      publicSwitch.props.onValueChange(true);
    });

    const createBtn = component.root.findAll(
      (node: any) =>
        typeof node.props?.onPress === "function" &&
        node.props?.accessibilityLabel === "create playlist confirm",
    )[0];
    expect(createBtn.props.disabled).toBe(false);

    await renderer.act(async () => {
      await createBtn.props.onPress();
    });

    expect(createPlaylist).toHaveBeenCalledWith({
      name: "My Mix",
      comment: "late night",
      public: true,
      songIds: ["s1"],
    });
    expect(handleDismiss).toHaveBeenCalled();
    expect(handleCreated).toHaveBeenCalledWith({
      id: "pl-1",
      name: "My Mix",
      songCount: 0,
    });
  });

  it("keeps dialog open and shows error snackbar when createPlaylist fails", async () => {
    (createPlaylist as jest.Mock).mockRejectedValue(new Error("server error"));
    const handleDismiss = jest.fn();
    let component: any;
    await renderer.act(async () => {
      component = renderer.create(
        <CreatePlaylistDialog visible={true} onDismiss={handleDismiss} />,
      );
    });

    const nameInput = component.root.findByProps({
      accessibilityLabel: "playlist name",
    });
    renderer.act(() => {
      nameInput.props.onChangeText("Mix");
    });

    const createBtn = component.root.findAll(
      (node: any) =>
        typeof node.props?.onPress === "function" &&
        node.props?.accessibilityLabel === "create playlist confirm",
    )[0];

    await renderer.act(async () => {
      await createBtn.props.onPress();
    });

    expect(showSnackbar).toHaveBeenCalledWith("failed to create playlist");
    expect(handleDismiss).not.toHaveBeenCalled();
  });
});
