import { useEffect, useState } from "react";
import {
  addSleepTimerExpiredListener,
  cancelSleepTimer as cancelNativeSleepTimer,
  setSleepTimer as setNativeSleepTimer,
  setVolume as setNativeVolume,
} from "@/modules/audio-playback";
import { logError, logInfo } from "@/services/eventLog";

export const SLEEP_TIMER_FADE_DURATION_SECONDS = 30;

let currentFadeDurationSeconds = SLEEP_TIMER_FADE_DURATION_SECONDS;
let isFadingOut = false;

export type SleepTimerMode = "duration" | "end_of_track";

export interface SleepTimerState {
  isActive: boolean;
  mode: SleepTimerMode | null;
  targetTimestamp: number | null;
  remainingSeconds: number;
}

type PauseExecutor = () => Promise<void>;

let pauseExecutor: PauseExecutor | null = null;
let timerInterval: ReturnType<typeof setInterval> | null = null;

let currentState: SleepTimerState = {
  isActive: false,
  mode: null,
  targetTimestamp: null,
  remainingSeconds: 0,
};

const listeners = new Set<(state: SleepTimerState) => void>();

function notifyListeners(): void {
  listeners.forEach((listener) => {
    try {
      listener(currentState);
    } catch (err) {
      console.error("error in sleep timer listener:", err);
    }
  });
}

