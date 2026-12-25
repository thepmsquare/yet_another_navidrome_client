import { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import {
  Button,
  Checkbox,
  IconButton,
  Modal,
  Portal,
  Text,
  TouchableRipple,
} from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CreatePlaylistDialog } from "@/components/CreatePlaylistDialog";
import { getStoredCredentials } from "@/services/api";
import {
  getAllPlaylists,
  getPlaylistIdsContainingSong,
} from "@/services/db";
import { queueableAddSongToPlaylists } from "@/services/mutationQueue";
import { logError } from "@/services/eventLog";
import { showSnackbar } from "@/services/snackbar";
import { Child, Playlist, useAppTheme } from "@/types";
import { triggerHapticSelection } from "@/utils/haptics";
import { isPlaylistReadOnly } from "@/utils/playlist";
import { shape, spacing } from "@/utils/spacing";

export interface AddToPlaylistModalProps {
  visible: boolean;
  onDismiss: () => void;
  song: Child | null;
}

function dispatchAddToPlaylists(songId: string, targetIds: string[]): void {
  queueableAddSongToPlaylists(songId, targetIds)
    .then((result) => {
      if (result.failed.length === 0) {
        if (result.succeeded.length > 0) {
          const suffix = result.queued ? " (queued)" : "";
          showSnackbar(
            `added to ${result.succeeded.length} ${result.succeeded.length === 1 ? "playlist" : "playlists"}${suffix}`,
          );
        }
        return;
      }
      result.failed.forEach(({ playlistId, error }) => {
        console.error(
          `failed to add song ${songId} to playlist ${playlistId}:`,
          error,
        );
        logError("playlist", `failed to add song to playlist`, {
          songId,
          playlistId,
          error,
        });
      });
      const failedIds = result.failed.map((f) => f.playlistId);
      const msg =
        result.succeeded.length > 0
          ? `added to ${result.succeeded.length} ${result.succeeded.length === 1 ? "playlist" : "playlists"}, failed for ${result.failed.length} (see event log)`
          : "failed to add song to playlists (see event log)";
      showSnackbar(msg, {
        actionLabel: "retry",
        onAction: () => dispatchAddToPlaylists(songId, failedIds),
      });
    })
    .catch((err) => {
      console.error("failed to add song to playlists:", err);
      logError("playlist", "failed to add song to playlists", {
        songId,
        playlistIds: targetIds,
        error: err,
      });
      showSnackbar("failed to add song to playlists (see event log)", {
        actionLabel: "retry",
        onAction: () => dispatchAddToPlaylists(songId, targetIds),
      });
    });
}

