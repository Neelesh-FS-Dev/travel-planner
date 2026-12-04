import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { MONTHS, WEEKDAYS, monthWeeks, tapDay, type Range } from "@/lib/dates";
import { useTheme } from "@/theme";
import { Text } from "./Text";

/** Month grid for picking a start and end date. Every day is a 44pt target with a full label. */
export function DateRange({ value, onChange, initialMonth }: { value: Range; onChange: (r: Range) => void; initialMonth?: string }) {
  const t = useTheme();
  const seed = initialMonth ?? value.start ?? new Date().toISOString().slice(0, 10);
  const [cursor, setCursor] = useState({ y: Number(seed.slice(0, 4)), m: Number(seed.slice(5, 7)) - 1 });
  const weeks = monthWeeks(cursor.y, cursor.m);
  const shift = (n: number) => {
    const d = new Date(Date.UTC(cursor.y, cursor.m + n, 1));
    setCursor({ y: d.getUTCFullYear(), m: d.getUTCMonth() });
  };
  const size = t.touchTargetMin;

  return (
    <View accessibilityLabel="Date range" style={{ gap: t.space["2"] }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => shift(-1)} style={{ minWidth: size, minHeight: size, alignItems: "center", justifyContent: "center" }}>
          <Text variant="headline" tone="accent">‹</Text>
        </Pressable>
        <Text variant="headline" accessibilityRole="header">{`${MONTHS[cursor.m]} ${cursor.y}`}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => shift(1)} style={{ minWidth: size, minHeight: size, alignItems: "center", justifyContent: "center" }}>
          <Text variant="headline" tone="accent">›</Text>
        </Pressable>
      </View>
      <View style={{ flexDirection: "row" }}>
        {WEEKDAYS.map((w) => (
          <Text key={w} variant="caption" tone="secondary" style={{ flex: 1, textAlign: "center" }} accessible={false}>{w}</Text>
        ))}
      </View>
      {weeks.map((week, wi) => (
        <View key={wi} style={{ flexDirection: "row" }}>
          {week.map((cell, di) => {
            if (!cell) return <View key={di} style={{ flex: 1, height: size }} />;
            const isStart = cell.iso === value.start;
            const isEnd = cell.iso === value.end;
            const inRange = !!value.start && !!value.end && cell.iso > value.start && cell.iso < value.end;
            const selected = isStart || isEnd;
            const role = isStart ? "start" : isEnd ? "end" : inRange ? "in range" : "";
            return (
              <Pressable
                key={di}
                accessibilityRole="button"
                accessibilityLabel={`${cell.iso}${role ? `, ${role}` : ""}`}
                accessibilityState={{ selected }}
                onPress={() => onChange(tapDay(value, cell.iso))}
                style={{ flex: 1, height: size, alignItems: "center", justifyContent: "center", borderRadius: t.radius.sm, backgroundColor: selected ? t.color["accent.default"] : inRange ? t.color["accent.subtle"] : "transparent" }}
              >
                <Text variant="callout" tone={selected ? "onAccent" : "primary"} accessible={false}>{String(cell.day)}</Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
