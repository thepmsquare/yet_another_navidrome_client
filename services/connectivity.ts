import { AppState, type AppStateStatus } from "react-native";

import {
  addNetworkStateListener,
  getNetworkState,
  type NativeNetworkState,
  type NetworkTransport,
} from "@/modules/download-service";
import { ping, pingFastestServer } from "@/services/api";
import {
  getServerConnectionState,
  switchActiveServerUrl,
} from "@/services/connection";
import {
  getManualOfflineModeSetting,
  setManualOfflineModeSetting,
} from "@/services/db";

export type ConnectivityCheckTrigger =
  | "startup"
  | "foreground"
  | "network-change"
  | "error"
  | "manual";

export interface ConnectivityState {
  transport: NetworkTransport;
  isNetworkConnected: boolean;
  isServerReachable: boolean;
  manualOfflineMode: boolean;
  isEffectivelyOffline: boolean;
  isChecking: boolean;
  activeUrl: string | null;
  lastCheckedAt: number | null;
}

export const REACHABILITY_COOLDOWN_MS = 10_000;
export const PROBE_TIMEOUT_MS = 3_500;

type ConnectivityListener = (state: ConnectivityState) => void;

const listeners = new Set<ConnectivityListener>();

let state: ConnectivityState = {
  transport: "wifi",
  isNetworkConnected: true,
  isServerReachable: true,
  manualOfflineMode: false,
  isEffectivelyOffline: false,
  isChecking: false,
  activeUrl: null,
  lastCheckedAt: null,
};

let inFlightCheck: Promise<boolean> | null = null;
let stopMonitorFn: (() => void) | null = null;

function computeEffectivelyOffline(
  manualOfflineMode: boolean,
  isServerReachable: boolean,
): boolean {
  return manualOfflineMode || !isServerReachable;
}

function updateState(partial: Partial<ConnectivityState>): void {
  const nextManual =
    partial.manualOfflineMode !== undefined
      ? partial.manualOfflineMode
      : state.manualOfflineMode;
  const nextReachable =
    partial.isServerReachable !== undefined
      ? partial.isServerReachable
      : state.isServerReachable;

  const nextState: ConnectivityState = {
    ...state,
    ...partial,
    isEffectivelyOffline: computeEffectivelyOffline(nextManual, nextReachable),
  };

  const changed =
    nextState.transport !== state.transport ||
    nextState.isNetworkConnected !== state.isNetworkConnected ||
    nextState.isServerReachable !== state.isServerReachable ||
    nextState.manualOfflineMode !== state.manualOfflineMode ||
    nextState.isEffectivelyOffline !== state.isEffectivelyOffline ||
    nextState.isChecking !== state.isChecking ||
    nextState.activeUrl !== state.activeUrl ||
    nextState.lastCheckedAt !== state.lastCheckedAt;

  state = nextState;

  if (changed) {
    listeners.forEach((listener) => {
      try {
        listener(state);
      } catch (err) {
        console.error("connectivity listener error:", err);
      }
    });
  }
}

export function getConnectivityState(): ConnectivityState {
  return state;
}

