import { type Href, useRouter } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import {
  Button,
  Chip,
  Dialog,
  IconButton,
  Portal,
  RadioButton,
  Surface,
  Switch,
  Text,
  TextInput,
} from "react-native-paper";

import { ChangelogModal } from "@/components/ChangelogModal";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DraggableList } from "@/components/DraggableList";
import { StorageBreakdownSection } from "@/components/StorageBreakdownSection";
import { useConnectivity } from "@/contexts/ConnectivityContext";
import { exportBackupToFile } from "@/services/backup";
import { exportEventLogsToFile } from "@/services/eventLog";
import {
  addServerUrl,
  getServerConnectionState,
  pingServerUrl,
  removeServerUrl,
  subscribeServerConnectionChange,
  switchActiveServerUrl,
} from "@/services/connection";
import {
  getAutoCacheCount,
  getAutoCacheEnabled,
  getAutoCacheMaxBytes,
  getAutoCacheTotalSize,
  getDownloadWifiOnlySetting,
  getHapticsEnabled,
  getKeepPlayingOnAppDismissed,
  getScrobbleMinDuration,
  getScrobbleMinPercent,
  setAutoCacheEnabled,
  setAutoCacheMaxBytes,
  setHapticsEnabled,
  setScrobbleMinDuration,
  setScrobbleMinPercent,
} from "@/services/db";
import {
  FONT_FAMILY_OPTIONS,
  getFontFamily,
  getFontOption,
  setFontFamily,
  subscribeFontFamily,
} from "@/services/fontFamily";
import {
  getHomeSections,
  HOME_SECTION_LABELS,
  saveHomeSections,
} from "@/services/homeSections";
import {
  checkLegacyOfflineCache,
  deleteLegacyOfflineCache,
} from "@/services/legacyCache";
import {
  getLyricsMode,
  setLyricsMode,
  subscribeLyricsMode,
} from "@/services/lyrics";
import {
  playTestSound,
  updateKeepPlayingOnAppDismissed,
  usePlayerState,
} from "@/services/player";
import { logout } from "@/services/session";
import { showSnackbar } from "@/services/snackbar";
import {
  clearAllAutoCachedSongs,
  updateDownloadWifiOnlySetting,
} from "@/services/songCache";
import { settingsStyles } from "@/stylesheets";
import type { HomeSectionConfig } from "@/types";
import { FontFamilyKey, LyricsMode, useAppTheme } from "@/types";
import type { ServerUrlItem } from "@/types/auth";
import { useAudioOutputDevice } from "@/utils/audioOutput";
import { APP_VERSION, APP_VERSION_CODE } from "@/utils/constants";
import { triggerHapticSelection } from "@/utils/haptics";
import { handleNetworkOrOfflineError } from "@/utils/network";
import { spacing } from "@/utils/spacing";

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
  return `${kib.toFixed(1)} kib`;
}

