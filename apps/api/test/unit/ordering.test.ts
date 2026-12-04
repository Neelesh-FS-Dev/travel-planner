import { describe, expect, it } from "vitest";
import { appendPosition, positionBetween, MAX_POSITION_LENGTH } from "../../src/domain/ordering.js";

describe("fractional ordering", () => {
  it("appends in increasing order", () => {
    const keys: string[] = [];
    let last: string | null = null;
    for (let i = 0; i < 50; i++) {
      last = appendPosition(last);
      keys.push(last);
    }
    expect([...keys].sort()).toEqual(keys);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("inserts between neighbours without touching them", () => {
    const a = appendPosition(null);
    const b = appendPosition(a);
    const mid = positionBetween(a, b);
    expect(mid > a && mid < b).toBe(true);
  });

  it("keeps keys within the length limit under repeated inserts at the same spot", () => {
    let lo = appendPosition(null);
    const hi = appendPosition(lo);
    for (let i = 0; i < 200; i++) {
      lo = positionBetween(lo, hi);
      expect(lo.length).toBeLessThanOrEqual(MAX_POSITION_LENGTH);
    }
  });

  it("only uses characters the API accepts", () => {
    const k = positionBetween(null, null);
    expect(k).toMatch(/^[0-9A-Za-z]+$/);
  });
});
