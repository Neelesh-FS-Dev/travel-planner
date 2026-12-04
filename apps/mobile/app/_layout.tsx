import React from "react";
import { Redirect, Stack, useSegments } from "expo-router";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import * as Sentry from "@sentry/react-native";
import { AppProvider, useApp } from "@/lib/app-context";
import { SENTRY_DSN } from "@/lib/config";
import { useFlushOnReconnect } from "@/lib/hooks";
import { Screen } from "@/components/Screen";
import { OfflineBanner } from "@/components/StateViews";
import { SkeletonList } from "@/components/Skeleton";
import { useTheme } from "@/theme";

Sentry.init({ dsn: SENTRY_DSN, enabled: Boolean(SENTRY_DSN), tracesSampleRate: 0.1 });

const PUBLIC_SEGMENTS = new Set(["sign-in", "auth"]);

function Gate({ children }: { children: React.ReactNode }) {
  const { status, online } = useApp();
  const segments = useSegments();
  useFlushOnReconnect();
  const publicRoute = PUBLIC_SEGMENTS.has(String(segments[0] ?? ""));

  if (status === "loading") return <Loading />;
  if (status === "signedOut" && !publicRoute) return <Redirect href="/sign-in" />;
  if (status === "signedIn" && segments[0] === "sign-in") return <Redirect href="/home" />;
  return (
    <>
      <OfflineBanner visible={!online} />
      {children}
    </>
  );
}

function Loading() {
  return (
    <Screen>
      <SkeletonList rows={2} />
    </Screen>
  );
}

function RootLayout() {
  const t = useTheme();
  return (
    <SafeAreaProvider>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <BottomSheetModalProvider>
          <AppProvider>
            <Gate>
              <Stack
                screenOptions={{
                  headerTintColor: t.color["text.primary"],
                  headerStyle: { backgroundColor: t.color["bg.canvas"] },
                  contentStyle: { backgroundColor: t.color["bg.canvas"] },
                }}
              >
                <Stack.Screen name="index" options={{ headerShown: false }} />
                <Stack.Screen name="sign-in" options={{ title: "Sign in" }} />
                <Stack.Screen name="home" options={{ title: "Trips" }} />
              </Stack>
            </Gate>
          </AppProvider>
        </BottomSheetModalProvider>
      </GestureHandlerRootView>
    </SafeAreaProvider>
  );
}

export default Sentry.wrap(RootLayout);
