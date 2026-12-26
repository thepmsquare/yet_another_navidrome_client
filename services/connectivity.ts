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
  subscribeServerConnectionChange,
  switchActiveServerUrl,
} from "@/services/connection";
import {
  getManualOfflineModeSetting,
  getPendingMutationsCount,
  getPendingScrobblesCount,
  setManualOfflineModeSetting,
} from "@/services/db";
import { logError, logInfo } from "@/services/eventLog";
import { syncPendingMutations } from "@/services/mutationQueue";
import { syncPendingScrobbles } from "@/services/scrobbleQueue";
import { showSnackbar } from "@/services/snackbar";

export type ConnectivityCheckTrigger =
  | "startup"
  | "foreground"
  | "network-change"
  | "config-change"
  | "recovery"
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
export const RECOVERY_BACKOFF_STEPS_MS = [5_000, 10_000, 20_000, 30_000];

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
let recoveryTimer: ReturnType<typeof setTimeout> | null = null;
let recoveryAttempt = 0;
let isSwitchingUrlInternally = false;

function clearRecoveryTimer(resetAttempt: boolean = false): void {
  if (recoveryTimer !== null) {
    clearTimeout(recoveryTimer);
    recoveryTimer = null;
  }
  if (resetAttempt) {
    recoveryAttempt = 0;
  }
}

function scheduleRecoveryIfNeeded(): void {
  if (
    !stopMonitorFn ||
    state.manualOfflineMode ||
    !state.isNetworkConnected ||
    state.isServerReachable ||
    AppState.currentState !== "active"
  ) {
    return;
  }
  if (recoveryTimer !== null) {
    return;
  }

  const delayMs =
    RECOVERY_BACKOFF_STEPS_MS[
      Math.min(recoveryAttempt, RECOVERY_BACKOFF_STEPS_MS.length - 1)
    ];
  if (recoveryAttempt === 0) {
    logInfo("connectivity", "starting server reachability retries", {
      initialDelayMs: delayMs,
    });
  }
  recoveryAttempt += 1;

  recoveryTimer = setTimeout(() => {
    recoveryTimer = null;
    void checkServerReachability({ force: true, trigger: "recovery" });
  }, delayMs);
}

function flushOfflineQueuesIfNeeded(): void {
  if (state.manualOfflineMode || !state.isServerReachable) {
    return;
  }
  try {
    if (getPendingScrobblesCount() > 0) {
      void syncPendingScrobbles().catch((err) => {
        console.error("failed to auto-sync pending scrobbles:", err);
        logError("connectivity", "failed to auto-sync pending scrobbles", err);
      });
    }
  } catch (err) {
    console.error("failed to flush pending scrobbles on reconnect:", err);
  }
  try {
    if (getPendingMutationsCount() > 0) {
      void syncPendingMutations().catch((err) => {
        console.error("failed to auto-sync pending mutations:", err);
        logError("connectivity", "failed to auto-sync pending mutations", err);
      });
    }
  } catch (err) {
    console.error("failed to flush pending mutations on reconnect:", err);
  }
}

