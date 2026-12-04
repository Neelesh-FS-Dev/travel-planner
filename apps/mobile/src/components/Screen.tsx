import React from "react";
import { ScrollView, View, type ViewProps } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme } from "../theme";

/** Page container: safe areas, background from tokens, and an optional scroll body. */
export function Screen({ children, scroll = true, style, ...rest }: ViewProps & { scroll?: boolean }) {
  const t = useTheme();
  const inner = scroll ? (
    <ScrollView contentContainerStyle={{ padding: t.space["4"], gap: t.space["4"], paddingBottom: t.space["10"] }} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  ) : (
    <View style={{ flex: 1, padding: t.space["4"], gap: t.space["4"] }}>{children}</View>
  );
  return (
    <SafeAreaView edges={["bottom", "left", "right"]} style={[{ flex: 1, backgroundColor: t.color["bg.canvas"] }, style]} {...rest}>
      {inner}
    </SafeAreaView>
  );
}
