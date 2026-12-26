import { Platform } from "react-native";

import {
  getStorageBasePaths,
  measureStorageAsync,
  type DataDirEntry,
  type DeviceStorageStats,
  type FilesDirEntry,
  type PathStorageStat,
  type SystemStorageStats,
} from "@/modules/storage-stats";
import { getAllSongCacheEntries } from "@/services/db";
import { logWarning } from "@/services/eventLog";

export interface StorageBreakdownCategory {
  id:
    | "app_data"
    | "manual_cache"
    | "auto_cache"
    | "artwork"
    | "temp_and_legacy"
    | "others";
  label: string;
  subtitle?: string;
  bytes: number;
  count?: number;
}

export interface StorageBreakdownDevDiagnostics {
  systemStats: SystemStorageStats | null;
  deviceStats: DeviceStorageStats | null;
  pathStats: Record<string, PathStorageStat>;
  rawResidualBytes: number | null;
  dbRowsWithMissingFiles: number;
  diskFilesNotInIndex: number;
  tmpFileCounts: {
    manualCache: number;
    autoCache: number;
    coverCache: number;
    cacheDir: number;
  };
  filesDirEntries: FilesDirEntry[];
  dataDirEntries: DataDirEntry[];
  cacheGapBytes: number | null;
  codeCacheBytes: number;
  unexplainedCacheGapBytes: number | null;
  dirInodeBytes: number;
  dirInodeCount: number;
}

export interface StorageBreakdownSnapshot {
  totalBytes: number;
  appInstallBytes: number | null;
  systemStats: SystemStorageStats | null;
  deviceStats: DeviceStorageStats | null;
  categories: StorageBreakdownCategory[];
  devDiagnostics?: StorageBreakdownDevDiagnostics;
}

let cachedSnapshot: StorageBreakdownSnapshot | null = null;

export function getCachedStorageBreakdown(): StorageBreakdownSnapshot | null {
  return cachedSnapshot;
}

function stripFilePrefix(uriOrPath: string): string {
  return uriOrPath.startsWith("file://")
    ? uriOrPath.slice("file://".length)
    : uriOrPath;
}

function formatDevDiagnosticsText(diag: StorageBreakdownDevDiagnostics): string {
  const lines = [
    `system: app=${diag.systemStats?.appBytes ?? "null"}, data=${diag.systemStats?.dataBytes ?? "null"}, cache=${diag.systemStats?.cacheBytes ?? "null"}`,
    `device: total=${diag.deviceStats?.totalBytes ?? "null"}, avail=${diag.deviceStats?.availableBytes ?? "null"}`,
    `residual: ${diag.rawResidualBytes ?? "null"} bytes`,
    `dir_inodes: ${diag.dirInodeBytes} b (${diag.dirInodeCount} dirs)`,
    `cache_gap (system.cacheBytes - cacheDir): ${diag.cacheGapBytes ?? "null"} b (code_cache=${diag.codeCacheBytes} b, remaining=${diag.unexplainedCacheGapBytes ?? "null"} b)`,
    `db-vs-disk: missing_files=${diag.dbRowsWithMissingFiles}, unindexed_files=${diag.diskFilesNotInIndex}`,
    `tmp_files: manual=${diag.tmpFileCounts.manualCache}, auto=${diag.tmpFileCounts.autoCache}, cover=${diag.tmpFileCounts.coverCache}, cache=${diag.tmpFileCounts.cacheDir}`,
    "filesDir entries:",
    ...diag.filesDirEntries.map(
      (e) =>
        `  ${e.name} [${e.type}]: alloc=${e.allocatedBytes} b, apparent=${e.apparentBytes} b`,
    ),
    "dataDir entries:",
    ...diag.dataDirEntries.map(
      (e) => `  ${e.name} [${e.type}]: alloc=${e.allocatedBytes} b`,
    ),
    "measured paths:",
    ...Object.entries(diag.pathStats).map(
      ([path, stat]) =>
        `  ${path.split("/").slice(-2).join("/")}: ${stat.bytes} b (${stat.fileCount} files, exists=${stat.exists})`,
    ),
  ];
  return lines.join("\n");
}

function getStat(
  paths: Record<string, PathStorageStat>,
  key: string,
): PathStorageStat {
  return paths[key] ?? { bytes: 0, fileCount: 0, exists: false };
}

