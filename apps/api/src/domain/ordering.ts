// Fractional-index positions: moving an item writes one row, never renumbers its neighbours.
import { generateKeyBetween } from "fractional-indexing";

export const MAX_POSITION_LENGTH = 64;

/** Position for a new last item in a list. */
export function appendPosition(last: string | null): string {
  return generateKeyBetween(last, null);
}

/** Position between two neighbours (either may be null for the edges). */
export function positionBetween(before: string | null, after: string | null): string {
  const key = generateKeyBetween(before, after);
  if (key.length > MAX_POSITION_LENGTH) {
    throw new Error("position_exhausted");
  }
  return key;
}
