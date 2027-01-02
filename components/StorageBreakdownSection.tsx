import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Platform, View } from "react-native";
import { ActivityIndicator, Surface, Text } from "react-native-paper";

import {
  getCachedStorageBreakdown,
  measureStorageBreakdown,
  type StorageBreakdownCategory,
  type StorageBreakdownSnapshot,
} from "@/services/storageBreakdown";
import { settingsStyles } from "@/stylesheets";
import { useAppTheme } from "@/types";
import { spacing } from "@/utils/spacing";

const SMALL_ROW_HIDE_THRESHOLD_BYTES = 2 * 1024 * 1024;

function isSmallHideableCategory(cat: StorageBreakdownCategory): boolean {
  return (
    (cat.id === "temp_and_legacy" || cat.id === "others") &&
    cat.bytes < SMALL_ROW_HIDE_THRESHOLD_BYTES
  );
}

function formatSize(bytes: number): string {
  if (bytes <= 0) return "0 b";
  const gib = bytes / (1024 * 1024 * 1024);
  if (gib >= 1) {
    return `${gib.toFixed(2)} gib`;
  }
  const mib = bytes / (1024 * 1024);
  if (mib >= 1) {
    return `${mib.toFixed(1)} mib`;
  }
  const kib = bytes / 1024;
  if (kib >= 1) {
    return `${kib.toFixed(1)} kib`;
  }
  return `${Math.round(bytes)} b`;
}

