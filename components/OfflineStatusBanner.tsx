import React from "react";
import { StyleSheet, View } from "react-native";
import { ActivityIndicator, Button, Icon, Text, useTheme } from "react-native-paper";

import { useConnectivity } from "@/contexts/ConnectivityContext";
import { minimumTouchTarget, spacing } from "@/utils/spacing";

export function OfflineStatusBanner({
  visible = true,
}: {
  visible?: boolean;
}) {
  const theme = useTheme();
  const {
    manualOfflineMode,
    isServerReachable,
    isEffectivelyOffline,
    isChecking,
    setManualOfflineMode,
    recheckConnection,
  } = useConnectivity();

  if (!visible || !isEffectivelyOffline) {
    return null;
  }

  const isManual = manualOfflineMode;
  const backgroundColor = isManual
    ? theme.colors.secondaryContainer
    : theme.colors.errorContainer;
  const textColor = isManual
    ? theme.colors.onSecondaryContainer
    : theme.colors.onErrorContainer;
  const iconName = isManual ? "cloud-off-outline" : "server-network-off";
  const message = isManual
    ? "offline mode enabled"
    : isChecking
      ? "checking server connection..."
      : "server unreachable — offline";

  return (
    <View
      style={[styles.container, { backgroundColor }]}
      accessibilityLiveRegion="polite"
    >
      <View style={styles.left}>
        {!isManual && isChecking ? (
          <ActivityIndicator size={16} color={textColor} />
        ) : (
          <Icon source={iconName} size={18} color={textColor} />
        )}
        <Text
          variant="labelLarge"
          numberOfLines={1}
          accessibilityLiveRegion="polite"
          style={[styles.text, { color: textColor }]}
        >
          {message}
        </Text>
      </View>
      {isManual ? (
        <Button
          mode="text"
          textColor={textColor}
          labelStyle={styles.actionLabel}
          accessibilityLabel="go online"
          style={styles.action}
          onPress={() => setManualOfflineMode(false)}
        >
          go online
        </Button>
      ) : (
        <Button
          mode="text"
          textColor={textColor}
          labelStyle={styles.actionLabel}
          accessibilityLabel="retry server connection"
          style={styles.action}
          loading={isChecking}
          disabled={isChecking || isServerReachable}
          onPress={() => {
            void recheckConnection();
          }}
        >
          retry
        </Button>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    minHeight: minimumTouchTarget,
  },
  left: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingRight: spacing.sm,
  },
  text: {
    flexShrink: 1,
  },
  action: {
    minWidth: minimumTouchTarget,
    minHeight: minimumTouchTarget,
    justifyContent: "center",
  },
  actionLabel: {
    marginHorizontal: spacing.xs,
  },
});
