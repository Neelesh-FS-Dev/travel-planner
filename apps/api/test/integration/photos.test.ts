import { describe, expect, it } from "vitest";
import { useTestApp } from "./setup.js";
import { auth, signInWithMagicLink } from "../helpers.js";

const getApp = useTestApp();

describe("place photo proxy", () => {
  it("requires a session", async () => {
    const t = getApp();
    const res = await t.app.inject({ method: "GET", url: "/v1/places/photo?provider=google&ref=places%2Fa%2Fphotos%2Fb" });
    expect(res.statusCode).toBe(401);
  });

  it("rejects an unknown provider and a missing ref", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "photos@example.com");
    expect((await t.app.inject({ method: "GET", url: "/v1/places/photo?provider=bing&ref=x", headers: auth(s.accessToken) })).statusCode).toBe(422);
    expect((await t.app.inject({ method: "GET", url: "/v1/places/photo?provider=google", headers: auth(s.accessToken) })).statusCode).toBe(422);
  });

  it("answers 404 when the active provider has no photos (test fakes)", async () => {
    const t = getApp();
    const s = await signInWithMagicLink(t, "photos2@example.com");
    const res = await t.app.inject({ method: "GET", url: "/v1/places/photo?provider=google&ref=places%2Fa%2Fphotos%2Fb", headers: auth(s.accessToken) });
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toContain("application/problem+json");
  });
});
