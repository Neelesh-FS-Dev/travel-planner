import React, { useState } from "react";
import { Alert, Share, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useApp } from "@/lib/app-context";
import { useTrip } from "@/lib/hooks";
import type { ApiError } from "@/lib/problem";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { useTheme } from "@/theme";

/** Share links are read-only and expire. Exports are generated on the server and shared from the device. */
export default function ShareScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api, online } = useApp();
  const { trip } = useTrip(id);
  const t = useTheme();
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "link" | "ics" | "pdf">(null);

  const fail = (err: unknown) => {
    const e = err as ApiError;
    Alert.alert("Could not finish", e.isOffline ? "Sharing and exports need a connection." : e.message);
  };

  const createLink = async () => {
    setBusy("link");
    try {
      const res = await api.request<{ url: string; expiresAt: string }>(`/trips/${id}/share-links`, { method: "POST", body: { expiresInDays: 30 }, idempotencyKey: true });
      setLink(res.url);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const exportAs = async (format: "ics" | "pdf") => {
    setBusy(format);
    try {
      const { url, headers } = await api.download(`/trips/${id}/export`, { format });
      const dest = new File(Paths.cache, `${(trip?.title ?? "trip").replace(/[^\w-]+/g, "_")}.${format}`);
      if (dest.exists) dest.delete();
      await File.downloadFileAsync(url, dest, { headers });
      await Sharing.shareAsync(dest.uri, { mimeType: format === "ics" ? "text/calendar" : "application/pdf", dialogTitle: trip?.title });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: "Share and export" }} />
      <Card style={{ gap: t.space["3"] }}>
        <Text variant="title2">Share link</Text>
        <Text variant="callout" tone="secondary">Anyone with the link can view the itinerary (not budget or preferences). It expires in 30 days.</Text>
        {link ? (
          <>
            <Text variant="caption" selectable accessibilityLabel={`Share link ${link}`}>{link}</Text>
            <Button label="Share link" variant="secondary" onPress={() => Share.share({ message: link, title: trip?.title })} />
          </>
        ) : (
          <Button label="Create share link" loading={busy === "link"} disabled={!online} onPress={createLink} hint={online ? undefined : "Needs a connection"} />
        )}
      </Card>
      <Card style={{ gap: t.space["3"] }}>
        <Text variant="title2">Export</Text>
        <View style={{ gap: t.space["2"] }}>
          <Button label="Calendar file (.ics)" variant="secondary" loading={busy === "ics"} disabled={!online} onPress={() => exportAs("ics")} />
          <Button label="PDF itinerary" variant="secondary" loading={busy === "pdf"} disabled={!online} onPress={() => exportAs("pdf")} />
        </View>
      </Card>
    </Screen>
  );
}
