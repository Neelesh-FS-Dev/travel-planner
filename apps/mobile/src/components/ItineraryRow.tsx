import React from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";
import { GestureDetector, Gesture } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useTheme } from "../theme";
import { Text } from "./Text";
import type { ItemView } from "../lib/types";

export const ROW_HEIGHT = 84;

interface Props {
  item: ItemView;
  index: number;
  count: number;
  /** Connector text for travel time from the previous stop, if known. */
  travel?: string;
  onMove: (fromIndex: number, toIndex: number) => void;
  onOpen?: (item: ItemView) => void;
}

function titleOf(item: ItemView): string {
  if (item.type === "place") return String(item.data.name ?? "Place");
  if (item.type === "flight") return `Flight ${String(item.data.flightNumber ?? "")}`.trim();
  if (item.type === "hotel") return `Stay: ${String(item.data.name ?? "")}`;
  return String(item.data.text ?? "Note");
}

/**
 * One itinerary stop. Drag the handle to reorder; the same moves are available as accessibility
 * actions ("Move up", "Move down") so reordering never depends on a gesture alone.
 */
export const ItineraryRow = React.memo(function ItineraryRow({ item, index, count, travel, onMove, onOpen }: Props) {
  const t = useTheme();
  const y = useSharedValue(0);
  const title = titleOf(item);
  const time = item.startTime ? `${item.startTime}${item.endTime ? `–${item.endTime}` : ""}` : "No time set";

  const drag = Gesture.Pan()
    .activeOffsetY([-4, 4])
    .onUpdate((e) => {
      y.value = e.translationY;
    })
    .onEnd((e) => {
      const steps = Math.round(e.translationY / ROW_HEIGHT);
      const target = Math.min(count - 1, Math.max(0, index + steps));
      y.value = withSpring(0);
      if (target !== index) runOnJS(onMove)(index, target);
    });

  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }], zIndex: y.value !== 0 ? 10 : 0 }));

  const announce = (msg: string) => AccessibilityInfo.announceForAccessibility(msg);

  return (
    <Animated.View style={[{ minHeight: ROW_HEIGHT }, style]}>
      {travel ? (
        <Text variant="caption" tone="secondary" style={{ marginLeft: t.space["8"], marginBottom: t.space["1"] }}>
          {travel}
        </Text>
      ) : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: t.space["3"], backgroundColor: t.color["bg.surface"], borderRadius: t.radius.md, padding: t.space["3"], borderWidth: 1, borderColor: t.color["border.default"] }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${title}, ${time}`}
          accessibilityHint={onOpen ? "Opens time and remove options" : undefined}
          accessibilityActions={[
            { name: "increment", label: "Move down" },
            { name: "decrement", label: "Move up" },
          ]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === "decrement" && index > 0) {
              onMove(index, index - 1);
              announce(`Moved ${title} up`);
            }
            if (e.nativeEvent.actionName === "increment" && index < count - 1) {
              onMove(index, index + 1);
              announce(`Moved ${title} down`);
            }
          }}
          onPress={() => onOpen?.(item)}
          style={{ flex: 1, minHeight: t.touchTargetMin, justifyContent: "center", gap: 2 }}
        >
          <Text variant="caption" tone="accent">
            {time}
          </Text>
          <Text variant="headline" numberOfLines={1}>
            {title}
          </Text>
          {item.durationMinutes ? (
            <Text variant="caption" tone="secondary">
              About {item.durationMinutes} min
            </Text>
          ) : null}
        </Pressable>
        <GestureDetector gesture={drag}>
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={`Drag to reorder ${title}`}
            style={{ width: t.touchTargetMin, height: t.touchTargetMin, alignItems: "center", justifyContent: "center" }}
          >
            <Text variant="headline" tone="secondary">
              ≡
            </Text>
          </View>
        </GestureDetector>
      </View>
    </Animated.View>
  );
});
