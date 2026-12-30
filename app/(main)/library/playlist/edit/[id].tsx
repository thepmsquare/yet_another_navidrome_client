import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Appbar,
  Button,
  Dialog,
  FAB,
  IconButton,
  Portal,
  Surface,
  Switch,
  Text,
  TextInput,
} from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AddSongsToPlaylistModal } from "@/components/AddSongsToPlaylistModal";
import { DraggableList } from "@/components/DraggableList";
import { SongRow } from "@/components/SongRow";
import { usePlayerOverlay } from "@/contexts/PlayerOverlayContext";
import {
  computePlaylistReorderUpdate,
  deletePlaylist,
  getCoverArtBaseUrl,
  getPlaylist,
  getStoredCredentials,
  updatePlaylist,
} from "@/services/api";
import {
  getAllSongCacheEntries,
  getPlaylistById,
  getPlaylistSongs,
  replacePlaylistSongs,
  upsertPlaylistsBatch,
} from "@/services/db";
import { usePlayerState } from "@/services/player";
import { showSnackbar } from "@/services/snackbar";
import { playlistDetailStyles } from "@/stylesheets";
import { Child, Playlist, SongCacheRow, useAppTheme } from "@/types";
import { isPlaylistReadOnly } from "@/utils/playlist";
import { triggerHapticSelection } from "@/utils/haptics";
import { spacing } from "@/utils/spacing";

