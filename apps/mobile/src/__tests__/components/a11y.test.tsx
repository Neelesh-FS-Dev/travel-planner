import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { Button } from "@/components/Button";
import { Chip } from "@/components/Chip";
import { ErrorState, OfflineBanner } from "@/components/StateViews";
import { TextField } from "@/components/TextField";
import { ItineraryRow } from "@/components/ItineraryRow";
import type { ItemView } from "@/lib/types";

const item: ItemView = {
  id: "i1",
  tripId: "t1",
  type: "place",
  dayId: "d1",
  position: "a0",
  startTime: "09:00",
  endTime: null,
  durationMinutes: 45,
  cost: null,
  data: { name: "Louvre" },
  version: 1,
  deleted: false,
  updatedAt: "2026-01-01T00:00:00Z",
};

describe("accessible controls", () => {
  it("buttons expose role, label and busy/disabled state", async () => {
    const r = await render(<Button label="Save" loading onPress={() => {}} />);
    const btn = r.getByRole("button", { name: "Save" });
    expect(btn.props.accessibilityState).toMatchObject({ disabled: true, busy: true });
  });

  it("buttons do not fire when disabled", async () => {
    const onPress = jest.fn();
    const r = await render(<Button label="Go" disabled onPress={onPress} />);
    await fireEvent.press(r.getByRole("button", { name: "Go" }));
    expect(onPress).not.toHaveBeenCalled();
  });

  it("buttons meet the 44pt minimum touch target", async () => {
    const r = await render(<Button label="Tiny" onPress={() => {}} />);
    const style = firstObjectStyle(r.getByRole("button", { name: "Tiny" }).props.style);
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
    expect(style.minWidth).toBeGreaterThanOrEqual(44);
  });

  it("chips announce a checkbox state", async () => {
    const r = await render(<Chip label="Food" selected onPress={() => {}} />);
    expect(r.getByRole("checkbox", { name: "Food" }).props.accessibilityState).toMatchObject({ checked: true });
  });

  it("text fields carry their label and surface errors", async () => {
    const r = await render(<TextField label="Email" error="Use a valid address" value="" onChangeText={() => {}} />);
    expect(r.getByLabelText("Email")).toBeTruthy();
    expect(r.getByText("Use a valid address")).toBeTruthy();
  });

  it("offline error state says it is offline and offers a retry", async () => {
    const onRetry = jest.fn();
    const r = await render(<ErrorState offline message="x" onRetry={onRetry} />);
    expect(r.getByText("You're offline")).toBeTruthy();
    await fireEvent.press(r.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("the offline banner is a live alert only when visible", async () => {
    const r = await render(<OfflineBanner visible={false} />);
    expect(r.queryByRole("alert")).toBeNull();
    await r.rerender(<OfflineBanner visible />);
    expect(r.getByRole("alert")).toBeTruthy();
  });

  it("itinerary rows offer Move up and Move down without a gesture", async () => {
    const onMove = jest.fn();
    const r = await render(<ItineraryRow item={item} index={1} count={3} onMove={onMove} />);
    const row = r.getByRole("button", { name: /Louvre/ });
    await fireEvent(row, "accessibilityAction", { nativeEvent: { actionName: "decrement" } });
    expect(onMove).toHaveBeenLastCalledWith(1, 0);
    await fireEvent(row, "accessibilityAction", { nativeEvent: { actionName: "increment" } });
    expect(onMove).toHaveBeenLastCalledWith(1, 2);
  });

  it("does not move past the ends of the list", async () => {
    const onMove = jest.fn();
    const r = await render(<ItineraryRow item={item} index={0} count={2} onMove={onMove} />);
    await fireEvent(r.getByRole("button", { name: /Louvre/ }), "accessibilityAction", { nativeEvent: { actionName: "decrement" } });
    expect(onMove).not.toHaveBeenCalled();
  });
});

// Pressable styles can be an object or an array; take the first object for the static part.
function firstObjectStyle(style: unknown): Record<string, number> {
  const list = Array.isArray(style) ? style : [style];
  return (list.find((s) => s && typeof s === "object") as Record<string, number>) ?? {};
}
