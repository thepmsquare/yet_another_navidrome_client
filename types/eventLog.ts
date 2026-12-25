export type EventLogLevel = "debug" | "info" | "warning" | "error";

export interface EventLogEntry {
  id: number;
  timestamp: number;
  level: EventLogLevel;
  tag: string;
  message: string;
  details: string | null;
}
