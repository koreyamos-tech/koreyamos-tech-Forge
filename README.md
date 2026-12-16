# Forge

Korey's all-in-one training app. Phase 1 is the workout player that replaces Zwift and TrainerRoad.

**Open it:** https://koreyamos-tech.github.io/koreyamos-tech-Forge/ — on iPhone, open it in the free **Bluefy** browser so it can reach Bluetooth.

## What works now (Phase 1)
- **KICKR at home** — true ERG mode (FTMS, with fallback to Wahoo's older control), intensity ±1%, ERG on/off.
- **BikeErg on hitch** — reads watts, cadence, HR and distance from the PM5; shows the target and how well you're holding it (the damper is manual, so no ERG).
- **Stryd on the treadmill** — run power, pace and cadence, with workouts targeted as % of Critical Power.
- **Heart-rate strap** (optional) — any standard Bluetooth HR monitor.
- 14 bike workouts (endurance, tempo, sweet spot, threshold, VO2, race openers, short "rig" sessions, Ramp FTP test) and 6 run workouts.
- Interval beeps, optional spoken cues, auto-pause, screen kept awake, auto-reconnect if a device drops.
- Ride summary: NP, IF, TSS, kJ, best 5 min, % on target, per-interval table. Ramp test sets your new FTP in one tap.
- Ride file (.tcx with power, HR, cadence, laps per interval) to upload to Strava.
- Unfinished workouts survive a reload or crash.
- **Simulate devices** (Settings) to try everything in Safari without hardware.

## Coming next
- Phase 2 — the plan: FTP/CP tracking, home vs hitch weeks, workouts that adapt.
- Phase 3 — connections: private relay, automatic Strava upload, Tonal history, Apple Health readiness (done), Stryd calendar.
- Phase 4 — readiness scoring, combined run/bike/Tonal load, Tonal suggestions, Hyrox phase.

## Files
`index.html` · `css/app.css` · `js/ble.js` (Bluetooth drivers) · `js/engine.js` (workout clock/ERG) · `js/workouts.js` (library) · `js/metrics.js` (NP/TSS/TCX) · `js/store.js` · `js/sim.js` · `sw.js` (offline cache)

## Tonal relay (Phase 3, first piece)
`relay/worker.js` is a Cloudflare Worker that signs in to Tonal with secrets stored in Cloudflare (never in this repo) and returns a trimmed summary: recent workouts, weekly volume, strength scores and muscle readiness. Forge shows it on the Train tab and warns you to keep the bike/run easy after a Tonal leg day. Set `TONAL_EMAIL`, `TONAL_PASSWORD` and `APP_KEY` as Worker secrets, then put the Worker address and the same `APP_KEY` into Forge → Settings → Tonal connection.

## Health tab (Apple Health readiness)
Readiness score plus trend charts for HRV, resting heart rate, sleep (stages and timing), breathing rate, blood oxygen, wrist temperature, VO₂ max and training load. An iPhone Shortcut called **Forge Health** reads the last 60 days from Apple Health and sends them to the relay; the step-by-step setup is in Forge → Settings → Apple Health.

## Body tab
3D anatomy from **BodyParts3D 4.0** © Database Center for Life Science (DBCLS), licensed CC BY 4.0 — simplified and grouped into Tonal muscle groups for Forge (`models/anatomy.bin.gz`). Muscle coloring comes from Tonal muscle readiness plus Forge's estimate from rides and runs. 3D rendering by three.js (MIT, `js/vendor`).
