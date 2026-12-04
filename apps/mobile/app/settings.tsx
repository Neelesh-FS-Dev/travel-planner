import React, { useState } from "react";
import { Alert, View } from "react-native";
import { Stack } from "expo-router";
import * as Sharing from "expo-sharing";
import { File, Paths } from "expo-file-system";
import { useApp } from "@/lib/app-context";
import { randomUUID } from "@/lib/uuid";
import type { ApiError } from "@/lib/problem";
import type { UserView } from "@/lib/user";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useTheme } from "@/theme";

type Job = { id: string; status: "queued" | "running" | "ready" | "failed"; url?: string };

export default function Settings() {
  const { api, user, setUser, signOut, session } = useApp();
  const t = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const fail = (err: unknown) => {
    const e = err as ApiError;
    setMessage(e.isOffline ? "You're offline. Try again when you reconnect." : e.message);
  };

  const patch = async (body: Partial<Pick<UserView, "units" | "currency">>) => {
    try {
      setUser(await api.request<UserView>("/me", { method: "PATCH", body }));
    } catch (err) {
      fail(err);
    }
  };

  const exportData = async () => {
    setBusy("export");
    setMessage(null);
    try {
      let job = await api.request<Job>("/me/export", { method: "POST", idempotencyKey: true });
      // The export runs in the background; poll briefly, then tell the user it is still running.
      for (let i = 0; i < 10 && job.status !== "ready" && job.status !== "failed"; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        job = await api.request<Job>(`/me/export/${job.id}`);
      }
      if (job.status !== "ready" || !job.url) {
        setMessage("Your export is still being prepared. Try again in a minute.");
        return;
      }
      const dest = new File(Paths.cache, "travel-planner-export.json");
      if (dest.exists) dest.delete();
      await File.downloadFileAsync(job.url, dest);
      await Sharing.shareAsync(dest.uri, { mimeType: "application/json", dialogTitle: "Your travel planner data" });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const deleteAccount = () =>
    Alert.alert("Delete your account?", "Your trips and personal details are removed. This cannot be undone after 30 days.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          setBusy("delete");
          try {
            await api.request("/me/deletion", { method: "POST", idempotencyKey: randomUUID() });
            await signOut();
          } catch (err) {
            const e = err as ApiError;
            // 403 means the sign-in is older than 5 minutes. Ask for a fresh sign-in instead of deleting silently.
            setMessage(e.status === 403 ? "For your safety, sign out, sign in again, then delete your account." : e.isOffline ? "You're offline." : e.message);
          } finally {
            setBusy(null);
          }
        },
      },
    ]);

  const logout = async () => {
    const refresh = await session.loadRefresh();
    if (refresh) await api.request("/auth/logout", { method: "POST", body: { refreshToken: refresh }, anonymous: true }).catch(() => undefined);
    await signOut();
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: "Settings" }} />
      <Card style={{ gap: t.space["3"] }}>
        <Text variant="title2">{user?.displayName || "Traveller"}</Text>
        {user?.email ? <Text variant="callout" tone="secondary">{user.email}</Text> : null}
      </Card>

      <Card style={{ gap: t.space["3"] }}>
        <Text variant="headline">Units</Text>
        <SegmentedControl label="Units" value={user?.units ?? "metric"} onChange={(v) => patch({ units: v })} options={[{ value: "metric", label: "Metric" }, { value: "imperial", label: "Imperial" }]} />
        <Text variant="headline">Currency</Text>
        <View style={{ flexDirection: "row", gap: t.space["2"] }}>
          {["USD", "EUR", "GBP", "INR", "JPY"].map((c) => (
            <Button key={c} label={c} variant={user?.currency === c ? "primary" : "secondary"} onPress={() => patch({ currency: c })} hint={`Show budgets in ${c}`} style={{ flex: 1, minWidth: 0, paddingHorizontal: 0 }} />
          ))}
        </View>
      </Card>

      <Card style={{ gap: t.space["3"] }}>
        <Text variant="title2">Your data</Text>
        <Button label="Export my data" variant="secondary" loading={busy === "export"} onPress={exportData} hint="Downloads a JSON copy of your account" />
        <Button label="Delete my account" variant="danger" loading={busy === "delete"} onPress={deleteAccount} />
      </Card>

      <Button label="Sign out" variant="ghost" onPress={logout} />
      {message ? <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">{message}</Text> : null}
    </Screen>
  );
}
