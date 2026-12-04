# Provider shortlist

Status key: **Verified** = read from the provider's own page during Phase 1. **Check** = not yet verified; confirm the number or term before committing to it. Re-check every "Check" line before Phase 2 ends.

## Blockers to decide first

1. **Flights and hotels have no free self-service search API anymore.** Amadeus's self-service portal says it was decommissioned on 17 July (the page gives no year; read it as July 2026). Amadeus now sells Enterprise APIs only, through sales. Flight and hotel search therefore needs a partner decision before Phase 2 ships that feature. Until then, the app works with deep-link handoff only (see below).
2. **Open-Meteo is non-commercial only on its free tier.** Verified: its terms say the free API is for non-commercial use, and commercial use needs a paid plan (API Standard or higher). A store-published app counts as commercial. Either budget for a paid plan or pick another weather provider.

## Adapters by interface

### PlacesProvider (autocomplete, search, details, photos)
- **Primary: Google Places API (New).** Best global POI and opening-hours coverage.
  - Verified: billing is per SKU and per field mask. Autocomplete sessions bundle requests with the follow-up Place Details call, which is cheaper. Use a FieldMask to limit fields, so you pay only for what the UI uses.
  - Check: the current free usage cap per SKU in the console. Google's older "$200 monthly credit" line in its docs is out of date. Do not plan around a credit.
  - Check: Google's caching terms. Place IDs may be stored, but other content has limits on how long it can be cached. Our 24 h place-detail TTL and the stored-place table must match those limits.
  - Licensing: Google Maps Platform terms apply. Google attribution must stay on any map or place card that shows Google data.
- **Fallback / dev: OpenStreetMap (Nominatim for geocoding, Overpass for POIs).** Free, ODbL licence, attribution required. Nominatim's usage policy caps load at about 1 request/second and forbids heavy production use, so it is for development and a degraded fallback only.

### RoutesProvider (travel time and polyline per mode)
- **Primary: Google Routes API.** Only major option that covers transit with step-by-step detail. Walk, transit and drive are all supported.
- Check: per-request price and free cap for Compute Routes.
- Alternative for walk and drive only: Mapbox Directions. Cheaper for those modes; no transit.

### WeatherProvider
- **Dev: Open-Meteo**, free, non-commercial.
- **Production: Open-Meteo paid plan** (Verified: commercial use needs a paid plan). Forecasts cover about 16 days ahead; for later dates the adapter must use the archive/climate data and label the result "typical weather" rather than a forecast.
- Alternative: Met Norway (free, requires a descriptive User-Agent and attribution; check its current terms), or a commercial API such as Visual Crossing or Tomorrow.io (Check: pricing).
- Attribution: Open-Meteo requires CC BY 4.0 attribution (Verified on its licence page).

### FxProvider
- **Primary: Frankfurter** (ECB reference rates). Free, no key, daily rates, about 30 currencies.
- Limit: ECB rates are indicative, not bank rates. The UI must say "indicative rate, updated daily".
- Check: Frankfurter's current rate-limit and uptime policy before relying on it.

### FlightProvider (search and price insight)
- Options, none verified as free for production:
  - **Amadeus Enterprise**: contract needed; the self-service API is gone (see Blockers).
  - **Duffel** (booking API): Check: whether search is free in test mode and the production fee model.
  - **Skyscanner Partners**: partner approval required. Check: eligibility for a travel-planning app.
  - **Kiwi.com Tequila / affiliate program**: Check: whether the partner API is open to new apps.
  - **Google Flights** has no public API. Do not scrape it for production; it breaches Google's terms and is fragile.
- **Launch plan:** ship a `DeepLinkFlightProvider` that builds the provider's search URL from origin, destination and dates. Users see no fares, only a handoff. Swap in a real adapter once a partner is signed.

### HotelProvider
- Options, none verified as free for production:
  - **Booking.com Demand API** and **Expedia Rapid**: partner programmes with approval. Check: eligibility and commission terms.
  - **Amadeus Hotel**: Enterprise only (see Blockers).
  - **Agoda** partner programme. Check: availability for our region.
- **Launch plan:** same as flights. A `DeepLinkHotelProvider` builds the handoff URL. Bookings happen on the provider's site, so the app never processes payments.

### Supporting services
- **Auth:** Sign in with Apple (required on iOS when other social sign-in is offered), Google Identity Services, and email magic links via a transactional email service (Check: Postmark, Resend or SES pricing).
- **Destination images:** Unsplash API. Check: production approval (demo keys are rate-limited), hotlinking rules and the required photographer/attribution display.
- **Maps SDK on device:** Apple MapKit on iOS, Google Maps on Android, through `react-native-maps`. Check: whether the Google Maps SDK key is restricted to the app bundle ID / package name.
- **Errors and traces:** Sentry (client and server), OpenTelemetry exporter to the hosted backend of choice (Check: vendor and cost).

## Cost guardrails (applies to every adapter)
- Per-provider daily quota in `provider_quota`; the breaker opens at 90% of the configured daily cap.
- Cache first: a cached read must never call a paid provider.
- Shared-cache data: no per-user data in provider caches.
