import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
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

import { DetailActionsRow } from "@/components/DetailActionsRow";
import { SongRow } from "@/components/SongRow";
import { useConnectivity } from "@/contexts/ConnectivityContext";
import { client_app_sync, getCoverArtBaseUrl } from "@/services/api";
import {
  getAllSongCacheEntries,
  getAllSongs,
  searchCachedSongs,
  searchSongs,
} from "@/services/db";
import { playPlaylist } from "@/services/player";
import { songsStyles } from "@/stylesheets";
import { Child, SongCacheRow, useAppTheme } from "@/types";

type SortKey =
  | "title"
  | "artist"
  | "album"
  | "year"
  | "duration"
  | "created"
  | "played"
  | "playCount"
  | "userRating"
  | "size";

type SortOrder = "asc" | "desc";

interface SortOption {
  label: string;
  key: SortKey;
}

const SORT_OPTIONS: SortOption[] = [
  { label: "title", key: "title" },
  { label: "artist", key: "artist" },
  { label: "album", key: "album" },
  { label: "year", key: "year" },
  { label: "duration", key: "duration" },
  { label: "date added", key: "created" },
  { label: "last played", key: "played" },
  { label: "play count", key: "playCount" },
  { label: "user rating", key: "userRating" },
  { label: "size", key: "size" },
];

export default function SongsScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const { manualOfflineMode } = useConnectivity();
  const [songs, setSongs] = useState<Child[]>(() =>
    getAllSongs(manualOfflineMode),
  );
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("title");
  const [sortOrder, setSortOrder] = useState<SortOrder>("asc");
  const [menuVisible, setMenuVisible] = useState(false);
  const [getArtUrl, setGetArtUrl] = useState<
    ((id?: string | null) => string | null) | null
  >(null);
  const [cacheEntries, setCacheEntries] = useState<Map<string, SongCacheRow>>(() =>
    getAllSongCacheEntries(),
  );

  useFocusEffect(
    useCallback(() => {
      setSongs(getAllSongs(manualOfflineMode));
      setCacheEntries(getAllSongCacheEntries());
    }, [manualOfflineMode]),
  );

  const onRefresh = useCallback(() => {
    if (manualOfflineMode) {
      setSongs(getAllSongs(true));
      setCacheEntries(getAllSongCacheEntries());
      setRefreshing(false);
      return;
    }
    setRefreshing(true);
    client_app_sync(false)
      .catch((err) => {
        console.error("failed to refresh songs:", err);
      })
      .finally(() => {
        setSongs(getAllSongs(false));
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

  const processedSongs = useMemo(() => {
    let result = songs;

    if (searchQuery.trim()) {
      result = manualOfflineMode
        ? searchCachedSongs(searchQuery, 1000)
        : searchSongs(searchQuery, 1000);
      if (sortKey === "title" && sortOrder === "asc") {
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
      }

      return sortOrder === "asc" ? comparison : -comparison;
    });
  }, [songs, searchQuery, sortKey, sortOrder, manualOfflineMode]);

  const currentSortLabel =
    SORT_OPTIONS.find((opt) => opt.key === sortKey)?.label ?? "title";

  return (
    <Surface style={songsStyles.page}>
      <Appbar.Header statusBarHeight={0}>
          <Appbar.BackAction
          onPress={() => router.back()}
          accessibilityLabel="go back"
          />
          <Appbar.Content title="tracks" accessibilityLabel="tracks" />
      </Appbar.Header>

      <Searchbar
        placeholder="search tracks"
        onChangeText={setSearchQuery}
        value={searchQuery}
        style={songsStyles.searchbar}
      />

      <View style={songsStyles.sortRow}>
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
          accessibilityLabel={`sort ${sortOrder === "asc" ? "descending" : "ascending"}`}
          onPress={() =>
            setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"))
          }
        />
      </View>

      <DetailActionsRow
        songs={processedSongs}
        showCacheButton={false}
        style={songsStyles.listActionsRow}
      />

      <FlatList
        data={processedSongs}
        keyExtractor={(item) => item.id}
        contentContainerStyle={songsStyles.listContent}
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
              songsStyles.emptyState,
              { backgroundColor: theme.colors.surfaceContainerHighest },
            ]}
          >
            <Avatar.Icon
              size={48}
              icon="music-note"
              style={{ backgroundColor: theme.colors.surfaceContainerHigh }}
            />
            <Text variant="titleMedium" accessibilityRole="header">
              no tracks found
            </Text>
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, textAlign: "center" }}>
              try a different search or sync your library
            </Text>
          </View>
        }
        renderItem={({ item, index }) => (
          <SongRow
            song={item}
            index={index}
            onPress={() => playPlaylist(processedSongs, index)}
            getArtUrl={getArtUrl}
            initialCacheEntry={cacheEntries.get(item.id) ?? null}
          />
        )}
      />
    </Surface>
  );
}
