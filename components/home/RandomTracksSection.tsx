import { useFocusEffect } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { Avatar, IconButton, Text } from "react-native-paper";

import { SongRow } from "@/components/SongRow";
import { useConnectivity } from "@/contexts/ConnectivityContext";
import { getCoverArtBaseUrl, subscribeSyncState } from "@/services/api";
import { getAllSongCacheEntries, getRandomSongs } from "@/services/db";
import { playPlaylist } from "@/services/player";
import { subscribeSongCache } from "@/services/songCache";
import { homeStyles } from "@/stylesheets";
import { Child, SongCacheRow, useAppTheme } from "@/types";

export function RandomTracksSection() {
  const theme = useAppTheme();
  const { manualOfflineMode } = useConnectivity();
  const [refreshKey, setRefreshKey] = useState(0);
  const tracks = useMemo<Child[]>(() => {
    void refreshKey;
    return manualOfflineMode ? getRandomSongs(10, true) : getRandomSongs(10);
  }, [manualOfflineMode, refreshKey]);
  const [getArtUrl, setGetArtUrl] = useState<
    ((id?: string | null) => string | null) | null
  >(null);
  const [cacheEntries, setCacheEntries] = useState<Map<string, SongCacheRow>>(() =>
    getAllSongCacheEntries(),
  );

  useEffect(() => {
    let isMounted = true;
    getCoverArtBaseUrl()
      .then((fn) => {
        if (isMounted) setGetArtUrl(() => fn);
      })
      .catch((err) =>
        console.error(
          "failed to get cover art url helper in random tracks section:",
          err,
        ),
      );
    return () => {
      isMounted = false;
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      setCacheEntries(getAllSongCacheEntries());
      if (tracks.length === 0) {
        setRefreshKey((k) => k + 1);
      }
    }, [tracks.length]),
  );

  useEffect(() => {
    const unsubscribe = subscribeSongCache(({ songId, entry }) => {
      setCacheEntries((prev) => {
        const next = new Map(prev);
        if (entry) {
          next.set(songId, entry);
        } else {
          next.delete(songId);
        }
        return next;
      });
    });
    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (typeof subscribeSyncState === "function") {
      const unsubscribe = subscribeSyncState((isSyncing) => {
        if (!isSyncing) {
          setRefreshKey((k) => k + 1);
        }
      });
      return unsubscribe;
    }
  }, []);

  const handleRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  return (
    <View style={homeStyles.section}>
      <View style={homeStyles.sectionHeaderRow}>
        <Text
          variant="titleMedium"
          accessibilityRole="header"
          style={homeStyles.sectionHeaderTitle}
        >
          random tracks
        </Text>
        <IconButton
          icon="shuffle-variant"
          size={20}
          onPress={handleRefresh}
          accessibilityLabel="shuffle random tracks"
        />
      </View>

      {tracks.length === 0 ? (
        <View
          style={[
            homeStyles.emptyCard,
            { backgroundColor: theme.colors.surfaceContainerHighest },
          ]}
        >
          <Avatar.Icon
            size={40}
            icon="music-note"
            style={{ backgroundColor: theme.colors.surfaceContainerHigh }}
          />
          <Text
            variant="bodyMedium"
            style={{ color: theme.colors.onSurfaceVariant, textAlign: "center" }}
          >
            no tracks found
          </Text>
        </View>
      ) : (
        <View style={homeStyles.trackList}>
          {tracks.map((item, index) => (
            <SongRow
              key={item.id}
              song={item}
              index={index}
              onPress={() => playPlaylist(tracks, index)}
              getArtUrl={getArtUrl}
              initialCacheEntry={cacheEntries.get(item.id) ?? null}
            />
          ))}
        </View>
      )}
    </View>
  );
}
