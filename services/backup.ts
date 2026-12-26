import * as DocumentPicker from "expo-document-picker";
import { Directory, File } from "expo-file-system";
import { readAsStringAsync, StorageAccessFramework } from "expo-file-system/legacy";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import { HOME_SECTIONS } from "@/components/home";
import {
  getAutoCacheEnabled,
  getAutoCacheMaxBytes,
  getDownloadWifiOnlySetting,
  getHapticsEnabled,
  getKeepPlayingOnAppDismissed,
  getScrobbleMinDuration,
  getScrobbleMinPercent,
  getSyncMeta,
} from "@/services/db";
import { logError, logInfo } from "@/services/eventLog";
import {
  FONT_FAMILY_OPTIONS,
  getFontFamily,
} from "@/services/fontFamily";
import { getLyricsMode } from "@/services/lyrics";
import {
  BackupData,
  BackupSettings,
  FontFamilyKey,
  HomeSectionConfig,
  ServerUrlItem,
} from "@/types";
import {
  APP_IDENTIFIER_FOR_PROFILE_EXPORT,
  BACKUP_VERSION,
  FILE_NAME_FOR_PROFILE_EXPORT,
} from "@/utils/constants";

export interface ExportResult {
  success: boolean;
  cancelled?: boolean;
  error?: string;
}

export function formatExportDate(date: Date = new Date()): string {
  const iso = date.toISOString();
  return iso.replace("Z", "") + "000";
}

export async function createBackupData(): Promise<BackupData> {
  const serverUrl = await SecureStore.getItemAsync("serverUrl");
  const username = await SecureStore.getItemAsync("username");
  const password = await SecureStore.getItemAsync("password");
  const stopPlaybackStr = getSyncMeta("stop_playback_on_task_removed");
  const homeSectionsStr = getSyncMeta("home_sections");

  const keepPlaying = getKeepPlayingOnAppDismissed();
  const stopPlayback =
    stopPlaybackStr !== null ? stopPlaybackStr === "true" : !keepPlaying;

  let homeSections: HomeSectionConfig[] | undefined;
  if (homeSectionsStr) {
    try {
      const parsed = JSON.parse(homeSectionsStr);
      if (Array.isArray(parsed)) {
        homeSections = parsed;
      }
    } catch (error) {
      console.error("failed to parse home_sections during backup export:", error);
    }
  }
  if (!homeSections) {
    homeSections = HOME_SECTIONS.map((section) => ({
      id: section.id,
      visible: true,
    }));
  }

  const serverUrlsStr = await SecureStore.getItemAsync("serverUrls");
  let serverUrls: ServerUrlItem[] | undefined;
  if (serverUrlsStr) {
    try {
      const parsed = JSON.parse(serverUrlsStr);
      if (Array.isArray(parsed) && parsed.length > 0) {
        serverUrls = parsed;
      }
    } catch (error) {
      console.error("failed to parse serverUrls during backup export:", error);
    }
  }

  return {
    app_identifier: APP_IDENTIFIER_FOR_PROFILE_EXPORT,
    server_url: serverUrl ?? "",
    ...(serverUrls ? { server_urls: serverUrls } : {}),
    username: username ?? "",
    password: password ?? "",
    settings: {
      auto_cache_enabled: getAutoCacheEnabled(),
      auto_cache_max_bytes: getAutoCacheMaxBytes(),
      scrobble_min_duration: getScrobbleMinDuration(),
      scrobble_min_percent: getScrobbleMinPercent(),
      keep_playing_on_app_dismissed: keepPlaying,
      lyrics_mode: getLyricsMode(),
      haptics_enabled: getHapticsEnabled(),
      download_wifi_only: getDownloadWifiOnlySetting(),
      font_family: getFontFamily(),
    },
    stop_playback_on_task_removed: stopPlayback,
    home_sections: homeSections,
    export_date: formatExportDate(),
    version: BACKUP_VERSION,
  };
}

