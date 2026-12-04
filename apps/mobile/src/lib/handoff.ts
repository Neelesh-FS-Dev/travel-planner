// Booking handoff: flights and hotels are not booked in the app. These links open the provider's search.
// Add partner or affiliate parameters here once a partnership is signed (see docs/providers.md).

export function flightSearchUrl(q: { origin: string; destination: string; departDate: string; returnDate?: string }): string {
  const trip = q.returnDate ? ` through ${q.returnDate}` : "";
  const text = `Flights to ${q.destination} from ${q.origin} on ${q.departDate}${trip}`;
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(text)}`;
}

export function hotelSearchUrl(q: { query: string; checkIn: string; checkOut: string; adults: number }): string {
  const p = new URLSearchParams({ ss: q.query, checkin: q.checkIn, checkout: q.checkOut, group_adults: String(q.adults) });
  return `https://www.booking.com/searchresults.html?${p.toString()}`;
}
