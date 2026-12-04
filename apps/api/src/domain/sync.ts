// Conflict rules from docs/data-model.md, as pure functions so they can be tested without a database.

export interface RowState {
  version: number;
  deleted: boolean;
}

export type Decision = "apply" | "conflict" | "gone" | "missing" | "noop";

/** Field edits apply only against the current version; otherwise the client must refetch and rebase. */
export function decideUpdate(row: RowState | null, baseVersion: number): Decision {
  if (!row) return "missing";
  if (row.deleted) return "gone";
  return row.version === baseVersion ? "apply" : "conflict";
}

/** Moves are last-writer-wins on position and day: a stale move is still a valid placement. */
export function decideMove(row: RowState | null): Decision {
  if (!row) return "missing";
  if (row.deleted) return "gone";
  return "apply";
}

/** Delete wins over edit. Deleting an already-deleted row is a no-op that still succeeds (idempotent). */
export function decideDelete(row: RowState | null): Decision {
  if (!row) return "missing";
  return row.deleted ? "noop" : "apply";
}
