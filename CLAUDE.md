# Forge — notes for Claude

Korey's personal training app, built to replace Zwift and TrainerRoad. Static web app on GitHub Pages:
https://koreyamos-tech.github.io/koreyamos-tech-Forge/ (repo `koreyamos-tech/koreyamos-tech-Forge`, branch `main`; pushing deploys Pages in ~1 min).

## What it does
- **Train**: structured bike/run workouts (`js/workouts.js`), ERG control of a Wahoo KICKR (FTMS + Wahoo legacy ERG), Concept2 BikeErg PM5 offshore, Stryd footpod and HR straps over Web Bluetooth (`js/ble.js`). iPhone Safari has no Web Bluetooth, so workouts run in the **Bluefy** browser; `js/native-ble.js` + Capacitor is the future native iOS app (see `NATIVE.md`; kept unpublished until Korey is ready).
- **Today card** (`js/today.js`): suggests a Tonal strength session plus a cardio session from muscle fatigue, readiness and history.
- **Body tab** (`js/body.js`, `js/fatigue.js`): 3D anatomy (BodyParts3D, CC BY 4.0, `models/anatomy.bin.gz`, three.js r160 vendored) colored by per-muscle fatigue.
- **History**: Forge rides + Strava activities, one entry per workout.
- `?speed=N` fast-forwards a workout for testing; Settings → "Simulate devices" fakes sensors (`js/sim.js`).

## Relay (`relay/worker.js`) — Cloudflare Worker `forge-relay`
https://forge-relay.koreyamos.workers.dev. All routes except `/health` and `/strava/callback` need header `X-Forge-Key` = the `APP_KEY` secret (Korey has it; never commit it or put it in URLs).
- Secrets on the worker (type Secret): `APP_KEY`, `TONAL_EMAIL`, `TONAL_PASSWORD`, `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET` (the relay auto-swaps the two Strava values if entered in the wrong fields). KV namespace `forge-health` bound as `HEALTH`.
- Routes: `/tonal`, `/tonal/library` (newest classes first), `/tonal/raw?path=` (read-only Tonal API passthrough; `/workouts` returns the full ~3.2k catalog), `/ingest` + `/readiness` (Apple Health readiness via an iPhone Shortcut — not set up yet), `/strava/*` (OAuth, activities with TSS estimates, TCX upload), `/forge/*` (settings and rides sync between Safari and Bluefy).
- **Deploying the relay**: it is not wired to Git. Paste the new `relay/worker.js` into the Cloudflare dashboard editor (Workers & Pages → forge-relay → Edit code) and Deploy, or use `wrangler deploy` once a wrangler config exists. Check `GET /health` afterwards.
- Never type Korey's passwords or keys into anything; he enters secrets in Cloudflare himself.

## Korey's training rules (coded into today.js — keep them)
- Legs must get trained even though cycling and running overlap; leg day is due when legs are ≥85% ready and it's been ≥5 days. Never skip legs just because of cardio load.
- He prefers **coach-led Tonal classes** (`trainingType` ≠ `Custom`) over custom workouts, and **recent** ones — old (≈2021) classes are often retired from the Tonal app.
- He hates duplicate workouts: Peloton Tread + Stryd both upload the same run to Strava. `js/strava.js` merges overlapping same-sport activities (keeps Stryd data, the descriptive title), and Forge won't upload a ride that's already on Strava.
- Stryd PowerCenter has his run plan (not yet pulled in automatically). TrainerRoad integration is deferred.

## Working conventions
- Plain ES modules, no build step. Bump the cache name in `sw.js` when shipping front-end changes.
- Test UI changes with Playwright (Chromium) before pushing; mock the relay/Tonal/Strava APIs rather than hitting them in tests.
- Korey isn't a developer: give him tap-by-tap steps, and be blunt about problems.
