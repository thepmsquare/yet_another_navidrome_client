import { Image } from "expo-image";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import {
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  ActivityIndicator,
  Appbar,
  Avatar,
  Button,
  Chip,
  IconButton,
  List,
  Surface,
  Text,
} from "react-native-paper";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { getCoverArtBaseUrl } from "@/services/api";
import { ARTWORK_SIZE_THUMBNAIL, getCoverArtCacheKey } from "@/services/coverArtCache";
import {
  getAlbumById,
  getArtistById,
  getPendingMutations,
  getPendingScrobbles,
  getPlaylistById,
  getSongById,
  getSongsByIds,
} from "@/services/db";
import {
  clearAllPendingMutations,
  deletePendingMutation,
  isMutationSyncInProgress,
  subscribeMutationQueue,
  syncPendingMutations,
  syncSinglePendingMutation,
} from "@/services/mutationQueue";
import {
  clearAllPendingScrobbles,
  deletePendingScrobble,
  isScrobbleSyncInProgress,
  subscribeScrobbleQueue,
  syncPendingScrobbles,
  syncSinglePendingScrobble,
} from "@/services/scrobbleQueue";
import { songsStyles } from "@/stylesheets";
import {
  type AddToPlaylistMutationPayload,
  type Child,
  type PendingMutation,
  type PendingScrobble,
  type SetRatingMutationPayload,
  type StarMutationPayload,
  useAppTheme,
} from "@/types";
import { showSnackbar } from "@/services/snackbar";
import { handleNetworkOrOfflineError } from "@/utils/network";

function formatTimestamp(timestamp: number): string {
  const date = new Date(timestamp);
  const now = Date.now();
  const diffSec = Math.floor((now - timestamp) / 1000);
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) {
    const mins = Math.floor(diffSec / 60);
    return `${mins}m ago`;
  }
  if (diffSec < 86400) {
    const hours = Math.floor(diffSec / 3600);
    return `${hours}h ago`;
  }
  return date
    .toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })
    .toLowerCase();
}

type ActionFilter = "all" | "scrobbles" | "favorites" | "ratings" | "playlists";

const FILTER_OPTIONS: { label: string; value: ActionFilter }[] = [
  { label: "all", value: "all" },
  { label: "scrobbles", value: "scrobbles" },
  { label: "favorites", value: "favorites" },
  { label: "ratings", value: "ratings" },
  { label: "playlists", value: "playlists" },
];

type QueueEntry =
  | {
      kind: "scrobble";
      key: string;
      createdAt: number;
      attempts: number;
      scrobble: PendingScrobble;
    }
  | {
      kind: "mutation";
      key: string;
      createdAt: number;
      attempts: number;
      mutation: PendingMutation;
    };

function safeGetPendingMutations(): PendingMutation[] {
  try {
    return typeof getPendingMutations === "function" ? getPendingMutations() : [];
  } catch {
    return [];
  }
}

function getFirstId(raw?: string | string[]): string | null {
  if (!raw) return null;
  return Array.isArray(raw) ? (raw[0] ?? null) : raw;
}

