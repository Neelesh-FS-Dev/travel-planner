import * as SecureStore from "./secure-store";
import type { TokenProvider } from "./api";

const REFRESH_KEY = "tp.refresh";

export interface StoredSession {
  accessToken: string;
  refreshToken: string;
}

/**
 * Access tokens live in memory only. The refresh token is stored in the device keychain (SecureStore).
 * `refreshWith` is the network call; it is injected so the single-flight logic is testable.
 */
export class SessionStore implements TokenProvider {
  private accessToken: string | null = null;
  private inflight: Promise<string | null> | null = null;

  constructor(private readonly refreshWith: (refreshToken: string) => Promise<StoredSession>, private readonly onSignedOut: () => void) {}

  access() {
    return this.accessToken;
  }

  setAccess(token: string | null) {
    this.accessToken = token;
  }

  async saveRefresh(token: string) {
    await SecureStore.setItemAsync(REFRESH_KEY, token);
  }

  async loadRefresh(): Promise<string | null> {
    return SecureStore.getItemAsync(REFRESH_KEY);
  }

  async clear() {
    this.accessToken = null;
    await SecureStore.deleteItemAsync(REFRESH_KEY);
  }

  refresh(): Promise<string | null> {
    // Several concurrent 401s share one refresh call. Refresh-token reuse is handled by the server.
    if (!this.inflight) {
      this.inflight = (async () => {
        try {
          const refresh = await this.loadRefresh();
          if (!refresh) return this.fail();
          const next = await this.refreshWith(refresh);
          this.accessToken = next.accessToken;
          await this.saveRefresh(next.refreshToken);
          return next.accessToken;
        } catch (err) {
          // A network error keeps the session (offline use); an auth error signs the user out.
          const status = (err as { status?: number }).status;
          if (status === 0) return null;
          return this.fail();
        } finally {
          this.inflight = null;
        }
      })();
    }
    return this.inflight;
  }

  private async fail(): Promise<null> {
    await this.clear();
    this.onSignedOut();
    return null;
  }
}
