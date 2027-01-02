import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, ScrollView, View } from "react-native";
import {
  Appbar,
  Button,
  Chip,
  Icon,
  Searchbar,
  Surface,
  Text,
} from "react-native-paper";

import { AlbumRow } from "@/components/AlbumRow";
import { ArtistRow } from "@/components/ArtistRow";
import { PlaylistRow } from "@/components/PlaylistRow";
import { SongRow } from "@/components/SongRow";
import { useConnectivity } from "@/contexts/ConnectivityContext";
import { getCoverArtBaseUrl } from "@/services/api";
import {
  addRecentSearch,
  clearRecentSearches,
  getAllSongCacheEntries,
  getRecentSearches,
  removeRecentSearch,
  searchAlbums,
  searchArtists,
  searchCachedAlbums,
  searchCachedArtists,
  searchCachedSongs,
  searchPlaylists,
  searchSongs,
} from "@/services/db";
import { playPlaylist } from "@/services/player";
import { subscribeSongCache } from "@/services/songCache";
import { searchStyles } from "@/stylesheets";
import { AlbumID3, ArtistID3, Child, Playlist, SongCacheRow, useAppTheme } from "@/types";

type SearchCategory = "all" | "songs" | "albums" | "artists" | "playlists";

const CATEGORIES: { label: string; value: SearchCategory }[] = [
  { label: "all", value: "all" },
  { label: "tracks", value: "songs" },
  { label: "albums", value: "albums" },
  { label: "artists", value: "artists" },
  { label: "playlists", value: "playlists" },
];

