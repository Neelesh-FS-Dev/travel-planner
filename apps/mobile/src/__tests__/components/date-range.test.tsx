import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { DateRange } from "@/components/DateRange";

describe("DateRange", () => {
  it("selects a start then an end and labels each day for screen readers", async () => {
    const changes: { start: string | null; end: string | null }[] = [];
    let value = { start: null as string | null, end: null as string | null };
    const onChange = (r: typeof value) => {
      value = r;
      changes.push(r);
    };
    const r = await render(<DateRange value={value} onChange={onChange} initialMonth="2027-05-01" />);
    await fireEvent.press(r.getByRole("button", { name: "2027-05-03" }));
    expect(changes[0]).toEqual({ start: "2027-05-03", end: null });
    await r.rerender(<DateRange value={{ start: "2027-05-03", end: null }} onChange={onChange} initialMonth="2027-05-01" />);
    await fireEvent.press(r.getByRole("button", { name: "2027-05-07" }));
    expect(changes[1]).toEqual({ start: "2027-05-03", end: "2027-05-07" });
  });

  it("moves between months with labelled buttons", async () => {
    const r = await render(<DateRange value={{ start: null, end: null }} onChange={() => {}} initialMonth="2027-05-01" />);
    expect(r.getByRole("header", { name: "May 2027" })).toBeTruthy();
    await fireEvent.press(r.getByRole("button", { name: "Next month" }));
    expect(r.getByRole("header", { name: "June 2027" })).toBeTruthy();
  });
});
