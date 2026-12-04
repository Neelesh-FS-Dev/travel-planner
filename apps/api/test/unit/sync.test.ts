import { describe, expect, it } from "vitest";
import { decideDelete, decideMove, decideUpdate } from "../../src/domain/sync.js";

describe("sync conflict rules", () => {
  it("applies an edit only against the current version", () => {
    expect(decideUpdate({ version: 3, deleted: false }, 3)).toBe("apply");
    expect(decideUpdate({ version: 4, deleted: false }, 3)).toBe("conflict");
  });

  it("returns gone for edits to tombstones, regardless of version", () => {
    expect(decideUpdate({ version: 4, deleted: true }, 4)).toBe("gone");
    expect(decideMove({ version: 4, deleted: true })).toBe("gone");
  });

  it("moves are last-writer-wins: stale versions still apply", () => {
    expect(decideMove({ version: 9, deleted: false })).toBe("apply");
  });

  it("delete wins over edit and is idempotent", () => {
    expect(decideDelete({ version: 2, deleted: false })).toBe("apply");
    expect(decideDelete({ version: 3, deleted: true })).toBe("noop");
  });

  it("reports missing rows for every rule", () => {
    expect(decideUpdate(null, 0)).toBe("missing");
    expect(decideMove(null)).toBe("missing");
    expect(decideDelete(null)).toBe("missing");
  });
});
