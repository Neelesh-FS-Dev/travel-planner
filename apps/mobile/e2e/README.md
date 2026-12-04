# Maestro end-to-end flows

Run against a development build on a simulator or emulator, with the API running locally.

```sh
# 1. API on port 8080 (see docs/ or README), then a dev build of the app:
npx expo run:ios        # or run:android
# 2. Sign in once with a magic link. The API prints it in dev (ConsoleMailer). Export it:
export MAGIC_TOKEN=...
# 3. Run the flows:
maestro test e2e/create-trip.yaml -e MAGIC_TOKEN=$MAGIC_TOKEN
```

Flows: `create-trip.yaml` (wizard to a new trip), `add-place.yaml` (Discover to Add to a day), `export.yaml` (share sheet for ICS).

Status: written, not run in this environment (Maestro is not installed here).
