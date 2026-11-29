import React, { useCallback, useEffect } from "react";
import {
  LayoutChangeEvent,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { Icon } from "react-native-paper";
import Animated, {
  runOnJS,
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { useAppTheme } from "@/types";
import { triggerHapticSelection } from "@/utils/haptics";

export interface DraggableListRenderItemInfo<T> {
  item: T;
  index: number;
  dragHandle: React.ReactNode;
}

export interface DraggableListProps<T> {
  data: T[];
  keyExtractor: (item: T, index: number) => string;
  renderItem: (info: DraggableListRenderItemInfo<T>) => React.ReactNode;
  onReorder: (fromIndex: number, toIndex: number) => void;
  disabled?: boolean;
  estimatedItemHeight?: number;
  style?: StyleProp<ViewStyle>;
  itemContainerStyle?: StyleProp<ViewStyle>;
}

interface DraggableRowProps<T> {
  item: T;
  index: number;
  count: number;
  disabled: boolean;
  estimatedItemHeight: number;
  activeIndex: SharedValue<number>;
  targetIndex: SharedValue<number>;
  dragY: SharedValue<number>;
  itemHeights: SharedValue<number[]>;
  onMeasureHeight: (index: number, height: number) => void;
  onCommitReorder: (fromIndex: number, toIndex: number) => void;
  renderItem: (info: DraggableListRenderItemInfo<T>) => React.ReactNode;
  itemContainerStyle?: StyleProp<ViewStyle>;
}

function getHeightAt(heights: number[], idx: number, fallback: number): number {
  "worklet";
  const h = heights[idx];
  return h && h > 0 ? h : fallback;
}

function computeTargetIndex(
  fromIndex: number,
  translationY: number,
  count: number,
  heights: number[],
  fallback: number,
): number {
  "worklet";
  if (fromIndex < 0 || fromIndex >= count) return fromIndex;

  let target = fromIndex;
  if (translationY > 0) {
    let remaining = translationY;
    for (let i = fromIndex + 1; i < count; i++) {
      const h = getHeightAt(heights, i, fallback);
      if (remaining >= h * 0.5) {
        remaining -= h;
        target = i;
      } else {
        break;
      }
    }
  } else if (translationY < 0) {
    let remaining = -translationY;
    for (let i = fromIndex - 1; i >= 0; i--) {
      const h = getHeightAt(heights, i, fallback);
      if (remaining >= h * 0.5) {
        remaining -= h;
        target = i;
      } else {
        break;
      }
    }
  }
  return target;
}

function DraggableRow<T>({
  item,
  index,
  count,
  disabled,
  estimatedItemHeight,
  activeIndex,
  targetIndex,
  dragY,
  itemHeights,
  onMeasureHeight,
  onCommitReorder,
  renderItem,
  itemContainerStyle,
}: DraggableRowProps<T>) {
  const theme = useAppTheme();

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const h = e.nativeEvent.layout.height;
      if (h > 0) {
        onMeasureHeight(index, h);
      }
    },
    [index, onMeasureHeight],
  );

  const panGesture = Gesture.Pan()
    .enabled(!disabled && count > 1)
    .minDistance(2)
    .onStart(() => {
      activeIndex.value = index;
      targetIndex.value = index;
      dragY.value = 0;
      runOnJS(triggerHapticSelection)();
    })
    .onUpdate((event) => {
      if (activeIndex.value !== index) return;
      dragY.value = event.translationY;

      const nextTarget = computeTargetIndex(
        index,
        event.translationY,
        count,
        itemHeights.value,
        estimatedItemHeight,
      );

      if (nextTarget !== targetIndex.value) {
        targetIndex.value = nextTarget;
        runOnJS(triggerHapticSelection)();
      }
    })
    .onFinalize(() => {
      if (activeIndex.value !== index) return;
      const from = activeIndex.value;
      const to = targetIndex.value;
      activeIndex.value = -1;
      targetIndex.value = -1;
      dragY.value = 0;
      if (from !== -1 && to !== -1 && from !== to) {
        runOnJS(onCommitReorder)(from, to);
      }
    });

  const animatedStyle = useAnimatedStyle(() => {
    const active = activeIndex.value;
    const target = targetIndex.value;

    if (active === index) {
      return {
        transform: [
          { translateY: dragY.value },
          { scale: withTiming(1.015, { duration: 100 }) },
        ],
        zIndex: 100,
        elevation: 6,
        shadowColor: "#000",
        shadowOpacity: 0.18,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 4 },
        backgroundColor: theme.colors.surfaceContainerHigh,
      };
    }

    let shift = 0;
    if (active !== -1) {
      const activeH = getHeightAt(
        itemHeights.value,
        active,
        estimatedItemHeight,
      );
      if (active < target && index > active && index <= target) {
        shift = -activeH;
      } else if (active > target && index < active && index >= target) {
        shift = activeH;
      }
    }

    return {
      transform: [
        { translateY: withTiming(shift, { duration: 150 }) },
        { scale: 1 },
      ],
      zIndex: 0,
      elevation: 0,
      shadowOpacity: 0,
    };
  });

  const dragHandle = (
    <GestureDetector gesture={panGesture}>
      <View
        style={[styles.dragHandle, disabled && styles.dragHandleDisabled]}
        accessibilityRole="adjustable"
        accessibilityLabel="drag to reorder"
        accessibilityHint="drag up or down to change position"
        hitSlop={6}
      >
        <Icon
          source="drag-vertical"
          size={22}
          color={
            disabled
              ? theme.colors.surfaceDisabled
              : theme.colors.onSurfaceVariant
          }
        />
      </View>
    </GestureDetector>
  );

  return (
    <Animated.View
      onLayout={handleLayout}
      style={[styles.rowContainer, itemContainerStyle, animatedStyle]}
    >
      {renderItem({ item, index, dragHandle })}
    </Animated.View>
  );
}

