import { NativeModule, requireNativeModule } from "expo";
import { Platform } from "react-native";

export interface SystemStorageStats {
  appBytes: number;
  dataBytes: number;
  cacheBytes: number;
}

export interface DeviceStorageStats {
  totalBytes: number;
  availableBytes: number;
}

export interface PathStorageStat {
  bytes: number;
  fileCount: number;
  exists: boolean;
}

export interface FilesDirEntry {
  name: string;
  type: "file" | "dir" | "symlink" | "other";
  allocatedBytes: number;
  apparentBytes: number;
}

export interface DataDirEntry {
  name: string;
  type: "file" | "dir" | "symlink" | "other";
  allocatedBytes: number;
}

export interface DevStorageDiagnostics {
  manualCacheFiles: string[];
  autoCacheFiles: string[];
  tmpFileCounts: {
    manualCache: number;
    autoCache: number;
    coverCache: number;
    cacheDir: number;
  };
  filesDirEntries: FilesDirEntry[];
  dataDirEntries: DataDirEntry[];
  dirInodeBytes: number;
  dirInodeCount: number;
}

export interface NativeStorageMeasurement {
  systemStats: SystemStorageStats | null;
  deviceStats: DeviceStorageStats | null;
  paths: Record<string, PathStorageStat>;
  devDiagnostics?: DevStorageDiagnostics;
}

declare class StorageStatsNativeModule extends NativeModule {
  readonly filesDir: string;
  readonly cacheDir: string;
  readonly dataDir: string;
  readonly sqliteDir: string;
  measureStorageAsync(
    paths: string[],
    includeDevDiagnostics: boolean,
  ): Promise<NativeStorageMeasurement>;
}

let StorageStats: StorageStatsNativeModule | null = null;

if (Platform.OS === "android") {
  try {
    StorageStats = requireNativeModule<StorageStatsNativeModule>("StorageStats");
  } catch {
    StorageStats = null;
  }
}

export function getStorageBasePaths(): {
  filesDir: string;
  cacheDir: string;
  dataDir: string;
  sqliteDir: string;
} | null {
  if (Platform.OS !== "android" || !StorageStats) {
    return null;
  }
  return {
    filesDir: StorageStats.filesDir,
    cacheDir: StorageStats.cacheDir,
    dataDir: StorageStats.dataDir,
    sqliteDir: StorageStats.sqliteDir,
  };
}

export async function measureStorageAsync(
  paths: string[],
  includeDevDiagnostics: boolean = false,
): Promise<NativeStorageMeasurement | null> {
  if (Platform.OS !== "android" || !StorageStats) {
    return null;
  }
  return await StorageStats.measureStorageAsync(paths, includeDevDiagnostics);
}

export default StorageStats;
