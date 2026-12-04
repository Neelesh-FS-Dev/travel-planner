import React, { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useApp, useEngineVersion } from "@/lib/app-context";
import { randomUUID } from "@/lib/uuid";
import type { PackingView } from "@/lib/types";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { Button } from "@/components/Button";
import { TextField } from "@/components/TextField";
import { EmptyState } from "@/components/StateViews";
import { useTheme } from "@/theme";

export default function Packing() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { engine, online } = useApp();
  const version = useEngineVersion();
  const t = useTheme();
  const [list, setList] = useState<PackingView[]>([]);
  const [label, setLabel] = useState("");

  // Server list refreshes when online; the composed list (cache + pending toggles) re-reads on every engine change.
  useEffect(() => {
    if (online) void engine.refreshPacking(id).catch(() => undefined);
  }, [engine, id, online]);

  useEffect(() => {
    void engine.composedPacking(id).then(setList);
  }, [engine, id, version]);

  const add = () => {
    const text = label.trim();
    if (!text) return;
    void engine.write({ tripId: id, kind: "create", entity: "packing", id: randomUUID(), payload: { label: text } });
    setLabel("");
  };

  const toggle = (p: PackingView) =>
    void engine.write({ tripId: id, kind: "update", entity: "packing", id: p.id, baseVersion: p.version, payload: { checked: !p.checked } });

  const done = list.filter((p) => p.checked).length;
  return (
    <Screen>
      <Stack.Screen options={{ title: "Packing" }} />
      <Text variant="callout" tone="secondary" accessibilityLiveRegion="polite">
        {done} of {list.length} packed
      </Text>
      <TextField label="Add an item" value={label} onChangeText={setLabel} onSubmitEditing={add} returnKeyType="done" maxLength={120} />
      <Button label="Add item" variant="secondary" disabled={!label.trim()} onPress={add} />
      {list.length === 0 ? <EmptyState title="Nothing on the list" body="Add passports, chargers, anything you do not want to forget." /> : null}
      <View accessibilityRole="list" style={{ gap: t.space["2"] }}>
        {list.map((p) => (
          <Pressable
            key={p.id}
            accessibilityRole="checkbox"
            accessibilityLabel={p.label}
            accessibilityState={{ checked: p.checked }}
            onPress={() => toggle(p)}
            style={{ minHeight: t.touchTargetMin, flexDirection: "row", alignItems: "center", gap: t.space["3"], paddingVertical: t.space["2"] }}
          >
            <View style={{ width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: t.color["accent.default"], backgroundColor: p.checked ? t.color["accent.default"] : "transparent" }} />
            <Text variant="body" style={{ textDecorationLine: p.checked ? "line-through" : "none", color: p.checked ? t.color["text.secondary"] : t.color["text.primary"] }}>
              {p.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </Screen>
  );
}