export default function SettingsScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const audioDevice = useAudioOutputDevice();
  const { isPlaying } = usePlayerState();
  const [subsonicVersion, setSubsonicVersion] = useState<string | null>(null);
  const [navidromeVersion, setNavidromeVersion] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState<string | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [changelogVisible, setChangelogVisible] = useState(false);
  const [legacyCacheBytes, setLegacyCacheBytes] = useState(0);
  const [clearingLegacyCache, setClearingLegacyCache] = useState(false);

  const [serverUrls, setServerUrls] = useState<ServerUrlItem[]>([]);
  const [newServerUrl, setNewServerUrl] = useState("");
  const [newServerLabel, setNewServerLabel] = useState("");
  const [showAddServer, setShowAddServer] = useState(false);
  const [pingLatencies, setPingLatencies] = useState<
    Record<string, { latencyMs?: number; error?: string; testing?: boolean }>
  >({});
  const [homeSections, setHomeSections] = useState<HomeSectionConfig[]>([]);

  const [exporting, setExporting] = useState(false);
  const [exportingLogs, setExportingLogs] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [autoCacheLimitText, setAutoCacheLimitText] = useState(() => {
    const bytes = getAutoCacheMaxBytes();
    const gib = bytes / (1024 * 1024 * 1024);
    return Number.isInteger(gib) ? gib.toString() : gib.toFixed(2);
  });
  const [autoCacheUsageBytes, setAutoCacheUsageBytes] = useState(() =>
    getAutoCacheTotalSize(),
  );
  const [autoCacheEnabled, setAutoCacheEnabledState] = useState(() =>
    getAutoCacheEnabled(),
  );
  const { manualOfflineMode, setManualOfflineMode } = useConnectivity();
  const [downloadWifiOnly, setDownloadWifiOnlyState] = useState(() =>
    getDownloadWifiOnlySetting(),
  );
  const [clearingAutoCache, setClearingAutoCache] = useState(false);
  const [scrobbleMinDurationText, setScrobbleMinDurationText] = useState(() =>
    String(getScrobbleMinDuration()),
  );
  const [scrobbleMinPercentText, setScrobbleMinPercentText] = useState(() =>
    String(getScrobbleMinPercent()),
  );
  const [keepPlayingOnAppDismissed, setKeepPlayingOnAppDismissedState] =
    useState(() => getKeepPlayingOnAppDismissed());
  const [hapticsEnabled, setHapticsEnabledState] = useState(() =>
    getHapticsEnabled(),
  );
  const [lyricsMode, setLyricsModeState] = useState<LyricsMode>(() =>
    getLyricsMode(),
  );
  const [fontFamily, setFontFamilyState] = useState<FontFamilyKey>(() =>
    getFontFamily(),
  );
  const [fontDialogVisible, setFontDialogVisible] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    destructive?: boolean;
    onConfirm: () => void;
  } | null>(null);

  useEffect(() => {
    async function loadData() {
      const version = await SecureStore.getItemAsync("subsonicVersion");
      const navidromeServerVersion =
        await SecureStore.getItemAsync("navidromeVersion");
      const url = await SecureStore.getItemAsync("serverUrl");
      const user = await SecureStore.getItemAsync("username");
      setSubsonicVersion(version);
      setNavidromeVersion(navidromeServerVersion);
      setServerUrl(url);
      setUsername(user);

      try {
        const conn = await getServerConnectionState();
        setServerUrls(conn.serverUrls);
        if (conn.activeUrl) {
          setServerUrl(conn.activeUrl);
        }
      } catch (e) {
        console.error("failed to load connection state in settings:", e);
      }

      try {
        const sections = await getHomeSections();
        setHomeSections(sections);
      } catch (e) {
        console.error("failed to load home sections in settings:", e);
      }

      try {
        const legacyCache = await checkLegacyOfflineCache();
        if (legacyCache.exists) {
          setLegacyCacheBytes(legacyCache.sizeBytes);
        }
      } catch (e) {
        console.error("failed to check legacy cache in settings:", e);
      }
    }

    loadData();
  }, []);

  useEffect(() => {
    return subscribeFontFamily((font) => {
      setFontFamilyState(font);
    });
  }, []);

  useEffect(() => {
    if (typeof subscribeServerConnectionChange !== "function") return;
    return subscribeServerConnectionChange(() => {
      getServerConnectionState()
        .then((conn) => {
          setServerUrls(conn.serverUrls);
          if (conn.activeUrl) {
            setServerUrl(conn.activeUrl);
          }
        })
        .catch(() => {});
    });
  }, []);

  useEffect(() => {
    return subscribeLyricsMode((mode) => {
      setLyricsModeState(mode);
    });
  }, []);

  const handleFontFamilyChange = (key: FontFamilyKey) => {
    triggerHapticSelection();
    setFontFamily(key);
    setFontFamilyState(key);
    setFontDialogVisible(false);
  };

  function handleLyricsModeChange(mode: LyricsMode) {
    setLyricsMode(mode);
  }

  async function handleToggleKeepPlaying(nextValue: boolean) {
    setKeepPlayingOnAppDismissedState(nextValue);
    await updateKeepPlayingOnAppDismissed(nextValue);
  }

  function handleToggleHaptics(nextValue: boolean) {
    setHapticsEnabledState(nextValue);
    setHapticsEnabled(nextValue);
    if (nextValue) {
      triggerHapticSelection();
    }
  }

  async function handlePingUrl(targetUrl: string) {
    setPingLatencies((prev) => ({
      ...prev,
      [targetUrl]: { testing: true },
    }));

    try {
      const result = await pingServerUrl(targetUrl);
      setPingLatencies((prev) => ({
        ...prev,
        [targetUrl]: { latencyMs: result.latencyMs, testing: false },
      }));
    } catch {
      setPingLatencies((prev) => ({
        ...prev,
        [targetUrl]: { error: "unreachable", testing: false },
      }));
    }
  }

  function handlePingAll() {
    serverUrls.forEach((item) => {
      handlePingUrl(item.url);
    });
  }

  async function handleSwitchActiveUrl(target: ServerUrlItem) {
    try {
      await switchActiveServerUrl(target.url, target.label);
      setServerUrl(target.url);
      triggerHapticSelection();
    } catch (err: any) {
      if (!handleNetworkOrOfflineError(err)) {
        showSnackbar(
          err?.message
            ? err.message.toLowerCase()
            : "failed to switch active server",
        );
      }
    }
  }

  async function handleAddServerUrl() {
    if (!newServerUrl.trim()) {
      showSnackbar("please enter a valid server url");
      return;
    }

    try {
      const updated = await addServerUrl(newServerUrl, newServerLabel);
      setServerUrls(updated);
      setNewServerUrl("");
      setNewServerLabel("");
      setShowAddServer(false);
      triggerHapticSelection();
    } catch (err: any) {
      showSnackbar(
        err?.message ? err.message.toLowerCase() : "failed to add server url",
      );
    }
  }

  function handleRemoveServerUrl(targetUrl: string) {
    setConfirmDialog({
      title: "remove server url",
      message: "are you sure you want to remove this server url?",
      confirmLabel: "remove",
      destructive: true,
      onConfirm: async () => {
        try {
          const updated = await removeServerUrl(targetUrl);
          setServerUrls(updated);
          triggerHapticSelection();
        } catch (err: any) {
          showSnackbar(
            err?.message
              ? err.message.toLowerCase()
              : "failed to remove server url",
          );
        }
      },
    });
  }

  async function handleToggleSectionVisibility(id: string) {
    const updated = homeSections.map((sec) =>
      sec.id === id ? { ...sec, visible: !sec.visible } : sec,
    );
    setHomeSections(updated);
    await saveHomeSections(updated);
    triggerHapticSelection();
  }

  async function handleReorderSection(fromIndex: number, toIndex: number) {
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= homeSections.length ||
      toIndex >= homeSections.length ||
      fromIndex === toIndex
    ) {
      return;
    }

    const copy = [...homeSections];
    const [moved] = copy.splice(fromIndex, 1);
    copy.splice(toIndex, 0, moved);

    setHomeSections(copy);
    await saveHomeSections(copy);
  }

  async function handleToggleAutoCache(nextValue: boolean) {
    if (nextValue) {
      setAutoCacheEnabled(true);
      setAutoCacheEnabledState(true);
      return;
    }

    // Toggling off: check if any songs are currently auto-cached
    const count = getAutoCacheCount();
    const usage = getAutoCacheTotalSize();

    if (count > 0) {
      setConfirmDialog({
        title: "turn off automatically make available offline",
        message: `turn off automatically make available offline? this will remove ${count} offline track(s) (${formatSize(usage)}) from your device.`,
        confirmLabel: "turn off",
        destructive: true,
        onConfirm: async () => {
          setClearingAutoCache(true);
          try {
            setAutoCacheEnabled(false);
            setAutoCacheEnabledState(false);
            await clearAllAutoCachedSongs();
            setAutoCacheUsageBytes(0);
          } catch (error: any) {
            showSnackbar(
              error?.message
                ? error.message.toLowerCase()
                : "failed to remove offline tracks",
            );
          } finally {
            setClearingAutoCache(false);
          }
        },
      });
    } else {
      setAutoCacheEnabled(false);
      setAutoCacheEnabledState(false);
      setAutoCacheUsageBytes(0);
    }
  }

  function handleToggleDownloadWifiOnly(val: boolean) {
    setDownloadWifiOnlyState(val);
    updateDownloadWifiOnlySetting(val);
  }

  function handleCleanLegacyCache() {
    setConfirmDialog({
      title: "delete legacy offline downloads",
      message: `delete ${formatSize(legacyCacheBytes)} of legacy downloads? this cannot be undone.`,
      confirmLabel: "delete",
      destructive: true,
      onConfirm: async () => {
        setClearingLegacyCache(true);
        try {
          const res = await deleteLegacyOfflineCache();
          if (res.success) {
            setLegacyCacheBytes(0);
            showSnackbar("legacy offline downloads removed successfully");
          } else {
            showSnackbar("failed to delete legacy offline downloads");
          }
        } catch (error: any) {
          showSnackbar(
            error?.message
              ? error.message.toLowerCase()
              : "failed to delete legacy offline downloads",
          );
        } finally {
          setClearingLegacyCache(false);
        }
      },
    });
  }

  function handleLimitChange(text: string) {
    setAutoCacheLimitText(text);
    const parsed = parseFloat(text);
    if (!isNaN(parsed) && parsed > 0) {
      const bytes = Math.round(parsed * 1024 * 1024 * 1024);
      setAutoCacheMaxBytes(bytes);
    }
  }

  function handleLimitBlur() {
    const parsed = parseFloat(autoCacheLimitText);
    if (isNaN(parsed) || parsed <= 0) {
      const currentGb = getAutoCacheMaxBytes() / (1024 * 1024 * 1024);
      setAutoCacheLimitText(String(currentGb));
    }
  }

  function handleScrobbleDurationChange(text: string) {
    setScrobbleMinDurationText(text);
    const parsed = parseInt(text, 10);
    if (!isNaN(parsed) && parsed >= 10) {
      setScrobbleMinDuration(parsed);
    }
  }

  function handleScrobbleDurationBlur() {
    const parsed = parseInt(scrobbleMinDurationText, 10);
    if (isNaN(parsed) || parsed < 10) {
      setScrobbleMinDurationText(String(getScrobbleMinDuration()));
    }
  }

  function handleScrobblePercentChange(text: string) {
    setScrobbleMinPercentText(text);
    const parsed = parseInt(text, 10);
    if (!isNaN(parsed) && parsed >= 5 && parsed <= 100) {
      setScrobbleMinPercent(parsed);
    }
  }

  function handleScrobblePercentBlur() {
    const parsed = parseInt(scrobbleMinPercentText, 10);
    if (isNaN(parsed) || parsed < 5 || parsed > 100) {
      setScrobbleMinPercentText(String(getScrobbleMinPercent()));
    }
  }

  const parsedNum = parseFloat(autoCacheLimitText);
  const parsedLimitBytes =
    !isNaN(parsedNum) && parsedNum > 0
      ? Math.round(parsedNum * 1024 * 1024 * 1024)
      : getAutoCacheMaxBytes();

  async function performLogout() {
    setLoggingOut(true);
    try {
      await logout();
      router.replace("/connect");
    } catch (error: any) {
      showSnackbar(
        error?.message ? error.message.toLowerCase() : "failed to log out",
      );
    } finally {
      setLoggingOut(false);
    }
  }

  function handleLogout() {
    setConfirmDialog({
      title: "log out",
      message: "are you sure you want to log out?",
      confirmLabel: "log out",
      destructive: true,
      onConfirm: performLogout,
    });
  }

  async function performExport() {
    setExporting(true);
    try {
      const result = await exportBackupToFile();
      if (result.success) {
        showSnackbar("backup exported successfully");
      } else if (!result.cancelled) {
        showSnackbar(
          result.error ? result.error.toLowerCase() : "failed to export backup",
        );
      }
    } catch (error: any) {
      showSnackbar(
        error?.message
          ? error.message.toLowerCase()
          : "failed to export backup",
      );
    } finally {
      setExporting(false);
    }
  }

  function handleExport() {
    setConfirmDialog({
      title: "export profile",
      message:
        "this backup file stores your server urls, usernames, and passwords in plaintext. keep it somewhere safe and only share it with devices you trust.",
      confirmLabel: "export",
      onConfirm: performExport,
    });
  }

  const handleExportLogs = async () => {
    if (exportingLogs) return;
    setExportingLogs(true);
    try {
      const res = await exportEventLogsToFile();
      if (res.success) {
        showSnackbar("debug logs exported");
      } else if (!res.cancelled) {
        showSnackbar(res.error || "failed to export debug logs");
      }
    } catch (e) {
      console.error("failed to export debug logs:", e);
      showSnackbar("failed to export debug logs");
    } finally {
      setExportingLogs(false);
    }
  };

  return (
    <Surface style={settingsStyles.page}>
      <ScrollView contentContainerStyle={settingsStyles.scrollContent}>
        <Text variant="titleLarge" accessibilityRole="header">settings</Text>

        <Surface
          elevation={0}
          style={[
            settingsStyles.sectionCard,
            { backgroundColor: theme.colors.surfaceContainerHighest },
          ]}
        >
          <Text variant="titleMedium" accessibilityRole="header">account</Text>
          <View style={settingsStyles.infoRow}>
            <Text
              variant="labelLarge"
              style={[
                settingsStyles.infoLabel,
                { color: theme.colors.onSurfaceVariant },
              ]}
            >
              username
            </Text>
            <Text variant="bodyMedium" style={settingsStyles.infoValue}>
              {username}
            </Text>
          </View>
          <View style={settingsStyles.infoRow}>
            <Text
              variant="labelLarge"
              style={[
                settingsStyles.infoLabel,
                { color: theme.colors.onSurfaceVariant },
              ]}
            >
              server
            </Text>
            <Text
              variant="bodyMedium"
              style={settingsStyles.infoValue}
              numberOfLines={1}
              ellipsizeMode="middle"
            >
              {serverUrl}
            </Text>
          </View>
          <View style={settingsStyles.infoRow}>
            <Text
              variant="labelLarge"
              style={[
                settingsStyles.infoLabel,
                { color: theme.colors.onSurfaceVariant },
              ]}
            >
              subsonic version
            </Text>
            <Text variant="bodyMedium" style={settingsStyles.infoValue}>
              {subsonicVersion}
            </Text>
          </View>
          <View style={settingsStyles.infoRow}>
            <Text
              variant="labelLarge"
              style={[
                settingsStyles.infoLabel,
                { color: theme.colors.onSurfaceVariant },
              ]}
            >
              navidrome version
            </Text>
            <Text variant="bodyMedium" style={settingsStyles.infoValue}>
              {navidromeVersion ?? "unknown"}
            </Text>
          </View>
          <View style={settingsStyles.infoRow}>
            <Text
              variant="labelLarge"
              style={[
                settingsStyles.infoLabel,
                { color: theme.colors.onSurfaceVariant },
              ]}
            >
              audio output
            </Text>
            <Text variant="bodyMedium" style={settingsStyles.infoValue}>
              {audioDevice.name} ({audioDevice.type})
            </Text>
          </View>
        </Surface>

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
            <Text variant="titleMedium" accessibilityRole="header">connection</Text>
            {serverUrls.length > 0 && (
              <Button mode="text" compact onPress={handlePingAll}>
                test all
              </Button>
            )}
          </View>
          <Text
            variant="bodyMedium"
            style={{ color: theme.colors.onSurfaceVariant }}
          >
            manage server urls and test connectivity
          </Text>

          {serverUrls.map((item, index) => {
            const isActive = item.url === serverUrl;
            const pingStatus = pingLatencies[item.url];

            return (
              <Surface
                key={item.url}
                elevation={1}
                style={{
                  padding: spacing.md,
                  borderRadius: 12,
                  backgroundColor: theme.colors.surfaceContainerLow,
                  gap: spacing.xs,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <View style={{ flex: 1, gap: 2, marginRight: spacing.sm }}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: spacing.xs,
                      }}
                    >
                      <Text variant="titleSmall" style={{ fontWeight: "600" }}>
                        {item.label || "server url"}
                      </Text>
                      {isActive && (
                        <Chip compact textStyle={{ fontSize: 10 }}>
                          active
                        </Chip>
                      )}
                    </View>
                    <Text
                      variant="bodySmall"
                      numberOfLines={1}
                      ellipsizeMode="middle"
                      style={{ color: theme.colors.onSurfaceVariant }}
                    >
                      {item.url}
                    </Text>
                  </View>

                  {pingStatus?.testing ? (
                    <Text
                      variant="labelSmall"
                      style={{ color: theme.colors.primary }}
                    >
                      pinging...
                    </Text>
                  ) : pingStatus?.latencyMs !== undefined ? (
                    <Text
                      variant="labelSmall"
                      style={{ color: theme.colors.primary }}
                    >
                      {pingStatus.latencyMs} ms
                    </Text>
                  ) : pingStatus?.error ? (
                    <Text
                      variant="labelSmall"
                      style={{ color: theme.colors.error }}
                    >
                      {pingStatus.error}
                    </Text>
                  ) : null}
                </View>

                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "flex-end",
                    gap: 4,
                    flexWrap: "wrap",
                  }}
                >
                  <Button
                    mode="outlined"
                    compact
                    loading={pingStatus?.testing}
                    onPress={() => handlePingUrl(item.url)}
                  >
                    test ping
                  </Button>
                  {!isActive && (
                    <Button
                      mode="contained-tonal"
                      compact
                      onPress={() => handleSwitchActiveUrl(item)}
                    >
                      set active
                    </Button>
                  )}
                  {!isActive && serverUrls.length > 1 && (
                    <IconButton
                      icon="delete-outline"
                      size={18}
                      iconColor={theme.colors.error}
                      onPress={() => handleRemoveServerUrl(item.url)}
                      accessibilityLabel="remove"
                    />
                  )}
                </View>
              </Surface>
            );
          })}

          {showAddServer ? (
            <View style={{ gap: spacing.sm, marginTop: spacing.xs }}>
              <TextInput
                mode="outlined"
                label="server url"
                placeholder="http://..."
                value={newServerUrl}
                onChangeText={setNewServerUrl}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <TextInput
                mode="outlined"
                label="label (optional)"
                placeholder="home wifi"
                value={newServerLabel}
                onChangeText={setNewServerLabel}
                autoCapitalize="none"
              />
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "flex-end",
                  gap: spacing.sm,
                }}
              >
                <Button mode="text" onPress={() => setShowAddServer(false)}>
                  cancel
                </Button>
                <Button mode="contained" onPress={handleAddServerUrl}>
                  add
                </Button>
              </View>
            </View>
          ) : (
            <Button
              mode="outlined"
              icon="plus"
              onPress={() => setShowAddServer(true)}
              style={{ marginTop: spacing.xs }}
            >
              add alternative url
            </Button>
          )}
        </Surface>

        <Surface
          elevation={0}
          style={[
            settingsStyles.sectionCard,
            { backgroundColor: theme.colors.surfaceContainerHighest },
          ]}
        >
          <Text variant="titleMedium">actions</Text>
          <Button
            mode="contained-tonal"
            icon="volume-high"
            onPress={playTestSound}
            disabled={isPlaying}
          >
            play test sound {isPlaying && "(disabled while music is playing)"}
          </Button>
        </Surface>

        <Surface
          elevation={0}
          style={[
            settingsStyles.sectionCard,
            { backgroundColor: theme.colors.surfaceContainerHighest },
          ]}
        >
          <Text variant="titleMedium">data</Text>
          <Text
            variant="bodyMedium"
            style={{ color: theme.colors.onSurfaceVariant }}
          >
            export your server connection details and preferences as a backup
            file. you can import this on another device from the connect screen.
            exported files store server passwords in plaintext.
          </Text>
          <Button
            mode="outlined"
            onPress={handleExport}
            loading={exporting}
            disabled={exporting || loggingOut}
            icon="file-export"
          >
            export profile
          </Button>
        </Surface>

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
            <View style={{ flex: 1, paddingRight: spacing.sm }}>
              <Text variant="titleMedium">
                automatically make available offline
              </Text>
              <Text
                variant="bodyMedium"
                style={{ color: theme.colors.onSurfaceVariant }}
              >
                automatically make songs available offline while streaming
              </Text>
            </View>
              <Switch
                value={autoCacheEnabled}
                onValueChange={handleToggleAutoCache}
                disabled={clearingAutoCache}
                accessibilityLabel="automatically make available offline"
                accessibilityState={{ checked: autoCacheEnabled, disabled: clearingAutoCache }}
            />
          </View>

          <Text
            variant="bodyMedium"
            style={{
              color: autoCacheEnabled
                ? theme.colors.onSurfaceVariant
                : theme.colors.outline,
            }}
          >
            used: {formatSize(autoCacheUsageBytes)} /{" "}
            {formatSize(parsedLimitBytes)}
          </Text>

          <TextInput
            mode="outlined"
            label="limit in gib"
            value={autoCacheLimitText}
            onChangeText={handleLimitChange}
            onBlur={handleLimitBlur}
            keyboardType="decimal-pad"
            disabled={!autoCacheEnabled || clearingAutoCache}
          />
        </Surface>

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
            <View style={{ flex: 1, paddingRight: spacing.sm }}>
              <Text variant="titleMedium">offline mode</Text>
              <Text
                variant="bodyMedium"
                style={{ color: theme.colors.onSurfaceVariant }}
              >
                only show downloaded music and pause all server requests
              </Text>
            </View>
              <Switch
                value={manualOfflineMode}
                onValueChange={setManualOfflineMode}
                accessibilityLabel="offline mode"
                accessibilityState={{ checked: manualOfflineMode }}
            />
          </View>
        </Surface>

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
            <View style={{ flex: 1, paddingRight: spacing.sm }}>
              <Text variant="titleMedium">download over wi-fi only</Text>
              <Text
                variant="bodyMedium"
                style={{ color: theme.colors.onSurfaceVariant }}
              >
                pause queued caching on cellular connections
              </Text>
            </View>
              <Switch
                value={downloadWifiOnly}
                onValueChange={handleToggleDownloadWifiOnly}
                accessibilityLabel="download over wi-fi only"
                accessibilityState={{ checked: downloadWifiOnly }}
            />
          </View>
        </Surface>

        {legacyCacheBytes > 0 && (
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
              <View style={{ flex: 1, paddingRight: spacing.sm }}>
                <Text variant="titleMedium">legacy offline downloads</Text>
                <Text
                  variant="bodyMedium"
                  style={{ color: theme.colors.onSurfaceVariant }}
                >
                  {formatSize(legacyCacheBytes)} of downloaded music from the
                  previous version of the app. these downloads cannot be played
                  in this version.
                </Text>
              </View>
            </View>

            <Button
              mode="contained-tonal"
              icon="delete-outline"
              textColor={theme.colors.error}
              onPress={handleCleanLegacyCache}
              loading={clearingLegacyCache}
              disabled={clearingLegacyCache}
            >
              delete legacy downloads
            </Button>
          </Surface>
        )}

        <StorageBreakdownSection />

        <Surface
          elevation={0}
          style={[
            settingsStyles.sectionCard,
            { backgroundColor: theme.colors.surfaceContainerHighest },
          ]}
        >
          <Text variant="titleMedium">scrobble</Text>
          <Text
            variant="bodyMedium"
            style={{ color: theme.colors.onSurfaceVariant }}
          >
            scrobble is submitted when either threshold is met
          </Text>

          <TextInput
            mode="outlined"
            label="min duration (seconds)"
            value={scrobbleMinDurationText}
            onChangeText={handleScrobbleDurationChange}
            onBlur={handleScrobbleDurationBlur}
            keyboardType="number-pad"
          />

          <TextInput
            mode="outlined"
            label="min percent (5–100)"
            value={scrobbleMinPercentText}
            onChangeText={handleScrobblePercentChange}
            onBlur={handleScrobblePercentBlur}
            keyboardType="number-pad"
          />
          <Button
            mode="contained-tonal"
            icon="cloud-sync"
            onPress={() => router.push("/library/scrobbles")}
            style={{ marginTop: 4 }}
          >
            view pending actions
          </Button>
        </Surface>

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
            <View style={{ flex: 1, paddingRight: spacing.sm }}>
              <Text variant="titleMedium">playback</Text>
              <Text
                variant="bodyMedium"
                style={{ color: theme.colors.onSurfaceVariant }}
              >
                continue playback when app is closed
              </Text>
              <Text
                variant="bodySmall"
                style={{ color: theme.colors.outline, marginTop: spacing.xs }}
              >
                keep audio playing when the app is swiped away from the app
                switcher
              </Text>
            </View>
              <Switch
                value={keepPlayingOnAppDismissed}
                onValueChange={handleToggleKeepPlaying}
                accessibilityLabel="continue playback when app is closed"
                accessibilityState={{ checked: keepPlayingOnAppDismissed }}
            />
          </View>
        </Surface>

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
            <View style={{ flex: 1, paddingRight: spacing.sm }}>
              <Text variant="titleMedium">haptic feedback</Text>
              <Text
                variant="bodyMedium"
                style={{ color: theme.colors.onSurfaceVariant }}
              >
                tactile vibrations on touch and interactions
              </Text>
            </View>
            <Switch
              value={hapticsEnabled}
              onValueChange={handleToggleHaptics}
              accessibilityLabel="haptic feedback"
              accessibilityState={{ checked: hapticsEnabled }}
            />
          </View>
        </Surface>

        <Surface
          elevation={0}
          style={[
            settingsStyles.sectionCard,
            { backgroundColor: theme.colors.surfaceContainerHighest },
          ]}
        >
          <Text variant="titleMedium">appearance</Text>
          <Pressable
            onPress={() => setFontDialogVisible(true)}
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingVertical: spacing.xs,
            }}
            accessibilityRole="button"
            accessibilityLabel="font family"
            accessibilityValue={{ text: getFontOption(fontFamily).label }}
            testID="font-family-selector"
          >
            <View style={{ flex: 1, paddingRight: spacing.sm }}>
              <Text variant="bodyLarge">font family</Text>
              <Text
                variant="bodyMedium"
                style={{ color: theme.colors.onSurfaceVariant }}
              >
                {getFontOption(fontFamily).label}
              </Text>
            </View>
            <IconButton
              icon="chevron-right"
              size={20}
              iconColor={theme.colors.onSurfaceVariant}
            />
          </Pressable>
        </Surface>

        <Surface
          elevation={0}
          style={[
            settingsStyles.sectionCard,
            { backgroundColor: theme.colors.surfaceContainerHighest },
          ]}
        >
          <Text variant="titleMedium">home sections</Text>
          <Text
            variant="bodyMedium"
            style={{ color: theme.colors.onSurfaceVariant }}
          >
            customize order and visibility of sections on the home screen
          </Text>

          <DraggableList
            data={homeSections}
            keyExtractor={(section) => section.id}
            estimatedItemHeight={48}
            onReorder={handleReorderSection}
            renderItem={({ item: section, dragHandle }) => {
              const label = HOME_SECTION_LABELS[section.id] ?? section.id;
              return (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    paddingVertical: 2,
                  }}
                >
                  <View
                    style={{
                      flex: 1,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: spacing.sm,
                    }}
                  >
                    {dragHandle}
                    <Text
                      variant="bodyMedium"
                      accessibilityLabel={`${label}, ${section.visible ? "visible" : "hidden"}`}
                      style={{
                        opacity: section.visible ? 1 : 0.5,
                      }}
                    >
                      {label}
                    </Text>
                  </View>
                  <Switch
                    value={section.visible}
                    onValueChange={() =>
                      handleToggleSectionVisibility(section.id)
                    }
                    accessibilityLabel={`show ${label}`}
                    accessibilityHint="controls whether this section appears on home"
                    accessibilityState={{ checked: section.visible }}
                  />
                </View>
              );
            }}
          />
        </Surface>

        <Surface
          elevation={0}
          style={[
            settingsStyles.sectionCard,
            { backgroundColor: theme.colors.surfaceContainerHighest },
          ]}
        >
          <Text variant="titleMedium">lyrics</Text>
          <RadioButton.Group
            onValueChange={(val) => handleLyricsModeChange(val as LyricsMode)}
            value={lyricsMode}
          >
            <Pressable
              onPress={() => handleLyricsModeChange("file_only")}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingVertical: spacing.xs,
              }}
              accessibilityRole="radio"
              accessibilityLabel="library only"
              accessibilityState={{ selected: lyricsMode === "file_only" }}
            >
              <View style={{ flex: 1, paddingRight: spacing.sm }}>
                <Text variant="bodyLarge">library only</Text>
                <Text
                  variant="bodyMedium"
                  style={{ color: theme.colors.onSurfaceVariant }}
                >
                  uses lyrics from your server. nothing is sent online.
                </Text>
              </View>
              <RadioButton.Android value="file_only" />
            </Pressable>

            <Pressable
              onPress={() => handleLyricsModeChange("file_first")}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingVertical: spacing.xs,
              }}
              accessibilityRole="radio"
              accessibilityLabel="library, then online"
              accessibilityState={{ selected: lyricsMode === "file_first" }}
            >
              <View style={{ flex: 1, paddingRight: spacing.sm }}>
                <Text variant="bodyLarge">library, then online</Text>
                <Text
                  variant="bodyMedium"
                  style={{ color: theme.colors.onSurfaceVariant }}
                >
                  {
                    "uses server lyrics, and looks online when they're missing or not synced."
                  }
                </Text>
              </View>
              <RadioButton.Android value="file_first" />
            </Pressable>

            <Pressable
              onPress={() => handleLyricsModeChange("online_first")}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingVertical: spacing.xs,
              }}
              accessibilityRole="radio"
              accessibilityLabel="online first"
              accessibilityState={{ selected: lyricsMode === "online_first" }}
            >
              <View style={{ flex: 1, paddingRight: spacing.sm }}>
                <Text variant="bodyLarge">online first</Text>
                <Text
                  variant="bodyMedium"
                  style={{ color: theme.colors.onSurfaceVariant }}
                >
                  looks online first, uses server lyrics as backup.
                </Text>
              </View>
              <RadioButton.Android value="online_first" />
            </Pressable>
          </RadioButton.Group>

          <Text
            variant="bodySmall"
            style={{ color: theme.colors.outline, marginTop: spacing.xs }}
          >
            {
              "online lookups send the track's title, artist, album and duration to lrclib.net."
            }
          </Text>
        </Surface>

        <Surface
          elevation={0}
          style={[
            settingsStyles.sectionCard,
            { backgroundColor: theme.colors.surfaceContainerHighest },
          ]}
        >
          <Text variant="titleMedium" accessibilityRole="header">diagnostics</Text>
          <Text
            variant="bodyMedium"
            style={{ color: theme.colors.onSurfaceVariant }}
          >
            inspect or export recent events, network diagnostics, and errors
          </Text>
          <Button
            mode="outlined"
            icon="text-box-search-outline"
            onPress={() => router.push("/event-log" as Href)}
            accessibilityLabel="view event log"
            testID="settings-view-event-log"
          >
            view event log
          </Button>
          <Button
            mode="outlined"
            icon="export-variant"
            onPress={handleExportLogs}
            loading={exportingLogs}
            disabled={exportingLogs}
            accessibilityLabel="export debug logs"
            testID="settings-export-debug-logs"
          >
            export debug logs
          </Button>
        </Surface>

        <Surface
          elevation={0}
          style={[
            settingsStyles.sectionCard,
            { backgroundColor: theme.colors.surfaceContainerHighest },
          ]}
        >
          <Text variant="titleMedium">account</Text>

          <Button
            mode="outlined"
            onPress={handleLogout}
            loading={loggingOut}
            disabled={loggingOut}
            textColor={theme.colors.error}
            style={{ borderColor: theme.colors.error }}
          >
            log out
          </Button>
        </Surface>

        <Button
          mode="outlined"
          icon="history"
          onPress={() => setChangelogVisible(true)}
          accessibilityLabel={`view changelog, version ${APP_VERSION} (${APP_VERSION_CODE})`}
          style={{
            alignSelf: "center",
            borderRadius: 20,
            borderColor: theme.colors.outlineVariant,
            marginTop: spacing.xs,
          }}
          textColor={theme.colors.onSurfaceVariant}
        >
          {`version ${APP_VERSION} (${APP_VERSION_CODE}) • changelog`}
        </Button>

        <ChangelogModal
          visible={changelogVisible}
          onDismiss={() => setChangelogVisible(false)}
        />

        <ConfirmDialog
          visible={confirmDialog !== null}
          title={confirmDialog?.title ?? ""}
          message={confirmDialog?.message ?? ""}
          confirmLabel={confirmDialog?.confirmLabel}
          destructive={confirmDialog?.destructive}
          onCancel={() => setConfirmDialog(null)}
          onConfirm={() => {
            const action = confirmDialog?.onConfirm;
            setConfirmDialog(null);
            action?.();
          }}
        />

        <Portal>
          <Dialog
            visible={fontDialogVisible}
            onDismiss={() => setFontDialogVisible(false)}
          >
            <Dialog.Title>font family</Dialog.Title>
            <Dialog.Content>
              <RadioButton.Group
                onValueChange={(val) =>
                  handleFontFamilyChange(val as FontFamilyKey)
                }
                value={fontFamily}
              >
                {FONT_FAMILY_OPTIONS.map((option) => (
                  <Pressable
                    key={option.key}
                    onPress={() => handleFontFamilyChange(option.key)}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingVertical: spacing.xs,
                    }}
                    accessibilityRole="radio"
                    accessibilityLabel={option.label}
                  >
                    <Text
                      variant="bodyLarge"
                      style={
                        option.regular
                          ? { fontFamily: option.regular }
                          : undefined
                      }
                    >
                      {option.label}
                    </Text>
                    <RadioButton.Android value={option.key} />
                  </Pressable>
                ))}
              </RadioButton.Group>
            </Dialog.Content>
            <Dialog.Actions>
              <Button onPress={() => setFontDialogVisible(false)}>
                cancel
              </Button>
            </Dialog.Actions>
          </Dialog>
        </Portal>
      </ScrollView>
    </Surface>
  );
}
