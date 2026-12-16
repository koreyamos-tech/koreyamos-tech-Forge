# Forge — notes for Claude

Korey's personal training app, built to replace Zwift and TrainerRoad. Static web app on GitHub Pages:
https://koreyamos-tech.github.io/koreyamos-tech-Forge/ (repo `koreyamos-tech/koreyamos-tech-Forge`, branch `main`; pushing deploys Pages in ~1 min).

## What it does
- **Train**: structured bike/run workouts (`js/workouts.js`), ERG control of a Wahoo KICKR (FTMS + Wahoo legacy ERG), Concept2 BikeErg PM5 offshore, Stryd footpod and HR straps over Web Bluetooth (`js/ble.js`). iPhone Safari has no Web Bluetooth, so workouts run in the **Bluefy** browser; `js/native-ble.js` + Capacitor is the future native iOS app (see `NATIVE.md`; kept unpublished until Korey is ready).
- **Today card** (`js/today.js` + `renderToday` in main.js): shows today’s calendar items (Tonal or gym per the strength switches, plus the ride), with the Tonal class, gym focus and ride adjusted to muscle fatigue, readiness and history.
- **Body tab** (`js/body.js`, `js/fatigue.js`): the real-muscle figure from `js/lifter.js` (same `models/lifter.bin.gz` as the exercise demos, Z-Anatomy CC BY-SA 4.0; three.js r160 vendored), natural muscle tone when fresh, tinted blue→red by per-muscle fatigue.
- **Offline** (`sw.js`): network-first; each new version saves every file in `SHELL` (keep it complete when adding files), the model lives in cache `forge-models-v1` that survives updates, and Settings → "Ready for offshore" downloads everything and shows status. iOS can evict caches of sites not added to the Home Screen.
- **Health tab** (`js/health.js`): readiness plus trend charts (HRV, resting HR, sleep stages, sleep timing, breathing rate, SpO₂, wrist temp, VO₂ max, training load) sharing one date axis; tap/drag reads a day, "Show as table" lists every value.
- **Strength (Train → Strength)** (`js/gym/`): gym workouts for offshore — equipment profiles ("Offshore · days"/"· nights"), goal, 20–90 min, rest timer, set ratings (easy/good/hard/failed → reps in reserve) that drive the next weight, swap/skip/never-again. Every exercise has a **How to** sheet: a 3D anatomical figure (real muscles, `models/lifter.bin.gz` from Z-Anatomy, CC BY-SA 4.0 — share-alike, keep the credit) animated through the lift with prime movers red and helpers orange, phase captions, ½ speed, Side/Front/Back/Your-view cameras, plus written setup/steps/breathing/mistakes (`js/gym/howto.js`). Movements are keyframes in `js/gym/moves.js` solved by IK in `js/gym/demo3d.js` (lazy-loaded, one shared WebGL canvas); the model is rebuilt with `models/build-lifter.py` (Blender bpy). Pure rules in `js/gym/engine.js`; state in localStorage `forge.gym.v1`, synced via relay `/forge/gym` (sessions merged by id).
- **Calendar tab** (`js/plan.js` pure, `js/calendar.js` UI): rolling plan from a weekly pattern + hitch dates + strength switches per place (`plan.modes`: default Tonal at home, gym offshore — Korey only has Tonal at home and a gym offshore). Edits are stored as overrides of auto items (`edits`) plus `added`; the plan lives in the gym state (`plan`, `planAt`) so it syncs with it. Today's card follows the calendar; readiness still adjusts the ride and focus. With hitch dates entered, Home/Hitch flips automatically once a day. The tab also holds the History list.
- **History**: Forge rides, gym sessions + Strava activities, one entry per workout.
- `?speed=N` fast-forwards a workout for testing; Settings → "Simulate devices" fakes sensors (`js/sim.js`).

