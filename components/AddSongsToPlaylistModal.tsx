import { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import {
  Button,
  Checkbox,
  IconButton,
  Menu,
  Modal,
  Portal,
  Searchbar,
  Text,
  TouchableRipple,
} from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SongRow } from "@/components/SongRow";
import { getCoverArtBaseUrl } from "@/services/api";
import { getAllSongCacheEntries, getAllSongs, searchSongs } from "@/services/db";
import { Child, SongCacheRow, useAppTheme } from "@/types";
import { triggerHapticSelection } from "@/utils/haptics";
import { shape, spacing } from "@/utils/spacing";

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

export interface AddSongsToPlaylistModalProps {
  visible: boolean;
  onDismiss: () => void;
  onAddSongs: (songs: Child[]) => void;
  existingSongIds?: Set<string>;
}

export function AddSongsToPlaylistModal({
  visible,
  onDismiss,
  onAddSongs,
  existingSongIds,
}: AddSongsToPlaylistModalProps) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();

  const [searchQuery, setSearchQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("title");
  const [sortOrder, setSortOrder] = useState<SortOrder>("asc");
  const [menuVisible, setMenuVisible] = useState(false);
  const [selectedSongs, setSelectedSongs] = useState<Map<string, Child>>(
    new Map(),
  );
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [getArtUrl, setGetArtUrl] = useState<
    ((id?: string | null) => string | null) | null
  >(null);

  const allSongs = useMemo(() => (visible ? getAllSongs() : []), [visible]);
  const cacheEntries = useMemo<Map<string, SongCacheRow>>(
    () => (visible ? getAllSongCacheEntries() : new Map()),
    [visible],
  );

  useEffect(() => {
    if (!visible || getArtUrl) return;
    getCoverArtBaseUrl()
      .then((fn) => setGetArtUrl(() => fn))
      .catch((err) =>
        console.error("failed to get cover art url helper:", err),
      );
  }, [getArtUrl, visible]);

  const processedSongs = useMemo(() => {
    if (!visible) return [];
    let result = allSongs;

    if (searchQuery.trim()) {
      result = searchSongs(searchQuery, 1000);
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
  }, [allSongs, searchQuery, sortKey, sortOrder, visible]);

  const toggleSong = useCallback(
    (song: Child) => {
      if (skipDuplicates && existingSongIds?.has(song.id)) return;
      triggerHapticSelection();
      setSelectedSongs((prev) => {
        const next = new Map(prev);
        if (next.has(song.id)) {
          next.delete(song.id);
        } else {
          next.set(song.id, song);
        }
        return next;
      });
    },
    [existingSongIds, skipDuplicates],
  );

  const toggleSkipDuplicates = useCallback(() => {
    triggerHapticSelection();
    setSkipDuplicates((prev) => {
      const next = !prev;
      if (next && existingSongIds && existingSongIds.size > 0) {
        setSelectedSongs((prevSelected) => {
          const filtered = new Map(prevSelected);
          existingSongIds.forEach((id) => filtered.delete(id));
          return filtered;
        });
      }
      return next;
    });
  }, [existingSongIds]);

  const resetAndDismiss = useCallback(() => {
    setSelectedSongs(new Map());
    setSkipDuplicates(true);
    setSearchQuery("");
    setMenuVisible(false);
    onDismiss();
  }, [onDismiss]);

  const handleConfirm = useCallback(() => {
    if (selectedSongs.size === 0) return;
    const chosen = Array.from(selectedSongs.values()).filter(
      (song) => !skipDuplicates || !existingSongIds?.has(song.id),
    );
    if (chosen.length === 0) return;
    triggerHapticSelection();
    setSelectedSongs(new Map());
    setSkipDuplicates(true);
    setSearchQuery("");
    setMenuVisible(false);
    onAddSongs(chosen);
    onDismiss();
  }, [existingSongIds, onAddSongs, onDismiss, selectedSongs, skipDuplicates]);

  const currentSortLabel =
    SORT_OPTIONS.find((opt) => opt.key === sortKey)?.label ?? "title";
  const selectedCount = selectedSongs.size;

  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={resetAndDismiss}
        style={styles.modalRoot}
        contentContainerStyle={[
          styles.sheetContainer,
          {
            backgroundColor: theme.colors.surfaceContainerLow,
            paddingBottom: Math.max(insets.bottom, spacing.md),
          },
        ]}
      >
        <View style={styles.dragHandleContainer}>
          <View
            style={[
              styles.dragHandle,
              { backgroundColor: theme.colors.outlineVariant },
            ]}
          />
        </View>

        <View style={styles.header}>
          <Text
            variant="titleMedium"
            style={[styles.headerTitle, { color: theme.colors.onSurface }]}
          >
            add songs
          </Text>
          <IconButton
            icon="close"
            size={20}
            onPress={resetAndDismiss}
            accessibilityLabel="close"
            style={styles.closeButton}
          />
        </View>

        <Searchbar
          placeholder="search tracks"
          onChangeText={setSearchQuery}
          value={searchQuery}
          style={styles.searchbar}
        />

        <View style={styles.controlsRow}>
          <Text
            variant="bodySmall"
            style={{ color: theme.colors.onSurfaceVariant }}
          >
            {`${processedSongs.length} ${processedSongs.length === 1 ? "track" : "tracks"}`}
          </Text>

          <View style={styles.sortControls}>
            <Menu
              visible={menuVisible}
              onDismiss={() => setMenuVisible(false)}
              anchor={
                <Button
                  mode="text"
                  compact
                  icon="sort"
                  onPress={() => setMenuVisible(true)}
                  accessibilityLabel={`sort by ${currentSortLabel}`}
                  labelStyle={styles.buttonLabel}
                >
                  {currentSortLabel}
                </Button>
              }
            >
              {SORT_OPTIONS.map((opt) => (
                <Menu.Item
                  key={opt.key}
                  onPress={() => {
                    setSortKey(opt.key);
                    setMenuVisible(false);
                  }}
                  title={opt.label}
                  trailingIcon={sortKey === opt.key ? "check" : undefined}
                />
              ))}
            </Menu>

            <IconButton
              icon={sortOrder === "asc" ? "arrow-up" : "arrow-down"}
              size={18}
              onPress={() =>
                setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"))
              }
              accessibilityLabel={`sort order ${sortOrder === "asc" ? "ascending" : "descending"}`}
            />
          </View>
        </View>

        <TouchableRipple
          onPress={toggleSkipDuplicates}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: skipDuplicates }}
          accessibilityLabel="skip duplicates"
          style={styles.optionRow}
        >
          <View style={styles.optionContent}>
            <Checkbox.Android
              status={skipDuplicates ? "checked" : "unchecked"}
              onPress={toggleSkipDuplicates}
            />
            <Text
              variant="bodyMedium"
              style={{ color: theme.colors.onSurfaceVariant }}
            >
              skip duplicates
            </Text>
          </View>
        </TouchableRipple>

        {processedSongs.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Text
              variant="bodyMedium"
              style={{ color: theme.colors.onSurfaceVariant }}
            >
              no tracks found
            </Text>
          </View>
        ) : (
          <FlatList
            data={processedSongs}
            keyExtractor={(item) => item.id}
            style={styles.list}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => {
              const checked = selectedSongs.has(item.id);
              const inPlaylist = existingSongIds?.has(item.id) ?? false;
              const isDuplicateDisabled = skipDuplicates && inPlaylist;
              const baseSubtitle = [item.artist, item.album]
                .filter(Boolean)
                .join(" • ");
              const subtitle = inPlaylist
                ? baseSubtitle
                  ? `${baseSubtitle} • in playlist`
                  : "in playlist"
                : baseSubtitle;

              return (
                <SongRow
                  song={item}
                  subtitle={subtitle}
                  showDuration
                  showMoreButton={false}
                  getArtUrl={getArtUrl}
                  initialCacheEntry={cacheEntries.get(item.id) ?? null}
                  onPress={() => toggleSong(item)}
                  disabled={isDuplicateDisabled}
                  style={isDuplicateDisabled ? styles.disabledRow : undefined}
                  leftActions={
                    <Checkbox.Android
                      status={checked ? "checked" : "unchecked"}
                      onPress={() => toggleSong(item)}
                      disabled={isDuplicateDisabled}
                    />
                  }
                />
              );
            }}
          />
        )}

        <View
          style={[
            styles.divider,
            { backgroundColor: theme.colors.outlineVariant },
          ]}
        />

        <View style={styles.footer}>
          <Button
            mode="text"
            onPress={resetAndDismiss}
            accessibilityLabel="cancel"
            labelStyle={styles.buttonLabel}
          >
            cancel
          </Button>
          <Button
            mode="contained"
            onPress={handleConfirm}
            disabled={selectedCount === 0}
            accessibilityLabel={
              selectedCount > 0
                ? `add ${selectedCount} ${selectedCount === 1 ? "track" : "tracks"}`
                : "add songs"
            }
            labelStyle={styles.buttonLabel}
          >
            {selectedCount > 0 ? `add (${selectedCount})` : "add"}
          </Button>
        </View>
      </Modal>
    </Portal>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    justifyContent: "flex-end",
    margin: 0,
  },
  sheetContainer: {
    borderTopLeftRadius: shape.large,
    borderTopRightRadius: shape.large,
    paddingTop: spacing.xs,
    height: "88%",
  },
  dragHandleContainer: {
    alignItems: "center",
    paddingVertical: spacing.xs,
  },
  dragHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    opacity: 0.6,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    paddingVertical: spacing.xs,
  },
  headerTitle: {
    fontWeight: "600",
  },
  closeButton: {
    margin: 0,
  },
  searchbar: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.xs,
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  sortControls: {
    flexDirection: "row",
    alignItems: "center",
  },
  optionRow: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  optionContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  disabledRow: {
    opacity: 0.5,
  },
  list: {
    flex: 1,
    paddingHorizontal: spacing.xs,
  },
  emptyContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: spacing.xs,
  },
  footer: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
  },
  buttonLabel: {
    textTransform: "lowercase",
  },
});

export default AddSongsToPlaylistModal;