export function AddToPlaylistModal({
  visible,
  onDismiss,
  song,
}: AddToPlaylistModalProps) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();

  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [createDialogVisible, setCreateDialogVisible] = useState(false);

  const alreadyInPlaylistIds = useMemo(
    () =>
      visible && song
        ? getPlaylistIdsContainingSong(song.id)
        : new Set<string>(),
    [song, visible],
  );

  useEffect(() => {
    if (!visible) return;

    let mounted = true;
    const allPlaylists = getAllPlaylists();

    getStoredCredentials()
      .then((creds) => {
        if (!mounted) return;
        const eligible = allPlaylists.filter(
          (pl) =>
            !isPlaylistReadOnly(pl) &&
            (!pl.owner || pl.owner === creds.username),
        );
        setPlaylists(eligible);
      })
      .catch(() => {
        if (!mounted) return;
        setPlaylists(allPlaylists.filter((pl) => !isPlaylistReadOnly(pl)));
      });

    return () => {
      mounted = false;
    };
  }, [visible]);

  const togglePlaylist = useCallback(
    (playlistId: string) => {
      if (skipDuplicates && alreadyInPlaylistIds.has(playlistId)) return;
      triggerHapticSelection();
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(playlistId)) {
          next.delete(playlistId);
        } else {
          next.add(playlistId);
        }
        return next;
      });
    },
    [alreadyInPlaylistIds, skipDuplicates],
  );

  const toggleSkipDuplicates = useCallback(() => {
    triggerHapticSelection();
    setSkipDuplicates((prev) => {
      const next = !prev;
      if (next && alreadyInPlaylistIds.size > 0) {
        setSelectedIds((prevSelected) => {
          const filtered = new Set(prevSelected);
          alreadyInPlaylistIds.forEach((id) => filtered.delete(id));
          return filtered;
        });
      }
      return next;
    });
  }, [alreadyInPlaylistIds]);

  const handleDismiss = useCallback(() => {
    setSelectedIds(new Set());
    setSkipDuplicates(true);
    onDismiss();
  }, [onDismiss]);

  const handleConfirm = useCallback(() => {
    if (!song || selectedIds.size === 0) return;
    const targetIds = Array.from(selectedIds).filter(
      (id) => !skipDuplicates || !alreadyInPlaylistIds.has(id),
    );
    if (targetIds.length === 0) return;
    triggerHapticSelection();
    setSelectedIds(new Set());
    setSkipDuplicates(true);
    onDismiss();
    dispatchAddToPlaylists(song.id, targetIds);
  }, [alreadyInPlaylistIds, onDismiss, selectedIds, skipDuplicates, song]);

  const handleOpenCreateDialog = useCallback(() => {
    triggerHapticSelection();
    setCreateDialogVisible(true);
  }, []);

  const handleCloseCreateDialog = useCallback(() => {
    setCreateDialogVisible(false);
    onDismiss();
  }, [onDismiss]);

  const handlePlaylistCreated = useCallback(() => {
    setCreateDialogVisible(false);
    setSelectedIds(new Set());
    setSkipDuplicates(true);
    onDismiss();
    showSnackbar("added to 1 playlist");
  }, [onDismiss]);

  if (!song) return null;

  const songSubtitle = [song.title, song.artist].filter(Boolean).join(" • ");
  const selectedCount = selectedIds.size;

  return (
    <>
    <Portal>
      <Modal
        visible={visible && !createDialogVisible}
        onDismiss={handleDismiss}
        style={styles.modalRoot}
        contentContainerStyle={[
          styles.sheetContainer,
          {
            backgroundColor: theme.colors.surfaceContainerLow,
            paddingBottom: Math.max(insets.bottom, spacing.md),
          },
        ]}
      >
        <View style={styles.dragHandleContainer}>
          <View
            style={[
              styles.dragHandle,
              { backgroundColor: theme.colors.outlineVariant },
            ]}
          />
        </View>

        <View style={styles.header}>
          <View style={styles.headerTextContainer}>
            <Text
              variant="titleMedium"
              style={[styles.headerTitle, { color: theme.colors.onSurface }]}
            >
              add to playlist
            </Text>
            {songSubtitle ? (
              <Text
                variant="bodySmall"
                numberOfLines={1}
                ellipsizeMode="tail"
                style={{ color: theme.colors.onSurfaceVariant }}
              >
                {songSubtitle}
              </Text>
            ) : null}
          </View>
          <IconButton
            icon="close"
            size={20}
            onPress={handleDismiss}
            accessibilityLabel="close"
            style={styles.closeButton}
          />
        </View>

        <View
          style={[
            styles.divider,
            { backgroundColor: theme.colors.outlineVariant },
          ]}
        />

        <TouchableRipple
          onPress={toggleSkipDuplicates}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: skipDuplicates }}
          accessibilityLabel="skip duplicates"
          style={styles.optionRow}
        >
          <View style={styles.rowContent}>
            <Checkbox.Android
              status={skipDuplicates ? "checked" : "unchecked"}
              onPress={toggleSkipDuplicates}
            />
            <Text
              variant="bodyMedium"
              style={{ color: theme.colors.onSurfaceVariant }}
            >
              skip duplicates
            </Text>
          </View>
        </TouchableRipple>

        {playlists.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Text
              variant="bodyMedium"
              style={{ color: theme.colors.onSurfaceVariant }}
            >
              no editable playlists found
            </Text>
          </View>
        ) : (
          <FlatList
            data={playlists}
            keyExtractor={(item) => item.id}
            style={styles.list}
            renderItem={({ item }) => {
              const checked = selectedIds.has(item.id);
              const alreadyIn = alreadyInPlaylistIds.has(item.id);
              const isDuplicateDisabled = skipDuplicates && alreadyIn;
              const trackCount =
                item.songCount !== undefined && item.songCount !== null
                  ? `${item.songCount} ${item.songCount === 1 ? "track" : "tracks"}`
                  : null;
              const subtitle = alreadyIn
                ? trackCount
                  ? `${trackCount} • already in playlist`
                  : "already in playlist"
                : trackCount;
              return (
                <TouchableRipple
                  onPress={() => togglePlaylist(item.id)}
                  disabled={isDuplicateDisabled}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked, disabled: isDuplicateDisabled }}
                  accessibilityLabel={
                    subtitle
                      ? `${item.name}, ${subtitle}`.toLowerCase()
                      : item.name.toLowerCase()
                  }
                  style={[
                    styles.row,
                    isDuplicateDisabled && styles.disabledRow,
                  ]}
                >
                  <View style={styles.rowContent}>
                    <Checkbox.Android
                      status={checked ? "checked" : "unchecked"}
                      onPress={() => togglePlaylist(item.id)}
                      disabled={isDuplicateDisabled}
                    />
                    <View style={styles.rowTextContainer}>
                      <Text
                        variant="bodyLarge"
                        numberOfLines={1}
                        ellipsizeMode="tail"
                        style={{ color: theme.colors.onSurface }}
                      >
                        {item.name}
                      </Text>
                      {subtitle ? (
                        <Text
                          variant="bodySmall"
                          style={{ color: theme.colors.onSurfaceVariant }}
                        >
                          {subtitle}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                </TouchableRipple>
              );
            }}
          />
        )}

        <View
          style={[
            styles.divider,
            { backgroundColor: theme.colors.outlineVariant },
          ]}
        />

        <View style={styles.footer}>
          <Button
            mode="text"
            icon="plus"
            onPress={handleOpenCreateDialog}
            accessibilityLabel="new playlist"
            labelStyle={styles.buttonLabel}
          >
            new playlist
          </Button>
          <View style={styles.footerRight}>
            <Button
              mode="text"
              onPress={handleDismiss}
              accessibilityLabel="cancel"
              labelStyle={styles.buttonLabel}
            >
              cancel
            </Button>
            <Button
              mode="contained"
              onPress={handleConfirm}
              disabled={selectedCount === 0}
              accessibilityLabel={
                selectedCount > 0
                  ? `add to ${selectedCount} ${selectedCount === 1 ? "playlist" : "playlists"}`
                  : "add to playlist"
              }
              labelStyle={styles.buttonLabel}
            >
              {selectedCount > 0 ? `add (${selectedCount})` : "add"}
            </Button>
          </View>
        </View>
      </Modal>
    </Portal>
    <CreatePlaylistDialog
      visible={createDialogVisible}
      onDismiss={handleCloseCreateDialog}
      initialSongIds={song ? [song.id] : undefined}
      onCreated={handlePlaylistCreated}
    />
    </>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    justifyContent: "flex-end",
    margin: 0,
  },
  sheetContainer: {
    borderTopLeftRadius: shape.large,
    borderTopRightRadius: shape.large,
    paddingTop: spacing.xs,
    maxHeight: "75%",
  },
  dragHandleContainer: {
    alignItems: "center",
    paddingVertical: spacing.xs,
  },
  dragHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    opacity: 0.6,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    paddingVertical: spacing.xs,
  },
  headerTextContainer: {
    flex: 1,
    gap: 2,
  },
  headerTitle: {
    fontWeight: "600",
  },
  closeButton: {
    margin: 0,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: spacing.xs,
  },
  list: {
    maxHeight: 340,
  },
  emptyContainer: {
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
    alignItems: "center",
  },
  row: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  optionRow: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  disabledRow: {
    opacity: 0.5,
  },
  rowContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  rowTextContainer: {
    flex: 1,
  },
  footer: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
  },
  footerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  buttonLabel: {
    textTransform: "lowercase",
  },
});

export default AddToPlaylistModal;
