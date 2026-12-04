import React, { useState } from "react";
import { Linking, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useTrip } from "@/lib/hooks";
import { flightSearchUrl, hotelSearchUrl } from "@/lib/handoff";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { TextField } from "@/components/TextField";
import { SkeletonList } from "@/components/Skeleton";
import { useTheme } from "@/theme";

/**
 * Flights and hotels are not booked in the app. These open the provider's own search, prefilled,
 * so the booking and payment happen on the provider's site.
 */
export default function Book() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { trip } = useTrip(id);
  const t = useTheme();
  const [origin, setOrigin] = useState("");
  const [destCode, setDestCode] = useState("");

  if (!trip) return <Screen><SkeletonList rows={2} /></Screen>;
  const validCode = /^[A-Z]{3}$/.test(origin.trim().toUpperCase()) && /^[A-Z]{3}$/.test(destCode.trim().toUpperCase());

  return (
    <Screen>
      <Stack.Screen options={{ title: "Flights and hotels" }} />
      <Card style={{ gap: t.space["3"] }}>
        <Text variant="title2">Flights</Text>
        <Text variant="callout" tone="secondary">Enter 3-letter airport codes, for example LHR and CDG.</Text>
        <TextField label="From (airport code)" value={origin} onChangeText={setOrigin} autoCapitalize="characters" maxLength={3} />
        <TextField label="To (airport code)" value={destCode} onChangeText={setDestCode} autoCapitalize="characters" maxLength={3} />
        <Button
          label="Search flights"
          hint="Opens the flight search in your browser"
          disabled={!validCode}
          onPress={() =>
            Linking.openURL(
              flightSearchUrl({ origin: origin.trim().toUpperCase(), destination: destCode.trim().toUpperCase(), departDate: trip.startDate, returnDate: trip.endDate }),
            )
          }
        />
      </Card>

      <Card style={{ gap: t.space["3"] }}>
        <Text variant="title2">Hotels</Text>
        <Text variant="callout" tone="secondary">
          {trip.startDate} to {trip.endDate} · {trip.travelers.adults} adult{trip.travelers.adults === 1 ? "" : "s"}
        </Text>
        <View>
          <Button
            label="Search hotels"
            hint="Opens the hotel search in your browser"
            variant="secondary"
            onPress={() =>
              Linking.openURL(
                hotelSearchUrl({
                  query: trip.destination.name ?? trip.title,
                  checkIn: trip.startDate,
                  checkOut: trip.endDate,
                  adults: trip.travelers.adults,
                }),
              )
            }
          />
        </View>
      </Card>
    </Screen>
  );
}
