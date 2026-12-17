import React from "react";
import { Button } from "react-native-paper";
import renderer from "react-test-renderer";

import { ConfirmDialog } from "@/components/ConfirmDialog";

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

describe("ConfirmDialog", () => {
  it("renders nothing when visible is false", () => {
    let tree: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(
        <ConfirmDialog
          visible={false}
          title="delete item"
          message="are you sure?"
          onConfirm={jest.fn()}
          onCancel={jest.fn()}
        />,
      );
    });

    expect(tree!.toJSON()).toBeNull();
  });

  it("renders title, message, and triggers onCancel / onConfirm", () => {
    const onCancel = jest.fn();
    const onConfirm = jest.fn();

    let tree: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(
        <ConfirmDialog
          visible
          title="log out"
          message="are you sure you want to log out?"
          confirmLabel="log out"
          destructive
          onConfirm={onConfirm}
          onCancel={onCancel}
        />,
      );
    });

    const json = JSON.stringify(tree!.toJSON());
    expect(json).toContain("log out");
    expect(json).toContain("are you sure you want to log out?");

    const buttons = tree!.root.findAllByType(Button);
    const cancelBtn = buttons.find(
      (b) => b.props.accessibilityLabel === "cancel log out",
    );
    const confirmBtn = buttons.find(
      (b) => b.props.accessibilityLabel === "log out log out",
    );

    expect(cancelBtn).toBeDefined();
    expect(confirmBtn).toBeDefined();
    expect(confirmBtn!.props.textColor).toBeDefined();

    renderer.act(() => {
      cancelBtn!.props.onPress();
    });
    expect(onCancel).toHaveBeenCalledTimes(1);

    renderer.act(() => {
      confirmBtn!.props.onPress();
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
