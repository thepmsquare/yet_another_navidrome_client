import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import {
  Appbar,
  Avatar,
  Button,
  IconButton,
  Menu,
  Searchbar,
  Surface,
  Text,
} from "react-native-paper";

import { CreatePlaylistDialog } from "@/components/CreatePlaylistDialog";
import { PlaylistRow } from "@/components/PlaylistRow";
import { useConnectivity } from "@/contexts/ConnectivityContext";

import { getCoverArtBaseUrl, getPlaylists } from "@/services/api";
import { getAllPlaylists, searchPlaylists, upsertPlaylistsBatch } from "@/services/db";
import { playlistsStyles } from "@/stylesheets";
import { Playlist, useAppTheme } from "@/types";

type SortKey =
  | "name"
  | "songCount"
  | "duration"
  | "created"
  | "changed"
  | "owner"
  | "public";

type SortOrder = "asc" | "desc";

interface SortOption {
  label: string;
  key: SortKey;
}

const SORT_OPTIONS: SortOption[] = [
  { label: "title", key: "name" },
  { label: "track count", key: "songCount" },
  { label: "duration", key: "duration" },
  { label: "date added", key: "created" },
  { label: "last modified", key: "changed" },
  { label: "owner", key: "owner" },
  { label: "public", key: "public" },
];

export default function PlaylistsScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const { manualOfflineMode } = useConnectivity();
  const [playlists, setPlaylists] = useState<Playlist[]>(() =>
    manualOfflineMode ? getAllPlaylists(true) : getAllPlaylists(),
  );
  const prevOfflineModeRef = useRef(manualOfflineMode);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortOrder, setSortOrder] = useState<SortOrder>("asc");
  const [menuVisible, setMenuVisible] = useState(false);
  const [createDialogVisible, setCreateDialogVisible] = useState(false);
  const [getArtUrl, setGetArtUrl] = useState<
    ((id?: string | null) => string | null) | null
  >(null);
  const hasFocusedOnceRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      if (!hasFocusedOnceRef.current) {
        hasFocusedOnceRef.current = true;
        return;
      }
      setPlaylists(manualOfflineMode ? getAllPlaylists(true) : getAllPlaylists());
    }, [manualOfflineMode]),
  );

  useEffect(() => {
    if (prevOfflineModeRef.current === manualOfflineMode) {
      return;
    }
    prevOfflineModeRef.current = manualOfflineMode;
    setPlaylists(manualOfflineMode ? getAllPlaylists(true) : getAllPlaylists());
  }, [manualOfflineMode]);

  const onRefresh = useCallback(() => {
    if (manualOfflineMode) {
      setPlaylists(getAllPlaylists(true));
      setRefreshing(false);
      return;
    }
    setRefreshing(true);
    getPlaylists()
      .then((serverPlaylists) => {
        if (serverPlaylists && serverPlaylists.length > 0) {
          upsertPlaylistsBatch(serverPlaylists);
        }
        setPlaylists(getAllPlaylists());
      })
      .catch((err) => {
        console.error("failed to refresh playlists:", err);
      })
      .finally(() => {
        setRefreshing(false);
      });
  }, [manualOfflineMode]);

  useEffect(() => {
    getCoverArtBaseUrl()
      .then((fn) => setGetArtUrl(() => fn))
      .catch((err) =>
        console.error("failed to get cover art url helper:", err),
      );
  }, []);

  const processedPlaylists = useMemo(() => {
    let result = playlists;

    if (searchQuery.trim()) {
      result = manualOfflineMode
        ? searchPlaylists(searchQuery, 1000, true)
        : searchPlaylists(searchQuery, 1000);
      if (sortKey === "name" && sortOrder === "asc") {
        return result;
      }
    }

    return [...result].sort((a, b) => {
      const valA = a[sortKey];
      const valB = b[sortKey];

      if (valA === undefined || valA === null) return 1;
      if (valB === undefined || valB === null) return -1;

      let comparison = 0;
      if (typeof valA === "string" && typeof valB === "string") {
        comparison = valA.localeCompare(valB, undefined, {
          sensitivity: "base",
        });
      } else if (typeof valA === "number" && typeof valB === "number") {
        comparison = valA - valB;
      } else if (typeof valA === "boolean" && typeof valB === "boolean") {
        comparison = valA === valB ? 0 : valA ? -1 : 1;
      }

      return sortOrder === "asc" ? comparison : -comparison;
    });
  }, [playlists, searchQuery, sortKey, sortOrder, manualOfflineMode]);

  const currentSortLabel =
    SORT_OPTIONS.find((opt) => opt.key === sortKey)?.label ?? "title";

  return (
    <Surface style={playlistsStyles.page}>
      <Appbar.Header statusBarHeight={0}>
        <Appbar.BackAction
          onPress={() => router.back()}
          accessibilityLabel="go back"
        />
          <Appbar.Content title="playlists" accessibilityLabel="playlists" />
        <Appbar.Action
          icon="plus"
          onPress={() => setCreateDialogVisible(true)}
          accessibilityLabel="create playlist"
        />
      </Appbar.Header>

      <Searchbar
        placeholder="search playlists"
        onChangeText={setSearchQuery}
        value={searchQuery}
        style={playlistsStyles.searchbar}
      />

      <View style={playlistsStyles.sortRow}>
        <Menu
          visible={menuVisible}
          onDismiss={() => setMenuVisible(false)}
          anchor={
            <Button
              mode="contained-tonal"
              icon="sort"
              onPress={() => setMenuVisible(true)}
            >
              {`sort by: ${currentSortLabel}`}
            </Button>
          }
        >
          {SORT_OPTIONS.map((option) => (
            <Menu.Item
              key={option.key}
              title={option.label}
              leadingIcon={sortKey === option.key ? "check" : undefined}
              onPress={() => {
                setSortKey(option.key);
                setMenuVisible(false);
              }}
            />
          ))}
        </Menu>

        <IconButton
          icon={sortOrder === "asc" ? "sort-ascending" : "sort-descending"}
          size={24}
          mode="contained-tonal"
          onPress={() =>
            setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"))
          }
        />
      </View>

      <FlatList
        data={processedPlaylists}
        keyExtractor={(item) => item.id}
        contentContainerStyle={playlistsStyles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[theme.colors.primary]}
            tintColor={theme.colors.primary}
            progressBackgroundColor={theme.colors.surfaceContainerHighest}
          />
        }
        ListEmptyComponent={
          <View
            style={[
              playlistsStyles.emptyState,
              { backgroundColor: theme.colors.surfaceContainerHighest },
            ]}
          >
            <Avatar.Icon
              size={48}
              icon="playlist-music"
              style={{ backgroundColor: theme.colors.surfaceContainerHigh }}
            />
            <Text variant="titleMedium" accessibilityRole="header">
              no playlists found
            </Text>
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, textAlign: "center" }}>
              try a different search or create a playlist
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <PlaylistRow
            playlist={item}
            getArtUrl={getArtUrl}
            onDeleted={() => setPlaylists(getAllPlaylists())}
          />
        )}
      />

      <CreatePlaylistDialog
        visible={createDialogVisible}
        onDismiss={() => setCreateDialogVisible(false)}
        onCreated={(created) => {
          if (created) {
            setPlaylists(getAllPlaylists());
          } else {
            onRefresh();
          }
        }}
      />
    </Surface>
  );
}