export default function SearchScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const { manualOfflineMode } = useConnectivity();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<SearchCategory>("all");
  const [offlineOnly, setOfflineOnly] = useState(false);
  const effectiveOfflineOnly = offlineOnly || manualOfflineMode;
  const [getArtUrl, setGetArtUrl] = useState<
    ((id?: string | null) => string | null) | null
  >(null);
  const [cacheEntries, setCacheEntries] = useState<Map<string, SongCacheRow>>(() =>
    getAllSongCacheEntries(),
  );
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    getRecentSearches(),
  );

  useFocusEffect(
    useCallback(() => {
      setCacheEntries(getAllSongCacheEntries());
      setRecentSearches(getRecentSearches());
    }, []),
  );

  useEffect(() => {
    const unsubscribe = subscribeSongCache(() => {
      setCacheEntries(getAllSongCacheEntries());
    });
    return () => {
      unsubscribe();
    };
  }, []);

  const saveCurrentSearch = useCallback(
    (termToSave?: string) => {
      const queryToSave = (termToSave ?? searchQuery).trim();
      if (!queryToSave) return;
      addRecentSearch(queryToSave);
      setRecentSearches(getRecentSearches());
    },
    [searchQuery],
  );

  const handleSelectRecentSearch = useCallback((term: string) => {
    setSearchQuery(term);
    addRecentSearch(term);
    setRecentSearches(getRecentSearches());
  }, []);

  const handleRemoveRecentSearch = useCallback((term: string) => {
    removeRecentSearch(term);
    setRecentSearches(getRecentSearches());
  }, []);

  const handleClearRecentSearches = useCallback(() => {
    clearRecentSearches();
    setRecentSearches([]);
  }, []);

  useEffect(() => {
    getCoverArtBaseUrl()
      .then((fn) => setGetArtUrl(() => fn))
      .catch((err) =>
        console.error("failed to get cover art url helper:", err),
      );
  }, []);

  const songs = useMemo(() => {
    void cacheEntries;
    if (!searchQuery.trim()) return [];
    const limit = activeCategory === "songs" ? 100 : 5;
    return effectiveOfflineOnly
      ? searchCachedSongs(searchQuery, limit)
      : searchSongs(searchQuery, limit);
  }, [searchQuery, activeCategory, effectiveOfflineOnly, cacheEntries]);

  const albums = useMemo(() => {
    void cacheEntries;
    if (!searchQuery.trim()) return [];
    const limit = activeCategory === "albums" ? 50 : 5;
    return effectiveOfflineOnly
      ? searchCachedAlbums(searchQuery, limit)
      : searchAlbums(searchQuery, limit);
  }, [searchQuery, activeCategory, effectiveOfflineOnly, cacheEntries]);

  const artists = useMemo(() => {
    void cacheEntries;
    if (!searchQuery.trim()) return [];
    const limit = activeCategory === "artists" ? 50 : 5;
    return effectiveOfflineOnly
      ? searchCachedArtists(searchQuery, limit)
      : searchArtists(searchQuery, limit);
  }, [searchQuery, activeCategory, effectiveOfflineOnly, cacheEntries]);

  const playlists = useMemo(() => {
    void cacheEntries;
    if (!searchQuery.trim()) return [];
    const limit = activeCategory === "playlists" ? 50 : 5;
    return effectiveOfflineOnly
      ? searchPlaylists(searchQuery, limit, true)
      : searchPlaylists(searchQuery, limit);
  }, [searchQuery, activeCategory, effectiveOfflineOnly, cacheEntries]);

  const totalResults =
    songs.length + albums.length + artists.length + playlists.length;
  const isSearching = searchQuery.trim().length > 0;

  const renderSongItem = (item: Child, index: number, list: Child[]) => {
    return (
      <SongRow
        key={`song-${item.id}`}
        song={item}
        index={index}
        subtitle={
          item.artist
            ? item.album
              ? `${item.artist} • ${item.album}`
              : item.artist
            : (item.album ?? undefined)
        }
        onPress={() => {
          saveCurrentSearch();
          playPlaylist(list, index);
        }}
        getArtUrl={getArtUrl}
        initialCacheEntry={cacheEntries.get(item.id) ?? null}
      />
    );
  };

  const renderAlbumItem = (item: AlbumID3) => (
    <AlbumRow
      key={`album-${item.id}`}
      album={item}
      getArtUrl={getArtUrl}
      onPress={() => {
        saveCurrentSearch();
        router.push({
          pathname: "/album/[id]",
          params: { id: item.id },
        });
      }}
    />
  );

  const renderArtistItem = (item: ArtistID3) => {
    return (
      <ArtistRow
        key={`artist-${item.id}`}
        artist={item}
        getArtUrl={getArtUrl}
        onPress={() => {
          saveCurrentSearch();
          router.push({
            pathname: "/artist/[id]",
            params: { id: item.id },
          });
        }}
      />
    );
  };

  const renderPlaylistItem = (item: Playlist) => {
    return (
      <PlaylistRow
        key={`playlist-${item.id}`}
        playlist={item}
        getArtUrl={getArtUrl}
        onPress={() => {
          saveCurrentSearch();
          router.push({
            pathname: "/(main)/library/playlist/[id]",
            params: { id: item.id },
          });
        }}
      />
    );
  };

  return (
    <Surface style={searchStyles.page}>
      <Appbar.Header statusBarHeight={0}>
        <Appbar.Content title="search" accessibilityLabel="search" />
      </Appbar.Header>

      <Searchbar
        placeholder="search tracks, albums, artists..."
        accessibilityLabel="search tracks, albums, artists, and playlists"
        onChangeText={setSearchQuery}
        value={searchQuery}
        onSubmitEditing={() => saveCurrentSearch()}
        style={searchStyles.searchbar}
      />

      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={searchStyles.chipScrollContent}
        >
          <Chip
            icon={effectiveOfflineOnly ? "cloud-check" : "cloud-outline"}
            selected={effectiveOfflineOnly}
            disabled={manualOfflineMode}
            onPress={() => setOfflineOnly((prev) => !prev)}
            style={searchStyles.chip}
            showSelectedOverlay
            accessibilityRole="button"
            accessibilityLabel="offline"
            accessibilityState={{ checked: effectiveOfflineOnly, disabled: manualOfflineMode }}
          >
            offline
          </Chip>
          <View
            style={[
              searchStyles.filterDivider,
              { backgroundColor: theme.colors.outlineVariant },
            ]}
          />
          {CATEGORIES.map((cat) => (
            <Chip
              key={cat.value}
              selected={activeCategory === cat.value}
              onPress={() => setActiveCategory(cat.value)}
              style={searchStyles.chip}
              showSelectedOverlay
              accessibilityRole="radio"
              accessibilityLabel={cat.label}
              accessibilityState={{ selected: activeCategory === cat.value }}
            >
              {cat.label}
            </Chip>
          ))}
        </ScrollView>
      </View>

      {!isSearching && (
        recentSearches.length > 0 ? (
          <ScrollView
            contentContainerStyle={searchStyles.recentContainer}
            keyboardShouldPersistTaps="handled"
          >
            <View style={searchStyles.recentHeader}>
              <Text variant="titleMedium" accessibilityRole="header" style={searchStyles.recentTitle}>
                recent searches
              </Text>
              <Button
                mode="text"
                compact
                onPress={handleClearRecentSearches}
                accessibilityLabel="clear recent searches"
              >
                clear recent searches
              </Button>
            </View>
            <View style={searchStyles.recentChips}>
              {recentSearches.map((term) => (
                <Chip
                  key={term}
                  icon="history"
                  onPress={() => handleSelectRecentSearch(term)}
                  onClose={() => handleRemoveRecentSearch(term)}
                  style={searchStyles.recentChip}
                >
                  {term}
                </Chip>
              ))}
            </View>
          </ScrollView>
        ) : (
          <View style={searchStyles.emptyContainer}>
            <Icon source="magnify" size={64} color={theme.colors.onSurfaceVariant} />
            <Text
              variant="titleMedium"
              style={[searchStyles.emptyText, { color: theme.colors.onSurfaceVariant }]}
            >
              type to search your library
            </Text>
            <Text
              variant="bodySmall"
              style={[searchStyles.emptyText, { color: theme.colors.outline }]}
            >
              find tracks, albums, artists, and playlists
            </Text>
          </View>
        )
      )}

      {isSearching && totalResults === 0 && (
        <View style={searchStyles.emptyContainer}>
          <Icon
            source="magnify-remove-outline"
            size={64}
            color={theme.colors.onSurfaceVariant}
          />
          <Text
            variant="titleMedium"
            style={[searchStyles.emptyText, { color: theme.colors.onSurfaceVariant }]}
          >
            no results found
          </Text>
          <Text
            variant="bodySmall"
            style={[searchStyles.emptyText, { color: theme.colors.outline }]}
          >
            {effectiveOfflineOnly
              ? `no offline results found for "${searchQuery}"`
              : `no results found for "${searchQuery}"`}
          </Text>
        </View>
      )}

      {isSearching && totalResults > 0 && activeCategory === "all" && (
        <ScrollView contentContainerStyle={searchStyles.listContent}>
          {songs.length > 0 && (
            <View>
              <View style={searchStyles.sectionHeader}>
              <Text variant="titleMedium" accessibilityRole="header" style={searchStyles.sectionTitle}>
                  tracks
                </Text>
                <Button
                  mode="text"
                  compact
                  onPress={() => setActiveCategory("songs")}
                >
                  see all
                </Button>
              </View>
              {songs.map((song, idx) => renderSongItem(song, idx, songs))}
            </View>
          )}

          {albums.length > 0 && (
            <View>
              <View style={searchStyles.sectionHeader}>
                <Text variant="titleMedium" style={searchStyles.sectionTitle}>
                  albums
                </Text>
                <Button
                  mode="text"
                  compact
                  onPress={() => setActiveCategory("albums")}
                >
                  see all
                </Button>
              </View>
              {albums.map((album) => renderAlbumItem(album))}
            </View>
          )}

          {artists.length > 0 && (
            <View>
              <View style={searchStyles.sectionHeader}>
                <Text variant="titleMedium" style={searchStyles.sectionTitle}>
                  artists
                </Text>
                <Button
                  mode="text"
                  compact
                  onPress={() => setActiveCategory("artists")}
                >
                  see all
                </Button>
              </View>
              {artists.map((artist) => renderArtistItem(artist))}
            </View>
          )}

          {playlists.length > 0 && (
            <View>
              <View style={searchStyles.sectionHeader}>
                <Text variant="titleMedium" style={searchStyles.sectionTitle}>
                  playlists
                </Text>
                <Button
                  mode="text"
                  compact
                  onPress={() => setActiveCategory("playlists")}
                >
                  see all
                </Button>
              </View>
              {playlists.map((playlist) => renderPlaylistItem(playlist))}
            </View>
          )}
        </ScrollView>
      )}

      {isSearching && activeCategory === "songs" && (
        <FlatList
          data={songs}
          keyExtractor={(item) => item.id}
          contentContainerStyle={searchStyles.listContent}
          renderItem={({ item, index }) => renderSongItem(item, index, songs)}
          ListEmptyComponent={
            <View style={searchStyles.emptyContainer}>
              <Text variant="bodyLarge">
                {effectiveOfflineOnly ? "no offline tracks found" : "no tracks found"}
              </Text>
            </View>
          }
        />
      )}

      {isSearching && activeCategory === "albums" && (
        <FlatList
          data={albums}
          keyExtractor={(item) => item.id}
          contentContainerStyle={searchStyles.listContent}
          renderItem={({ item }) => renderAlbumItem(item)}
          ListEmptyComponent={
            <View style={searchStyles.emptyContainer}>
              <Text variant="bodyLarge">
                {effectiveOfflineOnly ? "no offline albums found" : "no albums found"}
              </Text>
            </View>
          }
        />
      )}

      {isSearching && activeCategory === "artists" && (
        <FlatList
          data={artists}
          keyExtractor={(item) => item.id}
          contentContainerStyle={searchStyles.listContent}
          renderItem={({ item }) => renderArtistItem(item)}
          ListEmptyComponent={
            <View style={searchStyles.emptyContainer}>
              <Text variant="bodyLarge">
                {effectiveOfflineOnly ? "no offline artists found" : "no artists found"}
              </Text>
            </View>
          }
        />
      )}

      {isSearching && activeCategory === "playlists" && (
        <FlatList
          data={playlists}
          keyExtractor={(item) => item.id}
          contentContainerStyle={searchStyles.listContent}
          renderItem={({ item }) => renderPlaylistItem(item)}
          ListEmptyComponent={
            <View style={searchStyles.emptyContainer}>
              <Text variant="bodyLarge">
                {effectiveOfflineOnly ? "no offline playlists found" : "no playlists found"}
              </Text>
            </View>
          }
        />
      )}
    </Surface>
  );
}

