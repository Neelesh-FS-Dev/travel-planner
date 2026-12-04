import { describe, expect, it } from "vitest";
import { daysBetween } from "@travel/contract";
import { diffDays } from "../../src/domain/dates.js";

describe("trip day ranges", () => {
  it("lists inclusive dates", () => {
    expect(daysBetween("2026-03-01", "2026-03-03")).toEqual(["2026-03-01", "2026-03-02", "2026-03-03"]);
  });

  it("crosses month and leap-day boundaries", () => {
    expect(daysBetween("2028-02-28", "2028-03-01")).toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);
  });

  it("diff keeps overlapping days and reports added and removed", () => {
    const diff = diffDays(["2026-03-01", "2026-03-02", "2026-03-03"], "2026-03-02", "2026-03-04");
    expect(diff.keep).toEqual(["2026-03-02", "2026-03-03"]);
    expect(diff.add).toEqual(["2026-03-04"]);
    expect(diff.remove).toEqual(["2026-03-01"]);
  });
});
