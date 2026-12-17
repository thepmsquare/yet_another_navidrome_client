import React from "react";
import renderer from "react-test-renderer";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SongCacheButton } from "@/components/SongCacheButton";

jest.mock("@/components/ConfirmDialog", () => ({
  ConfirmDialog: () => null,
}));
import { getSongCacheEntry } from "@/services/db";
import * as snackbarModule from "@/services/snackbar";
import { cacheSongManually, isSongCaching } from "@/services/songCache";
import { SongCacheRow, SongCacheType } from "@/types";

let cacheListener:
  | ((data: { songId: string; entry: SongCacheRow | null }) => void)
  | null = null;
let progressListener:
  | ((data: { songId: string; progress: number }) => void)
  | null = null;

jest.mock("@/services/db", () => ({
  clearAllRequestersForSong: jest.fn(),
  getSongCacheEntry: jest.fn(),
  removeFromDownloadQueue: jest.fn(),
}));

jest.mock("@/services/songCache", () => ({
  cacheSongManually: jest.fn(),
  cancelSongCaching: jest.fn(),
  deleteSongFromCache: jest.fn(),
  isSongCaching: jest.fn(() => false),
  notifyCacheQueueUpdated: jest.fn(),
  subscribeSongCache: jest.fn((fn) => {
    cacheListener = fn;
    return () => {
      cacheListener = null;
    };
  }),
  subscribeSongCacheProgress: jest.fn((fn) => {
    progressListener = fn;
    return () => {
      progressListener = null;
    };
  }),
}));