export async function exportBackupToFile(): Promise<ExportResult> {
  try {
    const backupData = await createBackupData();
    const jsonString = JSON.stringify(backupData, null, 2);

    if (Platform.OS === "android") {
      try {
        const permissions =
          await StorageAccessFramework.requestDirectoryPermissionsAsync();
        if (!permissions.granted) {
          return { success: false, cancelled: true };
        }

        const fileUri = await StorageAccessFramework.createFileAsync(
          permissions.directoryUri,
          FILE_NAME_FOR_PROFILE_EXPORT,
          "application/json",
        );
        await StorageAccessFramework.writeAsStringAsync(fileUri, jsonString);
        return { success: true };
      } catch (safError: any) {
        const msg = safError?.message?.toLowerCase() || "";
        if (msg.includes("cancel")) {
          return { success: false, cancelled: true };
        }
      }
    }

    if (Directory?.pickDirectoryAsync) {
      const directory = await Directory.pickDirectoryAsync();
      const file = directory.createFile(
        `${FILE_NAME_FOR_PROFILE_EXPORT}.json`,
        "application/json",
      );
      file.write(jsonString);
      logInfo("backup", "profile backup exported");
      return { success: true };
    }

    return {
      success: false,
      error: "directory picker not supported on this platform",
    };
  } catch (error: any) {
    const msg = error?.message?.toLowerCase() || "";
    if (msg.includes("cancel")) {
      return { success: false, cancelled: true };
    }
    console.error("failed to export backup:", error);
    logError("backup", "failed to export profile backup", error);
    return {
      success: false,
      error: error?.message || "export failed",
    };
  }
}

export function parseProfileData(jsonString: string): BackupData {
  let data: any;
  try {
    data = JSON.parse(jsonString);
  } catch {
    throw new Error("invalid json format");
  }

  if (!data || typeof data !== "object") {
    throw new Error("invalid profile format");
  }

  if (data.app_identifier !== APP_IDENTIFIER_FOR_PROFILE_EXPORT) {
    throw new Error("invalid backup file identifier");
  }

  const server_url = data.server_url || data.serverUrl;
  const username = data.username;
  const password = data.password;

  if (!server_url || !username || !password) {
    throw new Error("missing required server credentials in profile");
  }

  let settings: BackupSettings | undefined;
  if (data.settings && typeof data.settings === "object") {
    settings = {
      auto_cache_enabled:
        typeof data.settings.auto_cache_enabled === "boolean"
          ? data.settings.auto_cache_enabled
          : undefined,
      auto_cache_max_bytes:
        typeof data.settings.auto_cache_max_bytes === "number"
          ? data.settings.auto_cache_max_bytes
          : undefined,
      scrobble_min_duration:
        typeof data.settings.scrobble_min_duration === "number"
          ? data.settings.scrobble_min_duration
          : undefined,
      scrobble_min_percent:
        typeof data.settings.scrobble_min_percent === "number"
          ? data.settings.scrobble_min_percent
          : undefined,
      keep_playing_on_app_dismissed:
        typeof data.settings.keep_playing_on_app_dismissed === "boolean"
          ? data.settings.keep_playing_on_app_dismissed
          : undefined,
      lyrics_mode:
        data.settings.lyrics_mode === "file_only" ||
        data.settings.lyrics_mode === "file_first" ||
        data.settings.lyrics_mode === "online_first"
          ? data.settings.lyrics_mode
          : undefined,
      haptics_enabled:
        typeof data.settings.haptics_enabled === "boolean"
          ? data.settings.haptics_enabled
          : undefined,
      download_wifi_only:
        typeof data.settings.download_wifi_only === "boolean"
          ? data.settings.download_wifi_only
          : undefined,
      font_family: FONT_FAMILY_OPTIONS.some(
        (opt) => opt.key === data.settings.font_family,
      )
        ? (data.settings.font_family as FontFamilyKey)
        : undefined,
    };
  }

  let server_urls: ServerUrlItem[] | undefined;
  if (Array.isArray(data.server_urls) && data.server_urls.length > 0) {
    server_urls = data.server_urls;
  } else if (
    Array.isArray(data.alternative_server_urls) &&
    data.alternative_server_urls.length > 0
  ) {
    server_urls = [
      { url: server_url, label: "server url" },
      ...data.alternative_server_urls.map((alt: string, i: number) => ({
        url: alt,
        label: `alternative url ${i + 1}`,
      })),
    ];
  }

  return {
    app_identifier: data.app_identifier,
    server_url,
    ...(server_urls ? { server_urls } : {}),
    username,
    password,
    settings,
    stop_playback_on_task_removed: data.stop_playback_on_task_removed,
    home_sections: Array.isArray(data.home_sections)
      ? data.home_sections
      : undefined,
    export_date: data.export_date || "",
    version: typeof data.version === "number" ? data.version : BACKUP_VERSION,
  };
}

export async function pickProfileFile(): Promise<BackupData | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ["application/json", "text/json", "*/*"],
    copyToCacheDirectory: true,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  let content = "";
  try {
    content = await readAsStringAsync(asset.uri);
  } catch {
    const file = new File(asset.uri);
    content = await file.text();
  }

  return parseProfileData(content);
}

