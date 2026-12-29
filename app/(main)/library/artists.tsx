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

import { ArtistRow } from "@/components/ArtistRow";
import { ArtistsFilterModal } from "@/components/ArtistsFilterModal";
import { useConnectivity } from "@/contexts/ConnectivityContext";
import { client_app_sync, getCoverArtBaseUrl } from "@/services/api";
import {
  getAllArtists,
  searchArtists,
  searchCachedArtists,
} from "@/services/db";
import { artistsStyles } from "@/stylesheets";
import { ArtistID3, useAppTheme } from "@/types";

type SortKey = "name" | "albumCount" | "starred" | "userRating" | "sortName";

type SortOrder = "asc" | "desc";

interface SortOption {
  label: string;
  key: SortKey;
}

const SORT_OPTIONS: SortOption[] = [
  { label: "name", key: "name" },
  { label: "album count", key: "albumCount" },
  { label: "starred", key: "starred" },
  { label: "user rating", key: "userRating" },
  { label: "sort name", key: "sortName" },
];

export default function ArtistsScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const { manualOfflineMode } = useConnectivity();
  const [artists, setArtists] = useState<ArtistID3[]>(() =>
    getAllArtists(manualOfflineMode),
  );
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortOrder, setSortOrder] = useState<SortOrder>("asc");
  const [menuVisible, setMenuVisible] = useState(false);
  const [filterModalVisible, setFilterModalVisible] = useState(false);
  const [hideEmptyArtists, setHideEmptyArtists] = useState(true);
  const [getArtUrl, setGetArtUrl] = useState<
    ((id?: string | null) => string | null) | null
  >(null);

  useFocusEffect(
    useCallback(() => {
      setArtists(getAllArtists(manualOfflineMode));
    }, [manualOfflineMode]),
  );

  const onRefresh = useCallback(() => {
    if (manualOfflineMode) {
      setArtists(getAllArtists(true));
      setRefreshing(false);
      return;
    }
    setRefreshing(true);
    client_app_sync(false)
      .catch((err) => {
        console.error("failed to refresh artists:", err);
      })
      .finally(() => {
        setArtists(getAllArtists(false));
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

  const processedArtists = useMemo(() => {
    let result = artists;

    if (searchQuery.trim()) {
      result = manualOfflineMode
        ? searchCachedArtists(searchQuery, 1000)
        : searchArtists(searchQuery, 1000);
    }

    if (hideEmptyArtists) {
      result = result.filter((artist) => (artist.albumCount ?? 0) > 0);
    }

    if (searchQuery.trim() && sortKey === "name" && sortOrder === "asc") {
      return result;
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
  }, [artists, hideEmptyArtists, searchQuery, sortKey, sortOrder, manualOfflineMode]);

  const currentSortLabel =
    SORT_OPTIONS.find((opt) => opt.key === sortKey)?.label ?? "name";

  return (
    <Surface style={artistsStyles.page}>
      <Appbar.Header statusBarHeight={0}>
        <Appbar.BackAction
          onPress={() => router.back()}
          accessibilityLabel="go back"
        />
          <Appbar.Content title="artists" accessibilityLabel="artists" />
      </Appbar.Header>

      <Searchbar
        placeholder="search artists"
        onChangeText={setSearchQuery}
        value={searchQuery}
        style={artistsStyles.searchbar}
        right={(props) => (
          <IconButton
            {...props}
            icon="filter-variant"
            accessibilityLabel="filter artists"
            onPress={() => setFilterModalVisible(true)}
          />
        )}
      />

      <View style={artistsStyles.sortRow}>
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

      <FlatList
        data={processedArtists}
        keyExtractor={(item) => item.id}
        contentContainerStyle={artistsStyles.listContent}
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
              artistsStyles.emptyState,
              { backgroundColor: theme.colors.surfaceContainerHighest },
            ]}
          >
            <Avatar.Icon
              size={48}
              icon="account-music"
              style={{ backgroundColor: theme.colors.surfaceContainerHigh }}
            />
            <Text variant="titleMedium" accessibilityRole="header">
              no artists found
            </Text>
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, textAlign: "center" }}>
              try a different search or review the artist filters
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <ArtistRow artist={item} getArtUrl={getArtUrl} />
        )}
      />

      <ArtistsFilterModal
        visible={filterModalVisible}
        onDismiss={() => setFilterModalVisible(false)}
        hideEmptyArtists={hideEmptyArtists}
        onToggleHideEmptyArtists={setHideEmptyArtists}
      />
    </Surface>
  );
}
