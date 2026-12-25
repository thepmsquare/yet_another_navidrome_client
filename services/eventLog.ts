import { Directory, File, Paths } from "expo-file-system";
import { StorageAccessFramework } from "expo-file-system/legacy";
import { Platform } from "react-native";

import {
  EVENT_LOG_DEFAULT_MAX_ROWS,
  clearEventLogs as clearEventLogsDb,
  getEventLogs as getEventLogsDb,
  getEventLogsCount as getEventLogsCountDb,
  insertEventLog,
} from "@/services/db";
import type { EventLogEntry, EventLogLevel } from "@/types";
import { APP_VERSION, APP_VERSION_CODE } from "@/utils/constants";

export const EVENT_LOG_MAX_ENTRIES = EVENT_LOG_DEFAULT_MAX_ROWS;
export const EVENT_LOG_EXPORT_FILENAME = "navidrome_debug_logs";

export interface ExportLogsResult {
  success: boolean;
  cancelled?: boolean;
  error?: string;
}

type EventLogListener = () => void;

const listeners = new Set<EventLogListener>();

function notifyListeners(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (e) {
      console.error("error in event log listener:", e);
    }
  });
}

export function subscribeEventLogs(listener: EventLogListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Redacts common Subsonic/Navidrome credential parameters from log strings so
 * passwords, auth tokens, and salts are never persisted or exported.
 */
export function redactSensitiveText(text: string): string {
  return text
    .replace(/([?&](?:p|t|s|password|token|salt)=)[^&\s"']*/gi, "$1[redacted]")
    .replace(
      /("(?:password|token|salt|pass|auth)"\s*:\s*")[^"]*(")/gi,
      "$1[redacted]$2",
    );
}

export function serializeEventDetails(details: unknown): string | null {
  if (details === undefined || details === null) {
    return null;
  }

  let raw: string;
  if (details instanceof Error) {
    const header = `${details.name}: ${details.message}`;
    raw = details.stack ? `${header}\n${details.stack}` : header;
  } else if (typeof details === "string") {
    raw = details;
  } else {
    try {
      raw = JSON.stringify(
        details,
        (_key, value) => {
          if (value instanceof Error) {
            return {
              name: value.name,
              message: value.message,
              stack: value.stack,
            };
          }
          return value;
        },
        2,
      );
    } catch {
      raw = String(details);
    }
  }

  return redactSensitiveText(raw);
}

export function logEvent(
  level: EventLogLevel,
  tag: string,
  message: string,
  details?: unknown,
): void {
  try {
    const safeTag = tag.trim() || "app";
    const safeMessage = redactSensitiveText(message);
    const safeDetails = serializeEventDetails(details);

    insertEventLog(
      {
        timestamp: Date.now(),
        level,
        tag: safeTag,
        message: safeMessage,
        details: safeDetails,
      },
      EVENT_LOG_MAX_ENTRIES,
    );
    notifyListeners();
  } catch (err) {
    // Logging must never crash or block normal app flows.
    console.error("failed to persist event log:", err);
  }
}

export function logDebug(tag: string, message: string, details?: unknown): void {
  logEvent("debug", tag, message, details);
}

export function logInfo(tag: string, message: string, details?: unknown): void {
  logEvent("info", tag, message, details);
}

export function logWarning(
  tag: string,
  message: string,
  details?: unknown,
): void {
  logEvent("warning", tag, message, details);
}

export function logError(tag: string, message: string, details?: unknown): void {
  logEvent("error", tag, message, details);
}

export function getEventLogs(options?: {
  level?: EventLogLevel;
  search?: string;
  limit?: number;
}): EventLogEntry[] {
  return getEventLogsDb(options);
}

export function getEventLogsCount(): number {
  return getEventLogsCountDb();
}

export function clearEventLogs(): void {
  clearEventLogsDb();
  notifyListeners();
}

interface GlobalErrorUtils {
  getGlobalHandler?: () => ((error: unknown, isFatal?: boolean) => void) | null;
  setGlobalHandler?: (
    handler: (error: unknown, isFatal?: boolean) => void,
  ) => void;
}

let isGlobalErrorHandlerInstalled = false;

export function _resetGlobalErrorHandlerForTesting(): void {
  isGlobalErrorHandlerInstalled = false;
}

/**
 * Installs a wrapper around React Native's global JS error handler so uncaught
 * exceptions are captured in the event log before delegating to the default
 * handler. Safe to call multiple times.
 */
export function installGlobalErrorHandler(): () => void {
  const errorUtils = (globalThis as { ErrorUtils?: GlobalErrorUtils })
    .ErrorUtils;
  if (
    isGlobalErrorHandlerInstalled ||
    !errorUtils ||
    typeof errorUtils.setGlobalHandler !== "function"
  ) {
    return () => {};
  }

  const previousHandler =
    typeof errorUtils.getGlobalHandler === "function"
      ? errorUtils.getGlobalHandler()
      : null;

  const wrappedHandler = (error: unknown, isFatal?: boolean) => {
    const label = isFatal ? "fatal js error" : "unhandled js error";
    const message =
      error instanceof Error ? `${label}: ${error.message}` : label;
    logError("js", message, error);

    if (typeof previousHandler === "function") {
      previousHandler(error, isFatal);
    }
  };

  errorUtils.setGlobalHandler(wrappedHandler);
  isGlobalErrorHandlerInstalled = true;

  return () => {
    if (typeof previousHandler === "function" && errorUtils.setGlobalHandler) {
      errorUtils.setGlobalHandler(previousHandler);
    }
    isGlobalErrorHandlerInstalled = false;
  };
}

export function formatEventLogEntry(entry: EventLogEntry): string {
  const iso = new Date(entry.timestamp).toISOString();
  const header = `[${iso}] [${entry.level}] [${entry.tag}] ${entry.message}`;
  if (!entry.details) {
    return header;
  }
  const indentedDetails = entry.details
    .split("\n")
    .map((line) => `  ${line}`)
    .join("\n");
  return `${header}\n${indentedDetails}`;
}

export function formatEventLogsForExport(entries: EventLogEntry[]): string {
  const headerLines = [
    `navidrome client debug logs`,
    `app version: ${APP_VERSION} (${APP_VERSION_CODE})`,
    `platform: ${Platform.OS}`,
    `exported at: ${new Date().toISOString()}`,
    `entries: ${entries.length}`,
    "---",
  ];

  if (entries.length === 0) {
    return `${headerLines.join("\n")}\n(no log entries)`;
  }

  const body = entries.map(formatEventLogEntry).join("\n\n");
  return `${headerLines.join("\n")}\n\n${body}\n`;
}

export async function exportEventLogsToFile(
  entries: EventLogEntry[] = getEventLogs(),
): Promise<ExportLogsResult> {
  try {
    const content = formatEventLogsForExport(entries);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const filename = `${EVENT_LOG_EXPORT_FILENAME}_${stamp}.txt`;

    if (Platform.OS === "android") {
      try {
        const permissions =
          await StorageAccessFramework.requestDirectoryPermissionsAsync();
        if (!permissions.granted) {
          return { success: false, cancelled: true };
        }
        const fileUri = await StorageAccessFramework.createFileAsync(
          permissions.directoryUri,
          filename,
          "text/plain",
        );
        const file = new File(fileUri);
        file.write(content);
        return { success: true };
      } catch (safErr) {
        const message =
          safErr instanceof Error ? safErr.message : String(safErr);
        return { success: false, error: message };
      }
    }

    const dir = new Directory(Paths.document);
    if (!dir.exists) {
      dir.create({ intermediates: true, idempotent: true });
    }
    const file = new File(dir, filename);
    file.create({ overwrite: true });
    file.write(content);
    return { success: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { success: false, error: message };
  }
}
