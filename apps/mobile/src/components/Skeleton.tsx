import React, { useEffect } from "react";
import { View, type DimensionValue } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { useTheme } from "../theme";
import { useReducedMotion } from "../hooks/useReducedMotion";

/** Loading placeholder. With reduced motion on, it is a static fill with no shimmer. */
export function Skeleton({ width = "100%", height = 16, radius }: { width?: DimensionValue; height?: number; radius?: number }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const pulse = useSharedValue(0.5);
  useEffect(() => {
    if (reduced) return;
    pulse.value = withRepeat(withTiming(1, { duration: 900 }), -1, true);
  }, [reduced, pulse]);
  const style = useAnimatedStyle(() => ({ opacity: reduced ? 0.6 : pulse.value }));
  return (
    <Animated.View
      accessible={false}
      importantForAccessibility="no"
      style={[{ width, height, borderRadius: radius ?? t.radius.sm, backgroundColor: t.color["bg.surfaceMuted"] }, style]}
    />
  );
}

export function SkeletonList({ rows = 3 }: { rows?: number }) {
  return (
    <View accessibilityLabel="Loading" accessibilityRole="progressbar" style={{ gap: 12 }}>
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} height={88} radius={16} />
      ))}
    </View>
  );
}
