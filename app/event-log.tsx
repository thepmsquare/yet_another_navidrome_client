import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  Appbar,
  Chip,
  IconButton,
  Searchbar,
  Surface,
  Text,
} from "react-native-paper";

import { AppBottomBar } from "@/components/AppBottomBar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { usePlayerOverlay } from "@/contexts/PlayerOverlayContext";
import {
  clearEventLogs,
  exportEventLogsToFile,
  formatEventLogEntry,
  formatEventLogsForExport,
  getEventLogs,
  subscribeEventLogs,
} from "@/services/eventLog";
import { usePlayerState } from "@/services/player";
import { showSnackbar } from "@/services/snackbar";
import { type EventLogEntry, type EventLogLevel, useAppTheme } from "@/types";
import { triggerHapticSelection } from "@/utils/haptics";
import { shape, spacing } from "@/utils/spacing";

type LevelFilter = "all" | EventLogLevel;

const LEVEL_FILTERS: { label: string; value: LevelFilter }[] = [
  { label: "all", value: "all" },
  { label: "debug", value: "debug" },
  { label: "info", value: "info" },
  { label: "warning", value: "warning" },
  { label: "error", value: "error" },
];

function formatEntryTimestamp(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toISOString().replace("T", " ").slice(0, 19);
}

export default function EventLogScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const { miniPlayerHeight } = usePlayerOverlay();
  const { currentTrack } = usePlayerState();

  const [levelFilter, setLevelFilter] = useState<LevelFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [revision, setRevision] = useState(0);
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const [clearDialogVisible, setClearDialogVisible] = useState(false);
  const [exporting, setExporting] = useState(false);

  const entries = useMemo(() => {
    void revision;
    try {
      return getEventLogs({
        level: levelFilter === "all" ? undefined : levelFilter,
        search: searchQuery.trim() || undefined,
      });
    } catch (err) {
      console.error("failed to load event logs:", err);
      return [];
    }
  }, [levelFilter, searchQuery, revision]);

  useEffect(() => {
    return subscribeEventLogs(() => {
      setRevision((prev) => prev + 1);
    });
  }, []);

  const toggleExpanded = useCallback((id: number) => {
    triggerHapticSelection();
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const handleCopyAll = useCallback(async () => {
    try {
      const formatted = formatEventLogsForExport(entries);
      await Clipboard.setStringAsync(formatted);
      showSnackbar(
        `copied ${entries.length} ${entries.length === 1 ? "entry" : "entries"} to clipboard`,
      );
    } catch (err) {
      console.error("failed to copy logs:", err);
      showSnackbar("failed to copy logs");
    }
  }, [entries]);

  const handleCopyEntry = useCallback(async (entry: EventLogEntry) => {
    try {
      await Clipboard.setStringAsync(formatEventLogEntry(entry));
      showSnackbar("log entry copied");
    } catch (err) {
      console.error("failed to copy log entry:", err);
      showSnackbar("failed to copy log entry");
    }
  }, []);

  const handleExport = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await exportEventLogsToFile(entries);
      if (res.success) {
        showSnackbar("debug logs exported");
      } else if (!res.cancelled) {
        showSnackbar(res.error || "failed to export debug logs");
      }
    } catch (err) {
      console.error("failed to export debug logs:", err);
      showSnackbar("failed to export debug logs");
    } finally {
      setExporting(false);
    }
  }, [entries, exporting]);

  const handleClearConfirm = useCallback(() => {
    setClearDialogVisible(false);
    try {
      clearEventLogs();
      setExpandedIds(new Set());
      showSnackbar("event log cleared");
    } catch (err) {
      console.error("failed to clear event logs:", err);
      showSnackbar("failed to clear event log");
    }
  }, []);

  const getLevelColors = useCallback(
    (level: EventLogLevel) => {
      switch (level) {
        case "error":
          return {
            bg: theme.colors.errorContainer,
            fg: theme.colors.onErrorContainer,
          };
        case "warning":
          return {
            bg: theme.colors.tertiaryContainer,
            fg: theme.colors.onTertiaryContainer,
          };
        case "info":
          return {
            bg: theme.colors.primaryContainer,
            fg: theme.colors.onPrimaryContainer,
          };
        case "debug":
        default:
          return {
            bg: theme.colors.surfaceContainerHighest,
            fg: theme.colors.onSurfaceVariant,
          };
      }
    },
    [theme.colors],
  );

  const renderItem = useCallback(
    ({ item }: { item: EventLogEntry }) => {
      const isExpanded = expandedIds.has(item.id);
      const colors = getLevelColors(item.level);
      const hasDetails = !!item.details;

      return (
        <Surface
          elevation={0}
          style={[
            styles.entryCard,
            { backgroundColor: theme.colors.surfaceContainerLow },
          ]}
        >
          <Pressable
            onPress={() => (hasDetails ? toggleExpanded(item.id) : undefined)}
            style={styles.entryPressable}
            accessibilityRole={hasDetails ? "button" : "text"}
            accessibilityState={hasDetails ? { expanded: isExpanded } : undefined}
            accessibilityLabel={hasDetails ? `${item.level}, ${item.tag}, ${item.message}` : undefined}
            testID={`event-log-entry-${item.id}`}
          >
            <View style={styles.entryHeader}>
              <View
                style={[styles.levelBadge, { backgroundColor: colors.bg }]}
              >
                <Text
                  variant="labelSmall"
                  style={[styles.levelText, { color: colors.fg }]}
                >
                  {item.level}
                </Text>
              </View>
              <Text
                variant="labelSmall"
                style={[styles.tagText, { color: theme.colors.onSurfaceVariant }]}
              >
                {item.tag}
              </Text>
              <Text
                variant="labelSmall"
                style={[styles.timestamp, { color: theme.colors.outline }]}
              >
                {formatEntryTimestamp(item.timestamp)}
              </Text>
              <IconButton
                icon="content-copy"
                size={16}
                onPress={() => handleCopyEntry(item)}
                accessibilityLabel="copy log entry"
                style={styles.copyIconButton}
              />
            </View>
            <Text
              variant="bodyMedium"
              style={{ color: theme.colors.onSurface }}
            >
              {item.message}
            </Text>
            {hasDetails && (
              <Text
                variant="labelSmall"
                style={[
                  styles.expandHint,
                  { color: theme.colors.primary },
                ]}
              >
                {isExpanded ? "hide details" : "show details"}
              </Text>
            )}
            {hasDetails && isExpanded && (
              <View
                style={[
                  styles.detailsBox,
                  { backgroundColor: theme.colors.surfaceContainerHighest },
                ]}
              >
                <Text
                  variant="bodySmall"
                  selectable
                  style={[
                    styles.detailsText,
                    { color: theme.colors.onSurfaceVariant },
                  ]}
                >
                  {item.details}
                </Text>
              </View>
            )}
          </Pressable>
        </Surface>
      );
    },
    [expandedIds, getLevelColors, handleCopyEntry, theme.colors, toggleExpanded],
  );

  return (
    <Surface
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      elevation={0}
    >
      <Appbar.Header
        statusBarHeight={0}
        style={{ backgroundColor: theme.colors.background }}
      >
        <Appbar.BackAction
          onPress={() => router.back()}
          accessibilityLabel="back"
        />
        <Appbar.Content title="event log" accessibilityLabel="event log" />
        <Appbar.Action
          icon="content-copy"
          onPress={handleCopyAll}
          disabled={entries.length === 0}
          accessibilityLabel="copy all logs"
          testID="event-log-copy-all"
        />
        <Appbar.Action
          icon="export-variant"
          onPress={handleExport}
          disabled={exporting || entries.length === 0}
          accessibilityLabel="export debug logs"
          testID="event-log-export"
        />
        <Appbar.Action
          icon="delete-outline"
          onPress={() => setClearDialogVisible(true)}
          disabled={entries.length === 0}
          accessibilityLabel="clear logs"
          testID="event-log-clear"
        />
      </Appbar.Header>

      <View style={styles.controls}>
        <Searchbar
          placeholder="search logs"
          accessibilityLabel="search logs"
          value={searchQuery}
          onChangeText={setSearchQuery}
          style={[
            styles.searchbar,
            { backgroundColor: theme.colors.surfaceContainerHigh },
          ]}
          inputStyle={styles.searchbarInput}
          testID="event-log-search"
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          {LEVEL_FILTERS.map((filter) => (
            <Chip
              key={filter.value}
              selected={levelFilter === filter.value}
              onPress={() => {
                triggerHapticSelection();
                setLevelFilter(filter.value);
              }}
              testID={`event-log-filter-${filter.value}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: levelFilter === filter.value }}
            >
              {filter.label}
            </Chip>
          ))}
        </ScrollView>
      </View>

      <FlatList
        data={entries}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        contentContainerStyle={
          entries.length === 0
            ? styles.emptyContainer
            : [
                styles.listContent,
                {
                  paddingBottom:
                    spacing.xl + (currentTrack ? miniPlayerHeight : 0),
                },
              ]
        }
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text
              variant="bodyLarge"
              style={{ color: theme.colors.onSurfaceVariant }}
            >
              {searchQuery.trim() || levelFilter !== "all"
                ? "no matching log entries"
                : "no log entries"}
            </Text>
          </View>
        }
      />

      <ConfirmDialog
        visible={clearDialogVisible}
        title="clear event log"
        message="delete all saved log entries from this device?"
        confirmLabel="clear"
        destructive
        onCancel={() => setClearDialogVisible(false)}
        onConfirm={handleClearConfirm}
      />

      <AppBottomBar activeTab="settings" />
    </Surface>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  controls: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  searchbar: {
    elevation: 0,
    minHeight: 44,
  },
  searchbarInput: {
    minHeight: 0,
  },
  chipsRow: {
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  listContent: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xl,
    gap: spacing.sm,
  },
  entryCard: {
    borderRadius: shape.medium,
    overflow: "hidden",
  },
  entryPressable: {
    padding: spacing.sm,
    gap: spacing.xs,
  },
  entryHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  levelBadge: {
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 2,
    borderRadius: shape.small,
  },
  levelText: {
    fontWeight: "600",
  },
  tagText: {
    flexShrink: 1,
    fontWeight: "500",
  },
  timestamp: {
    marginLeft: "auto",
  },
  copyIconButton: {
    margin: 0,
    width: 28,
    height: 28,
  },
  expandHint: {
    marginTop: 2,
  },
  detailsBox: {
    marginTop: spacing.xs,
    padding: spacing.sm,
    borderRadius: shape.small,
  },
  detailsText: {
    fontFamily: "monospace",
  },
  emptyContainer: {
    flexGrow: 1,
  },
  emptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
  },
});
