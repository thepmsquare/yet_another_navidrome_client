import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import {
  ActivityIndicator,
  Appbar,
  Surface,
  Text,
} from "react-native-paper";

import { DraggableList } from "@/components/DraggableList";
import { SongRow } from "@/components/SongRow";
import {
  computePlaylistReorderUpdate,
  getCoverArtBaseUrl,
  getPlaylist,
  getStoredCredentials,
  updatePlaylist,
} from "@/services/api";
import { getAllSongCacheEntries, getPlaylistById } from "@/services/db";
import { showSnackbar } from "@/services/snackbar";
import { playlistDetailStyles } from "@/stylesheets";
import { Child, Playlist, SongCacheRow } from "@/types";
import { isPlaylistReadOnly } from "@/utils/playlist";

export default function PlaylistEditScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [playlist, setPlaylist] = useState<Playlist | null>(() =>
    id ? getPlaylistById(id) : null,
  );
  const [originalSongs, setOriginalSongs] = useState<Child[]>([]);
  const [draftSongs, setDraftSongs] = useState<Child[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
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
          setPlaylist(fullPlaylist);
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
    } else {
      setLoading(false);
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

  const handleCancel = useCallback(() => {
    if (saving) return;
    router.back();
  }, [router, saving]);

  const handleSave = useCallback(async () => {
    if (!playlist || !canEdit || saving) return;

    const diff = computePlaylistReorderUpdate(
      originalSongs.map((s) => s.id),
      draftSongs.map((s) => s.id),
    );

    if (!diff) {
      router.back();
      return;
    }

    setSaving(true);
    try {
      await updatePlaylist({
        playlistId: playlist.id,
        songIndexToRemove: diff.songIndexToRemove,
        songIdToAdd: diff.songIdToAdd,
      });
      router.back();
    } catch (err) {
      console.error("failed to update playlist:", err);
      showSnackbar("failed to update playlist order");
    } finally {
      setSaving(false);
    }
  }, [canEdit, draftSongs, originalSongs, playlist, router, saving]);

  return (
    <Surface style={playlistDetailStyles.page}>
      <Appbar.Header statusBarHeight={0}>
        <Appbar.Action
          icon="close"
          onPress={handleCancel}
          disabled={saving}
          accessibilityLabel="cancel edit"
        />
        <Appbar.Content title="edit playlist" />
        {saving ? (
          <ActivityIndicator size="small" style={{ marginRight: 16 }} />
        ) : (
          <Appbar.Action
            icon="check"
            onPress={handleSave}
            disabled={loading || !canEdit}
            accessibilityLabel="save changes"
          />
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
      ) : draftSongs.length === 0 ? (
        <View style={playlistDetailStyles.emptyContainer}>
          <Text variant="bodyLarge">no tracks found in playlist</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={playlistDetailStyles.listContent}>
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
                showMoreButton={false}
                leftActions={canReorder ? dragHandle : undefined}
                onPress={() => {}}
                getArtUrl={getArtUrl}
                initialCacheEntry={cacheEntries.get(item.id) ?? null}
              />
            )}
          />
        </ScrollView>
      )}
    </Surface>
  );
}
