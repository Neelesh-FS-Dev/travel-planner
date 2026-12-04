import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";

// Engine and router are replaced; the itinerary screen and its time editor run for real.
const mockEngine = {
  composedTrip: jest.fn(),
  flush: jest.fn(async () => ({ applied: [], issues: [], offline: false })),
  refreshTrip: jest.fn(async () => undefined),
  write: jest.fn(async () => ({})),
};

jest.mock("@/lib/app-context", () => ({
  useApp: () => ({ engine: mockEngine, online: true }),
  useEngineVersion: () => 0,
}));
jest.mock("expo-router", () => ({ Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: "t1" }), router: {} }));

import Itinerary from "../../../app/trip/[id]/itinerary";

const louvre = {
  id: "i1",
  tripId: "t1",
  type: "place",
  dayId: "d1",
  position: "a0",
  startTime: null,
  endTime: null,
  durationMinutes: null,
  cost: null,
  data: { name: "Louvre" },
  version: 4,
  deleted: false,
  updatedAt: "2027-01-01T00:00:00Z",
};

const trip = {
  id: "t1",
  title: "Paris",
  destination: {},
  startDate: "2027-05-01",
  endDate: "2027-05-01",
  travelers: { adults: 1, children: 0 },
  budget: null,
  preferences: {},
  coverImage: null,
  version: 1,
  days: [{ id: "d1", date: "2027-05-01", note: null, version: 0 }],
  items: [louvre],
  updatedAt: "2027-01-01T00:00:00Z",
};

describe("itinerary time editor", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockEngine.composedTrip.mockResolvedValue(trip);
  });

  it("validates times, then saves an update against the version the user saw", async () => {
    const r = await render(<Itinerary />);
    await waitFor(() => expect(r.getByRole("button", { name: "Louvre, No time set" })).toBeTruthy());

    await fireEvent.press(r.getByRole("button", { name: "Louvre, No time set" }));
    expect(r.getByText("Times for Louvre")).toBeTruthy();

    await fireEvent.changeText(r.getByLabelText("Start (HH:MM)"), "25:00");
    await fireEvent.press(r.getByRole("button", { name: "Save times" }));
    expect(r.getByText("Start time must look like 09:30.")).toBeTruthy();
    expect(mockEngine.write).not.toHaveBeenCalled();

    await fireEvent.changeText(r.getByLabelText("Start (HH:MM)"), "11:00");
    await fireEvent.changeText(r.getByLabelText("End (HH:MM)"), "10:00");
    await fireEvent.press(r.getByRole("button", { name: "Save times" }));
    expect(r.getByText("End time is before the start time.")).toBeTruthy();

    await fireEvent.changeText(r.getByLabelText("End (HH:MM)"), "12:30");
    await fireEvent.press(r.getByRole("button", { name: "Save times" }));
    expect(mockEngine.write).toHaveBeenCalledWith({
      tripId: "t1",
      kind: "update",
      entity: "item",
      id: "i1",
      baseVersion: 4,
      payload: { startTime: "11:00", endTime: "12:30" },
    });
  });
});
