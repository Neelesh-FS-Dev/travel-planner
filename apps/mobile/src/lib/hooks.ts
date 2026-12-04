import { useCallback, useEffect, useState } from "react";
import { useApp, useEngineVersion } from "./app-context";
import type { ApiError } from "./problem";
import type { TripView } from "./types";

/** The trip as the user should see it: server cache plus pending local changes. Refreshes when online. */
export function useTrip(id: string) {
  const { engine, online } = useApp();
  const version = useEngineVersion();
  const [state, setState] = useState<{ trip: TripView | null; error: ApiError | null; loading: boolean }>({ trip: null, error: null, loading: true });

  const reload = useCallback(async () => {
    if (!id) return;
    try {
      await engine.flush(id);
      await engine.refreshTrip(id);
      setState((s) => ({ ...s, error: null, loading: false }));
    } catch (err) {
      // Offline is not an error here: the cached view stays on screen.
      const e = err as ApiError;
      setState((s) => ({ ...s, error: e.isOffline ? null : e, loading: false }));
    }
  }, [engine, id]);

  useEffect(() => {
    void reload();
  }, [reload, online]);

  useEffect(() => {
    if (!id) return;
    void engine.composedTrip(id).then((trip) => setState((s) => ({ ...s, trip: trip ?? s.trip, loading: false })));
  }, [engine, id, version]);

  return { ...state, reload };
}

/** Runs a flush whenever the connection comes back. */
export function useFlushOnReconnect() {
  const { engine, online } = useApp();
  useEffect(() => {
    if (online) void engine.flush().catch(() => undefined);
  }, [engine, online]);
}