function describeMutation(
  mutation: PendingMutation,
  songMap: Map<string, Child>,
): {
  title: string;
  subtitle: string;
  actionLabel: string;
  icon: string;
  coverArt?: string | null;
} {
  if (mutation.type === "star" || mutation.type === "unstar") {
    const payload = mutation.payload as StarMutationPayload;
    const isStar = mutation.type === "star";
    const actionLabel = isStar ? "star" : "unstar";
    const icon = isStar ? "heart" : "heart-outline";

    const songId = getFirstId(payload.id);
    if (songId) {
      const song = songMap.get(songId);
      return {
        title: song?.title || songId,
        subtitle: song?.artist ?? "",
        actionLabel,
        icon,
        coverArt: song?.coverArt,
      };
    }

    const albumId = getFirstId(payload.albumId);
    if (albumId) {
      let albumName = albumId;
      let coverArt: string | null | undefined;
      try {
        const album = typeof getAlbumById === "function" ? getAlbumById(albumId) : null;
        if (album) {
          albumName = album.name;
          coverArt = album.coverArt;
        }
      } catch {
        // ignore
      }
      return {
        title: albumName,
        subtitle: "album",
        actionLabel,
        icon,
        coverArt,
      };
    }

    const artistId = getFirstId(payload.artistId);
    if (artistId) {
      let artistName = artistId;
      let coverArt: string | null | undefined;
      try {
        const artist = typeof getArtistById === "function" ? getArtistById(artistId) : null;
        if (artist) {
          artistName = artist.name;
          coverArt = artist.coverArt;
        }
      } catch {
        // ignore
      }
      return {
        title: artistName,
        subtitle: "artist",
        actionLabel,
        icon,
        coverArt,
      };
    }

    return {
      title: "favorite",
      subtitle: "",
      actionLabel,
      icon,
    };
  }

  if (mutation.type === "setRating") {
    const payload = mutation.payload as SetRatingMutationPayload;
    const song = songMap.get(payload.id);
    return {
      title: song?.title || payload.id,
      subtitle: song?.artist ?? "",
      actionLabel: payload.rating === 0 ? "clear rating" : `rate ${payload.rating}★`,
      icon: "star",
      coverArt: song?.coverArt,
    };
  }

  const payload = mutation.payload as AddToPlaylistMutationPayload;
  const song = songMap.get(payload.songId);
  const playlistNames: string[] = [];
  for (const pid of payload.playlistIds ?? []) {
    try {
      const pl = typeof getPlaylistById === "function" ? getPlaylistById(pid) : null;
      playlistNames.push(pl?.name || pid);
    } catch {
      playlistNames.push(pid);
    }
  }
  return {
    title: song?.title || payload.songId,
    subtitle: playlistNames.length > 0 ? `to: ${playlistNames.join(", ")}` : "",
    actionLabel: "add to playlist",
    icon: "playlist-plus",
    coverArt: song?.coverArt,
  };
}

