import { Image } from "expo-image";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Pressable, RefreshControl, View } from "react-native";
import {
  ActivityIndicator,
  Appbar,
  Avatar,
  Surface,
  Text,
} from "react-native-paper";

import { DetailActionsRow } from "@/components/DetailActionsRow";
import { ModalArtViewer } from "@/components/ModalArtViewer";
import { SongRow } from "@/components/SongRow";
import { useConnectivity } from "@/contexts/ConnectivityContext";
import { useProgressiveArtwork } from "@/hooks/useProgressiveArtwork";
import {
  getCoverArtBaseUrl,
  getPlaylist,
  getStoredCredentials,
} from "@/services/api";
import { ArtworkSize } from "@/services/coverArtCache";
import {
  getAllSongCacheEntries,
  getPlaylistById,
  getPlaylistSongs,
} from "@/services/db";
import { playPlaylist } from "@/services/player";
import { subscribeSongCache } from "@/services/songCache";
import { playlistDetailStyles } from "@/stylesheets";
import { Child, Playlist, SongCacheRow, useAppTheme } from "@/types";
import { isPlaylistReadOnly, isSmartPlaylist } from "@/utils/playlist";

function formatDuration(seconds?: number): string {
  if (!seconds) return "";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export default function PlaylistDetailScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { manualOfflineMode } = useConnectivity();

  const [playlist, setPlaylist] = useState<Playlist | null>(() =>
    id ? getPlaylistById(id) : null,
  );
  const [songs, setSongs] = useState<Child[]>(() =>
    id ? getPlaylistSongs(id, manualOfflineMode) : [],
  );
  const [loading, setLoading] = useState<boolean>(
    () => Boolean(id) && !manualOfflineMode && songs.length === 0,
  );
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [currentUsername, setCurrentUsername] = useState<string | null>(null);
  const hasFocusedOnceRef = useRef(false);
  const [cacheEntries, setCacheEntries] = useState<Map<string, SongCacheRow>>(
    () => getAllSongCacheEntries(),
  );
  const [isArtModalVisible, setIsArtModalVisible] = useState(false);
  const [getArtUrl, setGetArtUrl] = useState<
    ((artId?: string | null, size?: ArtworkSize) => string | null) | null
  >(null);

  useFocusEffect(
    useCallback(() => {
      setCacheEntries(getAllSongCacheEntries());
      if (!hasFocusedOnceRef.current) {
        hasFocusedOnceRef.current = true;
        return;
      }
      if (id) {
        if (manualOfflineMode) {
          setPlaylist(getPlaylistById(id));
          setSongs(getPlaylistSongs(id, true));
          return;
        }
        getPlaylist(id)
          .then((fullPlaylist) => {
            setPlaylist(fullPlaylist);
            setSongs(fullPlaylist.entry ?? []);
          })
          .catch((err) => {
            console.error("failed to refresh playlist on focus:", err);
          });
      }
    }, [id, manualOfflineMode]),
  );

  useEffect(() => {
    const unsubscribe = subscribeSongCache(({ songId, entry }) => {
      setCacheEntries((prev) => {
        const next = new Map(prev);
        if (entry) {
          next.set(songId, entry);
        } else {
          next.delete(songId);
        }
        return next;
      });
    });
    return unsubscribe;
  }, []);

  const onRefresh = useCallback(() => {
    if (!id) return;
    if (manualOfflineMode) {
      setPlaylist(getPlaylistById(id));
      setSongs(getPlaylistSongs(id, true));
      setRefreshing(false);
      return;
    }
    setRefreshing(true);
    getPlaylist(id)
      .then((fullPlaylist) => {
        setPlaylist(fullPlaylist);
        setSongs(fullPlaylist.entry ?? []);
      })
      .catch((err) => {
        console.error("failed to refresh playlist details:", err);
      })
      .finally(() => {
        setRefreshing(false);
      });
  }, [id, manualOfflineMode]);

  useEffect(() => {
    getStoredCredentials()
      .then((creds) => setCurrentUsername(creds.username))
      .catch(() => {});

    getCoverArtBaseUrl()
      .then((fn) => setGetArtUrl(() => fn))
      .catch((err) =>
        console.error("failed to get cover art url helper:", err),
      );

    if (id && !manualOfflineMode) {
      getPlaylist(id)
        .then((fullPlaylist) => {
          setPlaylist(fullPlaylist);
          setSongs(fullPlaylist.entry ?? []);
        })
        .catch((err) => {
          console.error("failed to fetch playlist details:", err);
        })
        .finally(() => {
          setLoading(false);
        });
    }
  }, [id, manualOfflineMode]);

  const canEdit = Boolean(
    playlist &&
      currentUsername &&
      !isPlaylistReadOnly(playlist) &&
      (!playlist.owner || playlist.owner === currentUsername),
  );

  const handleOpenEdit = useCallback(() => {
    if (!playlist || !canEdit) return;
    router.push({
      pathname: "/(main)/library/playlist/edit/[id]",
      params: { id: playlist.id },
    });
  }, [canEdit, playlist, router]);

  const { uri: artUrl, cacheKey: artCacheKey } = useProgressiveArtwork(
    playlist?.coverArt,
    getArtUrl,
  );

  return (
    <Surface style={playlistDetailStyles.page}>
      <Appbar.Header statusBarHeight={0}>
        <Appbar.BackAction
          onPress={() => router.back()}
          accessibilityLabel="go back"
        />
        <Appbar.Content title="playlist" accessibilityLabel="playlist details" />
        {canEdit && (
          <Appbar.Action
            icon="pencil"
            onPress={handleOpenEdit}
            accessibilityLabel="edit playlist"
          />
        )}
        <Appbar.Action
          icon="play"
          onPress={() => {
            if (songs.length > 0) {
              playPlaylist(songs, 0);
            }
          }}
          disabled={songs.length === 0}
          accessibilityLabel="play playlist"
        />
      </Appbar.Header>

      <FlatList
        data={songs}
        keyExtractor={(item, index) => `${item.id}-${index}`}
        contentContainerStyle={playlistDetailStyles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[theme.colors.primary]}
            tintColor={theme.colors.primary}
            progressBackgroundColor={theme.colors.surfaceContainerHighest}
          />
        }
        ListHeaderComponent={
          playlist ? (
            <View style={playlistDetailStyles.playlistInfoContainer}>
              {artUrl ? (
                <Pressable
                  onPress={() => setIsArtModalVisible(true)}
                  style={({ pressed }) => [pressed && { opacity: 0.88 }]}
                  accessibilityRole="button"
                  accessibilityLabel="playlist artwork, tap to view full size"
                >
                  <Image
                    source={{ uri: artUrl, cacheKey: artCacheKey }}
                    style={playlistDetailStyles.coverArt}
                    contentFit="cover"
                    transition={200}
                    cachePolicy="memory-disk"
                  />
                </Pressable>
              ) : (
                <Avatar.Icon size={120} icon="playlist-music" />
              )}
              <Text
                variant="headlineSmall"
                accessibilityRole="header"
                style={playlistDetailStyles.playlistName}
              >
                {playlist.name}
              </Text>
              {playlist.comment ? (
                <Text
                  variant="bodyMedium"
                  style={[
                    playlistDetailStyles.commentText,
                    { color: theme.colors.onSurfaceVariant },
                  ]}
                >
                  {playlist.comment}
                </Text>
              ) : null}
              <Text
                variant="bodySmall"
                style={[
                  playlistDetailStyles.metaText,
                  { color: theme.colors.onSurfaceVariant },
                ]}
              >
                {[
                  isSmartPlaylist(playlist) ? "smart playlist" : null,
                  playlist.owner ? `by ${playlist.owner}` : null,
                  playlist.songCount ? `${playlist.songCount} tracks` : null,
                  playlist.duration ? formatDuration(playlist.duration) : null,
                ]
                  .filter(Boolean)
                  .join(" • ")}
              </Text>
              <DetailActionsRow
                songs={songs}
                sourceKey={`playlist:${playlist.id}`}
                cacheEntries={cacheEntries}
              />
            </View>
          ) : null
        }
        ListEmptyComponent={
          loading ? (
            <View style={playlistDetailStyles.loadingContainer}>
              <ActivityIndicator size="small" />
              <Text variant="bodySmall">loading playlist tracks...</Text>
            </View>
          ) : (
            <View style={playlistDetailStyles.emptyContainer}>
              <Text variant="titleMedium" accessibilityRole="header">no tracks found in playlist</Text>
            </View>
          )
        }
        renderItem={({ item, index }) => (
          <SongRow
            song={item}
            index={index}
            showTrackNumber
            trackNumber={index + 1}
            showDuration
            onPress={() => playPlaylist(songs, index)}
            initialCacheEntry={cacheEntries.get(item.id) ?? null}
          />
        )}
      />

      <ModalArtViewer
        isVisible={isArtModalVisible}
        artUrl={artUrl}
        cacheKey={artCacheKey}
        onClose={() => setIsArtModalVisible(false)}
      />
    </Surface>
  );
}
