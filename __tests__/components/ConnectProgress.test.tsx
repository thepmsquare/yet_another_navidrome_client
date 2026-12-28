import React from "react";
import renderer from "react-test-renderer";

import { ConnectProgress } from "@/components/ConnectProgress";

describe("ConnectProgress", () => {
  it("renders stage 1 (ping) correctly with accessible metadata", () => {
    let component: any;
    renderer.act(() => {
      component = renderer.create(<ConnectProgress stage="ping" />);
    });

    const tree = component.toJSON();
    expect(JSON.stringify(tree)).toContain("step 1 of 2");
  });

  it("renders stage 2 (login) correctly", () => {
    let component: any;
    renderer.act(() => {
      component = renderer.create(<ConnectProgress stage="login" />);
    });

    const tree = component.toJSON();
    expect(JSON.stringify(tree)).toContain("step 2 of 2");
  });

  it("handles loading state without throwing", () => {
    let component: any;
    renderer.act(() => {
      component = renderer.create(
        <ConnectProgress stage="ping" loading={true} />,
      );
    });

    expect(component.toJSON()).toBeDefined();
    const progress = component.root.find(
      (node: any) => node.props.accessibilityRole === "progressbar",
    );
    expect(progress.props.accessibilityState).toEqual({ busy: true });
    expect(progress.props.accessibilityLabel).toBe("checking server connection");

    renderer.act(() => {
      component.unmount();
    });
  });

  it("announces the current authentication stage while idle", () => {
    let component: any;
    renderer.act(() => {
      component = renderer.create(<ConnectProgress stage="login" />);
    });

    const progress = component.root.find(
      (node: any) => node.props.accessibilityRole === "progressbar",
    );
    expect(progress.props.accessibilityLabel).toBe("step 2 of 2");
    expect(progress.props.accessibilityValue).toMatchObject({ now: 2, max: 2 });
  });
});
