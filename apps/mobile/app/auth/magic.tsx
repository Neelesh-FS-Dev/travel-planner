import React, { useEffect, useRef, useState } from "react";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useApp } from "@/lib/app-context";
import { signInWith } from "@/lib/auth";
import { Screen } from "@/components/Screen";
import { ErrorState } from "@/components/StateViews";
import { SkeletonList } from "@/components/Skeleton";

/** Target of the magic-link deep link (travelplanner://auth/magic?token=...). Single use on the server. */
export default function MagicLink() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  const { api, setSignedIn } = useApp();
  const [error, setError] = useState<string | null>(null);

  // Magic links are single use. The effect can re-run when a dependency changes, so verify only once.
  const verified = useRef(false);
  useEffect(() => {
    if (!token || token.length < 32) {
      setError("This sign-in link is incomplete. Request a new one.");
      return;
    }
    if (verified.current) return;
    verified.current = true;
    signInWith(api, "/auth/magic-link/verify", { token })
      .then(async (s) => {
        await setSignedIn(s, s.user);
        router.replace("/home");
      })
      .catch(() => setError("This link has expired or was already used. Request a new one."));
  }, [api, setSignedIn, token]);

  return <Screen><Stack.Screen options={{ title: "Sign in" }} />{error ? <ErrorState message={error} onRetry={() => router.replace("/sign-in")} /> : <SkeletonList rows={1} />}</Screen>;
}