describe("SongCacheButton", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    cacheListener = null;
    progressListener = null;
    (getSongCacheEntry as jest.Mock).mockReturnValue(null);
    (isSongCaching as jest.Mock).mockReturnValue(false);
  });

  it("returns null when mini=true, hideIfUncached=true and song is uncached", () => {
    let component: any;
    renderer.act(() => {
      component = renderer.create(
        <SongCacheButton
          songId="song-1"
          mini
          hideIfUncached
          initialEntry={null}
        />,
      );
    });

    expect(component.toJSON()).toBeNull();
    renderer.act(() => {
      component.unmount();
    });
  });

  it("renders IconButton when mini=true, hideIfUncached=false (default) and song is uncached", () => {
    let component: any;
    renderer.act(() => {
      component = renderer.create(
        <SongCacheButton
          songId="song-1"
          mini
          initialEntry={null}
        />,
      );
    });

    expect(component.toJSON()).not.toBeNull();
    renderer.act(() => {
      component.unmount();
    });
  });

  it("renders IconButton when mini=true, hideIfUncached=true and song is cached", () => {
    const cachedEntry: SongCacheRow = {
      songId: "song-1",
      cacheType: SongCacheType.Manual,
      filePath: "file:///path/to/song.mp3",
      fileSizeBytes: 123456,
      addedAt: "2026-09-01T00:00:00.000Z",
      lastAccessedAt: null,
    };

    let component: any;
    renderer.act(() => {
      component = renderer.create(
        <SongCacheButton
          songId="song-1"
          mini
          hideIfUncached
          initialEntry={cachedEntry}
        />,
      );
    });

    expect(component.toJSON()).not.toBeNull();
    renderer.act(() => {
      component.unmount();
    });
  });

  it("renders progress ring when hideIfUncached=true and song starts caching", () => {
    let component: any;
    renderer.act(() => {
      component = renderer.create(
        <SongCacheButton
          songId="song-1"
          mini
          hideIfUncached
          initialEntry={null}
        />,
      );
    });

    expect(component.toJSON()).toBeNull();

    // Trigger download progress
    renderer.act(() => {
      progressListener?.({ songId: "song-1", progress: 0.45 });
    });

    const jsonStr = JSON.stringify(component.toJSON());
    expect(jsonStr).toContain("cancel download");

    // When cache completes
    const completedEntry: SongCacheRow = {
      songId: "song-1",
      cacheType: SongCacheType.Manual,
      filePath: "file:///path/to/song.mp3",
      fileSizeBytes: 123456,
      addedAt: "2026-09-01T00:00:00.000Z",
      lastAccessedAt: null,
    };

    renderer.act(() => {
      cacheListener?.({ songId: "song-1", entry: completedEntry });
    });

    // Still rendered (now cached icon)
    expect(component.toJSON()).not.toBeNull();

    // When cache entry removed
    renderer.act(() => {
      cacheListener?.({ songId: "song-1", entry: null });
    });

    // Back to null
    expect(component.toJSON()).toBeNull();
    renderer.act(() => {
      component.unmount();
    });
  });

  it("renders full button when variant='button' even if uncached and hideIfUncached=true", () => {
    let component: any;
    renderer.act(() => {
      component = renderer.create(
        <SongCacheButton
          songId="song-1"
          variant="button"
          hideIfUncached
          initialEntry={null}
        />,
      );
    });

    expect(component.toJSON()).not.toBeNull();
    renderer.act(() => {
      component.unmount();
    });
  });

  it("renders clock-outline icon when song is auto-cached", () => {
    const { IconButton } = require("react-native-paper");
    const autoEntry: SongCacheRow = {
      songId: "song-auto-1",
      cacheType: SongCacheType.Auto,
      filePath: "file:///path/to/auto.mp3",
      fileSizeBytes: 123456,
      addedAt: "2026-09-01T00:00:00.000Z",
      lastAccessedAt: null,
    };

    let component: any;
    renderer.act(() => {
      component = renderer.create(
        <SongCacheButton
          songId="song-auto-1"
          mini
          hideIfUncached
          initialEntry={autoEntry}
        />,
      );
    });

    const iconButton = component.root.findByType(IconButton);
    expect(iconButton.props.icon).toBe("clock-outline");
    expect(iconButton.props.accessibilityLabel).toBe(
      "temporarily available offline",
    );

    renderer.act(() => {
      component.unmount();
    });
  });

  it("cancels download and cleans up queue and all requesters when user confirms cancel dialog", () => {
    const {
      clearAllRequestersForSong,
      removeFromDownloadQueue,
    } = require("@/services/db");
    const {
      cancelSongCaching,
      isSongCaching,
      notifyCacheQueueUpdated,
    } = require("@/services/songCache");

    (isSongCaching as jest.Mock).mockReturnValue(true);

    let component: any;
    renderer.act(() => {
      component = renderer.create(
        <SongCacheButton
          songId="song-cancel-1"
          mini
        />,
      );
    });

    const cancelBtn = component.root.find(
      (node: any) => typeof node.props.onPress === "function",
    );
    renderer.act(() => {
      cancelBtn.props.onPress();
    });

    const dialog = component.root.findByType(ConfirmDialog);
    expect(dialog.props.visible).toBe(true);
    expect(dialog.props.title).toBe("cancel download");
    expect(dialog.props.message).toBe(
      "are you sure you want to cancel downloading this track?",
    );

    renderer.act(() => {
      dialog.props.onConfirm();
    });

    expect(cancelSongCaching).toHaveBeenCalledWith("song-cancel-1");
    expect(removeFromDownloadQueue).toHaveBeenCalledWith("song-cancel-1");
    expect(clearAllRequestersForSong).toHaveBeenCalledWith("song-cancel-1");
    expect(notifyCacheQueueUpdated).toHaveBeenCalled();

    renderer.act(() => {
      component.unmount();
    });
  });

  it("deletes cached song when user confirms remove dialog", async () => {
    const { deleteSongFromCache } = require("@/services/songCache");

    const manualEntry: SongCacheRow = {
      songId: "song-manual-1",
      cacheType: SongCacheType.Manual,
      filePath: "file:///path/to/manual.mp3",
      fileSizeBytes: 123456,
      addedAt: "2026-09-01T00:00:00.000Z",
      lastAccessedAt: null,
    };

    let component: any;
    renderer.act(() => {
      component = renderer.create(
        <SongCacheButton
          songId="song-manual-1"
          mini
          initialEntry={manualEntry}
        />,
      );
    });

    const removeBtn = component.root.find(
      (node: any) => typeof node.props.onPress === "function",
    );
    renderer.act(() => {
      removeBtn.props.onPress();
    });

    const dialog = component.root.findByType(ConfirmDialog);
    expect(dialog.props.visible).toBe(true);
    expect(dialog.props.title).toBe("remove offline track");
    expect(dialog.props.message).toBe(
      "are you sure you want to remove this offline track?",
    );

    await renderer.act(async () => {
      await dialog.props.onConfirm();
    });

    expect(deleteSongFromCache).toHaveBeenCalledWith("song-manual-1");

    renderer.act(() => {
      component.unmount();
    });
  });

  describe("variant=menu-item", () => {
    it("renders menu item with download label when uncached", () => {
      let component: any;
      renderer.act(() => {
        component = renderer.create(
          <SongCacheButton
            songId="song-menu-1"
            variant="menu-item"
            initialEntry={null}
          />,
        );
      });

      const menuItem = component.root.findByProps({
        accessibilityLabel: "download",
      });
      expect(menuItem).toBeDefined();

      const icon = menuItem.findByProps({ icon: "download-outline" });
      expect(icon).toBeDefined();

      renderer.act(() => {
        component.unmount();
      });
    });

    it("renders menu item with remove download label when cached", () => {
      const manualEntry: SongCacheRow = {
        songId: "song-menu-2",
        cacheType: SongCacheType.Manual,
        filePath: "file:///path/to/song.mp3",
        fileSizeBytes: 123456,
        addedAt: "2026-09-01T00:00:00.000Z",
        lastAccessedAt: null,
      };

      let component: any;
      renderer.act(() => {
        component = renderer.create(
          <SongCacheButton
            songId="song-menu-2"
            variant="menu-item"
            initialEntry={manualEntry}
          />,
        );
      });

      const menuItem = component.root.findByProps({
        accessibilityLabel: "remove download",
      });
      expect(menuItem).toBeDefined();

      const icon = menuItem.findByProps({ icon: "check-circle" });
      expect(icon).toBeDefined();

      renderer.act(() => {
        component.unmount();
      });
    });

    it("calls onAction callback when pressed", () => {
      const onAction = jest.fn();
      let component: any;
      renderer.act(() => {
        component = renderer.create(
          <SongCacheButton
            songId="song-menu-3"
            variant="menu-item"
            initialEntry={null}
            onAction={onAction}
          />,
        );
      });

      const menuItem = component.root.findByProps({
        accessibilityLabel: "download",
      });
      renderer.act(() => {
        menuItem.props.onPress();
      });

      expect(onAction).toHaveBeenCalledTimes(1);

      renderer.act(() => {
        component.unmount();
      });
    });

    it("triggers offline snackbar when cacheSongManually fails with network error", async () => {
      const snackbarSpy = jest
        .spyOn(snackbarModule, "showOfflineSnackbar")
        .mockImplementation(() => {});
      (cacheSongManually as jest.Mock).mockRejectedValueOnce(
        new TypeError("Network request failed"),
      );

      let component: any;
      renderer.act(() => {
        component = renderer.create(
          <SongCacheButton songId="song-err-1" variant="menu-item" />,
        );
      });

      const button = component.root.findByProps({
        accessibilityLabel: "download",
      });

      await renderer.act(async () => {
        await button.props.onPress();
      });

      expect(snackbarSpy).toHaveBeenCalledTimes(1);
      snackbarSpy.mockRestore();

      renderer.act(() => {
        component.unmount();
      });
    });
  });
});