## Relay (`relay/worker.js`) — Cloudflare Worker `forge-relay`
https://forge-relay.koreyamos.workers.dev. All routes except `/health` and `/strava/callback` need header `X-Forge-Key` = the `APP_KEY` secret (Korey has it; never commit it or put it in URLs).
- Secrets on the worker (type Secret): `APP_KEY`, `TONAL_EMAIL`, `TONAL_PASSWORD`, `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET` (the relay auto-swaps the two Strava values if entered in the wrong fields). KV namespace `forge-health` bound as `HEALTH`.
- Tonal sign-in: token stored in KV `tonal:token` (exp from the JWT) and renewed with the refresh token; password grant only when no refresh token works and never while Tonal returns 429 (repeated password logins got throttled — that was the "Tonal keeps dropping" bug). `/tonal` serves KV `tonal:last` for 10 min, falls back to it with `stale:true` when Tonal fails, and keeps the last muscle readiness (`readinessAt`) if a fetch lacks it. `/tonal/status` shows the last sign-in result.
- Routes: `/tonal`, `/tonal/status`, `/forge/gym`, `/tonal/library` (newest classes first), `/tonal/raw?path=` (read-only Tonal API passthrough; `/workouts` returns the full ~3.2k catalog), `/ingest` + `/readiness?days=N` (Apple Health — see below), `/strava/*` (OAuth, activities with TSS estimates, TCX upload), `/forge/*` (settings and rides sync between Safari and Bluefy).
- **Deploying the relay**: it is not wired to Git. Paste the new `relay/worker.js` into the Cloudflare dashboard editor (Workers & Pages → forge-relay → Edit code) and Deploy, or use `wrangler deploy` once a wrangler config exists. Check `GET /health` afterwards.
- Never type Korey's passwords or keys into anything; he enters secrets in Cloudflare himself.

## Apple Health → readiness
- The **Forge Health** iPhone Shortcut (setup steps live in Settings → Apple Health in `index.html`) POSTs `/ingest?reply=text` with parallel newline-separated lists for the last 60 days: `hrv`/`hrvAt`, `rhr`/`rhrAt`, `resp`/`respAt`, `spo2`/`spo2At`, `temp`/`tempAt`, `vo2`/`vo2At`, `sleepStart`/`sleepEnd`/`sleepStage`/`sleepSource`. The relay pairs values with dates (parses ISO and US "Dec 15, 2026 at 10:42 PM" styles; times are phone-local wall clock), builds one row per day (main sleep cluster, best sleep source, overnight HRV/breathing/SpO₂/temp), and stores them in KV `health:v1` (400 days). `health:lastIngest` keeps what arrived (counts + first raw value/date per field) for debugging; Forge shows it in Settings.
- Readiness (`scoreDay` in the relay): HRV 45%, resting HR 30%, sleep 25% vs the previous 30 days; elevated breathing rate subtracts; 2+ of {RHR +5, breathing +1, wrist temp +0.5 °C} = "possible illness" (score capped at 45). Old single-day `{hrv, rhr, sleep}` bodies and Health Auto Export's `{data:{metrics}}` are also accepted.
- The Shortcut can't be tested from a cloud session — if Korey's notification says "Check: …", the `eg` samples in lastIngest show the format that arrived.

## Korey's training rules (coded into today.js — keep them)
- Legs must get trained even though cycling and running overlap; leg day is due when legs are ≥85% ready and it's been ≥5 days. Never skip legs just because of cardio load.
- He prefers **coach-led Tonal classes** (`trainingType` ≠ `Custom`) over custom workouts, and **recent** ones — old (≈2021) classes are often retired from the Tonal app.
- He hates duplicate workouts: Peloton Tread + Stryd both upload the same run to Strava. `js/strava.js` merges overlapping same-sport activities (keeps Stryd data, the descriptive title), and Forge won't upload a ride that's already on Strava.
- Stryd PowerCenter has his run plan (not yet pulled in automatically). TrainerRoad integration is deferred.

## Working conventions
- Plain ES modules, no build step. Bump the cache name in `sw.js` when shipping front-end changes, and list any new file in its `SHELL`.
- Test UI changes with Playwright (Chromium) before pushing; mock the relay/Tonal/Strava APIs rather than hitting them in tests.
- Korey isn't a developer: give him tap-by-tap steps, and be blunt about problems.