export default function PendingScrobblesScreen() {
  const router = useRouter();
  const theme = useAppTheme();

  const [scrobbles, setScrobbles] = useState<PendingScrobble[]>(() => {
    try {
      return getPendingScrobbles();
    } catch {
      return [];
    }
  });
  const [mutations, setMutations] = useState<PendingMutation[]>(() =>
    safeGetPendingMutations(),
  );
  const [activeFilter, setActiveFilter] = useState<ActionFilter>("all");

  const [isSyncing, setIsSyncing] = useState<boolean>(
    () =>
      isScrobbleSyncInProgress() ||
      (typeof isMutationSyncInProgress === "function" &&
        isMutationSyncInProgress()),
  );
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [syncingItemKey, setSyncingItemKey] = useState<string | null>(null);

  const [songMap, setSongMap] = useState<Map<string, Child>>(() => {
    try {
      const items = getPendingScrobbles();
      const muts = safeGetPendingMutations();
      const idSet = new Set<string>(items.map((i) => i.songId));
      for (const m of muts) {
        if (m.type === "star" || m.type === "unstar") {
          const sid = getFirstId((m.payload as StarMutationPayload).id);
          if (sid) idSet.add(sid);
        } else if (m.type === "setRating") {
          idSet.add((m.payload as SetRatingMutationPayload).id);
        } else if (m.type === "addToPlaylist") {
          idSet.add((m.payload as AddToPlaylistMutationPayload).songId);
        }
      }
      const ids = Array.from(idSet);
      if (ids.length === 0) return new Map();
      const songs = getSongsByIds(ids);
      const map = new Map<string, Child>();
      for (const s of songs) {
        map.set(s.id, s);
      }
      for (const id of ids) {
        if (!map.has(id)) {
          const single = getSongById(id);
          if (single) map.set(id, single);
        }
      }
      return map;
    } catch {
      return new Map();
    }
  });

  const [getArtUrl, setGetArtUrl] = useState<
    ((id?: string | null) => string | null) | null
  >(null);

  const reloadData = useCallback(() => {
    try {
      const items = getPendingScrobbles();
      const muts = safeGetPendingMutations();
      setScrobbles(items);
      setMutations(muts);
      setIsSyncing(
        isScrobbleSyncInProgress() ||
          (typeof isMutationSyncInProgress === "function" &&
            isMutationSyncInProgress()),
      );

      const idSet = new Set<string>(items.map((i) => i.songId));
      for (const m of muts) {
        if (m.type === "star" || m.type === "unstar") {
          const sid = getFirstId((m.payload as StarMutationPayload).id);
          if (sid) idSet.add(sid);
        } else if (m.type === "setRating") {
          idSet.add((m.payload as SetRatingMutationPayload).id);
        } else if (m.type === "addToPlaylist") {
          idSet.add((m.payload as AddToPlaylistMutationPayload).songId);
        }
      }
      const ids = Array.from(idSet);
      if (ids.length === 0) {
        setSongMap(new Map());
        return;
      }

      const songs = getSongsByIds(ids);
      const map = new Map<string, Child>();
      for (const s of songs) {
        map.set(s.id, s);
      }
      for (const id of ids) {
        if (!map.has(id)) {
          const single = getSongById(id);
          if (single) map.set(id, single);
        }
      }
      setSongMap(map);
    } catch (err) {
      console.error("failed to reload pending actions:", err);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      reloadData();
    }, [reloadData]),
  );

  useEffect(() => {
    getCoverArtBaseUrl()
      .then((fn) => setGetArtUrl(() => fn))
      .catch((err) =>
        console.error("failed to get cover art url helper:", err),
      );
  }, []);

  useEffect(() => {
    const unsubscribeScrobble = subscribeScrobbleQueue(() => {
      reloadData();
    });
    const unsubscribeMutation =
      typeof subscribeMutationQueue === "function"
        ? subscribeMutationQueue(() => {
            reloadData();
          })
        : () => {};
    return () => {
      unsubscribeScrobble();
      unsubscribeMutation();
    };
  }, [reloadData]);

  const handleSyncAll = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      const scrobbleRes = await syncPendingScrobbles();
      const mutationRes =
        typeof syncPendingMutations === "function"
          ? await syncPendingMutations()
          : { synced: 0, failed: 0 };
      const totalSynced = scrobbleRes.synced + mutationRes.synced;
      const totalFailed = scrobbleRes.failed + mutationRes.failed;

      if (totalSynced === 0 && totalFailed > 0) {
        handleNetworkOrOfflineError("unable to connect to server");
      } else if (totalFailed > 0) {
        showSnackbar(`synced ${totalSynced} actions, ${totalFailed} failed`);
      } else if (totalSynced > 0) {
        showSnackbar(`synced ${totalSynced} actions`);
      }
    } catch (e) {
      handleNetworkOrOfflineError(e);
    } finally {
      setIsSyncing(false);
      reloadData();
    }
  };

  const handlePullRefresh = async () => {
    setRefreshing(true);
    try {
      await handleSyncAll();
    } finally {
      setRefreshing(false);
    }
  };

  const handleSyncSingle = async (entry: QueueEntry) => {
    if (isSyncing || syncingItemKey !== null) return;
    setSyncingItemKey(entry.key);
    try {
      const success =
        entry.kind === "scrobble"
          ? await syncSinglePendingScrobble(entry.scrobble.id)
          : await syncSinglePendingMutation(entry.mutation.id);
      if (!success) {
        handleNetworkOrOfflineError("unable to connect to server");
      }
    } catch (e) {
      handleNetworkOrOfflineError(e);
    } finally {
      setSyncingItemKey(null);
      reloadData();
    }
  };

  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const handleDeleteItem = (entry: QueueEntry) => {
    setConfirmDialog({
      title: "delete action",
      message:
        "are you sure you want to remove this pending action from the queue?",
      confirmLabel: "delete",
      onConfirm: () => {
        if (entry.kind === "scrobble") {
          deletePendingScrobble(entry.scrobble.id);
        } else {
          deletePendingMutation(entry.mutation.id);
        }
      },
    });
  };

  const handleClearAll = () => {
    setConfirmDialog({
      title: "clear all",
      message: "are you sure you want to clear all pending actions?",
      confirmLabel: "clear",
      onConfirm: () => {
        clearAllPendingScrobbles();
        if (typeof clearAllPendingMutations === "function") {
          clearAllPendingMutations();
        }
      },
    });
  };

  const allEntries: QueueEntry[] = [
    ...scrobbles.map((scrobble) => ({
      kind: "scrobble" as const,
      key: `scrobble-${scrobble.id}`,
      createdAt: scrobble.createdAt,
      attempts: scrobble.attempts,
      scrobble,
    })),
    ...mutations.map((mutation) => ({
      kind: "mutation" as const,
      key: `mutation-${mutation.id}`,
      createdAt: mutation.createdAt,
      attempts: mutation.attempts,
      mutation,
    })),
  ].sort((a, b) => a.createdAt - b.createdAt);

  const filteredEntries = allEntries.filter((entry) => {
    if (activeFilter === "all") return true;
    if (activeFilter === "scrobbles") return entry.kind === "scrobble";
    if (entry.kind !== "mutation") return false;
    if (activeFilter === "favorites") {
      return entry.mutation.type === "star" || entry.mutation.type === "unstar";
    }
    if (activeFilter === "ratings") {
      return entry.mutation.type === "setRating";
    }
    if (activeFilter === "playlists") {
      return entry.mutation.type === "addToPlaylist";
    }
    return true;
  });

  return (
    <Surface style={styles.container}>
      <Appbar.Header style={{ backgroundColor: theme.colors.surface }}>
        <Appbar.BackAction
          onPress={() => router.back()}
          accessibilityLabel="go back"
        />
          <Appbar.Content title="pending actions" accessibilityLabel="pending actions" />
        {allEntries.length > 0 && (
          <>
            <Appbar.Action
              icon="sync"
              disabled={isSyncing}
              onPress={handleSyncAll}
              accessibilityLabel="sync all pending actions"
            />
            <Appbar.Action
              icon="delete-sweep"
              disabled={isSyncing}
              onPress={handleClearAll}
              accessibilityLabel="clear all pending actions"
            />
          </>
        )}
      </Appbar.Header>

      {allEntries.length > 0 && (
        <>
          <Surface
            elevation={0}
            style={[
              styles.statusBar,
              { backgroundColor: theme.colors.surfaceContainerHighest },
            ]}
          >
            <View style={styles.statusInfo}>
              <Text variant="titleSmall">
                {allEntries.length === 1
                  ? "1 pending action"
                  : `${allEntries.length} pending actions`}
              </Text>
              <Text
                variant="bodySmall"
                style={{ color: theme.colors.onSurfaceVariant }}
              >
                {isSyncing
                  ? "syncing with server..."
                  : "queued offline actions waiting to sync"}
              </Text>
            </View>
            <Button
              mode="contained-tonal"
              icon="sync"
              loading={isSyncing}
              disabled={isSyncing}
              onPress={handleSyncAll}
              compact
            >
              sync now
            </Button>
          </Surface>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}
            style={styles.filterContainer}
          >
            {FILTER_OPTIONS.map((opt) => (
              <Chip
                key={opt.value}
                selected={activeFilter === opt.value}
                onPress={() => setActiveFilter(opt.value)}
                compact
              >
                {opt.label}
              </Chip>
            ))}
          </ScrollView>
        </>
      )}

      <FlatList
        data={filteredEntries}
        keyExtractor={(item) => item.key}
        contentContainerStyle={[
          songsStyles.listContent,
          filteredEntries.length === 0 && styles.emptyListContent,
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handlePullRefresh}
            colors={[theme.colors.primary]}
            tintColor={theme.colors.primary}
            progressBackgroundColor={theme.colors.surfaceContainerHighest}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Avatar.Icon
              size={64}
              icon="cloud-check-outline"
              style={{ backgroundColor: theme.colors.surfaceContainerHighest }}
              color={theme.colors.primary}
            />
            <Text
              variant="titleMedium"
              style={[styles.emptyTitle, { color: theme.colors.onSurface }]}
            >
              no pending actions
            </Text>
            <Text
              variant="bodyMedium"
              style={[
                styles.emptySubtitle,
                { color: theme.colors.onSurfaceVariant },
              ]}
            >
              all offline actions have been synced to the server
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const isItemSyncing = syncingItemKey === item.key;

          let title = "";
          let subtitle = "";
          let timeLabel = "";
          let fallbackIcon = "music";
          let coverArt: string | null | undefined = null;

          if (item.kind === "scrobble") {
            const song = songMap.get(item.scrobble.songId);
            title = song?.title || item.scrobble.songId;
            const artist = song?.artist ?? song?.displayAlbumArtist;
            const album = song?.album;
            const subtitleParts: string[] = [];
            if (artist) subtitleParts.push(artist);
            if (album) subtitleParts.push(album);
            subtitle = subtitleParts.join(" • ");
            timeLabel = `played: ${formatTimestamp(item.scrobble.timestamp)}`;
            coverArt = song?.coverArt;
          } else {
            const desc = describeMutation(item.mutation, songMap);
            title = desc.title;
            subtitle = desc.subtitle;
            fallbackIcon = desc.icon;
            coverArt = desc.coverArt;
            timeLabel = `${desc.actionLabel} • ${formatTimestamp(item.createdAt)}`;
          }

          const artUrl = coverArt && getArtUrl ? getArtUrl(coverArt) : null;

          return (
            <Surface
              elevation={0}
              style={[
                styles.itemCard,
                { backgroundColor: theme.colors.surfaceContainerLow },
              ]}
            >
              <List.Item
                title={title}
                titleNumberOfLines={1}
                description={() => (
                  <View style={styles.descriptionContainer}>
                    {subtitle.length > 0 && (
                      <Text
                        variant="bodySmall"
                        numberOfLines={1}
                        style={{ color: theme.colors.onSurfaceVariant }}
                      >
                        {subtitle}
                      </Text>
                    )}
                    <View style={styles.badgeRow}>
                      <Text
                        variant="labelSmall"
                        style={{ color: theme.colors.outline }}
                      >
                        {timeLabel}
                      </Text>
                      {item.attempts > 0 ? (
                        <Chip
                          compact
                          textStyle={styles.chipText}
                          style={[
                            styles.chip,
                            {
                              backgroundColor:
                                theme.colors.errorContainer,
                            },
                          ]}
                        >
                          <Text
                            variant="labelSmall"
                            style={{ color: theme.colors.onErrorContainer }}
                          >
                            {`failed (${item.attempts} attempts)`}
                          </Text>
                        </Chip>
                      ) : (
                        <Chip
                          compact
                          textStyle={styles.chipText}
                          style={[
                            styles.chip,
                            {
                              backgroundColor:
                                theme.colors.surfaceContainerHighest,
                            },
                          ]}
                        >
                          <Text
                            variant="labelSmall"
                            style={{ color: theme.colors.onSurfaceVariant }}
                          >
                            pending
                          </Text>
                        </Chip>
                      )}
                    </View>
                  </View>
                )}
                left={(props) =>
                  artUrl ? (
                    <Image
                      source={{
                        uri: artUrl,
                        cacheKey: getCoverArtCacheKey(coverArt, ARTWORK_SIZE_THUMBNAIL) ?? undefined,
                      }}
                      style={songsStyles.artwork}
                      contentFit="cover"
                      transition={200}
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <Avatar.Icon
                      {...props}
                      size={48}
                      icon={fallbackIcon}
                      style={styles.avatarIcon}
                    />
                  )
                }
                right={() => (
                  <View style={styles.actionsRow}>
                    {isItemSyncing ? (
                      <ActivityIndicator
                        size={20}
                        style={styles.actionSpinner}
                        color={theme.colors.primary}
                      />
                    ) : (
                      <IconButton
                        icon="sync"
                        size={20}
                        disabled={isSyncing}
                        onPress={() => handleSyncSingle(item)}
                        accessibilityLabel="sync action now"
                      />
                    )}
                    <IconButton
                      icon="delete-outline"
                      size={20}
                      disabled={isSyncing || isItemSyncing}
                      onPress={() => handleDeleteItem(item)}
                      accessibilityLabel="delete pending scrobble"
                    />
                  </View>
                )}
              />
            </Surface>
          );
        }}
      />
      <ConfirmDialog
        visible={confirmDialog !== null}
        title={confirmDialog?.title ?? ""}
        message={confirmDialog?.message ?? ""}
        confirmLabel={confirmDialog?.confirmLabel}
        destructive
        onCancel={() => setConfirmDialog(null)}
        onConfirm={() => {
          const action = confirmDialog?.onConfirm;
          setConfirmDialog(null);
          action?.();
        }}
      />
    </Surface>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  statusBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 8,
    borderRadius: 12,
  },
  statusInfo: {
    flex: 1,
    marginRight: 8,
    gap: 2,
  },
  filterContainer: {
    flexGrow: 0,
  },
  filterRow: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  itemCard: {
    marginHorizontal: 16,
    marginVertical: 4,
    borderRadius: 12,
    overflow: "hidden",
  },
  descriptionContainer: {
    marginTop: 2,
    gap: 4,
  },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
    marginTop: 2,
  },
  chip: {
    height: 24,
    alignSelf: "flex-start",
  },
  chipText: {
    fontSize: 11,
    lineHeight: 12,
    marginVertical: 0,
    marginHorizontal: 0,
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  actionSpinner: {
    marginHorizontal: 12,
  },
  avatarIcon: {
    marginRight: 8,
  },
  emptyListContent: {
    flexGrow: 1,
    justifyContent: "center",
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    paddingVertical: 64,
    gap: 12,
  },
  emptyTitle: {
    marginTop: 8,
  },
  emptySubtitle: {
    textAlign: "center",
  },
});

