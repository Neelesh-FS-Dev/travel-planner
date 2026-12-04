import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, View } from "react-native";
import { router } from "expo-router";
import { FlashList } from "@shopify/flash-list";
import { useApp, useEngineVersion } from "@/lib/app-context";
import type { TripSummary } from "@/lib/types";
import { Screen } from "@/components/Screen";
import { Button } from "@/components/Button";
import { Text } from "@/components/Text";
import { TripCard } from "@/components/TripCard";
import { EmptyState, ErrorState, OfflineBanner } from "@/components/StateViews";
import { SkeletonList } from "@/components/Skeleton";
import { useTheme } from "@/theme";

export default function Home() {
  const { engine, online, user } = useApp();
  useEngineVersion();
  const t = useTheme();
  const [trips, setTrips] = useState<TripSummary[] | null>(null);
  const [error, setError] = useState<{ offline: boolean; message: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      setTrips(await engine.refreshTrips());
      setError(null);
    } catch (err) {
      // Offline or failed: show what is cached on the device, and say why it may be stale.
      const e = err as { isOffline?: boolean; message: string };
      setError({ offline: !!e.isOffline, message: e.message });
      setTrips(await engine.cachedTrips());
    } finally {
      setRefreshing(false);
    }
  }, [engine]);

  useEffect(() => {
    void load();
  }, [load, online]);

  return (
    <Screen scroll={false}>
      <OfflineBanner visible={!online} />
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text variant="title1" accessibilityRole="header">
          {user?.displayName ? `Hi, ${user.displayName.split(" ")[0]}` : "Your trips"}
        </Text>
        <Button label="New trip" onPress={() => router.push("/trip/new")} style={{ minHeight: t.touchTargetMin }} />
      </View>

      {trips === null ? (
        <SkeletonList rows={3} />
      ) : error && !error.offline && trips.length === 0 ? (
        <ErrorState message={error.message} onRetry={load} />
      ) : (
        <FlashList
          data={trips}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <TripCard trip={item} />}
          ItemSeparatorComponent={() => <View style={{ height: t.space["3"] }} />}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
          ListEmptyComponent={<EmptyState title="No trips yet" body="Start with a destination and dates. You can add the rest later." actionLabel="Plan a trip" onAction={() => router.push("/trip/new")} />}
          ListFooterComponent={<Button label="Settings" variant="ghost" onPress={() => router.push("/settings")} style={{ marginTop: t.space["6"] }} />}
        />
      )}
    </Screen>
  );
}
