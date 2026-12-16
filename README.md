# Forge

Korey's all-in-one training app. Phase 1 is the workout player that replaces Zwift and TrainerRoad.

**Open it:** https://koreyamos-tech.github.io/koreyamos-tech-Forge/ — on iPhone, open it in the free **Bluefy** browser so it can reach Bluetooth.

## What works now (Phase 1)
- **KICKR / KICKR Bike at home** — true ERG mode (FTMS, with fallback to Wahoo's older control), intensity ±1%, and **Slope** mode with incline −10…+20% in 0.5% steps (the KICKR Bike tilts to match).
- **Ride screen** — a target-centred gauge: the ±15 W "in the zone" band sits at 12 o'clock, the needle swings left (push) or right (ease off); interval countdown, up-next, cadence, HR, distance, in-zone %, and the workout profile with the band drawn on.
- **Adaptive cycling** (`js/cycling.js`) — every ride has a 1–10 level in its zone; your level per zone moves after each ride from "How did that feel?"; "Build me a workout" makes Achievable / Productive / Stretch workouts for any zone and length; FTP is checked from your rides (ramp test, 20-min and 5/20 critical-power floors, how threshold/VO2 work felt) and suggested, never changed without a tap; the calendar's quality days follow Base → Build → Specialty phases toward an event, with an easy week every 4th week.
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
`index.html` · `css/app.css` · `js/ble.js` (Bluetooth drivers) · `js/engine.js` (workout clock/ERG) · `js/workouts.js` (library) · `js/metrics.js` (NP/TSS/TCX, ±15 W in-zone) · `js/cycling.js` (levels, generator, FTP detection, phases; tests in `tests/cycling.test.mjs`) · `js/store.js` · `js/sim.js` · `sw.js` (offline cache)

## Tonal relay (Phase 3, first piece)
`relay/worker.js` is a Cloudflare Worker that signs in to Tonal with secrets stored in Cloudflare (never in this repo) and returns a trimmed summary: recent workouts, weekly volume, strength scores and muscle readiness. Forge shows it on the Train tab and warns you to keep the bike/run easy after a Tonal leg day. Set `TONAL_EMAIL`, `TONAL_PASSWORD` and `APP_KEY` as Worker secrets, then put the Worker address and the same `APP_KEY` into Forge → Settings → Tonal connection.

Tonal sign-in: the relay keeps Tonal's token in KV and renews it with the refresh token, so it doesn't log in with your password every time Cloudflare restarts the Worker (Tonal throttles repeated logins). If Tonal doesn't answer, the relay returns the last good data (`stale: true`), and a missing muscle-readiness reading never wipes the previous one. `GET /tonal/status` (with the relay key) shows the last sign-in result.

## Strength (gym) — Train → Strength
Fitbod-style sessions for a standard gym: saved equipment profiles (“Offshore · days” and “· nights”), goal (muscle / strength / endurance & Hyrox), length 20–90 min, focus chosen from recovery and weekly sets per muscle. Built-in rest timer, warm-up sets, swap any exercise (before or mid-session, skip it, or never suggest it again), and weights that learn from what you log and how hard each set felt. Files: `js/gym/exercises.js`, `js/gym/engine.js` (pure rules + the research they follow), `js/gym/ui.js`. Syncs through the relay's `/forge/gym`.

## Calendar
The Calendar tab plans last week plus the next 4+ weeks from a weekly pattern, your offshore hitch dates (days/nights) and which strength options are switched on at home and offshore (default: Tonal at home, gym offshore). Tap a workout to start, move, change or remove it; “+” adds one. Past days show what you actually did. Today's card follows the calendar. Files: `js/plan.js` (pure), `js/calendar.js`.

## Health tab (Apple Health readiness)
Readiness score plus trend charts for HRV, resting heart rate, sleep (stages and timing), breathing rate, blood oxygen, wrist temperature, VO₂ max and training load. An iPhone Shortcut called **Forge Health** reads the last 60 days from Apple Health and sends them to the relay; the step-by-step setup is in Forge → Settings → Apple Health.

## Body tab
The 3D figure is the same real-muscle anatomy as the exercise demos (Z-Anatomy, CC BY-SA 4.0, see below; `models/lifter.bin.gz`), grouped into Tonal's muscle groups. Muscle coloring comes from Tonal muscle readiness plus Forge's estimate from rides, runs and logged gym sets. 3D rendering by three.js (MIT, `js/vendor`).

## Offline on the rig
The service worker (`sw.js`) saves every app file whenever a new version installs (`SHELL` — add new files there) and keeps the 3D model in a separate cache that survives updates. Settings → **Ready for offshore** downloads everything and shows what's saved.

## Exercise demos (Strength → How to)
The 3D lifter is built from **Z-Anatomy** (https://github.com/LluisV/Z-Anatomy), licensed CC BY-SA 4.0, itself derived from BodyParts3D © DBCLS (CC BY-SA 2.1 JP). Forge simplified, grouped and rigged it (`models/build-lifter.py` → `models/lifter.bin.gz`); that adapted model is shared under the same CC BY-SA 4.0 licence. Technique text follows the NSCA Exercise Technique Manual and Delavier's *Strength Training Anatomy* conventions.
