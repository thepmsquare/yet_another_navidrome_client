import React from "react";
import { IconButton } from "react-native-paper";

import { SongRow, SongRowProps } from "@/components/SongRow";
import { playbackQueueStyles } from "@/stylesheets";
import { useAppTheme } from "@/types";

/**
 * PlaybackQueueSongRow specializes SongRow via TypeScript interface extension
 * and component composition (the idiomatic React pattern for OOP extension).
 */
export interface PlaybackQueueSongRowProps
  extends Omit<SongRowProps, "leftActions" | "rightActions" | "showMoreButton"> {
  queueIndex?: number;
  dragHandle?: React.ReactNode;
  onRemove?: () => void;
  isHistory?: boolean;
  onReplay?: () => void;
}

export function PlaybackQueueSongRow({
  queueIndex,
  dragHandle,
  onRemove,
  isHistory = false,
  onReplay,
  style,
  ...songRowProps
}: PlaybackQueueSongRowProps) {
  const theme = useAppTheme();

  const rightActions = isHistory ? (
    <IconButton
      icon="replay"
      size={20}
      iconColor={theme.colors.onSurfaceVariant}
      accessibilityLabel="play again"
      accessibilityHint={`replay ${songRowProps.song.title}`}
      style={playbackQueueStyles.actionButton}
      onPress={onReplay}
    />
  ) : (
    <IconButton
      icon="close"
      size={20}
      iconColor={theme.colors.error}
      accessibilityLabel="remove track"
      accessibilityHint={`remove ${songRowProps.song.title} from the queue`}
      style={playbackQueueStyles.actionButton}
      onPress={onRemove}
    />
  );

  return (
    <SongRow
      {...songRowProps}
      showMoreButton={false}
      showDuration={true}
      leftActions={isHistory ? undefined : dragHandle}
      rightActions={rightActions}
      style={[isHistory && playbackQueueStyles.historySection, style]}
    />
  );
}
