import React from "react";
import { View } from "react-native";
import { useTheme } from "../theme";
import { Text } from "./Text";

export interface Bar {
  label: string;
  value: number; // already in display currency, minor units
  display: string;
}

/** Horizontal bars. Each bar has a text value, so colour is never the only signal. */
export function BarChart({ bars, summary }: { bars: Bar[]; summary: string }) {
  const t = useTheme();
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${summary}. ${bars.map((b) => `${b.label} ${b.display}`).join(", ")}`} style={{ gap: t.space["3"] }}>
      {bars.map((b) => (
        <View key={b.label} style={{ gap: t.space["1"] }} importantForAccessibility="no-hide-descendants">
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text variant="callout">{b.label}</Text>
            <Text variant="callout" tone="secondary">
              {b.display}
            </Text>
          </View>
          <View style={{ height: 12, borderRadius: 6, backgroundColor: t.color["bg.surfaceMuted"] }}>
            <View style={{ width: `${Math.round((b.value / max) * 100)}%`, height: 12, borderRadius: 6, backgroundColor: t.color["accent.default"] }} />
          </View>
        </View>
      ))}
    </View>
  );
}
