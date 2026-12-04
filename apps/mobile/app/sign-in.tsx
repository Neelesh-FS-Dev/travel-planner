import React, { useState } from "react";
import { Alert, Platform, View } from "react-native";
import { router } from "expo-router";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import { GoogleSignin } from "@react-native-google-signin/google-signin";
import { useApp } from "@/lib/app-context";
import { signInWith } from "@/lib/auth";
import { ApiError } from "@/lib/problem";
import { GOOGLE_IOS_CLIENT_ID, GOOGLE_WEB_CLIENT_ID } from "@/lib/config";
import { randomUUID } from "@/lib/uuid";
import { Screen } from "@/components/Screen";
import { Button } from "@/components/Button";
import { Text } from "@/components/Text";
import { TextField } from "@/components/TextField";
import { useTheme } from "@/theme";

export default function SignIn() {
  const { api, setSignedIn } = useApp();
  const t = useTheme();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState<null | "apple" | "google" | "magic">(null);

  const finish = async (path: string, body: unknown) => {
    const s = await signInWith(api, path, body);
    await setSignedIn(s, s.user);
    router.replace("/home");
  };

  const fail = (err: unknown) => {
    const e = err as ApiError;
    Alert.alert("Could not sign in", e.isOffline ? "Check your connection and try again." : e.message);
  };

  const apple = async () => {
    setBusy("apple");
    try {
      // The raw nonce goes to the server; Apple receives its SHA-256. The server accepts either form.
      const raw = randomUUID();
      const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, raw);
      const cred = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
        nonce: hashed,
      });
      if (!cred.identityToken) throw new Error("Apple did not return an identity token.");
      const name = [cred.fullName?.givenName, cred.fullName?.familyName].filter(Boolean).join(" ") || undefined;
      await finish("/auth/apple", { identityToken: cred.identityToken, nonce: raw, fullName: name });
    } catch (err) {
      if ((err as { code?: string }).code !== "ERR_REQUEST_CANCELED") fail(err);
    } finally {
      setBusy(null);
    }
  };

  const google = async () => {
    setBusy("google");
    try {
      GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID, iosClientId: GOOGLE_IOS_CLIENT_ID });
      if (Platform.OS === "android") await GoogleSignin.hasPlayServices();
      const res = await GoogleSignin.signIn();
      const idToken = res.data?.idToken;
      if (!idToken) return;
      await finish("/auth/google", { idToken });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const magic = async () => {
    setBusy("magic");
    try {
      await api.request("/auth/magic-link", { method: "POST", body: { email: email.trim() }, anonymous: true });
      setSent(true);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen>
      <View style={{ gap: t.space["2"], marginTop: t.space["6"] }}>
        <Text variant="display" accessibilityRole="header">
          Plan trips together
        </Text>
        <Text variant="body" tone="secondary">
          Your itinerary works offline and syncs when you reconnect.
        </Text>
      </View>

      {Platform.OS === "ios" ? (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
          buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
          cornerRadius={8}
          style={{ height: t.touchTargetMin + 4, width: "100%" }}
          onPress={apple}
        />
      ) : null}
      <Button label="Continue with Google" variant="secondary" loading={busy === "google"} onPress={google} />

      <View style={{ gap: t.space["2"], marginTop: t.space["4"] }}>
        <Text variant="headline">Or sign in with email</Text>
        {sent ? (
          <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
            Check your email. The link works once and expires in 15 minutes.
          </Text>
        ) : (
          <>
            <TextField
              label="Email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="emailAddress"
            />
            <Button label="Email me a sign-in link" loading={busy === "magic"} disabled={!email.includes("@")} onPress={magic} />
          </>
        )}
      </View>
    </Screen>
  );
}
