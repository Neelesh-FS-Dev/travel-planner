// Load test for read paths. Target (architecture.md, section 11): p95 < 300 ms for cached reads.
//
// Run locally (API on BASE_URL, a valid access token and a trip id):
//   k6 run -e BASE_URL=http://localhost:8080 -e TOKEN=... -e TRIP_ID=... -e RATE=50 -e DURATION=60s load/k6/cached-reads.js
//
// Rate limits: the API limits each user to 300 reads a minute, so run the server with ENABLE_RATE_LIMIT=false
// for capacity numbers. A run with limits on measures the limiter, not the cache.
import http from "k6/http";
import { check } from "k6";

const BASE = __ENV.BASE_URL || "http://localhost:8080";
const TOKEN = __ENV.TOKEN;
const TRIP_ID = __ENV.TRIP_ID;
const RATE = Number(__ENV.RATE || 50);
const DURATION = __ENV.DURATION || "60s";
const SESSION = "5f0c1d2e-3a4b-4c5d-8e6f-7a8b9c0d1e2f";

if (!TOKEN || !TRIP_ID) throw new Error("set TOKEN and TRIP_ID");

export const options = {
  scenarios: {
    reads: {
      executor: "constant-arrival-rate",
      rate: RATE,
      timeUnit: "1s",
      duration: DURATION,
      preAllocatedVUs: Math.max(10, RATE),
      maxVUs: RATE * 4,
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    "http_req_duration{name:fx}": ["p(95)<300"],
    "http_req_duration{name:autocomplete}": ["p(95)<300"],
    "http_req_duration{name:trip}": ["p(95)<300"],
  },
};

const headers = { authorization: `Bearer ${TOKEN}` };

export default function () {
  const pick = Math.random();
  if (pick < 0.4) {
    const res = http.get(`${BASE}/v1/money/rates?base=EUR`, { headers, tags: { name: "fx" } });
    check(res, { "fx 200": (r) => r.status === 200 });
  } else if (pick < 0.8) {
    const res = http.get(`${BASE}/v1/places/autocomplete?q=museum&sessionToken=${SESSION}`, { headers, tags: { name: "autocomplete" } });
    check(res, { "autocomplete 200": (r) => r.status === 200 });
  } else {
    const res = http.get(`${BASE}/v1/trips/${TRIP_ID}`, { headers, tags: { name: "trip" } });
    check(res, { "trip 200": (r) => r.status === 200 });
  }
}
