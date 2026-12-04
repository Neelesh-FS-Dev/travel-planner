import React from "react";
import { Pressable, View } from "react-native";
import { useTheme } from "../theme";
import { Text } from "./Text";

export function SegmentedControl<T extends string>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const t = useTheme();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={{ flexDirection: "row", backgroundColor: t.color["bg.surfaceMuted"], borderRadius: t.radius.md, padding: 4 }}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityLabel={o.label}
            accessibilityState={{ selected }}
            onPress={() => onChange(o.value)}
            style={{ flex: 1, minHeight: t.touchTargetMin, borderRadius: t.radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: selected ? t.color["bg.surface"] : "transparent" }}
          >
            <Text variant="callout" tone={selected ? "accent" : "secondary"}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
