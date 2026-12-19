import { AppState } from "react-native";

import {
  _resetConnectivityForTesting,
  checkServerReachability,
  getConnectivityState,
  reportServerNetworkError,
  reportServerSuccess,
  setManualOfflineMode,
  startConnectivityMonitor,
  subscribeConnectivity,
} from "@/services/connectivity";

const mockAddNetworkStateListener = jest.fn();
const mockGetNetworkState = jest.fn();

jest.mock("@/modules/download-service", () => ({
  getNetworkState: (...args: unknown[]) => mockGetNetworkState(...args),
  addNetworkStateListener: (...args: unknown[]) =>
    mockAddNetworkStateListener(...args),
}));

const mockPing = jest.fn();
const mockPingFastestServer = jest.fn();

jest.mock("@/services/api", () => ({
  ping: (...args: unknown[]) => mockPing(...args),
  pingFastestServer: (...args: unknown[]) => mockPingFastestServer(...args),
}));

const mockGetServerConnectionState = jest.fn();
const mockSwitchActiveServerUrl = jest.fn();
const mockSubscribeServerConnectionChange = jest.fn();

jest.mock("@/services/connection", () => ({
  getServerConnectionState: (...args: unknown[]) =>
    mockGetServerConnectionState(...args),
  switchActiveServerUrl: (...args: unknown[]) =>
    mockSwitchActiveServerUrl(...args),
  subscribeServerConnectionChange: (...args: unknown[]) =>
    mockSubscribeServerConnectionChange(...args),
}));

const mockGetManualOfflineModeSetting = jest.fn();
const mockSetManualOfflineModeSetting = jest.fn();

jest.mock("@/services/db", () => ({
  getManualOfflineModeSetting: () => mockGetManualOfflineModeSetting(),
  setManualOfflineModeSetting: (val: boolean) =>
    mockSetManualOfflineModeSetting(val),
}));

const mockShowSnackbar = jest.fn();

jest.mock("@/services/snackbar", () => ({
  showSnackbar: (...args: unknown[]) => mockShowSnackbar(...args),
}));