export default function PlaylistEditScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const { currentTrack } = usePlayerState();
  const { miniPlayerHeight } = usePlayerOverlay();
  const { id } = useLocalSearchParams<{ id: string }>();

  // Keep the FAB and list bottom padding clear of the MiniPlayer overlay
  // (measured from `stylesheets/miniPlayer.ts` via `PlayerOverlayContext`).
  const miniPlayerOffset = currentTrack ? miniPlayerHeight : 0;

  const [playlist, setPlaylist] = useState<Playlist | null>(() =>
    id ? getPlaylistById(id) : null,
  );
  const [originalName, setOriginalName] = useState<string>(
    () => playlist?.name ?? "",
  );
  const [originalComment, setOriginalComment] = useState<string>(
    () => playlist?.comment ?? "",
  );
  const [originalPublic, setOriginalPublic] = useState<boolean>(
    () => Boolean(playlist?.public),
  );
  const [draftName, setDraftName] = useState<string>(() => playlist?.name ?? "");
  const [draftComment, setDraftComment] = useState<string>(
    () => playlist?.comment ?? "",
  );
  const [draftPublic, setDraftPublic] = useState<boolean>(() =>
    Boolean(playlist?.public),
  );
  const [originalSongs, setOriginalSongs] = useState<Child[]>(() =>
    id ? getPlaylistSongs(id) : [],
  );
  const [draftSongs, setDraftSongs] = useState<Child[]>(() => originalSongs);
  const [loading, setLoading] = useState<boolean>(
    () => Boolean(id) && originalSongs.length === 0,
  );
  const [saving, setSaving] = useState<boolean>(false);
  const [addSongsVisible, setAddSongsVisible] = useState<boolean>(false);
  const [discardDialogVisible, setDiscardDialogVisible] = useState<boolean>(false);
  const [deleteDialogVisible, setDeleteDialogVisible] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);
  const allowExitRef = useRef(false);
  const [currentUsername, setCurrentUsername] = useState<string | null>(null);
  const [cacheEntries] = useState<Map<string, SongCacheRow>>(() =>
    getAllSongCacheEntries(),
  );
  const [getArtUrl, setGetArtUrl] = useState<
    ((artId?: string | null) => string | null) | null
  >(null);

  useEffect(() => {
    getStoredCredentials()
      .then((creds) => setCurrentUsername(creds.username))
      .catch(() => {});

    getCoverArtBaseUrl()
      .then((fn) => setGetArtUrl(() => fn))
      .catch((err) =>
        console.error("failed to get cover art url helper:", err),
      );

    if (id) {
      getPlaylist(id)
        .then((fullPlaylist) => {
          const entries = fullPlaylist.entry ?? [];
          const nextName = fullPlaylist.name ?? "";
          const nextComment = fullPlaylist.comment ?? "";
          const nextPublic = Boolean(fullPlaylist.public);
          setPlaylist(fullPlaylist);
          setOriginalName(nextName);
          setOriginalComment(nextComment);
          setOriginalPublic(nextPublic);
          setDraftName(nextName);
          setDraftComment(nextComment);
          setDraftPublic(nextPublic);
          setOriginalSongs(entries);
          setDraftSongs(entries);
        })
        .catch((err) => {
          console.error("failed to fetch playlist for editing:", err);
          showSnackbar("failed to load playlist");
        })
        .finally(() => {
          setLoading(false);
        });
    }
  }, [id]);

  const isOwner = Boolean(
    playlist &&
      currentUsername &&
      (!playlist.owner || playlist.owner === currentUsername),
  );
  const isReadOnly = isPlaylistReadOnly(playlist);
  const canEdit = isOwner && !isReadOnly;
  const canReorder = canEdit && draftSongs.length >= 2;

  const handleReorderDraft = useCallback(
    (fromIndex: number, toIndex: number) => {
      setDraftSongs((prev) => {
        if (
          fromIndex < 0 ||
          toIndex < 0 ||
          fromIndex >= prev.length ||
          toIndex >= prev.length ||
          fromIndex === toIndex
        ) {
          return prev;
        }
        const next = [...prev];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        return next;
      });
    },
    [],
  );

  const trimmedDraftName = draftName.trim();
  const trimmedDraftComment = draftComment.trim();
  const isNameValid = trimmedDraftName.length > 0;

  const trackDiff = useMemo(
    () =>
      computePlaylistReorderUpdate(
        originalSongs.map((s) => s.id),
        draftSongs.map((s) => s.id),
      ),
    [draftSongs, originalSongs],
  );

  const hasMetadataChanges = Boolean(
    playlist &&
      (trimmedDraftName !== originalName ||
        trimmedDraftComment !== originalComment ||
        draftPublic !== originalPublic),
  );

  const hasUnsavedChanges = Boolean(trackDiff !== null || hasMetadataChanges);

  useEffect(() => {
    const unsubscribe = navigation.addListener("beforeRemove", (e: any) => {
      if (allowExitRef.current || !hasUnsavedChanges || saving) {
        return;
      }
      e.preventDefault();
      setDiscardDialogVisible(true);
    });
    return unsubscribe;
  }, [hasUnsavedChanges, navigation, saving]);

  const handleCancel = useCallback(() => {
    if (saving) return;
    if (hasUnsavedChanges) {
      setDiscardDialogVisible(true);
      return;
    }
    allowExitRef.current = true;
    router.back();
  }, [hasUnsavedChanges, router, saving]);

  const handleDiscardChanges = useCallback(() => {
    setDiscardDialogVisible(false);
    allowExitRef.current = true;
    router.back();
  }, [router]);

  const handleConfirmDelete = useCallback(async () => {
    if (!playlist || !canEdit || deleting) return;
    setDeleting(true);
    try {
      await deletePlaylist(playlist.id);
      setDeleteDialogVisible(false);
      allowExitRef.current = true;
      router.replace("/(main)/library/playlists");
    } catch (err) {
      console.error("failed to delete playlist:", err);
      showSnackbar("failed to delete playlist");
    } finally {
      setDeleting(false);
    }
  }, [canEdit, deleting, playlist, router]);

  const existingSongIds = useMemo(
    () => new Set(draftSongs.map((s) => s.id)),
    [draftSongs],
  );

  const handleAddSongs = useCallback((added: Child[]) => {
    if (added.length === 0) return;
    setDraftSongs((prev) => [...prev, ...added]);
  }, []);

  const handleRemoveSong = useCallback((removeIndex: number) => {
    triggerHapticSelection();
    setDraftSongs((prev) => prev.filter((_, idx) => idx !== removeIndex));
  }, []);

  const handleSave = useCallback(async () => {
    if (!playlist || !canEdit || saving || !isNameValid) return;

    if (!trackDiff && !hasMetadataChanges) {
      allowExitRef.current = true;
      router.back();
      return;
    }

    setSaving(true);
    try {
      await updatePlaylist({
        playlistId: playlist.id,
        name: trimmedDraftName !== originalName ? trimmedDraftName : undefined,
        comment:
          trimmedDraftComment !== originalComment
            ? trimmedDraftComment
            : undefined,
        public: draftPublic !== originalPublic ? draftPublic : undefined,
        songIndexToRemove: trackDiff?.songIndexToRemove,
        songIdToAdd: trackDiff?.songIdToAdd,
      });

      if (hasMetadataChanges || trackDiff) {
        upsertPlaylistsBatch([
          {
            ...playlist,
            name: hasMetadataChanges ? trimmedDraftName : playlist.name,
            comment: hasMetadataChanges
              ? trimmedDraftComment || null
              : playlist.comment,
            public: hasMetadataChanges ? draftPublic : playlist.public,
            songCount: trackDiff ? draftSongs.length : playlist.songCount,
            duration: trackDiff
              ? draftSongs.reduce((sum, s) => sum + (s.duration ?? 0), 0)
              : playlist.duration,
          },
        ]);
      }
      if (trackDiff) {
        replacePlaylistSongs(playlist.id, draftSongs);
      }

      allowExitRef.current = true;
      router.back();
    } catch (err) {
      console.error("failed to update playlist:", err);
      showSnackbar("failed to update playlist");
    } finally {
      setSaving(false);
    }
  }, [
    canEdit,
    draftPublic,
    draftSongs,
    hasMetadataChanges,
    isNameValid,
    originalComment,
    originalName,
    originalPublic,
    playlist,
    router,
    saving,
    trackDiff,
    trimmedDraftComment,
    trimmedDraftName,
  ]);

  return (
    <Surface style={playlistDetailStyles.page}>
      <Appbar.Header statusBarHeight={0}>
        <Appbar.Action
          icon="close"
          onPress={handleCancel}
          disabled={saving}
          accessibilityLabel="cancel edit"
        />
        <Appbar.Content title="edit playlist" accessibilityLabel="edit playlist" />
        {saving || deleting ? (
          <ActivityIndicator size="small" style={{ marginRight: 16 }} />
        ) : (
          <>
            <Appbar.Action
              icon="delete-outline"
              onPress={() => setDeleteDialogVisible(true)}
              disabled={loading || !canEdit}
              accessibilityLabel="delete playlist"
            />
            <Appbar.Action
              icon="playlist-plus"
              onPress={() => setAddSongsVisible(true)}
              disabled={loading || !canEdit}
              accessibilityLabel="add songs"
            />
            <Appbar.Action
              icon="check"
              onPress={handleSave}
              disabled={loading || !canEdit || !hasUnsavedChanges || !isNameValid}
              accessibilityLabel="save changes"
            />
          </>
        )}
      </Appbar.Header>

      {loading ? (
        <View style={playlistDetailStyles.loadingContainer}>
          <ActivityIndicator size="small" />
          <Text variant="bodySmall">loading playlist...</Text>
        </View>
      ) : playlist && isReadOnly ? (
        <View style={playlistDetailStyles.emptyContainer}>
          <Text variant="bodyLarge">
            smart or read-only playlists cannot be edited
          </Text>
        </View>
      ) : playlist && currentUsername && !isOwner ? (
        <View style={playlistDetailStyles.emptyContainer}>
          <Text variant="bodyLarge">
            only the playlist owner can edit this playlist
          </Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[
            playlistDetailStyles.listContent,
            { paddingBottom: insets.bottom + 96 + miniPlayerOffset },
          ]}
        >
          <View style={styles.metadataContainer}>
            <TextInput
              mode="outlined"
              label="name"
              value={draftName}
              onChangeText={setDraftName}
              disabled={saving}
              accessibilityLabel="playlist name"
            />
            <TextInput
              mode="outlined"
              label="comment (optional)"
              value={draftComment}
              onChangeText={setDraftComment}
              disabled={saving}
              multiline
              numberOfLines={2}
              accessibilityLabel="playlist comment"
            />
            <View style={styles.publicRow}>
              <Text
                variant="bodyMedium"
                style={{ color: theme.colors.onSurface }}
              >
                public playlist
              </Text>
              <Switch
                value={draftPublic}
                onValueChange={(val) => {
                  triggerHapticSelection();
                  setDraftPublic(val);
                }}
                disabled={saving}
                accessibilityLabel="public playlist"
                accessibilityRole="switch"
                accessibilityState={{ checked: draftPublic, disabled: saving }}
              />
            </View>
          </View>

          {draftSongs.length === 0 ? (
            <View style={playlistDetailStyles.emptyContainer}>
              <Text variant="titleMedium" accessibilityRole="header">no tracks found in playlist</Text>
            </View>
          ) : (
            <DraggableList
              data={draftSongs}
              keyExtractor={(item, index) => `${item.id}-${index}`}
              estimatedItemHeight={64}
              disabled={saving || !canReorder}
              onReorder={handleReorderDraft}
              renderItem={({ item, index, dragHandle }) => (
                <SongRow
                  song={item}
                  index={index}
                  showTrackNumber
                  trackNumber={index + 1}
                  showDuration
                  showMoreButton
                  leftActions={canReorder ? dragHandle : undefined}
                  rightActions={
                    canEdit ? (
                      <IconButton
                        icon="close"
                        size={20}
                        iconColor={theme.colors.error}
                        accessibilityLabel={`remove ${item.title || "track"}`.toLowerCase()}
                        disabled={saving}
                        style={styles.removeButton}
                        onPress={() => handleRemoveSong(index)}
                      />
                    ) : undefined
                  }
                  onPress={() => {}}
                  getArtUrl={getArtUrl}
                  initialCacheEntry={cacheEntries.get(item.id) ?? null}
                  onRemoveFromPlaylist={() => handleRemoveSong(index)}
                  disabled={saving}
                />
              )}
            />
          )}
        </ScrollView>
      )}

      {!loading && canEdit && (
        <FAB
          icon="playlist-plus"
          label="add songs"
          onPress={() => setAddSongsVisible(true)}
          disabled={saving}
          accessibilityLabel="add songs floating button"
          style={[
            styles.fab,
            {
              // Positioned above `MiniPlayer` (see `stylesheets/miniPlayer.ts` & `PlayerOverlayContext`)
              bottom:
                Math.max(insets.bottom, spacing.md) +
                spacing.sm +
                miniPlayerOffset,
              backgroundColor: theme.colors.primaryContainer,
            },
          ]}
          color={theme.colors.onPrimaryContainer}
        />
      )}

      <AddSongsToPlaylistModal
        visible={addSongsVisible}
        onDismiss={() => setAddSongsVisible(false)}
        onAddSongs={handleAddSongs}
        existingSongIds={existingSongIds}
      />

      <Portal>
        <Dialog
          visible={discardDialogVisible}
          onDismiss={() => setDiscardDialogVisible(false)}
        >
          <Dialog.Title>unsaved changes</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              you have unsaved changes. do you want to save them before leaving?
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button
              onPress={handleDiscardChanges}
              textColor={theme.colors.error}
              accessibilityLabel="discard changes"
            >
              discard
            </Button>
            <Button
              onPress={() => setDiscardDialogVisible(false)}
              accessibilityLabel="cancel dialog"
            >
              cancel
            </Button>
            <Button
              mode="contained-tonal"
              onPress={() => {
                setDiscardDialogVisible(false);
                handleSave();
              }}
              accessibilityLabel="save from dialog"
            >
              save
            </Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog
          visible={deleteDialogVisible}
          onDismiss={() => {
            if (!deleting) setDeleteDialogVisible(false);
          }}
        >
          <Dialog.Title>delete playlist</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              {`are you sure you want to delete "${playlist?.name ?? "this playlist"}"? this cannot be undone.`}
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button
              onPress={() => setDeleteDialogVisible(false)}
              disabled={deleting}
              accessibilityLabel="cancel delete playlist"
            >
              cancel
            </Button>
            <Button
              onPress={handleConfirmDelete}
              loading={deleting}
              disabled={deleting}
              textColor={theme.colors.error}
              accessibilityLabel="confirm delete playlist"
            >
              delete
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </Surface>
  );
}

const styles = StyleSheet.create({
  metadataContainer: {
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  publicRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: spacing.xs,
  },
  fab: {
    position: "absolute",
    right: spacing.md,
  },
  removeButton: {
    margin: 0,
  },
});
