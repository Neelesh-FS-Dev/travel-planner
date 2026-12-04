import type { ApiClient } from "./api";
import type { StoredSession } from "./session";
import type { UserView } from "./user";

export type SessionResponse = StoredSession & { user: UserView };

/** Calls a sign-in endpoint and returns the session. Unauthenticated by design. */
export async function signInWith(api: ApiClient, path: string, body: unknown): Promise<SessionResponse> {
  return api.request<SessionResponse>(path, { method: "POST", body, anonymous: true });
}
