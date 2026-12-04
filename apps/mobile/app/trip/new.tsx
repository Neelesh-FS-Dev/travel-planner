import React, { useEffect, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { router, Stack } from "expo-router";
import { useApp } from "@/lib/app-context";
import { useDebounced } from "@/hooks/useDebounced";
import type { PlaceSuggestion } from "@/lib/place-types";
import { randomUUID } from "@/lib/uuid";
import { Screen } from "@/components/Screen";
import { Button } from "@/components/Button";
import { Text } from "@/components/Text";
import { TextField } from "@/components/TextField";
import { DateRange } from "@/components/DateRange";
import { Card } from "@/components/Card";
import { ApiError } from "@/lib/problem";
import { useTheme } from "@/theme";

const MAX_TRIP_DAYS = 365;
const dayCount = (a: string, b: string) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000 + 1;

interface Draft {
  destination?: PlaceSuggestion;
  startDate: string;
  endDate: string;
  adults: number;
  children: number;
  title: string;
}

/** Three steps: destination, dates and travellers, then a name. Each step validates before moving on. */
export default function NewTrip() {
  const { api, engine } = useApp();
  const t = useTheme();
  const [step, setStep] = useState(0);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [sessionToken] = useState(() => randomUUID());
  const debounced = useDebounced(query, 300);
  const [draft, setDraft] = useState<Draft>({ startDate: "", endDate: "", adults: 1, children: 0, title: "" });
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (debounced.trim().length < 2) return setSuggestions([]);
    api
      .request<{ data: PlaceSuggestion[] }>("/places/autocomplete", { query: { q: debounced.trim(), sessionToken } })
      .then((r) => setSuggestions(r.data))
      .catch(() => setSuggestions([]));
  }, [api, debounced, sessionToken]);

  const next = () => {
    const e: Record<string, string> = {};
    if (step === 0 && !draft.destination) e.destination = "Choose a destination from the list.";
    if (step === 1) {
      if (!draft.startDate || !draft.endDate) e.endDate = "Pick a start and an end date.";
      else if (dayCount(draft.startDate, draft.endDate) > MAX_TRIP_DAYS) e.endDate = `A trip can be at most ${MAX_TRIP_DAYS} days.`;
    }
    setErrors(e);
    if (Object.keys(e).length) return;
    if (step === 0 && !draft.title) setDraft((d) => ({ ...d, title: `Trip to ${d.destination?.primaryText ?? ""}`.trim() }));
    setStep((s) => s + 1);
  };

  const create = async () => {
    if (!draft.destination || !draft.title.trim()) return setErrors({ title: "Give the trip a name." });
    setBusy(true);
    try {
      const trip = await api.request<{ id: string }>("/trips", {
        method: "POST",
        idempotencyKey: true,
        body: {
          title: draft.title.trim(),
          destination: { provider: draft.destination.provider, providerPlaceId: draft.destination.providerPlaceId },
          startDate: draft.startDate,
          endDate: draft.endDate,
          travelers: { adults: draft.adults, children: draft.children },
        },
      });
      await engine.refreshTrip(trip.id);
      router.replace(`/trip/${trip.id}`);
    } catch (err) {
      const e = err as ApiError;
      Alert.alert("Could not create the trip", e.isOffline ? "Creating a trip needs a connection." : e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: ["Destination", "Dates", "Name"][step] }} />
      <Text variant="callout" tone="secondary" accessibilityLiveRegion="polite">
        Step {step + 1} of 3
      </Text>

      {step === 0 ? (
        <View style={{ gap: t.space["3"] }}>
          <TextField label="Where are you going?" value={query} onChangeText={(v) => { setQuery(v); setDraft((d) => ({ ...d, destination: undefined })); }} error={errors.destination} autoFocus />
          {suggestions.map((s) => (
            <Pressable
              key={`${s.provider}:${s.providerPlaceId}`}
              accessibilityRole="button"
              accessibilityLabel={`${s.primaryText}, ${s.secondaryText}`}
              accessibilityState={{ selected: draft.destination?.providerPlaceId === s.providerPlaceId }}
              onPress={() => setDraft((d) => ({ ...d, destination: s }))}
              style={{ minHeight: t.touchTargetMin, justifyContent: "center" }}
            >
              <Card style={{ borderColor: draft.destination?.providerPlaceId === s.providerPlaceId ? t.color["accent.default"] : t.color["border.default"] }}>
                <Text variant="headline">{s.primaryText}</Text>
                <Text variant="caption" tone="secondary">{s.secondaryText}</Text>
              </Card>
            </Pressable>
          ))}
        </View>
      ) : null}

      {step === 1 ? (
        <View style={{ gap: t.space["3"] }}>
          <Text variant="callout" tone="secondary">Tap a start day, then an end day.</Text>
          <DateRange
            value={{ start: draft.startDate || null, end: draft.endDate || null }}
            onChange={(r) => setDraft((d) => ({ ...d, startDate: r.start ?? "", endDate: r.end ?? "" }))}
          />
          {errors.endDate ? <Text variant="caption" tone="danger" accessibilityRole="alert">{errors.endDate}</Text> : null}
          <Counter label="Adults" value={draft.adults} min={1} max={9} onChange={(v) => setDraft((d) => ({ ...d, adults: v }))} />
          <Counter label="Children" value={draft.children} min={0} max={9} onChange={(v) => setDraft((d) => ({ ...d, children: v }))} />
        </View>
      ) : null}

      {step === 2 ? (
        <TextField label="Trip name" value={draft.title} onChangeText={(v) => setDraft((d) => ({ ...d, title: v }))} error={errors.title} maxLength={120} />
      ) : null}

      <View style={{ flexDirection: "row", gap: t.space["3"], marginTop: t.space["4"] }}>
        {step > 0 ? <Button label="Back" variant="secondary" onPress={() => setStep((s) => s - 1)} style={{ flex: 1 }} /> : null}
        {step < 2 ? (
          <Button label="Next" onPress={next} style={{ flex: 1 }} />
        ) : (
          <Button label="Create trip" loading={busy} onPress={create} style={{ flex: 1 }} />
        )}
      </View>
    </Screen>
  );
}

function Counter({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }} accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ min, max, now: value }} accessibilityActions={[{ name: "increment", label: "Increase" }, { name: "decrement", label: "Decrease" }]} onAccessibilityAction={(e) => onChange(Math.min(max, Math.max(min, value + (e.nativeEvent.actionName === "increment" ? 1 : -1))))}>
      <Text variant="headline">{label}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: t.space["3"] }}>
        <Button label="−" variant="secondary" disabled={value <= min} onPress={() => onChange(value - 1)} hint={`Decrease ${label}`} style={{ minWidth: t.touchTargetMin }} />
        <Text variant="headline" accessible={false}>{value}</Text>
        <Button label="+" variant="secondary" disabled={value >= max} onPress={() => onChange(value + 1)} hint={`Increase ${label}`} style={{ minWidth: t.touchTargetMin }} />
      </View>
    </View>
  );
}