async function switchActiveUrlInternal(
  url: string,
  label?: string | null,
): Promise<void> {
  isSwitchingUrlInternally = true;
  try {
    await switchActiveServerUrl(url, label);
    const targetName = label?.trim() ? label.trim() : url;
    logInfo("connectivity", "switched active server url", { target: targetName });
    showSnackbar(`switched to ${targetName}`);
  } finally {
    isSwitchingUrlInternally = false;
  }
}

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

  const prevReachable = state.isServerReachable;
  state = nextState;

  if (changed) {
    if (nextState.isServerReachable !== prevReachable) {
      logInfo(
        "connectivity",
        nextState.isServerReachable
          ? "server reachable"
          : "server unreachable",
        { transport: nextState.transport },
      );
    }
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
    trigger !== "config-change" &&
    state.lastCheckedAt !== null &&
    now - state.lastCheckedAt < REACHABILITY_COOLDOWN_MS
  ) {
    return state.isServerReachable;
  }

  clearRecoveryTimer(false);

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

      // Race all candidates in parallel on network switches, or when already
      // unreachable (unless the user just explicitly picked an active URL).
      const shouldRaceAll =
        candidates.length > 1 &&
        (trigger === "network-change" ||
          (!state.isServerReachable && trigger !== "config-change"));

      if (shouldRaceAll) {
        try {
          const fastest = await pingFastestServer(candidates, PROBE_TIMEOUT_MS);
          if (fastest.candidate.url !== currentActiveUrl) {
            await switchActiveUrlInternal(
              fastest.candidate.url,
              fastest.candidate.label,
            );
          }
          clearRecoveryTimer(true);
          updateState({
            isServerReachable: true,
            activeUrl: fastest.candidate.url,
            lastCheckedAt: Date.now(),
          });
          flushOfflineQueuesIfNeeded();
          return true;
        } catch (err) {
          console.error("unexpected error during reachability check:", err);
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
          clearRecoveryTimer(true);
          updateState({
            isServerReachable: true,
            activeUrl: currentActiveUrl,
            lastCheckedAt: Date.now(),
          });
          flushOfflineQueuesIfNeeded();
          return true;
        } catch {
          // Fall through to alternative URLs if available.
        }
      }

      const fallbacks = candidates.filter((c) => c.url !== currentActiveUrl);
      if (fallbacks.length > 0) {
        try {
          const fastest = await pingFastestServer(fallbacks, PROBE_TIMEOUT_MS);
          await switchActiveUrlInternal(
            fastest.candidate.url,
            fastest.candidate.label,
          );
          clearRecoveryTimer(true);
          updateState({
            isServerReachable: true,
            activeUrl: fastest.candidate.url,
            lastCheckedAt: Date.now(),
          });
          flushOfflineQueuesIfNeeded();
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
    } catch (err) {
      console.error("unexpected error checking server reachability:", err);
      updateState({
        isServerReachable: false,
        lastCheckedAt: Date.now(),
      });
      return false;
    } finally {
      updateState({ isChecking: false });
      inFlightCheck = null;
      scheduleRecoveryIfNeeded();
    }
  })();

  return inFlightCheck;
}

export function setManualOfflineMode(enabled: boolean): void {
  try {
    setManualOfflineModeSetting(enabled);
  } catch (err) {
    console.error("failed to persist manual offline mode setting:", err);
  }
  logInfo("connectivity", `manual offline mode ${enabled ? "enabled" : "disabled"}`);
  updateState({ manualOfflineMode: enabled });
  if (enabled) {
    clearRecoveryTimer(true);
  } else {
    void checkServerReachability({ force: true, trigger: "manual" });
  }
}

export function reportServerSuccess(): void {
  if (state.manualOfflineMode) return;
  clearRecoveryTimer(true);
  if (!state.isServerReachable) {
    updateState({
      isServerReachable: true,
      lastCheckedAt: Date.now(),
    });
    flushOfflineQueuesIfNeeded();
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
    clearRecoveryTimer(true);
    return;
  }

  if (
    !prevConnected ||
    prevTransport !== nativeState.transport ||
    !state.isServerReachable
  ) {
    clearRecoveryTimer(true);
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
  const connectionSub = subscribeServerConnectionChange(() => {
    if (isSwitchingUrlInternally || state.manualOfflineMode) {
      return;
    }
    clearRecoveryTimer(true);
    void checkServerReachability({ force: true, trigger: "config-change" });
  });

  let lastAppState: AppStateStatus = AppState.currentState;
  const appStateSub = AppState.addEventListener("change", (nextAppState) => {
    const cameToForeground =
      lastAppState !== "active" && nextAppState === "active";
    lastAppState = nextAppState;
    if (nextAppState !== "active") {
      clearRecoveryTimer(false);
      return;
    }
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
    clearRecoveryTimer(true);
    networkSub.remove();
    connectionSub();
    appStateSub.remove();
    stopMonitorFn = null;
  };

  return stopMonitorFn;
}

export function _resetConnectivityForTesting(): void {
  clearRecoveryTimer(true);
  isSwitchingUrlInternally = false;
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
