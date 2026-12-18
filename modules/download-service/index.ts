import { NativeModule, requireNativeModule } from "expo";

export type NetworkTransport = "wifi" | "cellular" | "other" | "none";

export interface NativeNetworkState {
  isWifi: boolean;
  isConnected: boolean;
  transport: NetworkTransport;
}

type DownloadServiceEvents = {
  onCancelDownload: () => void;
  onNetworkChanged: (event: NativeNetworkState) => void;
};

declare class DownloadServiceNativeModule extends NativeModule<DownloadServiceEvents> {
  startForegroundService(
    title: string,
    text: string,
    progress: number,
    max: number,
  ): boolean;
  updateProgress(
    title: string,
    text: string,
    progress: number,
    max: number,
  ): boolean;
  stopForegroundService(): boolean;
  isWifiConnected(): boolean;
  getNetworkState(): NativeNetworkState;
}

let DownloadService: DownloadServiceNativeModule | null = null;

try {
  DownloadService =
    requireNativeModule<DownloadServiceNativeModule>("DownloadService");
} catch {
  DownloadService = null;
}

export function startDownloadForegroundService(
  title: string,
  text: string,
  progress = 0,
  max = 100,
): boolean {
  if (!DownloadService) return false;
  try {
    return DownloadService.startForegroundService(title, text, progress, max);
  } catch (e) {
    console.error("failed to start download foreground service:", e);
    return false;
  }
}

export function updateDownloadProgress(
  title: string,
  text: string,
  progress: number,
  max = 100,
): boolean {
  if (!DownloadService) return false;
  try {
    return DownloadService.updateProgress(title, text, progress, max);
  } catch (e) {
    console.error("failed to update download progress:", e);
    return false;
  }
}

export function stopDownloadForegroundService(): boolean {
  if (!DownloadService) return false;
  try {
    return DownloadService.stopForegroundService();
  } catch (e) {
    console.error("failed to stop download foreground service:", e);
    return false;
  }
}

export function addDownloadCancelListener(
  listener: () => void,
): { remove: () => void } {
  if (!DownloadService) {
    return { remove: () => {} };
  }
  return DownloadService.addListener("onCancelDownload", listener);
}

export function isWifiConnected(): boolean {
  if (!DownloadService) return true;
  try {
    return DownloadService.isWifiConnected();
  } catch (e) {
    console.error("failed to check wifi connection:", e);
    return true;
  }
}

export function getNetworkState(): NativeNetworkState {
  if (!DownloadService) {
    return { isWifi: true, isConnected: true, transport: "wifi" };
  }
  try {
    const state = DownloadService.getNetworkState();
    return {
      isWifi: Boolean(state?.isWifi),
      isConnected: Boolean(state?.isConnected ?? true),
      transport: state?.transport ?? (state?.isWifi ? "wifi" : "none"),
    };
  } catch {
    return { isWifi: true, isConnected: true, transport: "wifi" };
  }
}

export function addNetworkChangeListener(
  listener: (isWifi: boolean) => void,
): { remove: () => void } {
  if (!DownloadService) {
    return { remove: () => {} };
  }
  return DownloadService.addListener("onNetworkChanged", (event) => {
    listener(Boolean(event?.isWifi));
  });
}

export function addNetworkStateListener(
  listener: (state: NativeNetworkState) => void,
): { remove: () => void } {
  if (!DownloadService) {
    return { remove: () => {} };
  }
  return DownloadService.addListener("onNetworkChanged", (event) => {
    listener({
      isWifi: Boolean(event?.isWifi),
      isConnected: Boolean(event?.isConnected ?? true),
      transport: event?.transport ?? (event?.isWifi ? "wifi" : "none"),
    });
  });
}

export default DownloadService;
