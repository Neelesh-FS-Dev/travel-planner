import React from "react";
import { TextInput, View, type TextInputProps } from "react-native";
import { useTheme } from "../theme";
import { Text } from "./Text";

/** Labelled input. The label is the accessibility label; errors are announced with the field. */
export function TextField({ label, error, ...rest }: TextInputProps & { label: string; error?: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space["1"] }}>
      <Text variant="callout" tone="secondary">
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={error}
        placeholderTextColor={t.color["text.secondary"]}
        {...rest}
        style={{
          minHeight: t.touchTargetMin,
          borderWidth: 1,
          borderColor: error ? t.color["status.danger"] : t.color["border.default"],
          borderRadius: t.radius.md,
          paddingHorizontal: t.space["3"],
          color: t.color["text.primary"],
          backgroundColor: t.color["bg.surface"],
          fontSize: 16,
        }}
      />
      {error ? <Text variant="caption" tone="danger">{error}</Text> : null}
    </View>
  );
}
