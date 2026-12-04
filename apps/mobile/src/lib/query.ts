import { useEffect, useState, type DependencyList } from "react";
import type { ApiError } from "./problem";

/** Minimal read hook for screens that fetch once per input. Errors keep their ApiError shape. */
export function useQuery<T>(fn: () => Promise<T>, deps: DependencyList) {
  const [state, setState] = useState<{ data: T | null; error: ApiError | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    fn()
      .then((data) => active && setState({ data, error: null, loading: false }))
      .catch((error: ApiError) => active && setState({ data: null, error, loading: false }));
    return () => {
      active = false;
    };
    // The caller's deps decide when to refetch; `attempt` is the manual retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);

  return { ...state, retry: () => setAttempt((a) => a + 1) };
}
