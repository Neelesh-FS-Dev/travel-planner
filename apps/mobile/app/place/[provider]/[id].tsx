import React from "react";
import { Linking, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useApp } from "@/lib/app-context";
import { useTrip } from "@/lib/hooks";
import { randomUUID } from "@/lib/uuid";
import { itemsForDay, positionAt } from "@/lib/itinerary";
import type { PlaceDetail } from "@/lib/place-types";
import { useQuery } from "@/lib/query";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { PlacePhotoImage } from "@/components/PlacePhoto";
import { ErrorState } from "@/components/StateViews";
import { SkeletonList } from "@/components/Skeleton";
import { useTheme } from "@/theme";

export default function PlaceDetailScreen() {
  const { provider, id, trip: tripId } = useLocalSearchParams<{ provider: string; id: string; trip?: string }>();
  const { api, engine } = useApp();
  const t = useTheme();
  const { data: place, error, loading, retry } = useQuery(() => api.request<PlaceDetail>(`/places/${provider}/${encodeURIComponent(id)}`), [api, provider, id]);
  const { trip } = useTrip(tripId ?? "");

  if (loading) return <Screen><SkeletonList rows={2} /></Screen>;
  if (error || !place) return <Screen><ErrorState message={error?.message ?? "This place could not be loaded."} onRetry={retry} /></Screen>;

  const addTo = (dayId: string | null) => {
    if (!trip) return;
    const list = itemsForDay(trip.items, dayId);
    void engine.write({
      tripId: trip.id,
      kind: "create",
      entity: "item",
      id: randomUUID(),
      payload: {
        type: "place",
        dayId,
        position: positionAt(list, "", list.length),
        data: { provider: place.provider, providerPlaceId: place.providerPlaceId, name: place.name, location: place.location, address: place.address, categories: place.categories },
      },
    });
    router.back();
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: place.name }} />
      <Text variant="title1" accessibilityRole="header">{place.name}</Text>
      {place.photos.map((p) => (
        <PlacePhotoImage key={p.url} photo={p} name={place.name} />
      ))}
      <Text variant="callout" tone="secondary">{place.address}</Text>
      <Card style={{ gap: t.space["2"] }}>
        <Text variant="body">
          {place.rating !== null ? `★ ${place.rating.toFixed(1)}${place.ratingCount ? ` from ${place.ratingCount} ratings` : ""}` : "No rating yet"}
        </Text>
        {place.openNow !== null ? <Text variant="callout" tone={place.openNow ? "success" : "danger"}>{place.openNow ? "Open now" : "Closed now"}</Text> : null}
        {place.openingHours.map((line) => (
          <Text key={line} variant="caption" tone="secondary">{line}</Text>
        ))}
      </Card>

      {trip ? (
        <View style={{ gap: t.space["2"] }}>
          <Text variant="headline">Add to your trip</Text>
          {trip.days.map((d) => (
            <Button key={d.id} label={`Add to ${d.date}`} variant="secondary" onPress={() => addTo(d.id)} />
          ))}
          <Button label="Add to unscheduled" variant="ghost" onPress={() => addTo(null)} />
        </View>
      ) : null}

      {place.website ? <Button label="Open website" variant="ghost" onPress={() => Linking.openURL(place.website!)} hint="Opens in your browser" /> : null}
      <Text variant="caption" tone="secondary">{place.attribution}</Text>
    </Screen>
  );
}
