import React, { useState } from "react";
import { View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { MapView, Marker, Polyline } from "@/components/Map";
import { useApp } from "@/lib/app-context";
import { useTrip } from "@/lib/hooks";
import { decodePolyline } from "@/lib/polyline";
import { useQuery } from "@/lib/query";
import type { ItemView } from "@/lib/types";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { Chip } from "@/components/Chip";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Card } from "@/components/Card";
import { ErrorState, EmptyState } from "@/components/StateViews";
import { SkeletonList } from "@/components/Skeleton";
import { useTheme } from "@/theme";

type Mode = "walk" | "transit" | "drive";
interface RouteResult {
  mode: Mode;
  durationSeconds: number;
  distanceMeters: number;
  polyline: string;
  steps: { instruction: string; mode: Mode; durationSeconds: number; line: string | null }[];
  fetchedAt: string;
  stale: boolean;
}

/** Pick two stops with locations, then ask the server for a route. Map shows the decoded path. */
export default function RouteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useApp();
  const { trip, error: tripError, loading } = useTrip(id);
  const t = useTheme();
  const [from, setFrom] = useState<ItemView | null>(null);
  const [to, setTo] = useState<ItemView | null>(null);
  const [mode, setMode] = useState<Mode>("walk");

  const stops = (trip?.items ?? []).filter((i) => !i.deleted && i.data.location);
  const route = useQuery<RouteResult | null>(
    () =>
      from && to
        ? api.request<RouteResult>("/routes", {
            query: { from: `${from.data.location!.lat},${from.data.location!.lng}`, to: `${to.data.location!.lat},${to.data.location!.lng}`, mode },
          })
        : Promise.resolve(null),
    [api, from?.id, to?.id, mode],
  );

  if (loading && !trip) return <Screen><SkeletonList rows={2} /></Screen>;
  if (tripError && !trip) return <Screen><ErrorState message={tripError.message} /></Screen>;
  if (stops.length < 2) return <Screen><EmptyState title="Add two places first" body="Routes need two stops with a location. Add places from Discover." /></Screen>;

  const coords = route.data ? decodePolyline(route.data.polyline) : [];
  return (
    <Screen>
      <Stack.Screen options={{ title: "Routes" }} />
      <Text variant="headline">From</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: t.space["2"] }}>
        {stops.map((s) => (
          <Chip key={`f-${s.id}`} label={String(s.data.name ?? s.data.text ?? "Stop")} selected={from?.id === s.id} onPress={() => setFrom(s)} />
        ))}
      </View>
      <Text variant="headline">To</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: t.space["2"] }}>
        {stops.map((s) => (
          <Chip key={`t-${s.id}`} label={String(s.data.name ?? s.data.text ?? "Stop")} selected={to?.id === s.id} onPress={() => setTo(s)} />
        ))}
      </View>
      <SegmentedControl label="Travel mode" value={mode} onChange={setMode} options={[{ value: "walk", label: "Walk" }, { value: "transit", label: "Transit" }, { value: "drive", label: "Drive" }]} />

      {route.loading && from && to ? <SkeletonList rows={1} /> : null}
      {route.error ? <ErrorState message={route.error.message} onRetry={route.retry} offline={route.error.isOffline} /> : null}
      {route.data ? (
        <>
          <Card>
            <Text variant="headline">
              {Math.round(route.data.durationSeconds / 60)} min · {(route.data.distanceMeters / 1000).toFixed(1)} km
            </Text>
            {route.data.stale ? <Text variant="caption" tone="secondary">Showing a saved route. Times may have changed.</Text> : null}
          </Card>
          <MapView
            style={{ height: 260, borderRadius: t.radius.lg }}
            initialRegion={{ latitude: coords[0]?.lat ?? 0, longitude: coords[0]?.lng ?? 0, latitudeDelta: 0.05, longitudeDelta: 0.05 }}
          >
            {coords.length ? <Polyline coordinates={coords.map((c) => ({ latitude: c.lat, longitude: c.lng }))} strokeWidth={4} strokeColor={t.color["accent.default"]} /> : null}
            <Marker coordinate={{ latitude: from!.data.location!.lat, longitude: from!.data.location!.lng }} title="From" />
            <Marker coordinate={{ latitude: to!.data.location!.lat, longitude: to!.data.location!.lng }} title="To" />
          </MapView>
          <View accessibilityRole="list" style={{ gap: t.space["2"] }}>
            {route.data.steps.map((s, i) => (
              <Text key={i} variant="callout" accessibilityRole="text">
                {i + 1}. {s.instruction}
                {s.line ? ` (${s.line})` : ""} · {Math.round(s.durationSeconds / 60)} min
              </Text>
            ))}
          </View>
        </>
      ) : null}
    </Screen>
  );
}
