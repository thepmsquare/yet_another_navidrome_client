package expo.modules.storagestats

import android.app.usage.StorageStatsManager
import android.content.Context
import android.os.Build
import android.os.Environment
import android.os.Process
import android.os.StatFs
import android.os.storage.StorageManager
import android.system.Os
import android.system.OsConstants
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.io.File

class StorageStatsModule : Module() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

  override fun definition() = ModuleDefinition {
    Name("StorageStats")

    Constants {
      val context = appContext.reactContext
      val filesDir = context?.filesDir?.absolutePath ?: ""
      val cacheDir = context?.cacheDir?.absolutePath ?: ""
      val dataDir = context?.applicationInfo?.dataDir ?: ""
      val sqliteDir = if (filesDir.isNotEmpty()) File(filesDir, "SQLite").absolutePath else ""
      mapOf(
        "filesDir" to filesDir,
        "cacheDir" to cacheDir,
        "dataDir" to dataDir,
        "sqliteDir" to sqliteDir
      )
    }

    OnDestroy {
      scope.cancel()
    }

    AsyncFunction("measureStorageAsync") { paths: List<String>, includeDevDiagnostics: Boolean, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.reject("ERR_NO_CONTEXT", "React context is unavailable", null)
        return@AsyncFunction
      }

      scope.launch {
        try {
          val systemStats = querySystemStats(context)
          val deviceStats = queryDeviceStats()
          val pathStats = mutableMapOf<String, Map<String, Any>>()

          for (rawPath in paths) {
            val cleanPath = normalizePath(rawPath)
            pathStats[rawPath] = measurePath(File(cleanPath))
          }

          val devDiagnostics = if (includeDevDiagnostics) {
            collectDevDiagnostics(context)
          } else {
            null
          }

          val result = mutableMapOf<String, Any?>(
            "systemStats" to systemStats,
            "deviceStats" to deviceStats,
            "paths" to pathStats
          )
          if (devDiagnostics != null) {
            result["devDiagnostics"] = devDiagnostics
          }

          promise.resolve(result)
        } catch (e: Exception) {
          promise.reject("ERR_STORAGE_MEASURE", e.message ?: "Failed to measure storage", e)
        }
      }
    }
  }

  private fun normalizePath(rawPath: String): String {
    return if (rawPath.startsWith("file://")) {
      rawPath.removePrefix("file://")
    } else {
      rawPath
    }
  }

  private fun querySystemStats(context: Context): Map<String, Double>? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      return null
    }
    return try {
      val storageStatsManager =
        context.getSystemService(Context.STORAGE_STATS_SERVICE) as? StorageStatsManager
          ?: return null
      val storageManager =
        context.getSystemService(Context.STORAGE_SERVICE) as? StorageManager

      val uuid = try {
        storageManager?.getUuidForPath(context.filesDir) ?: StorageManager.UUID_DEFAULT
      } catch (_: Exception) {
        StorageManager.UUID_DEFAULT
      }

      val stats = storageStatsManager.queryStatsForPackage(
        uuid,
        context.packageName,
        Process.myUserHandle()
      )
      mapOf(
        "appBytes" to stats.appBytes.toDouble(),
        "dataBytes" to stats.dataBytes.toDouble(),
        "cacheBytes" to stats.cacheBytes.toDouble()
      )
    } catch (_: Exception) {
      null
    }
  }

  private fun queryDeviceStats(): Map<String, Double>? {
    return try {
      val statFs = StatFs(Environment.getDataDirectory().absolutePath)
      mapOf(
        "totalBytes" to statFs.totalBytes.toDouble(),
        "availableBytes" to statFs.availableBytes.toDouble()
      )
    } catch (_: Exception) {
      null
    }
  }

  private fun measurePath(root: File): Map<String, Any> {
    val rootStat = try {
      Os.lstat(root.absolutePath)
    } catch (_: Exception) {
      return mapOf(
        "bytes" to 0.0,
        "fileCount" to 0,
        "exists" to false
      )
    }

    if (OsConstants.S_ISLNK(rootStat.st_mode)) {
      return mapOf(
        "bytes" to 0.0,
        "fileCount" to 0,
        "exists" to true
      )
    }

    if (OsConstants.S_ISREG(rootStat.st_mode)) {
      return mapOf(
        "bytes" to (rootStat.st_blocks * 512.0),
        "fileCount" to 1,
        "exists" to true
      )
    }

    if (!OsConstants.S_ISDIR(rootStat.st_mode)) {
      return mapOf(
        "bytes" to 0.0,
        "fileCount" to 0,
        "exists" to true
      )
    }

    var totalBytes = 0.0
    var fileCount = 0
    val stack = ArrayDeque<File>()
    stack.addLast(root)

    while (stack.isNotEmpty()) {
      val current = stack.removeLast()
      val children = current.listFiles() ?: continue
      for (child in children) {
        val stat = try {
          Os.lstat(child.absolutePath)
        } catch (_: Exception) {
          continue
        }

        if (OsConstants.S_ISLNK(stat.st_mode)) {
          continue
        }

        if (OsConstants.S_ISREG(stat.st_mode)) {
          totalBytes += stat.st_blocks * 512.0
          fileCount += 1
        } else if (OsConstants.S_ISDIR(stat.st_mode)) {
          stack.addLast(child)
        }
      }
    }

    return mapOf(
      "bytes" to totalBytes,
      "fileCount" to fileCount,
      "exists" to true
    )
  }

  private fun collectDevDiagnostics(context: Context): Map<String, Any> {
    val manualDir = File(context.filesDir, "manual-cache")
    val autoDir = File(context.filesDir, "auto-cache")
    val coverDir = File(context.filesDir, "cover-cache")
    val cacheDir = context.cacheDir

    val manualFiles = mutableListOf<String>()
    var manualTmpCount = 0
    if (manualDir.exists() && manualDir.isDirectory) {
      manualDir.listFiles()?.forEach { f ->
        if (f.isFile) {
          if (f.name.endsWith(".tmp")) {
            manualTmpCount += 1
          } else {
            manualFiles.add(f.absolutePath)
          }
        }
      }
    }

    val autoFiles = mutableListOf<String>()
    var autoTmpCount = 0
    if (autoDir.exists() && autoDir.isDirectory) {
      autoDir.listFiles()?.forEach { f ->
        if (f.isFile) {
          if (f.name.endsWith(".tmp")) {
            autoTmpCount += 1
          } else {
            autoFiles.add(f.absolutePath)
          }
        }
      }
    }

    var coverTmpCount = 0
    if (coverDir.exists() && coverDir.isDirectory) {
      coverDir.listFiles()?.forEach { f ->
        if (f.isFile && f.name.endsWith(".tmp")) {
          coverTmpCount += 1
        }
      }
    }

    val cacheTmpCount = countTmpFilesRecursive(cacheDir)

    val filesDirEntries = listDirectEntriesWithApparent(context.filesDir)
    val dataDir = File(context.applicationInfo.dataDir)
    val dataDirEntries = listDirectEntriesAllocatedOnly(dataDir)
    val dirInodeStats = measureDirectoryInodes(dataDir)

    return mapOf(
      "manualCacheFiles" to manualFiles,
      "autoCacheFiles" to autoFiles,
      "tmpFileCounts" to mapOf(
        "manualCache" to manualTmpCount,
        "autoCache" to autoTmpCount,
        "coverCache" to coverTmpCount,
        "cacheDir" to cacheTmpCount
      ),
      "filesDirEntries" to filesDirEntries,
      "dataDirEntries" to dataDirEntries,
      "dirInodeBytes" to dirInodeStats.first,
      "dirInodeCount" to dirInodeStats.second
    )
  }

  private fun listDirectEntriesWithApparent(dir: File): List<Map<String, Any>> {
    val children = dir.listFiles() ?: return emptyList()
    val entries = mutableListOf<Map<String, Any>>()
    for (child in children) {
      val stat = try {
        Os.lstat(child.absolutePath)
      } catch (_: Exception) {
        continue
      }
      val type = when {
        OsConstants.S_ISLNK(stat.st_mode) -> "symlink"
        OsConstants.S_ISDIR(stat.st_mode) -> "dir"
        OsConstants.S_ISREG(stat.st_mode) -> "file"
        else -> "other"
      }
      val allocatedBytes: Double
      val apparentBytes: Double
      when (type) {
        "file" -> {
          allocatedBytes = stat.st_blocks * 512.0
          apparentBytes = stat.st_size.toDouble()
        }
        "dir" -> {
          val measured = measurePathAllocatedAndApparent(child)
          allocatedBytes = measured.first
          apparentBytes = measured.second
        }
        else -> {
          allocatedBytes = 0.0
          apparentBytes = 0.0
        }
      }
      entries.add(
        mapOf(
          "name" to child.name,
          "type" to type,
          "allocatedBytes" to allocatedBytes,
          "apparentBytes" to apparentBytes
        )
      )
    }
    return entries.sortedByDescending { it["allocatedBytes"] as Double }
  }

  private fun listDirectEntriesAllocatedOnly(dir: File): List<Map<String, Any>> {
    val children = dir.listFiles() ?: return emptyList()
    val entries = mutableListOf<Map<String, Any>>()
    for (child in children) {
      val stat = try {
        Os.lstat(child.absolutePath)
      } catch (_: Exception) {
        continue
      }
      val type = when {
        OsConstants.S_ISLNK(stat.st_mode) -> "symlink"
        OsConstants.S_ISDIR(stat.st_mode) -> "dir"
        OsConstants.S_ISREG(stat.st_mode) -> "file"
        else -> "other"
      }
      val allocatedBytes = when (type) {
        "file" -> stat.st_blocks * 512.0
        "dir" -> (measurePath(child)["bytes"] as? Double) ?: 0.0
        else -> 0.0
      }
      entries.add(
        mapOf(
          "name" to child.name,
          "type" to type,
          "allocatedBytes" to allocatedBytes
        )
      )
    }
    return entries.sortedByDescending { it["allocatedBytes"] as Double }
  }

  private fun measurePathAllocatedAndApparent(root: File): Pair<Double, Double> {
    var allocated = 0.0
    var apparent = 0.0
    val stack = ArrayDeque<File>()
    stack.addLast(root)
    while (stack.isNotEmpty()) {
      val current = stack.removeLast()
      val children = current.listFiles() ?: continue
      for (child in children) {
        val stat = try {
          Os.lstat(child.absolutePath)
        } catch (_: Exception) {
          continue
        }
        if (OsConstants.S_ISLNK(stat.st_mode)) continue
        if (OsConstants.S_ISREG(stat.st_mode)) {
          allocated += stat.st_blocks * 512.0
          apparent += stat.st_size.toDouble()
        } else if (OsConstants.S_ISDIR(stat.st_mode)) {
          stack.addLast(child)
        }
      }
    }
    return Pair(allocated, apparent)
  }

  private fun measureDirectoryInodes(root: File): Pair<Double, Int> {
    val rootStat = try {
      Os.lstat(root.absolutePath)
    } catch (_: Exception) {
      return Pair(0.0, 0)
    }
    if (OsConstants.S_ISLNK(rootStat.st_mode) || !OsConstants.S_ISDIR(rootStat.st_mode)) {
      return Pair(0.0, 0)
    }
    var inodeBytes = rootStat.st_blocks * 512.0
    var dirCount = 1
    val stack = ArrayDeque<File>()
    stack.addLast(root)
    while (stack.isNotEmpty()) {
      val current = stack.removeLast()
      val children = current.listFiles() ?: continue
      for (child in children) {
        val stat = try {
          Os.lstat(child.absolutePath)
        } catch (_: Exception) {
          continue
        }
        if (OsConstants.S_ISLNK(stat.st_mode)) continue
        if (OsConstants.S_ISDIR(stat.st_mode)) {
          inodeBytes += stat.st_blocks * 512.0
          dirCount += 1
          stack.addLast(child)
        }
      }
    }
    return Pair(inodeBytes, dirCount)
  }

  private fun countTmpFilesRecursive(root: File): Int {
    if (!root.exists() || !root.isDirectory) return 0
    var count = 0
    val stack = ArrayDeque<File>()
    stack.addLast(root)
    while (stack.isNotEmpty()) {
      val current = stack.removeLast()
      val children = current.listFiles() ?: continue
      for (child in children) {
        val stat = try {
          Os.lstat(child.absolutePath)
        } catch (_: Exception) {
          continue
        }
        if (OsConstants.S_ISLNK(stat.st_mode)) continue
        if (OsConstants.S_ISREG(stat.st_mode) && child.name.endsWith(".tmp")) {
          count += 1
        } else if (OsConstants.S_ISDIR(stat.st_mode)) {
          stack.addLast(child)
        }
      }
    }
    return count
  }
}
