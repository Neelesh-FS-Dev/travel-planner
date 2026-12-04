import React from "react";
import { ActivityIndicator, Pressable, type StyleProp, type ViewStyle } from "react-native";
import { useTheme } from "../theme";
import { Text } from "./Text";

type Variant = "primary" | "secondary" | "ghost" | "danger";

interface Props {
  label: string;
  onPress: () => void;
  variant?: Variant;
  disabled?: boolean;
  loading?: boolean;
  /** Screen-reader hint, for actions whose effect is not obvious from the label. */
  hint?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Touch target is at least 44pt tall (design tokens). Loading and disabled states announce themselves. */
export function Button({ label, onPress, variant = "primary", disabled, loading, hint, style, testID }: Props) {
  const t = useTheme();
  const isDisabled = disabled || loading;
  const bg = {
    primary: t.color["accent.default"],
    secondary: t.color["bg.surfaceMuted"],
    ghost: "transparent",
    danger: t.color["status.danger"],
  }[variant];
  const onFilled = variant === "primary" || variant === "danger";
  const fg = onFilled ? t.color["text.onAccent"] : t.color["text.primary"];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      disabled={isDisabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        {
          minHeight: t.touchTargetMin,
          minWidth: t.touchTargetMin,
          paddingHorizontal: t.space["4"],
          borderRadius: t.radius.md,
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "row",
          backgroundColor: bg,
          borderWidth: variant === "ghost" ? 1 : 0,
          borderColor: t.color["border.default"],
          opacity: isDisabled ? 0.5 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} style={{ marginRight: t.space["2"] }} /> : null}
      <Text variant="headline" style={{ color: fg }}>
        {label}
      </Text>
    </Pressable>
  );
}
