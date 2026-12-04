// Shared row shapes used by services, export and the read API.
export interface Item {
  id: string;
  tripId: string;
  dayId: string | null;
  type: "place" | "flight" | "hotel" | "note";
  position: string;
  startTime: string | null;
  endTime: string | null;
  durationMinutes: number | null;
  costAmount: number | null;
  costCurrency: string | null;
  data: Record<string, unknown>;
  version: number;
  deletedAt: Date | null;
  updatedAt: Date;
}

export function presentItem(row: Item) {
  return {
    id: row.id,
    tripId: row.tripId,
    type: row.type,
    dayId: row.dayId,
    position: row.position,
    startTime: row.startTime,
    endTime: row.endTime,
    durationMinutes: row.durationMinutes,
    cost: row.costAmount !== null && row.costCurrency ? { amount: row.costAmount, currency: row.costCurrency } : null,
    data: row.data,
    version: row.version,
    deleted: row.deletedAt !== null,
    updatedAt: row.updatedAt.toISOString(),
  };
}