function clearActiveInterval(): void {
  if (timerInterval !== null) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function triggerTimerExpired(): void {
  clearActiveInterval();
  if (isFadingOut) {
    isFadingOut = false;
    try {
      setNativeVolume(1.0)?.catch?.(() => {});
    } catch {}
  }
  if (!currentState.isActive) return;

  currentState = {
    isActive: false,
    mode: null,
    targetTimestamp: null,
    remainingSeconds: 0,
  };
  notifyListeners();

  try {
    cancelNativeSleepTimer?.()?.catch?.(() => {});
  } catch {}

  if (pauseExecutor) {
    pauseExecutor().catch((err) => {
      console.error("failed to pause playback on sleep timer expiry:", err);
      logError("sleep-timer", "failed to pause playback on timer expiry", err);
    });
  }
}

let nativeListenerSubscription: { remove: () => void } | null = null;

export function ensureSleepTimerListenersInitialized(): void {
  if (nativeListenerSubscription === null) {
    try {
      nativeListenerSubscription = addSleepTimerExpiredListener(() => {
        triggerTimerExpired();
      });
    } catch {}
  }
}

export function syncSleepTimer(): void {
  if (!currentState.isActive) return;

  if (currentState.mode === "duration" && currentState.targetTimestamp !== null) {
    const remaining = Math.max(
      0,
      Math.ceil((currentState.targetTimestamp - Date.now()) / 1000),
    );

    if (remaining <= 0) {
      triggerTimerExpired();
    } else {
      currentState = {
        ...currentState,
        remainingSeconds: remaining,
      };
      notifyListeners();

      if (remaining <= currentFadeDurationSeconds) {
        if (!isFadingOut) {
          isFadingOut = true;
          logInfo("sleep-timer", "fade-out started", { remainingSeconds: remaining });
        }
        const fraction =
          currentFadeDurationSeconds > 0
            ? Math.max(0, Math.min(1, remaining / currentFadeDurationSeconds))
            : 0;
        try {
          setNativeVolume(fraction)?.catch?.(() => {});
        } catch {
          // ignore per-tick volume fade error; restore failures are logged
        }
      }

      if (timerInterval === null) {
        startTickInterval();
      }
    }
  }
}

function startTickInterval(): void {
  clearActiveInterval();
  timerInterval = setInterval(() => {
    if (!currentState.isActive || currentState.mode !== "duration") {
      clearActiveInterval();
      return;
    }

    const remaining = Math.max(
      0,
      Math.ceil(((currentState.targetTimestamp ?? 0) - Date.now()) / 1000),
    );

    if (remaining <= 0) {
      triggerTimerExpired();
    } else {
      currentState = {
        ...currentState,
        remainingSeconds: remaining,
      };
      notifyListeners();

      if (remaining <= currentFadeDurationSeconds) {
        if (!isFadingOut) {
          isFadingOut = true;
          logInfo("sleep-timer", "fade-out started", { remainingSeconds: remaining });
        }
        const fraction =
          currentFadeDurationSeconds > 0
            ? Math.max(0, Math.min(1, remaining / currentFadeDurationSeconds))
            : 0;
        try {
          setNativeVolume(fraction)?.catch?.(() => {});
        } catch {
          // ignore per-tick volume fade error; restore failures are logged
        }
      }
    }
  }, 1000);
}

export function registerPauseExecutor(executor: PauseExecutor): void {
  pauseExecutor = executor;
}

export function getSleepTimerState(): SleepTimerState {
  return currentState;
}

export function subscribeSleepTimer(
  listener: (state: SleepTimerState) => void,
): () => void {
  listeners.add(listener);
  listener(currentState);
  return () => {
    listeners.delete(listener);
  };
}

export function setDurationTimer(minutes: number): void {
  if (minutes <= 0) {
    cancelSleepTimer();
    return;
  }

  ensureSleepTimerListenersInitialized();
  clearActiveInterval();

  const durationMs = Math.round(minutes * 60 * 1000);
  const targetTimestamp = Date.now() + durationMs;
  const initialRemaining = Math.max(
    0,
    Math.ceil((targetTimestamp - Date.now()) / 1000),
  );
  currentFadeDurationSeconds = Math.min(
    SLEEP_TIMER_FADE_DURATION_SECONDS,
    initialRemaining,
  );
  isFadingOut = false;

  currentState = {
    isActive: true,
    mode: "duration",
    targetTimestamp,
    remainingSeconds: initialRemaining,
  };
  notifyListeners();

  try {
    setNativeSleepTimer(durationMs)?.catch?.((err: any) => {
      console.error("failed to set native sleep timer:", err);
      logError("sleep-timer", "failed to set native sleep timer", err);
    });
  } catch (err) {
    console.error("failed to schedule native sleep timer:", err);
    logError("sleep-timer", "failed to schedule native sleep timer", err);
  }

  logInfo("sleep-timer", "duration sleep timer set", { minutes });
  startTickInterval();
}

export function setEndOfTrackTimer(): void {
  ensureSleepTimerListenersInitialized();
  clearActiveInterval();
  try {
    cancelNativeSleepTimer?.()?.catch?.(() => {});
  } catch {}

  currentState = {
    isActive: true,
    mode: "end_of_track",
    targetTimestamp: null,
    remainingSeconds: 0,
  };
  logInfo("sleep-timer", "end-of-track sleep timer set");
  notifyListeners();
}

export function cancelSleepTimer(): void {
  clearActiveInterval();
  if (isFadingOut) {
    isFadingOut = false;
    try {
      setNativeVolume(1.0)
        ?.then?.(() => {
          logInfo("sleep-timer", "fade-out volume restored");
        })
        ?.catch?.((err: unknown) => {
          console.error("failed to restore volume on sleep timer cancel:", err);
        });
    } catch (err) {
      console.error("failed to restore volume on sleep timer cancel:", err);
    }
  }
  if (currentState.isActive) {
    currentState = {
      isActive: false,
      mode: null,
      targetTimestamp: null,
      remainingSeconds: 0,
    };
    logInfo("sleep-timer", "sleep timer cancelled");
    notifyListeners();
  }
  try {
    cancelNativeSleepTimer?.()?.catch?.((err: unknown) => {
      console.error("failed to cancel native sleep timer:", err);
    });
  } catch (err) {
    console.error("failed to cancel native sleep timer:", err);
  }
}

/**
 * Called by playback service when a track finishes.
 * If end_of_track timer is active, pauses playback and resets timer.
 * Returns true if playback transition was intercepted by sleep timer.
 */
export function handleTrackEnded(): boolean {
  if (currentState.isActive && currentState.mode === "end_of_track") {
    clearActiveInterval();
    currentState = {
      isActive: false,
      mode: null,
      targetTimestamp: null,
      remainingSeconds: 0,
    };
    notifyListeners();

    if (pauseExecutor) {
      pauseExecutor().catch((err) =>
        console.error("failed to pause playback on end-of-track timer:", err),
      );
    }
    return true;
  }
  return false;
}

/**
 * Called when playback naturally ends or player is stopped/reset.
 */
export function handlePlaybackStopped(): void {
  if (currentState.isActive) {
    cancelSleepTimer();
  }
}

export function useSleepTimer(): SleepTimerState {
  const [state, setState] = useState<SleepTimerState>(() => getSleepTimerState());

  useEffect(() => {
    ensureSleepTimerListenersInitialized();
    const unsubscribe = subscribeSleepTimer((newState) => {
      setState(newState);
    });
    return unsubscribe;
  }, []);

  return state;
}