export function subscribeConnectivity(
  listener: ConnectivityListener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function checkServerReachability(options?: {
  force?: boolean;
  trigger?: ConnectivityCheckTrigger;
}): Promise<boolean> {
  const force = options?.force ?? false;
  const trigger = options?.trigger ?? "manual";

  if (state.manualOfflineMode) {
    return false;
  }

  if (!state.isNetworkConnected || state.transport === "none") {
    updateState({
      isServerReachable: false,
      isChecking: false,
      lastCheckedAt: Date.now(),
    });
    return false;
  }

  if (inFlightCheck) {
    return inFlightCheck;
  }

  const now = Date.now();
  if (
    !force &&
    trigger !== "network-change" &&
    state.lastCheckedAt !== null &&
    now - state.lastCheckedAt < REACHABILITY_COOLDOWN_MS
  ) {
    return state.isServerReachable;
  }

  inFlightCheck = (async () => {
    updateState({ isChecking: true });
    try {
      const conn = await getServerConnectionState();
      const candidates = conn.serverUrls;
      const currentActiveUrl = conn.activeUrl;

      if (!currentActiveUrl && candidates.length === 0) {
        updateState({
          isServerReachable: false,
          activeUrl: null,
          lastCheckedAt: Date.now(),
        });
        return false;
      }

      // On network transport switches with multiple URLs, race all candidates
      // so we switch to a faster LAN URL when arriving home or remote URL when leaving.
      if (trigger === "network-change" && candidates.length > 1) {
        try {
          const fastest = await pingFastestServer(candidates, PROBE_TIMEOUT_MS);
          if (fastest.candidate.url !== currentActiveUrl) {
            await switchActiveServerUrl(
              fastest.candidate.url,
              fastest.candidate.label,
            );
          }
          updateState({
            isServerReachable: true,
            activeUrl: fastest.candidate.url,
            lastCheckedAt: Date.now(),
          });
          return true;
        } catch {
          updateState({
            isServerReachable: false,
            activeUrl: currentActiveUrl,
            lastCheckedAt: Date.now(),
          });
          return false;
        }
      }

      // Fast path: probe the active URL first.
      if (currentActiveUrl) {
        try {
          await ping(currentActiveUrl, PROBE_TIMEOUT_MS);
          updateState({
            isServerReachable: true,
            activeUrl: currentActiveUrl,
            lastCheckedAt: Date.now(),
          });
          return true;
        } catch {
          // Fall through to alternative URLs if available.
        }
      }

      const fallbacks = candidates.filter((c) => c.url !== currentActiveUrl);
      if (fallbacks.length > 0) {
        try {
          const fastest = await pingFastestServer(fallbacks, PROBE_TIMEOUT_MS);
          await switchActiveServerUrl(
            fastest.candidate.url,
            fastest.candidate.label,
          );
          updateState({
            isServerReachable: true,
            activeUrl: fastest.candidate.url,
            lastCheckedAt: Date.now(),
          });
          return true;
        } catch {
          // All candidates failed.
        }
      }

      updateState({
        isServerReachable: false,
        activeUrl: currentActiveUrl,
        lastCheckedAt: Date.now(),
      });
      return false;
    } catch {
      updateState({
        isServerReachable: false,
        lastCheckedAt: Date.now(),
      });
      return false;
    } finally {
      updateState({ isChecking: false });
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

export function setManualOfflineMode(enabled: boolean): void {
  try {
    setManualOfflineModeSetting(enabled);
  } catch {
    // ignore if db is unavailable
  }
  updateState({ manualOfflineMode: enabled });
  if (!enabled) {
    void checkServerReachability({ force: true, trigger: "manual" });
  }
}

export function reportServerSuccess(): void {
  if (state.manualOfflineMode) return;
  if (!state.isServerReachable) {
    updateState({
      isServerReachable: true,
      lastCheckedAt: Date.now(),
    });
  }
}

export function reportServerNetworkError(): void {
  if (state.manualOfflineMode) return;
  void checkServerReachability({ force: true, trigger: "error" });
}

function handleNativeNetworkChange(nativeState: NativeNetworkState): void {
  const prevConnected = state.isNetworkConnected;
  const prevTransport = state.transport;

  updateState({
    transport: nativeState.transport,
    isNetworkConnected: nativeState.isConnected,
    ...(nativeState.isConnected ? {} : { isServerReachable: false }),
  });

  if (!nativeState.isConnected) {
    return;
  }

  if (
    !prevConnected ||
    prevTransport !== nativeState.transport ||
    !state.isServerReachable
  ) {
    void checkServerReachability({ force: true, trigger: "network-change" });
  }
}

export function startConnectivityMonitor(): () => void {
  if (stopMonitorFn) {
    return stopMonitorFn;
  }

  let manualOfflineMode = false;
  try {
    manualOfflineMode = getManualOfflineModeSetting();
  } catch {
    manualOfflineMode = false;
  }
  const initialNative = getNetworkState();

  updateState({
    manualOfflineMode,
    transport: initialNative.transport,
    isNetworkConnected: initialNative.isConnected,
    isServerReachable: initialNative.isConnected,
  });

  const networkSub = addNetworkStateListener(handleNativeNetworkChange);

  let lastAppState: AppStateStatus = AppState.currentState;
  const appStateSub = AppState.addEventListener("change", (nextAppState) => {
    const cameToForeground =
      lastAppState !== "active" && nextAppState === "active";
    lastAppState = nextAppState;
    if (cameToForeground) {
      const latestNative = getNetworkState();
      updateState({
        transport: latestNative.transport,
        isNetworkConnected: latestNative.isConnected,
      });
      void checkServerReachability({ trigger: "foreground" });
    }
  });

  if (!manualOfflineMode) {
    void checkServerReachability({ force: true, trigger: "startup" });
  }

  stopMonitorFn = () => {
    networkSub.remove();
    appStateSub.remove();
    stopMonitorFn = null;
  };

  return stopMonitorFn;
}

export function _resetConnectivityForTesting(): void {
  if (stopMonitorFn) {
    stopMonitorFn();
  }
  inFlightCheck = null;
  listeners.clear();
  state = {
    transport: "wifi",
    isNetworkConnected: true,
    isServerReachable: true,
    manualOfflineMode: false,
    isEffectivelyOffline: false,
    isChecking: false,
    activeUrl: null,
    lastCheckedAt: null,
  };
}
