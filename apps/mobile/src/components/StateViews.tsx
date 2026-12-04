import React from "react";
import { View } from "react-native";
import { useTheme } from "../theme";
import { Text } from "./Text";
import { Button } from "./Button";

export function EmptyState({ title, body, actionLabel, onAction }: { title: string; body?: string; actionLabel?: string; onAction?: () => void }) {
  const t = useTheme();
  return (
    <View accessibilityRole="summary" style={{ alignItems: "center", paddingVertical: t.space["10"], gap: t.space["3"] }}>
      <Text variant="title2">{title}</Text>
      {body ? <Text variant="body" tone="secondary" style={{ textAlign: "center" }}>{body}</Text> : null}
      {actionLabel && onAction ? <Button label={actionLabel} onPress={onAction} /> : null}
    </View>
  );
}

/** Errors say what happened and what the user can do. Offline is its own message. */
export function ErrorState({ message, onRetry, offline }: { message: string; onRetry?: () => void; offline?: boolean }) {
  const t = useTheme();
  return (
    <View accessible accessibilityRole="alert" style={{ alignItems: "center", paddingVertical: t.space["10"], gap: t.space["3"] }}>
      <Text variant="title2">{offline ? "You're offline" : "Something went wrong"}</Text>
      <Text variant="body" tone="secondary" style={{ textAlign: "center" }}>
        {offline ? "Showing what you saved on this device. Changes will sync when you reconnect." : message}
      </Text>
      {onRetry ? <Button label="Try again" onPress={onRetry} variant="secondary" /> : null}
    </View>
  );
}

export function OfflineBanner({ visible }: { visible: boolean }) {
  const t = useTheme();
  if (!visible) return null;
  return (
    <View accessible accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ backgroundColor: t.color["bg.surfaceMuted"], paddingVertical: t.space["2"], paddingHorizontal: t.space["4"] }}>
      <Text variant="callout" tone="warning">Offline. Changes are saved and will sync when you reconnect.</Text>
    </View>
  );
}
