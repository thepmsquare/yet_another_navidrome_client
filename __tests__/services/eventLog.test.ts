jest.mock("@/services/db", () => ({
  EVENT_LOG_DEFAULT_MAX_ROWS: 500,
  insertEventLog: jest.fn(() => 1),
  getEventLogs: jest.fn(() => []),
  getEventLogsCount: jest.fn(() => 0),
  clearEventLogs: jest.fn(),
}));

jest.mock("expo-file-system", () => ({
  Directory: jest.fn().mockImplementation(() => ({
    exists: true,
    create: jest.fn(),
  })),
  File: jest.fn().mockImplementation(() => ({
    create: jest.fn(),
    write: jest.fn(),
  })),
  Paths: { document: "file:///documents/" },
}));

jest.mock("expo-file-system/legacy", () => ({
  StorageAccessFramework: {
    requestDirectoryPermissionsAsync: jest.fn(),
    createFileAsync: jest.fn(),
  },
}));

import {
  clearEventLogs as clearEventLogsDb,
  getEventLogs as getEventLogsDb,
  insertEventLog,
} from "@/services/db";
import {
  _resetGlobalErrorHandlerForTesting,
  clearEventLogs,
  formatEventLogEntry,
  formatEventLogsForExport,
  installGlobalErrorHandler,
  logError,
  logInfo,
  redactSensitiveText,
  serializeEventDetails,
  subscribeEventLogs,
} from "@/services/eventLog";
import type { EventLogEntry } from "@/types";

const mockedInsertEventLog = insertEventLog as jest.MockedFunction<
  typeof insertEventLog
>;
const mockedGetEventLogsDb = getEventLogsDb as jest.MockedFunction<
  typeof getEventLogsDb
>;
const mockedClearEventLogsDb = clearEventLogsDb as jest.MockedFunction<
  typeof clearEventLogsDb
>;

describe("eventLog service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    _resetGlobalErrorHandlerForTesting();
  });

  it("redacts sensitive query params and json fields", () => {
    expect(
      redactSensitiveText(
        "https://music.example.com/rest/ping.view?u=alice&p=secret&t=tok&s=salt&v=1.16.1",
      ),
    ).toBe(
      "https://music.example.com/rest/ping.view?u=alice&p=[redacted]&t=[redacted]&s=[redacted]&v=1.16.1",
    );

    expect(
      redactSensitiveText('{"username":"alice","password":"my-password"}'),
    ).toBe('{"username":"alice","password":"[redacted]"}');
  });

  it("serializes Error instances with stack and redacts secrets", () => {
    const err = new Error("request failed for ?p=supersecret");
    const serialized = serializeEventDetails(err);
    expect(serialized).toContain("Error: request failed for ?p=[redacted]");
  });

  it("logs events safely and notifies subscribers", () => {
    const listener = jest.fn();
    const unsubscribe = subscribeEventLogs(listener);

    logInfo("api", "sync completed", { songs: 42 });

    expect(mockedInsertEventLog).toHaveBeenCalledWith(
      expect.objectContaining({
        level: "info",
        tag: "api",
        message: "sync completed",
      }),
      500,
    );
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    logError("api", "boom");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("swallows db errors inside logEvent without throwing", () => {
    const consoleSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    mockedInsertEventLog.mockImplementationOnce(() => {
      throw new Error("sqlite busy");
    });

    expect(() => logError("db", "test error")).not.toThrow();
    consoleSpy.mockRestore();
  });

  it("clears event logs and notifies subscribers", () => {
    const listener = jest.fn();
    const unsubscribe = subscribeEventLogs(listener);

    clearEventLogs();

    expect(mockedClearEventLogsDb).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("formats entries and export output", () => {
    const entry: EventLogEntry = {
      id: 7,
      timestamp: Date.UTC(2026, 0, 1, 12, 0, 0),
      level: "error",
      tag: "playlist",
      message: "failed to add song to playlist",
      details: "songId: s1\nplaylistId: p1",
    };

    const single = formatEventLogEntry(entry);
    expect(single).toContain("[2026-01-01T12:00:00.000Z] [error] [playlist]");
    expect(single).toContain("  songId: s1");

    const exported = formatEventLogsForExport([entry]);
    expect(exported).toContain("navidrome client debug logs");
    expect(exported).toContain("entries: 1");
    expect(exported).toContain(single);

    const emptyExport = formatEventLogsForExport([]);
    expect(emptyExport).toContain("(no log entries)");
  });

  it("wraps global JS error handler and delegates to previous handler", () => {
    const previous = jest.fn();
    let activeHandler: ((error: unknown, isFatal?: boolean) => void) | null =
      previous;

    const originalErrorUtils = (globalThis as { ErrorUtils?: unknown })
      .ErrorUtils;
    (globalThis as { ErrorUtils?: unknown }).ErrorUtils = {
      getGlobalHandler: () => activeHandler,
      setGlobalHandler: (h: (error: unknown, isFatal?: boolean) => void) => {
        activeHandler = h;
      },
    };

    const uninstall = installGlobalErrorHandler();
    const testErr = new Error("kaboom");
    activeHandler?.(testErr, true);

    expect(mockedInsertEventLog).toHaveBeenCalledWith(
      expect.objectContaining({
        level: "error",
        tag: "js",
        message: "fatal js error: kaboom",
      }),
      500,
    );
    expect(previous).toHaveBeenCalledWith(testErr, true);

    uninstall();
    expect(activeHandler).toBe(previous);
    (globalThis as { ErrorUtils?: unknown }).ErrorUtils = originalErrorUtils;
    void mockedGetEventLogsDb;
  });
});
