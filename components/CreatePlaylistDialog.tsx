import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  Button,
  Dialog,
  Portal,
  Switch,
  Text,
  TextInput,
} from "react-native-paper";

import { createPlaylist } from "@/services/api";
import { showSnackbar } from "@/services/snackbar";
import { Playlist, useAppTheme } from "@/types";
import { triggerHapticSelection } from "@/utils/haptics";
import { spacing } from "@/utils/spacing";

export interface CreatePlaylistDialogProps {
  visible: boolean;
  onDismiss: () => void;
  initialSongIds?: string[];
  onCreated?: (playlist: Playlist | null) => void;
}

export function CreatePlaylistDialog({
  visible,
  onDismiss,
  initialSongIds,
  onCreated,
}: CreatePlaylistDialogProps) {
  const theme = useAppTheme();

  const [name, setName] = useState("");
  const [comment, setComment] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const [creating, setCreating] = useState(false);

  const resetForm = useCallback(() => {
    setName("");
    setComment("");
    setIsPublic(false);
  }, []);

  const handleCancel = useCallback(() => {
    if (creating) return;
    resetForm();
    onDismiss();
  }, [creating, onDismiss, resetForm]);

  const handleCreate = useCallback(async () => {
    const trimmedName = name.trim();
    if (!trimmedName || creating) return;

    triggerHapticSelection();
    setCreating(true);
    try {
      const created = await createPlaylist({
        name: trimmedName,
        comment: comment.trim() || undefined,
        public: isPublic,
        songIds: initialSongIds,
      });
      resetForm();
      onDismiss();
      onCreated?.(created);
    } catch (err) {
      console.error("failed to create playlist:", err);
      showSnackbar("failed to create playlist");
    } finally {
      setCreating(false);
    }
  }, [
    comment,
    creating,
    initialSongIds,
    isPublic,
    name,
    onCreated,
    onDismiss,
    resetForm,
  ]);

  return (
    <Portal>
      <Dialog visible={visible} onDismiss={handleCancel}>
        <Dialog.Title>new playlist</Dialog.Title>
        <Dialog.Content style={styles.content}>
          <TextInput
            mode="outlined"
            label="name"
            value={name}
            onChangeText={setName}
            disabled={creating}
            autoFocus
            returnKeyType="next"
            accessibilityLabel="playlist name"
          />
          <TextInput
            mode="outlined"
            label="comment (optional)"
            value={comment}
            onChangeText={setComment}
            disabled={creating}
            multiline
            numberOfLines={2}
            accessibilityLabel="playlist comment"
          />
          <View style={styles.switchRow}>
            <Text
              variant="bodyMedium"
              style={{ color: theme.colors.onSurface }}
            >
              public playlist
            </Text>
            <Switch
              value={isPublic}
              onValueChange={(val) => {
                triggerHapticSelection();
                setIsPublic(val);
              }}
              disabled={creating}
              accessibilityLabel="public playlist"
            />
          </View>
        </Dialog.Content>
        <Dialog.Actions>
          <Button
            onPress={handleCancel}
            disabled={creating}
            accessibilityLabel="cancel create playlist"
            labelStyle={styles.buttonLabel}
          >
            cancel
          </Button>
          <Button
            mode="contained-tonal"
            onPress={handleCreate}
            loading={creating}
            disabled={creating || !name.trim()}
            accessibilityLabel="create playlist confirm"
            labelStyle={styles.buttonLabel}
          >
            create
          </Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: spacing.sm,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: spacing.xs,
  },
  buttonLabel: {
    textTransform: "lowercase",
  },
});

export default CreatePlaylistDialog;
