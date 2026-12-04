import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";

// The screen talks to the API and the router. Both are replaced here; the screen logic runs for real.
const mockApi = { request: jest.fn() };
const mockEngine = { refreshTrip: jest.fn(async () => undefined) };
const mockRouter = { replace: jest.fn(), push: jest.fn(), back: jest.fn() };

jest.mock("@/lib/app-context", () => ({ useApp: () => ({ api: mockApi, engine: mockEngine }) }));
// Delegates at call time: jest.mock factories are hoisted above these consts.
jest.mock("expo-router", () => ({
  router: { replace: (...a: unknown[]) => mockRouter.replace(...a), push: (...a: unknown[]) => mockRouter.push(...a), back: (...a: unknown[]) => mockRouter.back(...a) },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({}),
}));

import NewTrip from "../../../app/trip/new";

const now = new Date();
const y = now.getUTCFullYear();
const m = String(now.getUTCMonth() + 1).padStart(2, "0");
const day = (d: number) => `${y}-${m}-${String(d).padStart(2, "0")}`;

describe("trip wizard", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockApi.request.mockImplementation(async (path: string) => {
      if (path === "/places/autocomplete") return { data: [{ provider: "google", providerPlaceId: "p1", primaryText: "Paris", secondaryText: "France" }] };
      if (path === "/trips") return { id: "t1" };
      throw new Error(`unexpected ${path}`);
    });
  });

  it("walks destination, dates and name, then creates the trip with an idempotency key", async () => {
    const r = await render(<NewTrip />);

    // Step 1: a destination must come from the suggestions.
    await fireEvent.changeText(r.getByLabelText("Where are you going?"), "Paris");
    await waitFor(() => expect(r.getByRole("button", { name: "Paris, France" })).toBeTruthy());
    await fireEvent.press(r.getByRole("button", { name: "Paris, France" }));
    await fireEvent.press(r.getByRole("button", { name: "Next" }));

    // Step 2: dates are required; pick 3 to 5 May.
    await fireEvent.press(r.getByRole("button", { name: "Next" }));
    expect(r.getByText("Pick a start and an end date.")).toBeTruthy();
    await fireEvent.press(r.getByRole("button", { name: day(3) }));
    await fireEvent.press(r.getByRole("button", { name: day(5) }));
    await fireEvent.press(r.getByRole("button", { name: "Next" }));

    // Step 3: the name defaults from the destination; create the trip.
    expect(r.getByText("Step 3 of 3")).toBeTruthy();
    await fireEvent.press(r.getByRole("button", { name: "Create trip" }));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/trip/t1"));

    const tripCall = mockApi.request.mock.calls.find(([path]) => path === "/trips");
    expect(tripCall?.[1]).toMatchObject({
      method: "POST",
      idempotencyKey: true,
      body: {
        title: "Trip to Paris",
        destination: { provider: "google", providerPlaceId: "p1" },
        startDate: day(3),
        endDate: day(5),
        travelers: { adults: 1, children: 0 },
      },
    });
    expect(mockEngine.refreshTrip).toHaveBeenCalledWith("t1");
  });

  it("does not let you continue without a destination", async () => {
    const r = await render(<NewTrip />);
    await fireEvent.press(r.getByRole("button", { name: "Next" }));
    expect(r.getByText("Choose a destination from the list.")).toBeTruthy();
  });
});
