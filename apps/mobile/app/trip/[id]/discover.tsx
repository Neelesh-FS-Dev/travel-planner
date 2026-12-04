import React, { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { MapView, Marker } from "@/components/Map";
import type BottomSheet from "@gorhom/bottom-sheet";
import { useApp } from "@/lib/app-context";
import { useTrip } from "@/lib/hooks";
import { useDebounced } from "@/hooks/useDebounced";
import type { PlaceSummary } from "@/lib/place-types";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { Button } from "@/components/Button";
import { Chip } from "@/components/Chip";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { PlaceCard } from "@/components/PlaceCard";
import { TextField } from "@/components/TextField";
import { ErrorState, EmptyState } from "@/components/StateViews";
import { SkeletonList } from "@/components/Skeleton";
import { useTheme } from "@/theme";

const CATEGORIES = ["food", "sights", "outdoors", "shopping", "nightlife", "museums"] as const;

interface Filters {
  category?: (typeof CATEGORIES)[number];
  openNow: boolean;
  minRating?: number;
}

export default function Discover() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useApp();
  const { trip } = useTrip(id);
  const t = useTheme();
  const [query, setQuery] = useState("");
  const q = useDebounced(query, 300);
  const [filters, setFilters] = useState<Filters>({ openNow: false });
  const [view, setView] = useState<"list" | "map">("list");
  const [places, setPlaces] = useState<PlaceSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sheet = useRef<React.ComponentRef<typeof BottomSheet>>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const center = trip?.destination.location;

  useEffect(() => {
    if (!center) return;
    let active = true;
    setError(null);
    api
      .request<{ data: PlaceSummary[] }>("/places/search", {
        query: {
          q: q.trim() || undefined,
          lat: center.lat,
          lng: center.lng,
          category: filters.category,
          openNow: filters.openNow ? "true" : undefined,
          minRating: filters.minRating,
          limit: 20,
        },
      })
      .then((r) => active && setPlaces(r.data))
      .catch((e: { message: string }) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [api, center, q, filters, attempt]);

  const filterCount = (filters.openNow ? 1 : 0) + (filters.minRating ? 1 : 0);
  const listData = useMemo(() => places ?? [], [places]);

  if (!trip) return <Screen><SkeletonList rows={3} /></Screen>;
  if (!center) return <Screen><ErrorState message="The destination has no location yet, so nearby places cannot be found." /></Screen>;

  return (
    <Screen scroll={false}>
      <Stack.Screen options={{ title: "Discover" }} />
      <TextField label="Search places" value={query} onChangeText={setQuery} returnKeyType="search" autoCorrect={false} />
      <View style={{ flexDirection: "row", gap: t.space["2"], alignItems: "center" }}>
        <View style={{ flex: 1 }}>
          <SegmentedControl label="Result view" value={view} onChange={setView} options={[{ value: "list", label: "List" }, { value: "map", label: "Map" }]} />
        </View>
        <Button label={filterCount ? `Filters (${filterCount})` : "Filters"} variant="secondary" onPress={() => { setSheetOpen(true); sheet.current?.snapToIndex(0); }} />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: t.space["2"] }}>
        {CATEGORIES.map((c) => (
          <Chip key={c} label={c} selected={filters.category === c} onPress={() => setFilters((f) => ({ ...f, category: f.category === c ? undefined : c }))} />
        ))}
      </View>

      {error ? <ErrorState message={error} onRetry={() => setAttempt((a) => a + 1)} /> : null}
      {places === null && !error ? <SkeletonList rows={4} /> : null}

      {places && view === "list" ? (
        <FlatList
          data={listData}
          keyExtractor={(p) => `${p.provider}:${p.providerPlaceId}`}
          renderItem={({ item }) => <PlaceCard place={item} onPress={(p) => router.push(`/place/${p.provider}/${encodeURIComponent(p.providerPlaceId)}?trip=${id}`)} />}
          ItemSeparatorComponent={() => <View style={{ height: t.space["3"] }} />}
          ListEmptyComponent={<EmptyState title="No places found" body="Try another search or fewer filters." />}
          contentContainerStyle={{ paddingBottom: t.space["10"] }}
        />
      ) : null}

      {places && view === "map" ? (
        <MapView style={{ flex: 1, borderRadius: t.radius.lg }} initialRegion={{ latitude: center.lat, longitude: center.lng, latitudeDelta: 0.08, longitudeDelta: 0.08 }}>
          {listData.map((p) => (
            <Marker
              key={`${p.provider}:${p.providerPlaceId}`}
              coordinate={{ latitude: p.location.lat, longitude: p.location.lng }}
              title={p.name}
              accessibilityLabel={p.name}
              onCalloutPress={() => router.push(`/place/${p.provider}/${encodeURIComponent(p.providerPlaceId)}?trip=${id}`)}
            />
          ))}
        </MapView>
      ) : null}

      <Sheet ref={sheet} title="Filters" onClose={() => setSheetOpen(false)} snapPoints={["45%"]}>
        {sheetOpen ? (
          <>
            <Chip label="Open now" selected={filters.openNow} onPress={() => setFilters((f) => ({ ...f, openNow: !f.openNow }))} />
            <Text variant="headline">Minimum rating</Text>
            <View style={{ flexDirection: "row", gap: t.space["2"], flexWrap: "wrap" }}>
              {[undefined, 3.5, 4, 4.5].map((r) => (
                <Chip key={String(r)} label={r === undefined ? "Any" : `${r}+`} selected={filters.minRating === r} onPress={() => setFilters((f) => ({ ...f, minRating: r }))} />
              ))}
            </View>
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}
