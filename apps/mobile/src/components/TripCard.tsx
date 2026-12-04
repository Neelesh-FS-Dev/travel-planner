import React from "react";
import { Pressable } from "react-native";
import { router } from "expo-router";
import { useTheme } from "../theme";
import { Text } from "./Text";
import { Card } from "./Card";
import { daysUntil } from "../lib/itinerary";
import type { TripSummary } from "../lib/types";

export const TripCard = React.memo(function TripCard({ trip }: { trip: TripSummary }) {
  const t = useTheme();
  const d = daysUntil(trip.startDate);
  const when = d > 0 ? `Starts in ${d} day${d === 1 ? "" : "s"}` : d === 0 ? "Starts today" : "In progress or past";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${trip.title}, ${trip.startDate} to ${trip.endDate}. ${when}`} onPress={() => router.push(`/trip/${trip.id}`)} style={{ minHeight: t.touchTargetMin }}>
      <Card style={{ gap: t.space["1"] }}>
        <Text variant="title2" numberOfLines={1}>
          {trip.title}
        </Text>
        <Text variant="callout" tone="secondary">
          {trip.startDate} to {trip.endDate}
        </Text>
        <Text variant="caption" tone="accent">
          {when}
        </Text>
      </Card>
    </Pressable>
  );
});
