import { Image } from "expo-image";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, View } from "react-native";
import { Appbar, Avatar, Surface, Text } from "react-native-paper";

import { AppBottomBar, TabKey } from "@/components/AppBottomBar";
import { DetailActionsRow } from "@/components/DetailActionsRow";
import { ModalArtViewer } from "@/components/ModalArtViewer";
import { SongRow } from "@/components/SongRow";
import { useConnectivity } from "@/contexts/ConnectivityContext";
import { useProgressiveArtwork } from "@/hooks/useProgressiveArtwork";
import { getAlbum, getCoverArtBaseUrl } from "@/services/api";
import { ArtworkSize } from "@/services/coverArtCache";
import {
  getAlbumById,
  getAllSongCacheEntries,
  getSongsByAlbumId,
  upsertAlbumsBatch,
  upsertSongsBatch,
} from "@/services/db";
import { playPlaylist } from "@/services/player";
import { subscribeSongCache } from "@/services/songCache";
import { albumDetailStyles } from "@/stylesheets";
import { SongCacheRow, useAppTheme } from "@/types";

export default function AlbumDetailScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const { manualOfflineMode } = useConnectivity();

  const [refreshKey, setRefreshKey] = useState<number>(0);
  const album = useMemo(() => {
    void refreshKey;
    return id ? getAlbumById(id) : null;
  }, [id, refreshKey]);
  const songs = useMemo(() => {
    void refreshKey;
    return id ? getSongsByAlbumId(id, manualOfflineMode) : [];
  }, [id, refreshKey, manualOfflineMode]);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [cacheEntries, setCacheEntries] = useState<Map<string, SongCacheRow>>(() =>
    getAllSongCacheEntries(),
  );
  const [isArtModalVisible, setIsArtModalVisible] = useState(false);
  const [getArtUrl, setGetArtUrl] = useState<
    ((artId?: string | null, size?: ArtworkSize) => string | null) | null
  >(null);

  const onRefresh = useCallback(() => {
    if (!id) return;
    if (manualOfflineMode) {
      setRefreshKey((k) => k + 1);
      setRefreshing(false);
      return;
    }
    setRefreshing(true);
    getAlbum(id)
      .then((albumWithSongs) => {
        if (albumWithSongs) {
          upsertAlbumsBatch([albumWithSongs]);
          if (albumWithSongs.song && albumWithSongs.song.length > 0) {
            upsertSongsBatch(albumWithSongs.song);
          }
        }
        setRefreshKey((k) => k + 1);
      })
      .catch((err) => {
        console.error("failed to refresh album details:", err);
      })
      .finally(() => {
        setRefreshing(false);
      });
  }, [id, manualOfflineMode]);

  useFocusEffect(
    useCallback(() => {
      setCacheEntries(getAllSongCacheEntries());
      setRefreshKey((k) => k + 1);
    }, []),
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

  useEffect(() => {
    getCoverArtBaseUrl()
      .then((fn) => setGetArtUrl(() => fn))
      .catch((err) =>
        console.error("failed to get cover art url helper:", err),
      );
  }, []);

  const { uri: artUrl, cacheKey: artCacheKey } = useProgressiveArtwork(
    album?.coverArt,
    getArtUrl,
  );

  return (
    <Surface style={albumDetailStyles.page}>
      <Appbar.Header statusBarHeight={0}>
        <Appbar.BackAction
          onPress={() => router.back()}
          accessibilityLabel="go back"
        />
        <Appbar.Content title="album" accessibilityLabel="album details" />
        <Appbar.Action
          icon="play"
          onPress={() => {
            if (songs.length > 0) {
              playPlaylist(songs, 0);
            }
          }}
          disabled={songs.length === 0}
          accessibilityLabel="play album"
        />
      </Appbar.Header>

      <FlatList
        data={songs}
        keyExtractor={(item) => item.id}
        contentContainerStyle={albumDetailStyles.listContent}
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
          album ? (
            <View style={albumDetailStyles.albumInfoContainer}>
              {artUrl ? (
                <Pressable
                  onPress={() => setIsArtModalVisible(true)}
                  style={({ pressed }) => [pressed && { opacity: 0.88 }]}
                  accessibilityRole="button"
                  accessibilityLabel="album artwork, tap to view full size"
                >
                  <Image
                    source={{ uri: artUrl, cacheKey: artCacheKey }}
                    style={albumDetailStyles.coverArt}
                    contentFit="cover"
                    transition={200}
                    cachePolicy="memory-disk"
                  />
                </Pressable>
              ) : (
                <Avatar.Icon size={120} icon="album" />
              )}
              <Text variant="headlineSmall" accessibilityRole="header" style={albumDetailStyles.albumName}>
                {album.name}
              </Text>
              {album.artist ? (
                <Text
                  variant="titleMedium"
                  style={[
                    albumDetailStyles.artistName,
                    { color: theme.colors.onSurfaceVariant },
                  ]}
                  accessibilityRole={album.artistId ? "button" : undefined}
                  accessibilityLabel={album.artistId ? `view artist ${album.artist}` : undefined}
                  onPress={
                    album.artistId
                      ? () =>
                          router.push({
                            pathname: "/artist/[id]",
                            params: { id: album.artistId! },
                          })
                      : undefined
                  }
                >
                  {album.artist}
                </Text>
              ) : null}
              <Text
                variant="bodySmall"
                style={[
                  albumDetailStyles.metaText,
                  { color: theme.colors.onSurfaceVariant },
                ]}
              >
                {[
                  album.year ? `${album.year}` : null,
                  album.songCount ? `${album.songCount} tracks` : null,
                ]
                  .filter(Boolean)
                  .join(" • ")}
              </Text>
              <DetailActionsRow
                songs={songs}
                sourceKey={`album:${album.id}`}
                cacheEntries={cacheEntries}
              />
            </View>
          ) : null
        }
        ListEmptyComponent={
          <View style={albumDetailStyles.emptyContainer}>
            <Text variant="titleMedium" accessibilityRole="header">no tracks found in album</Text>
          </View>
        }
        renderItem={({ item, index }) => (
          <SongRow
            song={item}
            index={index}
            showTrackNumber
            trackNumber={item.track ?? index + 1}
            showDuration
            onPress={() => playPlaylist(songs, index)}
            initialCacheEntry={cacheEntries.get(item.id) ?? null}
          />
        )}
      />

      <AppBottomBar activeTab={(from as TabKey) ?? "library"} />

      <ModalArtViewer
        isVisible={isArtModalVisible}
        artUrl={artUrl}
        cacheKey={artCacheKey}
        onClose={() => setIsArtModalVisible(false)}
      />
    </Surface>
  );
}
