import { useEffect, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  StyleSheet,
  View,
} from "react-native";

import { ConnectStage, useAppTheme } from "@/types";
import { spacing } from "@/utils/spacing";

export interface ConnectProgressProps {
  stage: ConnectStage;
  loading?: boolean;
}

export function ConnectProgress({
  stage,
  loading = false,
}: ConnectProgressProps) {
  const theme = useAppTheme();
  const [pulseAnim] = useState(() => new Animated.Value(1));
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) setReduceMotion(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion,
    );

    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    let animation: Animated.CompositeAnimation | null = null;
    if (loading && !reduceMotion) {
      animation = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 0.35,
            duration: 650,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 650,
            useNativeDriver: true,
          }),
        ]),
      );
      animation.start();
    } else {
      pulseAnim.setValue(1);
    }

    return () => {
      if (animation) {
        animation.stop();
      }
      pulseAnim.setValue(1);
    };
  }, [loading, pulseAnim, reduceMotion]);

  const isStepOne = stage === "ping";
  const stepText = isStepOne ? "step 1 of 2" : "step 2 of 2";
  const statusText = loading
    ? isStepOne
      ? "checking server connection"
      : "logging in"
    : stepText;

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={statusText}
      accessibilityLiveRegion="polite"
      accessibilityValue={{
        min: 1,
        max: 2,
        now: isStepOne ? 1 : 2,
        text: statusText,
      }}
      accessibilityState={{ busy: loading }}
      style={styles.container}
    >
      <View style={styles.segmentsRow} importantForAccessibility="no-hide-descendants">
        {/* segment 1: server url */}
        <Animated.View
          style={[
            styles.segment,
            {
              backgroundColor: theme.colors.primary,
              opacity: isStepOne && loading ? pulseAnim : 1,
            },
          ]}
        />
        {/* segment 2: credentials */}
        <Animated.View
          style={[
            styles.segment,
            {
              backgroundColor: !isStepOne
                ? theme.colors.primary
                : theme.colors.outlineVariant,
              opacity: !isStepOne && loading ? pulseAnim : 1,
            },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs,
  },
  segmentsRow: {
    flexDirection: "row",
    gap: spacing.sm,
    height: spacing.xs,
    width: "100%",
  },
  segment: {
    flex: 1,
    height: "100%",
    borderRadius: spacing.xs / 2,
  },
});

export default ConnectProgress;