export function DraggableList<T>({
  data,
  keyExtractor,
  renderItem,
  onReorder,
  disabled = false,
  estimatedItemHeight = 56,
  style,
  itemContainerStyle,
}: DraggableListProps<T>) {
  const activeIndex = useSharedValue(-1);
  const targetIndex = useSharedValue(-1);
  const dragY = useSharedValue(0);
  const itemHeights = useSharedValue<number[]>([]);

  useEffect(() => {
    // Trim stale heights when list shrinks
    if (itemHeights.value.length > data.length) {
      itemHeights.value = itemHeights.value.slice(0, data.length);
    }
  }, [data.length, itemHeights]);

  const handleMeasureHeight = useCallback(
    (index: number, height: number) => {
      const current = itemHeights.value;
      if (current[index] === height) return;
      const next = [...current];
      next[index] = height;
      itemHeights.value = next;
    },
    [itemHeights],
  );

  const handleCommitReorder = useCallback(
    (fromIndex: number, toIndex: number) => {
      onReorder(fromIndex, toIndex);
    },
    [onReorder],
  );

  return (
    <View style={style}>
      {data.map((item, index) => (
        <DraggableRow
          key={keyExtractor(item, index)}
          item={item}
          index={index}
          count={data.length}
          disabled={disabled}
          estimatedItemHeight={estimatedItemHeight}
          activeIndex={activeIndex}
          targetIndex={targetIndex}
          dragY={dragY}
          itemHeights={itemHeights}
          onMeasureHeight={handleMeasureHeight}
          onCommitReorder={handleCommitReorder}
          renderItem={renderItem}
          itemContainerStyle={itemContainerStyle}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  rowContainer: {
    borderRadius: 8,
  },
  dragHandle: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  dragHandleDisabled: {
    opacity: 0.4,
  },
});

export default DraggableList;
