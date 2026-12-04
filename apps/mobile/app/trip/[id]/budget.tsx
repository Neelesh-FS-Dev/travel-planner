import React from "react";
import { View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useApp } from "@/lib/app-context";
import { useTrip } from "@/lib/hooks";
import { convertMinor, formatMinor } from "@/lib/money";
import { useQuery } from "@/lib/query";
import type { ItemType } from "@/lib/types";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { Card } from "@/components/Card";
import { BarChart } from "@/components/BarChart";
import { ErrorState, EmptyState } from "@/components/StateViews";
import { SkeletonList } from "@/components/Skeleton";
import { useTheme } from "@/theme";

const LABEL: Record<ItemType, string> = { place: "Places", flight: "Flights", hotel: "Hotels", note: "Other" };

/** Costs grouped by type, converted to the user's currency with the day's rates (indicative). */
export default function Budget() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, engine } = useApp();
  const { trip, loading } = useTrip(id);
  const t = useTheme();
  const display = user?.currency ?? trip?.budget?.currency ?? "USD";

  const rates = useQuery(
    () => engine.fxRates(display),
    [engine, display],
  );

  if (loading && !trip) return <Screen><SkeletonList rows={2} /></Screen>;
  if (!trip) return <Screen><ErrorState message="This trip could not be loaded." /></Screen>;

  const costed = trip.items.filter((i) => !i.deleted && i.cost);
  if (costed.length === 0) return <Screen><EmptyState title="No costs yet" body="Add a cost to a stop to see your spending here." /></Screen>;

  const byType = new Map<ItemType, number>();
  let skipped = 0;
  let total = 0;
  for (const item of costed) {
    const cost = item.cost!;
    const converted = rates.data ? convertMinor(cost.amount, cost.currency, display, rates.data.rates) : cost.currency === display ? cost.amount : null;
    if (converted === null) {
      skipped += 1;
      continue;
    }
    byType.set(item.type, (byType.get(item.type) ?? 0) + converted);
    total += converted;
  }
  const bars = [...byType.entries()].map(([type, value]) => ({ label: LABEL[type], value, display: formatMinor(value, display) }));

  return (
    <Screen>
      <Stack.Screen options={{ title: "Budget" }} />
      <Card style={{ gap: t.space["1"] }}>
        <Text variant="caption" tone="secondary">Total spending</Text>
        <Text variant="title1" accessibilityRole="text">{formatMinor(total, display)}</Text>
        {trip.budget ? <Text variant="callout" tone="secondary">Budget {formatMinor(trip.budget.amount, trip.budget.currency)}</Text> : null}
        {rates.data ? <Text variant="caption" tone="secondary">Rates as of {rates.data.asOf}. Indicative only.</Text> : null}
        {rates.error ? <Text variant="caption" tone="warning">Rates unavailable offline. Showing same-currency costs only.</Text> : null}
        {skipped > 0 ? <Text variant="caption" tone="warning">{skipped} cost{skipped === 1 ? "" : "s"} could not be converted.</Text> : null}
      </Card>
      {rates.loading && !rates.data ? <SkeletonList rows={1} /> : null}
      <View>
        <BarChart bars={bars} summary={`Spending by type in ${display}`} />
      </View>
    </Screen>
  );
}
