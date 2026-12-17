import { useEffect, useState } from "react";
import {
  GestureResponderEvent,
  Insets,
  Pressable,
  StyleProp,
  StyleSheet,
  TextStyle,
  ViewStyle,
} from "react-native";
import { Button, Chip, IconButton } from "react-native-paper";

import { CircularProgressRing } from "@/components/CircularProgressRing";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import {
  cancelSongExport,
  isSongExporting,
  saveSongToFiles,
  subscribeSongExportProgress,
} from "@/services/songExport";
import { useAppTheme } from "@/types";
import { handleNetworkOrOfflineError } from "@/utils/network";

export interface SongSaveButtonProps {
  songId?: string | null;
  /**
   * Mini mode toggle: if true, displays icon only.
   */
  mini?: boolean;
  /**
   * Display style: "button" shows icon + text, "icon" shows compact icon only, "chip" renders a Material Chip.
   * Defaults to "button" unless mini is true or showText is explicitly set to false.
   */
  variant?: "button" | "icon" | "chip";
  /**
   * Toggle: if false, displays icon only.
   */
  showText?: boolean;
  /**
   * Icon size when in mini/icon variant (defaults to 24).
   */
  iconSize?: number;
  /**
   * Button mode when in button variant (defaults to "text").
   */
  mode?: "text" | "outlined" | "contained" | "elevated" | "contained-tonal";
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  labelStyle?: StyleProp<TextStyle>;
  hitSlop?: Insets | number;
  onSaveSuccess?: (fileName: string) => void;
  onSaveError?: (error: unknown) => void;
  onSaveCancelled?: () => void;
}