export function StorageBreakdownSection() {
  const theme = useAppTheme();
  const [snapshot, setSnapshot] = useState<StorageBreakdownSnapshot | null>(
    () => getCachedStorageBreakdown(),
  );
  const [loading, setLoading] = useState<boolean>(
    () => getCachedStorageBreakdown() === null,
  );
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android") {
        setLoading(false);
        return;
      }

      let active = true;
      setError(null);

      measureStorageBreakdown()
        .then((result) => {
          if (!active) return;
          if (result) {
            if (__DEV__) {
              for (const cat of result.categories) {
                if (isSmallHideableCategory(cat)) {
                  console.log(`[storage] hid ${cat.label} (${cat.bytes} b)`);
                }
              }
            }
            setSnapshot(result);
          } else if (!getCachedStorageBreakdown()) {
            setError("storage stats unavailable");
          }
        })
        .catch((err) => {
          if (!active) return;
          console.error("failed to measure storage breakdown:", err);
          if (!getCachedStorageBreakdown()) {
            setError("failed to measure storage");
          }
        })
        .finally(() => {
          if (active) {
            setLoading(false);
          }
        });

      return () => {
        active = false;
      };
    }, []),
  );

  if (Platform.OS !== "android") {
    return null;
  }

  const deviceStats = snapshot?.deviceStats ?? null;
  const totalDeviceBytes = deviceStats?.totalBytes ?? 0;
  const freeDeviceBytes = deviceStats?.availableBytes ?? 0;
  const thisAppBytes = snapshot?.totalBytes ?? 0;
  const otherAppsBytes = Math.max(
    0,
    totalDeviceBytes - freeDeviceBytes - thisAppBytes,
  );

  const thisAppPct =
    totalDeviceBytes > 0
      ? Math.max(1, (thisAppBytes / totalDeviceBytes) * 100)
      : 0;
  const otherAppsPct =
    totalDeviceBytes > 0
      ? Math.max(0, (otherAppsBytes / totalDeviceBytes) * 100)
      : 0;
  const freePct =
    totalDeviceBytes > 0
      ? Math.max(0, (freeDeviceBytes / totalDeviceBytes) * 100)
      : 0;

  const visibleCategories =
    snapshot?.categories.filter((cat) => !isSmallHideableCategory(cat)) ?? [];

  return (
    <Surface
      elevation={0}
      style={[
        settingsStyles.sectionCard,
        { backgroundColor: theme.colors.surfaceContainerHighest },
      ]}
    >
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <Text variant="titleMedium" accessibilityRole="header">storage</Text>
        {snapshot && (
          <Text variant="titleMedium" style={{ fontWeight: "600" }}>
            {formatSize(snapshot.totalBytes)}
          </Text>
        )}
      </View>

      {snapshot?.appInstallBytes !== null &&
        snapshot?.appInstallBytes !== undefined && (
          <Text
            variant="bodySmall"
            style={{ color: theme.colors.onSurfaceVariant }}
          >
            {`app install size: ${formatSize(snapshot.appInstallBytes)}`}
          </Text>
        )}

      {loading && !snapshot ? (
        <View style={settingsStyles.loadingRow}>
          <ActivityIndicator size="small" />
          <Text
            variant="bodyMedium"
            style={{ color: theme.colors.onSurfaceVariant }}
          >
            calculating storage usage...
          </Text>
        </View>
      ) : error && !snapshot ? (
        <Text variant="bodyMedium" style={{ color: theme.colors.error }}>
          {error}
        </Text>
      ) : snapshot ? (
        <View
          style={{ gap: spacing.sm + spacing.xs }}
          accessible
          accessibilityLabel={`storage used ${formatSize(thisAppBytes)}${deviceStats && totalDeviceBytes > 0 ? `, device total ${formatSize(totalDeviceBytes)}, free ${formatSize(freeDeviceBytes)}` : ""}`}
        >
          {deviceStats && totalDeviceBytes > 0 && (
            <View style={{ gap: spacing.xs }}>
              <View
                style={{
                  height: 10,
                  borderRadius: 5,
                  overflow: "hidden",
                  flexDirection: "row",
                  backgroundColor: theme.colors.surfaceContainerHighest,
                  borderWidth: 1,
                  borderColor: theme.colors.outlineVariant,
                }}
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel="device storage used"
                accessibilityValue={{ min: 0, max: 100, now: Math.round(thisAppPct) }}
              >
                <View
                  style={{
                    width: `${Math.min(100, thisAppPct)}%`,
                    backgroundColor: theme.colors.primary,
                  }}
                />
                <View
                  style={{
                    width: `${Math.min(100, otherAppsPct)}%`,
                    backgroundColor: theme.colors.outline,
                  }}
                />
                <View
                  style={{
                    width: `${Math.min(100, freePct)}%`,
                    backgroundColor: theme.colors.surfaceContainerHighest,
                  }}
                />
              </View>
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: spacing.md,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: theme.colors.primary,
                    }}
                  />
                  <Text
                    variant="bodySmall"
                    style={{ color: theme.colors.onSurfaceVariant }}
                  >
                    {`this app (${formatSize(thisAppBytes)})`}
                  </Text>
                </View>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: theme.colors.outline,
                    }}
                  />
                  <Text
                    variant="bodySmall"
                    style={{ color: theme.colors.onSurfaceVariant }}
                  >
                    {`other apps (${formatSize(otherAppsBytes)})`}
                  </Text>
                </View>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: theme.colors.surfaceContainerHighest,
                      borderWidth: 1,
                      borderColor: theme.colors.outlineVariant,
                    }}
                  />
                  <Text
                    variant="bodySmall"
                    style={{ color: theme.colors.onSurfaceVariant }}
                  >
                    {`free (${formatSize(freeDeviceBytes)})`}
                  </Text>
                </View>
              </View>
            </View>
          )}

          <View style={{ gap: spacing.xs + 2 }}>
            {visibleCategories.map((cat) => {
              const countLabel =
                typeof cat.count === "number"
                  ? ` (${cat.count} ${cat.count === 1 ? "song" : "songs"})`
                  : "";
              return (
                <View
                  key={cat.id}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: spacing.sm,
                    paddingVertical: 2,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyMedium">
                      {`${cat.label}${countLabel}`}
                    </Text>
                    {cat.subtitle && (
                      <Text
                        variant="bodySmall"
                        style={{ color: theme.colors.onSurfaceVariant }}
                      >
                        {cat.subtitle}
                      </Text>
                    )}
                  </View>
                  <Text
                    variant="bodyMedium"
                    style={{ color: theme.colors.onSurfaceVariant }}
                  >
                    {formatSize(cat.bytes)}
                  </Text>
                </View>
              );
            })}
          </View>

          <View style={{ gap: 4, marginTop: spacing.xs }}>
            {snapshot.systemStats && (
              <Text
                variant="bodySmall"
                style={{ color: theme.colors.outline }}
              >
                {`android reports: app ${formatSize(snapshot.systemStats.appBytes)} • data ${formatSize(snapshot.systemStats.dataBytes)} • cache ${formatSize(snapshot.systemStats.cacheBytes)}`}
              </Text>
            )}
            <Text variant="bodySmall" style={{ color: theme.colors.outline }}>
              {
                'android\'s "clear cache" button only affects temporary files and cached artwork because offline songs are stored as app data.'
              }
            </Text>
          </View>
        </View>
      ) : null}
    </Surface>
  );
}
