import React from "react";
import { Pressable, View } from "react-native";
import Animated from "react-native-reanimated";
import { useTheme } from "../theme";
import { Text } from "./Text";
import type { PlaceSummary } from "@/lib/place-types";
import { PlacePhotoImage } from "./PlacePhoto";

/** Memoised: list rows only re-render when their own place changes. */
export const PlaceCard = React.memo(function PlaceCard({ place, onPress }: { place: PlaceSummary; onPress: (p: PlaceSummary) => void }) {
  const t = useTheme();
  const rating = place.rating !== null ? `Rated ${place.rating.toFixed(1)} out of 5` : "No rating";
  const open = place.openNow === null ? "" : place.openNow ? ", open now" : ", closed now";
  const price = place.priceLevel !== null ? ", ".concat("€".repeat(Math.max(1, place.priceLevel))) : "";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${place.name}. ${rating}${open}${price}`}
      accessibilityHint="Opens place details"
      onPress={() => onPress(place)}
      style={{ minHeight: t.touchTargetMin }}
    >
      <Animated.View
        sharedTransitionTag={`place-${place.providerPlaceId}`}
        style={{ backgroundColor: t.color["bg.surface"], borderRadius: t.radius.lg, padding: t.space["4"], borderWidth: 1, borderColor: t.color["border.default"], gap: t.space["1"] }}
      >
        {place.photo ? <PlacePhotoImage photo={place.photo} name={place.name} /> : null}
        <Text variant="headline" numberOfLines={2}>
          {place.name}
        </Text>
        <View style={{ flexDirection: "row", gap: t.space["2"], flexWrap: "wrap" }}>
          <Text variant="caption" tone="secondary">
            {place.rating !== null ? `★ ${place.rating.toFixed(1)}${place.ratingCount ? ` (${place.ratingCount})` : ""}` : "No rating"}
          </Text>
          {place.openNow !== null ? (
            <Text variant="caption" tone={place.openNow ? "success" : "danger"}>
              {place.openNow ? "Open now" : "Closed now"}
            </Text>
          ) : null}
          {place.priceLevel !== null ? <Text variant="caption" tone="secondary">{"€".repeat(Math.max(1, place.priceLevel))}</Text> : null}
        </View>
      </Animated.View>
    </Pressable>
  );
});
