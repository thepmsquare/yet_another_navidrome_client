import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  checkServerReachability,
  type ConnectivityState,
  getConnectivityState,
  setManualOfflineMode as setManualOfflineModeService,
  startConnectivityMonitor,
  subscribeConnectivity,
} from "@/services/connectivity";

interface ConnectivityContextValue extends ConnectivityState {
  setManualOfflineMode: (enabled: boolean) => void;
  recheckConnection: () => Promise<boolean>;
}

const ConnectivityContext = createContext<ConnectivityContextValue | null>(null);

export function ConnectivityProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [connectivity, setConnectivity] = useState<ConnectivityState>(() =>
    getConnectivityState(),
  );

  useEffect(() => {
    const unsubscribe = subscribeConnectivity(setConnectivity);
    const stopMonitor = startConnectivityMonitor();

    return () => {
      unsubscribe();
      stopMonitor();
    };
  }, []);

  const setManualOfflineMode = useCallback((enabled: boolean) => {
    setManualOfflineModeService(enabled);
  }, []);

  const recheckConnection = useCallback(() => {
    return checkServerReachability({ force: true, trigger: "manual" });
  }, []);

  const value = useMemo<ConnectivityContextValue>(
    () => ({
      ...connectivity,
      setManualOfflineMode,
      recheckConnection,
    }),
    [connectivity, setManualOfflineMode, recheckConnection],
  );

  return (
    <ConnectivityContext.Provider value={value}>
      {children}
    </ConnectivityContext.Provider>
  );
}

export function useConnectivity(): ConnectivityContextValue {
  const ctx = useContext(ConnectivityContext);
  if (!ctx) {
    return {
      ...getConnectivityState(),
      setManualOfflineMode: setManualOfflineModeService,
      recheckConnection: () =>
        checkServerReachability({ force: true, trigger: "manual" }),
    };
  }
  return ctx;
}