export function SongSaveButton({
  songId,
  mini = false,
  variant = "button",
  showText = true,
  iconSize = 24,
  mode = "text",
  compact = true,
  style,
  contentStyle,
  labelStyle,
  hitSlop,
  onSaveSuccess,
  onSaveError,
  onSaveCancelled,
}: SongSaveButtonProps) {
  const theme = useAppTheme();

  const [prevSongId, setPrevSongId] = useState(songId);
  const [isExporting, setIsExporting] = useState(() =>
    songId ? isSongExporting(songId) : false,
  );
  const [exportProgress, setExportProgress] = useState(0);

  // Sync export state when songId changes
  if (prevSongId !== songId) {
    setPrevSongId(songId);
    setIsExporting(songId ? isSongExporting(songId) : false);
    setExportProgress(0);
  }

  // Subscribe to export progress
  useEffect(() => {
    if (!songId) return;

    const unsubscribe = subscribeSongExportProgress(
      ({ songId: progressId, progress }) => {
        if (progressId === songId) {
          if (progress > 0 && progress < 1) {
            setIsExporting(true);
            setExportProgress(progress);
          } else if (progress === 1 || progress === 0) {
            setIsExporting(false);
            setExportProgress(0);
          }
        }
      },
    );

    return () => {
      unsubscribe();
    };
  }, [songId]);

  if (!songId) {
    return null;
  }

  const [cancelDialogVisible, setCancelDialogVisible] = useState(false);

  const confirmCancelExport = () => {
    setCancelDialogVisible(true);
  };

  const handlePress = async (e?: GestureResponderEvent) => {
    e?.stopPropagation?.();

    if (!songId) return;

    if (isExporting) {
      confirmCancelExport();
      return;
    }

    try {
      setIsExporting(true);
      setExportProgress(0);

      const result = await saveSongToFiles(songId, (p) => {
        setExportProgress(p);
      });

      if (result.cancelled) {
        onSaveCancelled?.();
      } else if (result.success) {
        onSaveSuccess?.(result.fileName || "");
      } else {
        if (result.error) {
          handleNetworkOrOfflineError(result.error);
        }
        onSaveError?.(result.error || "failed to save file");
      }
    } catch (err) {
      console.error("failed to save song to files:", err);
      handleNetworkOrOfflineError(err);
      onSaveError?.(err);
    } finally {
      setIsExporting(false);
      setExportProgress(0);
    }
  };

  const progressPercent = Math.round(
    exportProgress < 0 ? 0 : Math.min(1, Math.max(0, exportProgress)) * 100,
  );

  const saveText = isExporting
    ? exportProgress > 0
      ? `saving... ${progressPercent}%`
      : "saving..."
    : "save to files";

  const isIconOnly = mini || variant === "icon" || showText === false;
  const progressRingSize = Math.max(22, iconSize + 2);
  const iconColor = theme.colors.outline;

  const renderTrigger = () => {
    if (isIconOnly) {
    if (isExporting) {
      return (
        <Pressable
          style={[
            styles.iconProgressContainer,
            { width: progressRingSize + 12, height: progressRingSize + 12 },
            style,
          ]}
          hitSlop={hitSlop}
          accessibilityRole="button"
          accessibilityLabel="cancel save to files"
          onPress={handlePress}
        >
          <CircularProgressRing
            progress={exportProgress}
            size={progressRingSize}
            strokeWidth={2.5}
            color={theme.colors.tertiary}
            trackColor={theme.colors.surfaceContainerHighest}
            showPercentage
          />
        </Pressable>
      );
    }

    return (
      <IconButton
        icon="folder-download-outline"
        iconColor={iconColor}
        size={iconSize}
        style={style}
        hitSlop={hitSlop}
        accessibilityLabel={saveText}
        onPress={handlePress}
      />
    );
  }

  if (variant === "chip") {
    const chipText = isExporting
      ? exportProgress > 0
        ? `saving... ${progressPercent}%`
        : "saving..."
      : "save to files";

    return (
      <Chip
        mode="flat"
        icon={
          isExporting
            ? () => (
                <CircularProgressRing
                  progress={exportProgress}
                  size={16}
                  strokeWidth={2}
                  color={theme.colors.tertiary}
                  trackColor={theme.colors.surfaceContainerHighest}
                  showPercentage={false}
                />
              )
            : "folder-download-outline"
        }
        onPress={handlePress}
        style={[
          styles.chip,
          { backgroundColor: theme.colors.surfaceContainerHighest },
          style,
        ]}
        textStyle={[
          styles.label,
          { color: theme.colors.onSurfaceVariant },
          labelStyle,
        ]}
        accessibilityLabel={saveText}
        hitSlop={hitSlop}
      >
        {chipText}
      </Chip>
    );
  }

  return (
    <Button
      mode={mode}
      compact={compact}
      icon={
        isExporting
          ? () => (
              <CircularProgressRing
                progress={exportProgress}
                size={20}
                strokeWidth={2}
                color={theme.colors.tertiary}
                trackColor={theme.colors.surfaceContainerHighest}
                showPercentage={false}
              />
            )
          : "folder-download-outline"
      }
      textColor={isExporting ? theme.colors.tertiary : iconColor}
      onPress={handlePress}
      style={[styles.button, style]}
      contentStyle={[styles.content, contentStyle]}
      labelStyle={[
        styles.label,
        { color: isExporting ? theme.colors.tertiary : iconColor },
        labelStyle,
      ]}
      accessibilityLabel={saveText}
      hitSlop={hitSlop}
    >
      {saveText}
    </Button>
    );
  };

  return (
    <>
      {renderTrigger()}
      <ConfirmDialog
        visible={cancelDialogVisible}
        title="cancel save to files"
        message="are you sure you want to cancel saving this track?"
        confirmLabel="yes"
        cancelLabel="no"
        destructive
        onCancel={() => setCancelDialogVisible(false)}
        onConfirm={() => {
          setCancelDialogVisible(false);
          cancelSongExport(songId);
          setIsExporting(false);
          setExportProgress(0);
          onSaveCancelled?.();
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    marginLeft: -8,
  },
  chip: {
    height: 32,
    borderRadius: 9999,
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
  },
  label: {
    textTransform: "lowercase",
  },
  iconProgressContainer: {
    justifyContent: "center",
    alignItems: "center",
  },
});

export default SongSaveButton;