describe("connectivity service", () => {
  let networkListenerCallback: ((state: unknown) => void) | null = null;
  let connectionChangeCallback: (() => void) | null = null;
  let appStateSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    networkListenerCallback = null;
    connectionChangeCallback = null;
    _resetConnectivityForTesting();

    mockGetManualOfflineModeSetting.mockReturnValue(false);
    mockGetNetworkState.mockReturnValue({
      isWifi: true,
      isConnected: true,
      transport: "wifi",
    });
    mockAddNetworkStateListener.mockImplementation((cb) => {
      networkListenerCallback = cb;
      return { remove: jest.fn() };
    });
    mockSubscribeServerConnectionChange.mockImplementation((cb) => {
      connectionChangeCallback = cb;
      return jest.fn();
    });
    mockGetServerConnectionState.mockResolvedValue({
      activeUrl: "http://192.168.1.10:4533",
      activeLabel: "home",
      serverUrls: [
        { url: "http://192.168.1.10:4533", label: "home" },
        { url: "https://music.example.com", label: "remote" },
      ],
    });
    mockPing.mockResolvedValue({ status: "ok", version: "1.16.1", type: "navidrome" });
    mockSwitchActiveServerUrl.mockResolvedValue(undefined);

    appStateSpy = jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation(() => ({ remove: jest.fn() }) as never);
  });

  afterEach(() => {
    appStateSpy.mockRestore();
    _resetConnectivityForTesting();
  });

  it("initializes monitor, checks reachability on startup, and updates state", async () => {
    const stop = startConnectivityMonitor();
    await new Promise((r) => setTimeout(r, 0));

    const state = getConnectivityState();
    expect(mockPing).toHaveBeenCalledWith("http://192.168.1.10:4533", 3500);
    expect(state.isServerReachable).toBe(true);
    expect(state.isEffectivelyOffline).toBe(false);
    expect(state.activeUrl).toBe("http://192.168.1.10:4533");
    stop();
  });

  it("skips probing when manualOfflineMode is enabled", async () => {
    mockGetManualOfflineModeSetting.mockReturnValue(true);
    const stop = startConnectivityMonitor();
    await new Promise((r) => setTimeout(r, 0));

    expect(mockPing).not.toHaveBeenCalled();
    expect(getConnectivityState().manualOfflineMode).toBe(true);
    expect(getConnectivityState().isEffectivelyOffline).toBe(true);

    const reachable = await checkServerReachability({ force: true });
    expect(reachable).toBe(false);
    expect(mockPing).not.toHaveBeenCalled();
    stop();
  });

  it("persists manualOfflineMode and re-probes when disabled", async () => {
    const stop = startConnectivityMonitor();
    await new Promise((r) => setTimeout(r, 0));
    mockPing.mockClear();

    setManualOfflineMode(true);
    expect(mockSetManualOfflineModeSetting).toHaveBeenCalledWith(true);
    expect(getConnectivityState().isEffectivelyOffline).toBe(true);

    setManualOfflineMode(false);
    await new Promise((r) => setTimeout(r, 0));
    expect(mockSetManualOfflineModeSetting).toHaveBeenCalledWith(false);
    expect(mockPing).toHaveBeenCalledTimes(1);
    stop();
  });

  it("falls back to alternative URLs when activeUrl fails", async () => {
    mockPing.mockRejectedValueOnce(new Error("timeout"));
    mockPingFastestServer.mockResolvedValueOnce({
      candidate: { url: "https://music.example.com", label: "remote" },
      latencyMs: 120,
      version: "1.16.1",
    });

    const reachable = await checkServerReachability({ force: true });

    expect(reachable).toBe(true);
    expect(mockPingFastestServer).toHaveBeenCalledWith(
      [{ url: "https://music.example.com", label: "remote" }],
      3500,
    );
    expect(mockSwitchActiveServerUrl).toHaveBeenCalledWith(
      "https://music.example.com",
      "remote",
    );
    expect(mockShowSnackbar).toHaveBeenCalledWith("switched to remote");
    expect(getConnectivityState().activeUrl).toBe("https://music.example.com");
    expect(getConnectivityState().isServerReachable).toBe(true);
  });

  it("marks server unreachable when all URLs fail", async () => {
    mockPing.mockRejectedValue(new Error("network request failed"));
    mockPingFastestServer.mockRejectedValue(new Error("all failed"));

    const reachable = await checkServerReachability({ force: true });
    expect(reachable).toBe(false);
    expect(getConnectivityState().isServerReachable).toBe(false);
    expect(getConnectivityState().isEffectivelyOffline).toBe(true);
  });

  it("races all candidates on network transport change", async () => {
    const stop = startConnectivityMonitor();
    await new Promise((r) => setTimeout(r, 0));
    mockPing.mockClear();

    mockPingFastestServer.mockResolvedValueOnce({
      candidate: { url: "https://music.example.com", label: "remote" },
      latencyMs: 80,
      version: "1.16.1",
    });

    networkListenerCallback?.({
      isWifi: false,
      isConnected: true,
      transport: "cellular",
    });
    await new Promise((r) => setTimeout(r, 0));

    expect(mockPingFastestServer).toHaveBeenCalledWith(
      [
        { url: "http://192.168.1.10:4533", label: "home" },
        { url: "https://music.example.com", label: "remote" },
      ],
      3500,
    );
    expect(getConnectivityState().transport).toBe("cellular");
    expect(getConnectivityState().activeUrl).toBe("https://music.example.com");
    stop();
  });

  it("marks unreachable immediately when network disconnects without pinging", async () => {
    const stop = startConnectivityMonitor();
    await new Promise((r) => setTimeout(r, 0));
    mockPing.mockClear();

    networkListenerCallback?.({
      isWifi: false,
      isConnected: false,
      transport: "none",
    });
    await new Promise((r) => setTimeout(r, 0));

    expect(mockPing).not.toHaveBeenCalled();
    expect(getConnectivityState().isNetworkConnected).toBe(false);
    expect(getConnectivityState().isServerReachable).toBe(false);
    expect(getConnectivityState().isEffectivelyOffline).toBe(true);
    stop();
  });

  it("deduplicates concurrent reachability checks and notifies subscribers", async () => {
    const listener = jest.fn();
    const unsub = subscribeConnectivity(listener);

    const p1 = checkServerReachability({ force: true });
    const p2 = checkServerReachability({ force: true });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe(true);
    expect(r2).toBe(true);
    expect(mockPing).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalled();
    unsub();
  });

  it("recovers reachable state via reportServerSuccess and probes on reportServerNetworkError", async () => {
    mockPing.mockRejectedValueOnce(new Error("fail"));
    mockPingFastestServer.mockRejectedValueOnce(new Error("fail"));
    await checkServerReachability({ force: true });
    expect(getConnectivityState().isServerReachable).toBe(false);

    reportServerSuccess();
    expect(getConnectivityState().isServerReachable).toBe(true);

    mockPing.mockResolvedValueOnce({ status: "ok", version: "1.16.1", type: "navidrome" });
    reportServerNetworkError();
    await new Promise((r) => setTimeout(r, 0));
    expect(mockPing).toHaveBeenCalled();
  });

  it("re-checks reachability when server connection config changes", async () => {
    const stop = startConnectivityMonitor();
    await new Promise((r) => setTimeout(r, 0));
    mockPing.mockClear();

    mockPing.mockRejectedValueOnce(new Error("unreachable"));
    mockPingFastestServer.mockRejectedValueOnce(new Error("unreachable"));

    connectionChangeCallback?.();
    await new Promise((r) => setTimeout(r, 0));

    expect(mockPing).toHaveBeenCalledTimes(1);
    expect(getConnectivityState().isServerReachable).toBe(false);
    stop();
  });

  it("races all candidates on manual retry when already unreachable", async () => {
    mockPing.mockRejectedValueOnce(new Error("timeout"));
    mockPingFastestServer.mockRejectedValueOnce(new Error("all failed"));

    await checkServerReachability({ force: true });
    expect(getConnectivityState().isServerReachable).toBe(false);

    mockPing.mockClear();
    mockPingFastestServer.mockResolvedValueOnce({
      candidate: { url: "https://music.example.com", label: "remote" },
      latencyMs: 60,
      version: "1.16.1",
    });

    const reachable = await checkServerReachability({
      force: true,
      trigger: "manual",
    });

    expect(reachable).toBe(true);
    expect(mockPing).not.toHaveBeenCalled();
    expect(mockPingFastestServer).toHaveBeenCalledWith(
      [
        { url: "http://192.168.1.10:4533", label: "home" },
        { url: "https://music.example.com", label: "remote" },
      ],
      3500,
    );
    expect(getConnectivityState().activeUrl).toBe("https://music.example.com");
  });

  it("schedules foreground recovery backoff when unreachable and stops after recovery", async () => {
    jest.useFakeTimers();
    const prevAppState = AppState.currentState;
    Object.defineProperty(AppState, "currentState", {
      configurable: true,
      value: "active",
    });

    try {
      mockPing.mockRejectedValue(new Error("offline"));
      mockPingFastestServer.mockRejectedValue(new Error("offline"));

      const stop = startConnectivityMonitor();
      await jest.advanceTimersByTimeAsync(0);
      expect(getConnectivityState().isServerReachable).toBe(false);

      mockPingFastestServer.mockResolvedValueOnce({
        candidate: { url: "https://music.example.com", label: "remote" },
        latencyMs: 50,
        version: "1.16.1",
      });

      await jest.advanceTimersByTimeAsync(5_000);
      expect(getConnectivityState().isServerReachable).toBe(true);

      const callsAfterRecovery = mockPingFastestServer.mock.calls.length;
      await jest.advanceTimersByTimeAsync(30_000);
      expect(mockPingFastestServer).toHaveBeenCalledTimes(callsAfterRecovery);

      stop();
    } finally {
      Object.defineProperty(AppState, "currentState", {
        configurable: true,
        value: prevAppState,
      });
      jest.useRealTimers();
    }
  });
});
