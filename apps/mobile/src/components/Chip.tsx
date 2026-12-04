import React from "react";
import { Pressable } from "react-native";
import { useTheme } from "../theme";
import { Text } from "./Text";

/** Selectable filter chip. Announces its selected state to screen readers. */
export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={{
        minHeight: t.touchTargetMin,
        paddingHorizontal: t.space["3"],
        borderRadius: t.radius.pill,
        justifyContent: "center",
        borderWidth: 1,
        borderColor: selected ? t.color["accent.default"] : t.color["border.default"],
        backgroundColor: selected ? t.color["accent.subtle"] : t.color["bg.surface"],
      }}
    >
      <Text variant="callout" tone={selected ? "accent" : "primary"}>
        {label}
      </Text>
    </Pressable>
  );
}
