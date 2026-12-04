import React from "react";
import { Image, View } from "react-native";
import { API_URL } from "@/lib/config";
import { useApp } from "@/lib/app-context";
import type { PlacePhoto as Photo } from "@/lib/place-types";
import { useTheme } from "@/theme";
import { Text } from "./Text";

/** Photo served by the API proxy. Sized from the photo's own ratio so the layout never jumps. */
export function PlacePhotoImage({ photo, name }: { photo: Photo; name: string }) {
  const { session } = useApp();
  const t = useTheme();
  return (
    <View style={{ gap: t.space["1"] }}>
      <Image
        accessibilityLabel={`Photo of ${name}`}
        source={{ uri: `${API_URL}${photo.url}`, headers: { authorization: `Bearer ${session.access() ?? ""}` } }}
        style={{ width: "100%", aspectRatio: photo.width / photo.height, borderRadius: t.radius.md, backgroundColor: t.color["bg.surfaceMuted"] }}
      />
      <Text variant="caption" tone="secondary">Photo: {photo.attribution}</Text>
    </View>
  );
}
