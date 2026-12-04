import { Redirect } from "expo-router";
import { useApp } from "@/lib/app-context";

export default function Index() {
  const { status } = useApp();
  if (status === "loading") return null;
  return <Redirect href={status === "signedIn" ? "/home" : "/sign-in"} />;
}
