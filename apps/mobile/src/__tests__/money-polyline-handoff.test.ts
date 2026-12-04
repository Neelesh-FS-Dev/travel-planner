import { convertMinor, currencyDigits, formatMinor } from "../lib/money";
import { decodePolyline } from "../lib/polyline";
import { flightSearchUrl, hotelSearchUrl } from "../lib/handoff";

describe("money", () => {
  it("knows minor-unit digits per currency", () => {
    expect(currencyDigits("USD")).toBe(2);
    expect(currencyDigits("JPY")).toBe(0);
  });

  it("converts through the target currency's rates (units of source per 1 target)", () => {
    // Base EUR: 1 EUR = 1.1 USD. Converting 110.00 USD to EUR gives 100.00 EUR.
    expect(convertMinor(11000, "USD", "EUR", { USD: 1.1 })).toBe(10000);
    expect(convertMinor(5000, "EUR", "EUR", {})).toBe(5000);
  });

  it("returns null when a rate is missing rather than guessing", () => {
    expect(convertMinor(100, "XYZ", "EUR", { USD: 1.1 })).toBeNull();
  });

  it("formats minor units for display", () => {
    expect(formatMinor(12345, "USD", "en-US")).toBe("$123.45");
    expect(formatMinor(1500, "JPY", "en-US")).toBe("¥1,500");
  });
});

describe("polyline", () => {
  it("decodes the example from Google's encoded polyline documentation", () => {
    const pts = decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    expect(pts).toHaveLength(3);
    expect(pts[0].lat).toBeCloseTo(38.5, 5);
    expect(pts[0].lng).toBeCloseTo(-120.2, 5);
    expect(pts[2].lat).toBeCloseTo(43.252, 5);
    expect(pts[2].lng).toBeCloseTo(-126.453, 5);
  });

  it("returns no points for an empty string", () => {
    expect(decodePolyline("")).toEqual([]);
  });
});

describe("booking handoff", () => {
  it("builds a flight search link with the route and dates", () => {
    const url = flightSearchUrl({ origin: "LHR", destination: "CDG", departDate: "2026-05-01", returnDate: "2026-05-03" });
    expect(url.startsWith("https://www.google.com/travel/flights?q=")).toBe(true);
    expect(decodeURIComponent(url)).toContain("Flights to CDG from LHR on 2026-05-01 through 2026-05-03");
  });

  it("builds a hotel search link with dates and guests", () => {
    const url = hotelSearchUrl({ query: "Paris", checkIn: "2026-05-01", checkOut: "2026-05-03", adults: 2 });
    expect(url).toContain("ss=Paris");
    expect(url).toContain("group_adults=2");
  });
});
