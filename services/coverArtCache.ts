import { Directory, File, Paths } from "expo-file-system";

import { getSongById } from "@/services/db";
import { logError } from "@/services/eventLog";
import {
  ARTWORK_SIZE_LARGE,
  ARTWORK_SIZE_NATIVE,
  ARTWORK_SIZE_THUMBNAIL,
  type ArtworkSize,
} from "@/utils/constants";

export {
  ARTWORK_SIZE_LARGE,
  ARTWORK_SIZE_NATIVE,
  ARTWORK_SIZE_THUMBNAIL,
  type ArtworkSize,
};

export function getCoverCacheDirectory(): Directory {
  return new Directory(Paths.document, "cover-cache");
}

export function getCoverFileName(coverArtId: string): string {
  const safeId = encodeURIComponent(coverArtId).replace(/[%*?:|"<>\/\\]/g, "_");
  return `${safeId}.jpg`;
}

export function getCachedCoverArtUri(
  coverArtId?: string | null,
): string | null {
  if (!coverArtId) {
    return null;
  }

  try {
    const coverDir = getCoverCacheDirectory();
    const fileName = getCoverFileName(coverArtId);
    const file = new File(coverDir, fileName);
    if (file.exists) {
      return file.uri;
    }

    // If not found by direct id, check if id is a songId with a coverArt field
    const song = getSongById(coverArtId);
    if (song?.coverArt && song.coverArt !== coverArtId) {
      const songCoverFile = new File(coverDir, getCoverFileName(song.coverArt));
      if (songCoverFile.exists) {
        return songCoverFile.uri;
      }
    }
  } catch (err) {
    console.error("failed to look up cached cover art:", err);
  }

  return null;
}

export function isCoverArtCached(coverArtId?: string | null): boolean {
  return getCachedCoverArtUri(coverArtId) !== null;
}

export function getCoverArtCacheKey(
  id?: string | null,
  size: ArtworkSize = ARTWORK_SIZE_THUMBNAIL,
): string | null {
  if (!id) {
    return null;
  }
  return `${id}-${size ?? "native"}`;
}

export function getArtCacheKey(
  entity: { coverArt?: string | null; albumId?: string | null; id?: string | null } | null | undefined,
  size: ArtworkSize = ARTWORK_SIZE_THUMBNAIL,
): string | null {
  const id = entity?.coverArt || entity?.albumId || entity?.id;
  return getCoverArtCacheKey(id, size);
}

function isLikelyImageBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true;
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true;
  // GIF: 47 49 46 38
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return true;
  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return true;
  }
  // Reject obvious XML/JSON/HTML text error responses
  const firstChar = bytes[0];
  if (firstChar === 0x3c /* '<' */ || firstChar === 0x7b /* '{' */) {
    return false;
  }
  return true;
}

export async function saveCoverArt(
  coverArtId: string,
  downloadUrl: string,
  signal?: AbortSignal,
  force: boolean = false,
): Promise<string | null> {
  if (!coverArtId || !downloadUrl) {
    return null;
  }

  const coverDir = getCoverCacheDirectory();
  if (!coverDir.exists) {
    coverDir.create({ idempotent: true });
  }

  const fileName = getCoverFileName(coverArtId);
  const destination = new File(coverDir, fileName);
  if (!force && destination.exists) {
    return destination.uri;
  }

  // Always download to a unique temp file first so partial/failed downloads
  // never corrupt or delete existing offline artwork, and concurrent runs don't collide.
  const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tempFile = new File(coverDir, `${fileName}.js-${uniqueSuffix}.tmp`);
  let moved = false;

  try {
    const downloadedFile = await File.downloadFileAsync(
      downloadUrl,
      tempFile,
      {
        idempotent: true,
        signal,
      },
    );

    if (typeof (downloadedFile as any)?.size === "number" && (downloadedFile as any).size === 0) {
      throw new Error("downloaded cover art is empty");
    }
    if (typeof (downloadedFile as any)?.bytes === "function") {
      const bytes: Uint8Array = await (downloadedFile as any).bytes();
      if (!isLikelyImageBytes(bytes)) {
        throw new Error("downloaded cover art is not a valid image");
      }
    }

    if (destination.exists) {
      destination.delete();
    }
    tempFile.move(destination);
    moved = true;
    return destination.uri;
  } catch (err) {
    console.error("failed to save cover art:", err);
    if (!moved) {
      try {
        if (tempFile.exists) {
          tempFile.delete();
        }
      } catch (deleteErr) {
        console.error("failed to delete temporary cover art file:", deleteErr);
      }
    }
    return null;
  }
}

export function deleteCachedCoverArt(coverArtId: string): void {
  if (!coverArtId) return;
  try {
    const coverDir = getCoverCacheDirectory();
    const file = new File(coverDir, getCoverFileName(coverArtId));
    if (file.exists) {
      file.delete();
    }
  } catch (e) {
    console.error("failed to delete cached cover art:", e);
    logError("cover-art", "failed to delete cached cover art", {
      coverArtId,
      error: e,
    });
  }
}

export function clearAllCachedCoverArt(): void {
  try {
    const coverDir = getCoverCacheDirectory();
    if (coverDir.exists) {
      coverDir.delete();
    }
  } catch (e) {
    console.error("failed to clear cover art cache directory:", e);
    logError("cover-art", "failed to clear cover art cache directory", e);
  }
}

