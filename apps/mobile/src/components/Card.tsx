import React from "react";
import { View, type ViewProps } from "react-native";
import { useTheme } from "../theme";

export function Card({ style, ...rest }: ViewProps) {
  const t = useTheme();
  return (
    <View
      {...rest}
      style={[{ backgroundColor: t.color["bg.surface"], borderRadius: t.radius.lg, padding: t.space["4"], borderWidth: 1, borderColor: t.color["border.default"] }, style]}
    />
  );
}
