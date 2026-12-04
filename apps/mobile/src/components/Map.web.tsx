import React from "react";
import { Text, View, type ViewProps } from "react-native";

// react-native-maps has no web build. The map is shown only in the phone app; web shows a notice instead.
export function MapView({ style }: ViewProps & { initialRegion?: unknown; children?: React.ReactNode }) {
  return (
    <View style={[{ alignItems: "center", justifyContent: "center", padding: 16, backgroundColor: "#E9EEF0" }, style]}>
      <Text style={{ textAlign: "center" }}>The map opens in the phone app.</Text>
    </View>
  );
}
export function Marker(_props: Record<string, unknown>) {
  return null;
}
export function Polyline(_props: Record<string, unknown>) {
  return null;
}
