import React from "react";
import { View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useTrip } from "@/lib/hooks";
import { daysUntil } from "@/lib/itinerary";
import { Screen } from "@/components/Screen";
import { Card } from "@/components/Card";
import { Text } from "@/components/Text";
import { Button } from "@/components/Button";
import { ErrorState } from "@/components/StateViews";
import { SkeletonList } from "@/components/Skeleton";
import { useTheme } from "@/theme";

const SECTIONS = [
  { key: "itinerary", label: "Itinerary", hint: "Days, stops and order" },
  { key: "discover", label: "Discover", hint: "Find places near the destination" },
  { key: "route", label: "Routes", hint: "Walking, transit or driving between stops" },
  { key: "budget", label: "Budget", hint: "Spending by category" },
  { key: "packing", label: "Packing", hint: "Checklist" },
  { key: "book", label: "Flights and hotels", hint: "Search on the provider's site" },
  { key: "share", label: "Share and export", hint: "Share link, calendar and PDF" },
] as const;

export default function TripOverview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { trip, error, loading, reload } = useTrip(id);
  const t = useTheme();

  if (loading && !trip) return <Screen><SkeletonList rows={3} /></Screen>;
  if (!trip) return <Screen><ErrorState message={error?.message ?? "This trip could not be loaded."} onRetry={reload} /></Screen>;

  const until = daysUntil(trip.startDate);
  const days = trip.days.length;
  return (
    <Screen>
      <Stack.Screen options={{ title: trip.title }} />
      <View style={{ gap: t.space["1"] }}>
        <Text variant="title1" accessibilityRole="header">{trip.title}</Text>
        <Text variant="body" tone="secondary">{trip.startDate} to {trip.endDate} · {days} day{days === 1 ? "" : "s"}</Text>
        <Text variant="callout" tone="accent">
          {until > 0 ? `Starts in ${until} day${until === 1 ? "" : "s"}` : until === 0 ? "Starts today" : "Under way or finished"}
        </Text>
      </View>
      {error ? <ErrorState message={error.message} onRetry={reload} /> : null}

      <View style={{ gap: t.space["3"] }}>
        {SECTIONS.map((s) => (
          <Button
            key={s.key}
            variant="ghost"
            label={s.label}
            hint={s.hint}
            onPress={() => router.push(`/trip/${id}/${s.key}`)}
            style={{ justifyContent: "flex-start", paddingHorizontal: t.space["4"], paddingVertical: t.space["3"], minHeight: 56 }}
          />
        ))}
      </View>
      <Card>
        <Text variant="caption" tone="secondary">
          Travellers: {trip.travelers.adults} adult{trip.travelers.adults === 1 ? "" : "s"}
          {trip.travelers.children ? `, ${trip.travelers.children} child${trip.travelers.children === 1 ? "" : "ren"}` : ""}
        </Text>
      </Card>
    </Screen>
  );
}
