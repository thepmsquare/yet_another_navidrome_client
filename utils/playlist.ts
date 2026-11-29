import { Playlist } from "@/types";

export function isPlaylistReadOnly(
  playlist?: Pick<Playlist, "readOnly" | "readonly"> | null,
): boolean {
  return Boolean(playlist?.readOnly || playlist?.readonly);
}

export function isSmartPlaylist(
  playlist?: Pick<Playlist, "readOnly" | "readonly" | "validUntil"> | null,
): boolean {
  return isPlaylistReadOnly(playlist) && Boolean(playlist?.validUntil);
}
