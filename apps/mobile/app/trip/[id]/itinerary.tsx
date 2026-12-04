import React, { useState } from "react";
import { Alert, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { randomUUID } from "@/lib/uuid";
import { useApp } from "@/lib/app-context";
import { useTrip } from "@/lib/hooks";
import { dayLabel, groupByDay, itemsForDay, positionAt, validateTimes } from "@/lib/itinerary";
import type { ItemView } from "@/lib/types";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { Button } from "@/components/Button";
import { TextField } from "@/components/TextField";
import { Card } from "@/components/Card";
import { ItineraryRow } from "@/components/ItineraryRow";
import { ErrorState, EmptyState } from "@/components/StateViews";
import { SkeletonList } from "@/components/Skeleton";
import { useTheme } from "@/theme";

export default function Itinerary() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { engine } = useApp();
  const { trip, error, loading, reload } = useTrip(id);
  const t = useTheme();
  const [note, setNote] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<{ item: ItemView; start: string; end: string } | null>(null);
  const [timeError, setTimeError] = useState<string | null>(null);

  if (loading && !trip) return <Screen><SkeletonList rows={3} /></Screen>;
  if (!trip) return <Screen><ErrorState message={error?.message ?? "Could not load the itinerary."} onRetry={reload} /></Screen>;

  const groups = groupByDay(trip.items);

  const move = (dayId: string | null, from: number, to: number) => {
    const list = itemsForDay(trip.items, dayId);
    const moving = list[from];
    if (!moving || to < 0 || to >= list.length) return;
    // Position between the neighbours at the target index. Only the moved item is written.
    void engine.write({ tripId: id, kind: "move", entity: "item", id: moving.id, baseVersion: moving.version, payload: { position: positionAt(list, moving.id, to) } });
  };

  const addNote = (dayId: string | null, key: string) => {
    const text = (note[key] ?? "").trim();
    if (!text) return;
    const list = itemsForDay(trip.items, dayId);
    void engine.write({
      tripId: id,
      kind: "create",
      entity: "item",
      id: randomUUID(),
      payload: { type: "note", dayId, position: positionAt(list, "", list.length), data: { text } },
    });
    setNote((n) => ({ ...n, [key]: "" }));
  };

  const openEditor = (item: ItemView) => {
    setTimeError(null);
    setEditing({ item, start: item.startTime ?? "", end: item.endTime ?? "" });
  };

  const saveTimes = () => {
    if (!editing) return;
    const err = validateTimes(editing.start, editing.end);
    if (err) return setTimeError(err);
    void engine.write({
      tripId: id,
      kind: "update",
      entity: "item",
      id: editing.item.id,
      baseVersion: editing.item.version,
      payload: { startTime: editing.start || null, endTime: editing.end || null },
    });
    setEditing(null);
  };

  const remove = (item: ItemView) =>
    Alert.alert("Remove this stop?", titleOf(item), [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          setEditing(null);
          void engine.write({ tripId: id, kind: "delete", entity: "item", id: item.id, baseVersion: item.version });
        },
      },
    ]);

  const section = (key: string, title: string, dayId: string | null) => {
    const items = groups.get(dayId) ?? [];
    return (
      <View key={key} accessibilityLabel={title} style={{ gap: t.space["2"] }}>
        <Text variant="title2" accessibilityRole="header">{title}</Text>
        {items.length === 0 ? <Text variant="callout" tone="secondary">Nothing planned yet.</Text> : null}
        {items.map((item, index) => (
          <ItineraryRow
            key={item.id}
            item={item}
            index={index}
            count={items.length}
            onMove={(from, to) => move(dayId, from, to)}
            onOpen={openEditor}
          />
        ))}
        <TextField label={`Add a note to ${title}`} value={note[key] ?? ""} onChangeText={(v) => setNote((n) => ({ ...n, [key]: v }))} onSubmitEditing={() => addNote(dayId, key)} returnKeyType="done" />
        <Button label="Add note" variant="secondary" disabled={!(note[key] ?? "").trim()} onPress={() => addNote(dayId, key)} />
      </View>
    );
  };

  const days = [...trip.days].sort((a, b) => (a.date < b.date ? -1 : 1));
  return (
    <Screen>
      <Stack.Screen options={{ title: "Itinerary" }} />
      {editing ? (
        <Card style={{ gap: t.space["3"] }}>
          <Text variant="headline">Times for {titleOf(editing.item)}</Text>
          <TextField label="Start (HH:MM)" value={editing.start} onChangeText={(v) => setEditing({ ...editing, start: v })} placeholder="09:30" keyboardType="numbers-and-punctuation" maxLength={5} error={timeError ?? undefined} />
          <TextField label="End (HH:MM)" value={editing.end} onChangeText={(v) => setEditing({ ...editing, end: v })} placeholder="11:00" keyboardType="numbers-and-punctuation" maxLength={5} />
          <View style={{ flexDirection: "row", gap: t.space["2"] }}>
            <Button label="Save times" onPress={saveTimes} style={{ flex: 1 }} />
            <Button label="Cancel" variant="secondary" onPress={() => setEditing(null)} style={{ flex: 1 }} />
          </View>
          <Button label="Remove stop" variant="danger" onPress={() => remove(editing.item)} />
        </Card>
      ) : null}
      {days.length === 0 ? <EmptyState title="No days yet" body="Your trip dates create the days. Check the trip dates." /> : null}
      {days.map((d, i) => section(d.id, `Day ${i + 1}, ${dayLabel(d.date)}`, d.id))}
      {section("unscheduled", "Unscheduled", null)}
    </Screen>
  );
}

function titleOf(item: ItemView): string {
  if (item.type === "place") return String(item.data.name ?? "Place");
  if (item.type === "hotel") return String(item.data.name ?? "Hotel");
  if (item.type === "flight") return String(item.data.flightNumber ?? "Flight");
  return String(item.data.text ?? "Note");
}
