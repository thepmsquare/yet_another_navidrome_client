import { Image } from "expo-image";
import { useEffect, useState } from "react";

import {
  ARTWORK_SIZE_LARGE,
  ARTWORK_SIZE_NATIVE,
  ArtworkSize,
  getCoverArtCacheKey,
} from "@/services/coverArtCache";

export interface ProgressiveArtworkResult {
  uri: string | null;
  cacheKey: string | undefined;
}

/**
 * Starts with 600px artwork (`ARTWORK_SIZE_LARGE`) and upgrades to native
 * (`ARTWORK_SIZE_NATIVE`) in the background once downloaded and cached.
 * External URLs (e.g. artistImageUrl) are returned directly without size tiers.
 */
export function useProgressiveArtwork(
  artId: string | null | undefined,
  getArtUrl: ((id?: string | null, size?: ArtworkSize) => string | null) | null,
  externalUri?: string | null,
): ProgressiveArtworkResult {
  const largeUrl = !externalUri && artId && getArtUrl
    ? getArtUrl(artId, ARTWORK_SIZE_LARGE)
    : null;
  const nativeUrl = !externalUri && artId && getArtUrl
    ? getArtUrl(artId, ARTWORK_SIZE_NATIVE)
    : null;

  const largeCacheKey = getCoverArtCacheKey(artId, ARTWORK_SIZE_LARGE) ?? undefined;
  const nativeCacheKey = getCoverArtCacheKey(artId, ARTWORK_SIZE_NATIVE) ?? undefined;

  const targetToken = artId && nativeUrl ? `${artId}:${nativeUrl}` : null;
  const [readyToken, setReadyToken] = useState<string | null>(null);

  useEffect(() => {
    if (!targetToken || !nativeUrl || !nativeCacheKey || nativeUrl === largeUrl) {
      return;
    }

    let cancelled = false;

    const resolveNative = async () => {
      try {
        if (typeof Image.getCachePathAsync === "function") {
          const cachedPath = await Image.getCachePathAsync(nativeCacheKey);
          if (cachedPath) {
            if (!cancelled) {
              setReadyToken(targetToken);
            }
            return;
          }
        }

        if (typeof Image.loadAsync !== "function") {
          return;
        }

        const imageRef = await Image.loadAsync({
          uri: nativeUrl,
          cacheKey: nativeCacheKey,
        });
        if (cancelled) {
          return;
        }

        if (typeof Image.writeToCacheAsync === "function") {
          await Image.writeToCacheAsync(imageRef, nativeCacheKey).catch(() => {});
        }
        if (!cancelled) {
          setReadyToken(targetToken);
        }
      } catch {
        // Keep 600px artwork on native download failure
      }
    };

    void resolveNative();

    return () => {
      cancelled = true;
    };
  }, [targetToken, nativeUrl, nativeCacheKey, largeUrl]);

  if (externalUri) {
    return {
      uri: externalUri,
      cacheKey: largeCacheKey,
    };
  }

  const isNativeReady = Boolean(targetToken) && readyToken === targetToken;
  return {
    uri: isNativeReady ? nativeUrl : largeUrl,
    cacheKey: isNativeReady ? nativeCacheKey : largeCacheKey,
  };
}