export async function measureStorageBreakdown(): Promise<StorageBreakdownSnapshot | null> {
  if (Platform.OS !== "android") {
    return null;
  }

  const base = getStorageBasePaths();
  if (!base || !base.filesDir || !base.cacheDir || !base.dataDir) {
    return null;
  }

  const filesDir = base.filesDir;
  const sqliteDir = base.sqliteDir || `${filesDir}/SQLite`;
  const sharedPrefsDir = `${base.dataDir}/shared_prefs`;
  const manualCacheDir = `${filesDir}/manual-cache`;
  const autoCacheDir = `${filesDir}/auto-cache`;
  const coverCacheDir = `${filesDir}/cover-cache`;
  const cacheDir = base.cacheDir;
  const glideCacheDir = `${cacheDir}/image_manager_disk_cache`;
  const legacyOfflineDir = `${base.dataDir}/app_flutter/offline`;

  const pathList = [
    filesDir,
    sqliteDir,
    sharedPrefsDir,
    manualCacheDir,
    autoCacheDir,
    coverCacheDir,
    cacheDir,
    glideCacheDir,
    legacyOfflineDir,
  ];

  const measurement = await measureStorageAsync(pathList, __DEV__);
  if (!measurement) {
    return null;
  }

  const filesStat = getStat(measurement.paths, filesDir);
  const sqliteStat = getStat(measurement.paths, sqliteDir);
  const sharedPrefsStat = getStat(measurement.paths, sharedPrefsDir);
  const manualStat = getStat(measurement.paths, manualCacheDir);
  const autoStat = getStat(measurement.paths, autoCacheDir);
  const coverStat = getStat(measurement.paths, coverCacheDir);
  const cacheStat = getStat(measurement.paths, cacheDir);
  const glideStat = getStat(measurement.paths, glideCacheDir);
  const legacyStat = getStat(measurement.paths, legacyOfflineDir);

  const otherFilesDirBytes = Math.max(
    0,
    filesStat.bytes -
      sqliteStat.bytes -
      manualStat.bytes -
      autoStat.bytes -
      coverStat.bytes,
  );

  const appDataBytes =
    sqliteStat.bytes + sharedPrefsStat.bytes + otherFilesDirBytes;
  const manualCacheBytes = manualStat.bytes;
  const autoCacheBytes = autoStat.bytes;
  const artworkBytes = coverStat.bytes + glideStat.bytes;
  const cacheRemainderBytes = Math.max(0, cacheStat.bytes - glideStat.bytes);
  const legacyBytes = legacyStat.exists ? legacyStat.bytes : 0;
  const tempAndLegacyBytes = cacheRemainderBytes + legacyBytes;

  const measuredSum =
    appDataBytes +
    manualCacheBytes +
    autoCacheBytes +
    artworkBytes +
    tempAndLegacyBytes;

  const categories: StorageBreakdownCategory[] = [
    {
      id: "app_data",
      label: "app data",
      bytes: appDataBytes,
    },
    {
      id: "manual_cache",
      label: "available offline tracks",
      bytes: manualCacheBytes,
      count: manualStat.fileCount,
    },
    {
      id: "auto_cache",
      label: "temporarily available offline tracks",
      bytes: autoCacheBytes,
      count: autoStat.fileCount,
    },
    {
      id: "artwork",
      label: "artwork",
      bytes: artworkBytes,
    },
    {
      id: "temp_and_legacy",
      label: "temporary files",
      subtitle: "safe to remove",
      bytes: tempAndLegacyBytes,
    },
  ];

  let rawResidualBytes: number | null = null;
  if (measurement.systemStats) {
    rawResidualBytes = measurement.systemStats.dataBytes - measuredSum;
    if (rawResidualBytes < 0) {
      console.warn(
        `[storageBreakdown] negative residual (${rawResidualBytes} bytes): system dataBytes=${measurement.systemStats.dataBytes}, measuredSum=${measuredSum}`,
      );
      logWarning("storage", "negative storage residual measured", {
        rawResidualBytes,
        systemDataBytes: measurement.systemStats.dataBytes,
        measuredSum,
      });
    }
    categories.push({
      id: "others",
      label: "others",
      bytes: Math.max(0, rawResidualBytes),
    });
  }

  const totalBytes = measurement.systemStats
    ? measurement.systemStats.appBytes + measurement.systemStats.dataBytes
    : measuredSum;

  let devDiagnostics: StorageBreakdownDevDiagnostics | undefined;
  if (__DEV__ && measurement.devDiagnostics) {
    const entries = getAllSongCacheEntries();
    const diskSet = new Set<string>([
      ...measurement.devDiagnostics.manualCacheFiles,
      ...measurement.devDiagnostics.autoCacheFiles,
    ]);
    const indexedPaths = new Set<string>();
    let dbRowsWithMissingFiles = 0;

    for (const row of entries.values()) {
      const normalized = stripFilePrefix(row.filePath);
      indexedPaths.add(normalized);
      if (!diskSet.has(normalized)) {
        dbRowsWithMissingFiles += 1;
      }
    }

    let diskFilesNotInIndex = 0;
    for (const diskPath of diskSet) {
      if (!indexedPaths.has(diskPath)) {
        diskFilesNotInIndex += 1;
      }
    }

    const codeCacheEntry = measurement.devDiagnostics.dataDirEntries.find(
      (entry) => entry.name === "code_cache",
    );
    const codeCacheBytes = codeCacheEntry?.allocatedBytes ?? 0;
    const cacheGapBytes = measurement.systemStats
      ? measurement.systemStats.cacheBytes - cacheStat.bytes
      : null;
    const unexplainedCacheGapBytes =
      cacheGapBytes !== null ? cacheGapBytes - codeCacheBytes : null;

    devDiagnostics = {
      systemStats: measurement.systemStats,
      deviceStats: measurement.deviceStats,
      pathStats: measurement.paths,
      rawResidualBytes,
      dbRowsWithMissingFiles,
      diskFilesNotInIndex,
      tmpFileCounts: measurement.devDiagnostics.tmpFileCounts,
      filesDirEntries: measurement.devDiagnostics.filesDirEntries,
      dataDirEntries: measurement.devDiagnostics.dataDirEntries,
      cacheGapBytes,
      codeCacheBytes,
      unexplainedCacheGapBytes,
      dirInodeBytes: measurement.devDiagnostics.dirInodeBytes,
      dirInodeCount: measurement.devDiagnostics.dirInodeCount,
    };

    console.log(`[storage]\n${formatDevDiagnosticsText(devDiagnostics)}`);
  }

  const snapshot: StorageBreakdownSnapshot = {
    totalBytes,
    appInstallBytes: measurement.systemStats
      ? measurement.systemStats.appBytes
      : null,
    systemStats: measurement.systemStats,
    deviceStats: measurement.deviceStats,
    categories,
    devDiagnostics,
  };

  cachedSnapshot = snapshot;
  return snapshot;
}
