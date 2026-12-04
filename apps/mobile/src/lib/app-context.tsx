import React, { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import NetInfo from "@react-native-community/netinfo";
import { ApiClient } from "./api";
import { Engine } from "./engine";
import { SessionStore, type StoredSession } from "./session";
import { openKeyValue } from "./store.sqlite";
import type { KeyValue } from "./store";
import type { UserView } from "./user";

export type AuthStatus = "loading" | "signedOut" | "signedIn";

interface Services {
  api: ApiClient;
  engine: Engine;
  session: SessionStore;
  kv: KeyValue;
}

interface AppContextValue extends Services {
  status: AuthStatus;
  user: UserView | null;
  online: boolean;
  setSignedIn: (s: StoredSession, user: UserView) => Promise<void>;
  setUser: (u: UserView) => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp must be used inside AppProvider");
  return v;
}

function buildServices(kv: KeyValue, onSignedOut: () => void): Services {
  // The refresh call uses a client with no access token; the session store is injected into the main client.
  const bootstrap = new ApiClient({ access: () => null, refresh: async () => null });
  const session = new SessionStore(
    (refreshToken) => bootstrap.request<StoredSession & { user: UserView }>("/auth/refresh", { method: "POST", body: { refreshToken }, anonymous: true }),
    onSignedOut,
  );
  const api = new ApiClient(session);
  return { api, engine: new Engine(api, kv), session, kv };
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [kv, setKv] = useState<KeyValue | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUserState] = useState<UserView | null>(null);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    void openKeyValue().then(setKv);
    return NetInfo.addEventListener((s) => setOnline(Boolean(s.isConnected && s.isInternetReachable !== false)));
  }, []);

  const services = useMemo(
    () =>
      kv
        ? buildServices(kv, () => {
            setStatus("signedOut");
            setUserState(null);
          })
        : null,
    [kv],
  );

  // Restore the session on launch. A network failure keeps the user signed in for offline use;
  // only an auth failure (SessionStore clears the refresh token) signs them out.
  useEffect(() => {
    if (!services || !kv) return;
    (async () => {
      const hasRefresh = await services.session.loadRefresh();
      if (!hasRefresh) {
        setStatus("signedOut");
        return;
      }
      await services.session.refresh();
      const stillSignedIn = (await services.session.loadRefresh()) !== null;
      setUserState((await kv.get<UserView>("me")) ?? null);
      setStatus(stillSignedIn ? "signedIn" : "signedOut");
    })();
  }, [services, kv]);

  const value = useMemo<AppContextValue | null>(() => {
    if (!services || !kv) return null;
    return {
      ...services,
      status,
      user,
      online,
      setSignedIn: async (s, u) => {
        services.session.setAccess(s.accessToken);
        await services.session.saveRefresh(s.refreshToken);
        await kv.set("me", u);
        setUserState(u);
        setStatus("signedIn");
      },
      setUser: async (u) => {
        await kv.set("me", u);
        setUserState(u);
      },
      signOut: async () => {
        await services.session.clear();
        await kv.del("me");
        setUserState(null);
        setStatus("signedOut");
      },
    };
  }, [services, kv, status, user, online]);

  if (!value) return null;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Re-renders when the engine changes (local writes, flushes). Snapshot is the engine's version counter. */
export function useEngineVersion(): number {
  const { engine } = useApp();
  return useSyncExternalStore(
    (cb) => engine.subscribe(cb),
    () => engine.version,
    () => engine.version,
  );
}
