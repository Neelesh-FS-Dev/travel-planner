import { describe, expect, it } from "vitest";
import { itemCreate, parseItemData, tripCreate, syncBatch, placesSearchQuery, routeQuery } from "@travel/contract";

const id = "11111111-1111-4111-8111-111111111111";

describe("shared request schemas", () => {
  it("rejects trips that end before they start, or run longer than a year", () => {
    const base = { title: "x", destination: { provider: "google", providerPlaceId: "p" }, travelers: { adults: 1, children: 0 } };
    expect(tripCreate.safeParse({ ...base, startDate: "2026-05-10", endDate: "2026-05-01" }).success).toBe(false);
    expect(tripCreate.safeParse({ ...base, startDate: "2026-01-01", endDate: "2027-06-01" }).success).toBe(false);
    expect(tripCreate.safeParse({ ...base, startDate: "2026-05-01", endDate: "2026-05-01" }).success).toBe(true);
  });

  it("rejects impossible calendar dates", () => {
    const base = { title: "x", destination: { provider: "google", providerPlaceId: "p" }, travelers: { adults: 1, children: 0 } };
    expect(tripCreate.safeParse({ ...base, startDate: "2026-02-30", endDate: "2026-03-01" }).success).toBe(false);
  });

  it("validates item data per type and rejects unknown keys", () => {
    expect(parseItemData("note", { text: "hi" }).success).toBe(true);
    expect(parseItemData("note", { text: "hi", extra: 1 }).success).toBe(false);
    expect(parseItemData("place", { provider: "google", providerPlaceId: "p", name: "n", location: { lat: 1, lng: 2 } }).success).toBe(true);
    expect(parseItemData("flight", { text: "wrong" }).success).toBe(false);
  });

  it("caps sync batches and requires op ids", () => {
    const op = { opId: id, kind: "delete", entity: "item", id, baseVersion: 0 };
    expect(syncBatch.safeParse({ ops: [op] }).success).toBe(true);
    expect(syncBatch.safeParse({ ops: Array.from({ length: 51 }, () => op) }).success).toBe(false);
    expect(syncBatch.safeParse({ ops: [{ ...op, opId: "nope" }] }).success).toBe(false);
  });

  it("rejects out-of-range coordinates and unknown item fields", () => {
    expect(placesSearchQuery.safeParse({ lat: 91, lng: 0, sessionToken: id, q: "x" }).success).toBe(false);
    expect(itemCreate.safeParse({ id, type: "note", data: { text: "x" }, surprise: true }).success).toBe(false);
    expect(routeQuery.safeParse({ from: "1,2", to: "3,4", mode: "bike" }).success).toBe(false);
  });
});
