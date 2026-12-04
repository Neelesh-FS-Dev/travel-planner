import React from "react";
import { Text as RNText, type TextProps } from "react-native";
import { useTheme } from "../theme";

export type Variant = "display" | "title1" | "title2" | "headline" | "body" | "callout" | "caption" | "overline";
export type Tone = "primary" | "secondary" | "onAccent" | "accent" | "danger" | "success" | "warning";

// Dynamic Type: body text may grow to 200%; display sizes cap lower so layouts still fit.
const MAX_SCALE: Record<Variant, number> = { display: 1.5, title1: 1.75, title2: 2, headline: 2, body: 2, callout: 2, caption: 2, overline: 2 };

export function Text({ variant = "body", tone = "primary", style, ...rest }: TextProps & { variant?: Variant; tone?: Tone }) {
  const t = useTheme();
  const s = t.type[variant];
  const color = {
    primary: t.color["text.primary"],
    secondary: t.color["text.secondary"],
    onAccent: t.color["text.onAccent"],
    accent: t.color["accent.default"],
    danger: t.color["status.danger"],
    success: t.color["status.success"],
    warning: t.color["status.warning"],
  }[tone];
  return (
    <RNText
      maxFontSizeMultiplier={MAX_SCALE[variant]}
      {...rest}
      style={[{ fontSize: s.size, lineHeight: s.lineHeight, fontWeight: s.weight as "400", letterSpacing: s.letterSpacing, color }, style]}
    />
  );
}
