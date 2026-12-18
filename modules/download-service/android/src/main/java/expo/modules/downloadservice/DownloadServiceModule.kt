package expo.modules.downloadservice

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class DownloadServiceModule : Module() {
  companion object {
    private var instance: DownloadServiceModule? = null

    fun onCancelClicked() {
      instance?.sendEvent("onCancelDownload", emptyMap<String, Any>())
    }
  }

  private var networkCallback: ConnectivityManager.NetworkCallback? = null

  private fun getCurrentNetworkState(): Map<String, Any> {
    val context = appContext.reactContext ?: return mapOf(
      "isWifi" to true,
      "isConnected" to true,
      "transport" to "wifi",
    )
    val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
      ?: return mapOf(
        "isWifi" to true,
        "isConnected" to true,
        "transport" to "wifi",
      )
    val activeNetwork = cm.activeNetwork ?: return mapOf(
      "isWifi" to false,
      "isConnected" to false,
      "transport" to "none",
    )
    val caps = cm.getNetworkCapabilities(activeNetwork) ?: return mapOf(
      "isWifi" to false,
      "isConnected" to false,
      "transport" to "none",
    )

    val isWifi = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
    val isCellular = caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
    val isOther =
      caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ||
        caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
    val isConnected =
      isWifi ||
        isCellular ||
        isOther ||
        caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)

    val transport = when {
      isWifi -> "wifi"
      isCellular -> "cellular"
      isConnected -> "other"
      else -> "none"
    }

    return mapOf(
      "isWifi" to isWifi,
      "isConnected" to isConnected,
      "transport" to transport,
    )
  }

  private fun checkIsWifiConnected(): Boolean {
    return getCurrentNetworkState()["isWifi"] as? Boolean ?: false
  }

  private fun registerNetworkCallback() {
    val context = appContext.reactContext ?: return
    val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
    if (networkCallback != null) return

    val callback = object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(network: Network) {
        notifyNetworkState()
      }

      override fun onLost(network: Network) {
        notifyNetworkState()
      }

      override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) {
        notifyNetworkState()
      }
    }

    try {
      val request = NetworkRequest.Builder().build()
      cm.registerNetworkCallback(request, callback)
      networkCallback = callback
    } catch (_: Exception) {}
  }

  private fun unregisterNetworkCallback() {
    val context = appContext.reactContext ?: return
    val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
    try {
      networkCallback?.let { cm.unregisterNetworkCallback(it) }
    } catch (_: Exception) {}
    networkCallback = null
  }

  private fun notifyNetworkState() {
    instance?.sendEvent("onNetworkChanged", getCurrentNetworkState())
  }

  override fun definition() = ModuleDefinition {
    Name("DownloadService")

    Events("onCancelDownload", "onNetworkChanged")

    OnCreate {
      instance = this@DownloadServiceModule
      registerNetworkCallback()
    }

    OnDestroy {
      unregisterNetworkCallback()
      if (instance == this@DownloadServiceModule) {
        instance = null
      }
    }

    Function("isWifiConnected") {
      checkIsWifiConnected()
    }

    Function("getNetworkState") {
      getCurrentNetworkState()
    }

    Function("startForegroundService") { title: String, text: String, progress: Int, max: Int ->
      val context = appContext.reactContext ?: return@Function false
      val intent = Intent(context, DownloadService::class.java).apply {
        action = DownloadService.ACTION_START
        putExtra(DownloadService.EXTRA_TITLE, title)
        putExtra(DownloadService.EXTRA_TEXT, text)
        putExtra(DownloadService.EXTRA_PROGRESS, progress)
        putExtra(DownloadService.EXTRA_MAX, max)
      }
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
        true
      } catch (_: Exception) {
        false
      }
    }

    Function("updateProgress") { title: String, text: String, progress: Int, max: Int ->
      val context = appContext.reactContext ?: return@Function false
      val intent = Intent(context, DownloadService::class.java).apply {
        action = DownloadService.ACTION_UPDATE
        putExtra(DownloadService.EXTRA_TITLE, title)
        putExtra(DownloadService.EXTRA_TEXT, text)
        putExtra(DownloadService.EXTRA_PROGRESS, progress)
        putExtra(DownloadService.EXTRA_MAX, max)
      }
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
        true
      } catch (_: Exception) {
        false
      }
    }

    Function("stopForegroundService") {
      val context = appContext.reactContext ?: return@Function false
      val intent = Intent(context, DownloadService::class.java).apply {
        action = DownloadService.ACTION_STOP
      }
      try {
        context.startService(intent)
        true
      } catch (_: Exception) {
        false
      }
    }
  }
}
