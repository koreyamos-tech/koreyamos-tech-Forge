// One Apple workout session at a time: a run (free or a Forge workout, power from Stryd), "Ride HR"
// (an indoor-cycling session that only streams heart rate to Forge on the iPhone) or a pool swim (free, or a Forge
// swim whose steps move on as the watch counts lengths; rests are timed).
import Foundation
import HealthKit
import WatchKit
import CoreLocation

enum Mode { case run, ride, swim, lift }
enum TargetState { case inZone, under, over }

// Korey's rule for runs: within ±8 % of the power target (3 s power) is "in zone" (was ±15 % until Dec 2026).
let runBand = 0.08

struct RunSummary: Codable {
    let name: String
    let time: Double
    let miles: Double
    let avgPower: Int?
    let avgHr: Int?
    let inZone: Int?      // % of work time within ±8 % of target
    let under: Int?       // % of work time below the band
    let over: Int?        // % of work time above the band
    let drift: Double?    // heart-rate drift %: power per beat, first half vs second half (needs 20 min)
    let saved: Bool
    var kcal: Int? = nil  // active calories from the workout (Apple's estimate)
    var workoutId: String? = nil  // the Forge workout that was run (nil = free run), so the phone can name and describe it
    var plan: RunWorkout? = nil   // that workout as it was run (description, zone, steps) — the phone keeps it as it was
    var race: RacePlan? = nil     // a race run with the pacer: its goal …
    var finish: Double? = nil     // … and its time (none when he stopped before 92% of the distance)
    // Average pace in m/s (distance over moving time), for the "/mi" on the finish screen.
    var speed: Double? { time > 0 && miles > 0 ? miles * 1609.344 / time : nil }
}

struct SwimSummary {
    let id: String?
    let name: String
    let level: Int
    let time: Double
    let distance: Double
    let unit: String
    let avgHr: Int?
    let stepsDone: Int
    let stepsTotal: Int
    let at: Double          // end time, ms since 1970
    var done: Double { stepsTotal > 0 ? Double(stepsDone) / Double(stepsTotal) : 1 }
}

// A set done on the watch: weight, reps, and the answer during the rest: how many more he could have done (0 / 1 / 2 / 3+),
// or how many he got when he couldn't do them all (goal = the plan). No answer counts as 2 left.
struct DoneSet: Codable, Hashable {
    let e: Int
    let w: Double
    var reps: Int
    var rating: String      // max / right / easy, from `left`: what older versions of the phone app read
    let t: Double
    let warm: Bool
    var ref: String? = nil
    var rated = false       // answered on the watch (or the phone) — "right" alone is also the no-answer default
    var left: Int? = nil    // 0, 1, 2, 3 = 3+
    var goal: Int? = nil    // planned reps he couldn't finish
}

struct LiftSummary {
    let lift: LiftWorkout
    let done: [DoneSet]
    let time: Double
    let avgHr: Int?
    let maxHr: Int?
    let start: Double       // ms since 1970
    let at: Double          // end, ms since 1970
    var kcal: Int? = nil    // active calories from the workout (Apple's estimate)
    var sets: Int { done.filter { !$0.warm }.count }
    // Each exercise done today: its working sets and how today compares with last time (estimated max, Epley with
    // reps in reserve — the same maths as Forge on the phone).
    struct ExerciseRow: Identifiable { let id: Int; let name: String; let sets: String; let progress: String?; let up: Bool? }
    var rows: [ExerciseRow] {
        let rir: [String: Double] = ["max": 0, "right": 2, "easy": 4.5, "xeasy": 7]
        var out: [ExerciseRow] = []
        for (i, ex) in lift.exercises.enumerated() {
            let ds = done.filter { $0.e == i && !$0.warm }
            guard !ds.isEmpty else { continue }
            let unit = ex.timed ? " s" : " reps"
            let list = ex.bw ? ds.map { (d: DoneSet) -> String in "\(d.reps)" }.joined(separator: " · ") + unit
                             : ds.map { (d: DoneSet) -> String in "\(fmtW(d.w))×\(d.reps)" }.joined(separator: " · ")
            var prog: String? = nil, up: Bool? = nil
            if !ex.timed {
                let base: Double = ex.base ?? 0
                var best: Double = 0
                for d in ds {
                    let r: Double = d.left.map { NextSet.left[max(0, min(3, $0))] } ?? rir[d.rating] ?? 2
                    let e: Double = (base + d.w) * (1 + (Double(d.reps) + r) / 30)
                    best = max(best, e)
                }
                let last: String = ex.prev.map { " (\($0))" } ?? ""
                if let b = ex.bestE1, b > 0, best > b * 1.005 {
                    prog = ex.bw ? "★ New best" : "★ New best — est. max \(Int(best.rounded())) lb"; up = true
                } else if let p = ex.prevE1, p > 0 {
                    let pct = Int(((best / p - 1) * 100).rounded())
                    if pct > 0 { prog = "↑ \(pct)% on last time\(last)"; up = true }
                    else if pct < 0 { prog = "↓ \(-pct)% on last time\(last)"; up = false }
                    else { prog = "Same as last time\(last)" }
                } else { prog = "First time — this is your baseline" }
            }
            out.append(ExerciseRow(id: i, name: ex.name, sets: list, progress: prog, up: up))
        }
        return out
    }
    var volume: Double {
        done.filter { !$0.warm }.reduce(0) { t, d in
            let ex = lift.exercises[d.e]
            return t + (ex.bw ? 0 : d.w * (ex.unit == "lb each" ? 2 : 1)) * Double(d.reps)
        }
    }
}

final class WorkoutManager: NSObject, ObservableObject, HKWorkoutSessionDelegate, HKLiveWorkoutBuilderDelegate {
    static let shared = WorkoutManager()
    let store = HKHealthStore()

    @Published var mode: Mode?
    @Published var paused = false
    // A run waits in a prepared session (sensors warm, nothing recorded) on the Stryd check until Start is tapped.
    @Published var holding = false
    @Published var outdoor = false
    // The finished run waits for ✓ (save to Apple Health + send to the phone) or 🗑 (discard).
    // Until then the session is only paused, not ended — so watchOS keeps Forge running even with the wrist down or
    // another app open — and it saves by itself after `autoSaveAfter` (Korey: "auto save the run if I forget").
    private var runSession: HKWorkoutSession?
    private var runBuilder: HKLiveWorkoutBuilder?
    private var runChoice: Bool?
    private var autoSaveTimer: Timer?
    @Published var autoSaveAt: Date?
    let autoSaveAfter: TimeInterval = 180
    @Published var elapsed: Double = 0
    // Heart rate as shown, counted and sent: the newest sample from the workout builder, only while that sample is at most
    // `hrStale` s old (by the sample's own time). It used to be held for ever once samples stopped coming (loose band,
    // optical dropout) — on the screen, in avg/max HR, HR drift and the phone's ride record.
    @Published var hr: Int?
    private var hrAt: Date?                  // end time of the newest heart-rate sample
    private var hrStale: TimeInterval { mode == .swim ? 60 : 15 }   // the wrist reads heart rate less often in water
    private var hrStats = HrStats()
    @Published var power3: Int?          // shown power: live (`powerWindow` 1), or averaged over 5 / 10 s (tap to change)
    // Live unless chosen otherwise (it was 10 s; Korey: "It's not responsive enough" — on his Dec 21 intervals the 10 s
    // number was up to 2 s late and over 8 W off the pod 6% of the time). A new key, so everyone starts from Live once.
    @Published var powerWindow: Int = { let v = UserDefaults.standard.integer(forKey: "forge.powerAvg3"); return [1, 5, 10].contains(v) ? v : 1 }()
    var powerLabel: String { powerWindow <= 1 ? "live" : "\(powerWindow)s" }
    @Published var paceSpeed: Double?    // shown pace as m/s: the Stryd's speed over 10 s, in steady 5 s/mi steps
    /// Every pod reading, as it arrives (the tick below still runs once a second for the zones, taps and record).
    private func livePower() {
        guard mode == .run, powerWindow <= 1, !paused, !holding, session != nil, let p = Stryd.shared.shown(over: 1), p != power3 else { return }
        power3 = p
    }
    func cyclePowerWindow() {
        powerWindow = powerWindow <= 1 ? 5 : powerWindow == 5 ? 10 : 1
        UserDefaults.standard.set(powerWindow, forKey: "forge.powerAvg3")
        Stryd.shared.resetShown()
        power3 = Stryd.shared.shown(over: Double(powerWindow))
        WKInterfaceDevice.current().play(.click)
    }
    @Published var distance: Double = 0  // metres
    @Published var workout: RunWorkout?
    @Published var steps: [LiveStep] = []
    @Published var stepIndex = 0
    @Published var target: Double?
    @Published var targetState: TargetState = .inZone
    @Published var finishedPlan = false
    // Race pacer (RacePacer.swift): the race being run, what the pacer says this second, and a line shown for a few
    // seconds (mile split, last mile, new finish time) in place of HOLD / PUSH / EASE OFF.
    @Published var race: RacePlan?
    @Published var demoStart: RacePlan?      // simulator screenshots only (demoLift "racestart")
    @Published var pace: PacerOut?
    @Published var raceNote: String?
    private var raceNoteUntil = Date.distantPast
    private var pacer: RacePacer?
    private var raceMark = 0             // course markers passed
    private var raceMarkT = 0.0          // race clock at the last one
    private var raceWas = "hold"
    private var raceNudge = Date.distantPast
    private var outOfReach = 0.0
    private var raceCalm = 99.0, raceNudges = 0        // seconds on HOLD; taps in this spell off it
    private var raceBest = 0.0, raceBestAt = 0.0       // the last "BEST NOW" said, and when
    private var markAsk: Int?, markAskAt = Date.distantPast
    private var raceMoveD = 0.0, raceMoveT = 0.0   // still running? (by distance, when there's no power)
    private var raceDoneD: Double?                  // the watch's distance when the race distance was covered
    private var saidReach = false, saidLast = false, saidEnd = false, saidDone = false
    // The last second he was running, by the race clock. The finish time is this, not the second the pod says 10.00 km:
    // a watch reads a course a little long, so that comes before the real line.
    @Published private(set) var raceFinish: Double?
    @Published var summary: RunSummary?
    @Published var runAsk: RunAsk?            // the run just saved, while the watch asks how hard it was
    @Published var error: String?
    // Swim
    @Published var swim: SwimWorkout?
    @Published var pool: Pool = .m25
    @Published var swimIdx = 0
    @Published var swimDist: Double = 0          // in the pool's unit
    @Published var swimStepStartT: Double = 0
    @Published var swimStepStartDist: Double = 0
    @Published var swimSummary: SwimSummary?
    private var restWarned = false
    // Strength
    @Published var lift: LiftWorkout?
    // "Missed" was tapped: the set it is about (its place in liftDone, and its ref in a mirrored session), while the watch asks how many he got.
    struct Miss: Identifiable { let index: Int; let ref: String?; let planned: Int; let timed: Bool; var id: Int { index } }
    @Published var miss: Miss?
    @Published var liftSets: [LiftSet] = []      // the plan, as adjusted on the watch
    @Published var liftIdx = 0
    @Published var liftDone: [DoneSet] = []
    @Published var restEnd: Date?
    @Published var restFor: Double = 0
    @Published var liftSummary: LiftSummary?
    private var restBeeped = 0
    private var hrMax = 0
    // Kept on disk and picked up again (Recovery.swift, and "Picked up again" below)
    @Published private(set) var recovering = false
    @Published var notice: String?               // what became of a workout Forge stopped in
    private var savedAt = Date.distantPast, resumedAt: Date?
    private var planCp: Double?                  // the CP the steps were worked out with
    private var stateN = 0.0                     // when the phone wrote the newest state of its session taken in here
    private var marks: [[Double]] = []           // [race clock, metres] of every marker tapped
    private var owed = Set<String>(), owedAt: Date?     // sets told again after a restart that the phone hasn't listed yet
    // Apple's own counts, carried over a restart (Recovery.swift), and how long Forge was away.
    private var timeOver = Carried(), distOver = Carried(), swimOver = Carried(), kcalOver = Carried(), awayFor = 0.0
    // Back in a run: until the pod's counter says how far he really went meanwhile (at most 20 s), nothing is recorded.
    private var bridging: Date?
    // The wrist's own distance in a pod dropout after a restart (askWrist): since when, when last asked, metres found and metres used.
    private var wrist: (since: Date, asked: Date, found: Double, used: Double)?

    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private var timer: Timer?
    private var lastTick: Date?
    private var builderDistance: Double = 0
    private var strydDistance: Double = 0
    private var podSpeed: Double = 0            // the pod's last speed, to bridge the first seconds of a dropout
    private var gapAt: Date?                    // pod gone since (this dropout), nil while it's sending
    private var gapWristAt: Date?               // the wrist has been measuring this dropout since
    private var gapWrist: Double?               // Apple Health's distance at the last look during a dropout
    private var podBase: (total: Double, dist: Double, at: Date)?   // the pod's own counter and our distance, last time both were known
    private var gapSinceBase = false            // some of the distance since then is an estimate
    // Treadmill run with the Stryd: Apple Health gets the pod's distance, not the wrist's own guess (Dec 21 run: Health
    // 4.78 mi from the wrist, Forge and Strava 4.33 from the Stryd). Added in pieces every 30 s and at the end.
    // Decided as the run goes: on once the pod has sent speed for 5 s (at Start if it already is) and Health lets Forge
    // write distance; back to the wrist after 15 s without speed (pod dropped), so Health never loses distance.
    private var strydHealth = false
    private var healthDist: Double = 0
    private var healthAt = Date()
    private var speedSince: Date?
    private let walkRun = HKQuantityType(.distanceWalkingRunning)
    // Strength sets answered (on the watch or the phone) — "right" alone is also the no-answer default. Kept apart
    // from liftDone, which the phone's state rebuilds.
    private var answered = Set<String>()
    private var powerSum = 0.0, powerN = 0, hrSum = 0.0, hrN = 0, inZoneSecs = 0.0, workSecs = 0.0, underSecs = 0.0, overSecs = 0.0
    private var efP: [Double] = [], efH: [Double] = []   // per second, when both power and heart rate are there
    private var runStart = Date()
    private var offSince: Date?
    private var lastNudge = Date.distantPast
    private var offWas: TargetState?   // which side of the band offSince counts
    private var warnedStep = -1      // the step whose "next interval in 10 s" buzz has played
    private var lastCount = 0        // the last 3-2-1 tap before a step change
    // Ramps (a warm-up that builds, a cool-down that eases off): a tap each time the target has moved enough to change
    // the treadmill's speed (Korey: "during warm ups or ramp ups there should be a bump to let me know when to speed up
    // or down"). `rampRef` = the target at the last cue; `cue` = "SPEED UP" / "SLOW DOWN" on the screen for 4 s.
    private var rampStep = -1
    private var rampRef: Double = 0
    @Published var cue: String?
    private var cueUntil = Date.distantPast

    var running: Bool { mode != nil }
    var total: Double { steps.last.map { $0.start + $0.d } ?? 0 }

    func requestAuth() async {
        let read: Set<HKObjectType> = [
            HKQuantityType(.heartRate), HKQuantityType(.distanceWalkingRunning), HKQuantityType(.activeEnergyBurned),
            HKQuantityType(.distanceCycling), HKQuantityType(.distanceSwimming), HKQuantityType(.swimmingStrokeCount), HKObjectType.workoutType(),
        ]
        let share: Set<HKSampleType> = [HKObjectType.workoutType(), HKQuantityType(.distanceWalkingRunning), HKQuantityType(.activeEnergyBurned),
                                        HKQuantityType(.distanceSwimming), HKQuantityType(.swimmingStrokeCount), HKSeriesType.workoutRoute()]
        try? await store.requestAuthorization(toShare: share, read: read)
    }

    func startRun(_ w: RunWorkout?, outdoor: Bool, race: RacePlan? = nil) {
        let cfg = HKWorkoutConfiguration()
        cfg.activityType = .running
        cfg.locationType = outdoor ? .outdoor : .indoor
        begin(cfg, mode: .run, workout: w, race: race)
    }

    // The race clock: from the start gun, not stopped by a pause (a rehearsal's is).
    var raceClock: Double { race?.rehearsal == true ? elapsed : max(0, Date().timeIntervalSince(runStart)) }
    var raceUnit: Double { race?.unit ?? 1609.344 }
    var raceUnitName: String { raceUnit > 1500 ? "Mile" : "Km" }
    /// The course marker he's nearest to (1, 2, 3 …), for the marker button; nil when none is close.
    var nearMark: Int? {
        guard let p = pace, !p.done, let P = pacer else { return nil }
        let n = Int((p.d / raceUnit).rounded())
        return n >= 1 && P.near(Double(n) * raceUnit) && Double(n) * raceUnit < (race?.dist ?? 0) ? n : nil
    }
    /// Tapped at a mile (km) marker: the course is measured, the watch isn't — the distance goes to the marker's.
    func atMarker() {
        guard let n = nearMark, let P = pacer else { WKInterfaceDevice.current().play(.failure); return }
        // Far from where the watch thinks the marker is: asked once more, so a tap by accident doesn't move the race.
        if abs(Double(n) * raceUnit - P.d) > 120, markAsk != n || Date().timeIntervalSince(markAskAt) > 6 {
            markAsk = n; markAskAt = Date(); note("\(raceUnitName.uppercased()) \(n)? TAP AGAIN", 6); WKInterfaceDevice.current().play(.click); return
        }
        markAsk = nil
        guard P.mark(Double(n) * raceUnit) else { WKInterfaceDevice.current().play(.failure); return }
        marks.append([raceClock, Double(n) * raceUnit]); keepSoon()
        WKInterfaceDevice.current().play(.success)
        if n > raceMark {      // tapped before the watch got there: this is the split
            let clock = raceClock
            note("\(raceUnitName.uppercased()) \(n)  \(fmtTime(clock - raceMarkT))", 8)
            raceMark = n; raceMarkT = clock
        } else { note("\(raceUnitName.uppercased()) \(n) SET", 4) }
    }
    private func note(_ s: String, _ secs: Double) { raceNote = s; raceNoteUntil = Date().addingTimeInterval(secs) }

    // One second of the race: the pacer's target, and a word on the wrist only when it matters.
    private func followRace(now: Date, dt: Double, power: Int?) {
        guard let P = pacer, let r = race else { return }
        let clock = raceClock
        let o = P.tick(t: clock, raw: distance, p: power.map(Double.init), hr: hr.map(Double.init))
        pace = o
        target = o.done ? nil : Double(o.target)
        if raceNote != nil, now >= raceNoteUntil { raceNote = nil }
        let dev = WKInterfaceDevice.current()
        // His time: the last second he moved forward — any way, walking too, until the distance is covered; after that (the
        // watch reads a little long, so the line is still ahead) only while he runs, so a walk past the line doesn't count.
        let step = o.done ? 1.5 : 0.5
        // (At most 2% past it: a cool-down jog after the 2-mile practice isn't part of the time.)
        if o.done, raceDoneD == nil { raceDoneD = distance }
        if o.done, distance - (raceDoneD ?? distance) > 0.02 * r.dist { raceMoveD = distance; raceMoveT = clock }
        else if o.done, let w = power { if Double(w) >= 0.6 * r.cp { raceFinish = clock }; raceMoveD = distance; raceMoveT = clock }
        else if distance - raceMoveD >= max(2, step * (clock - raceMoveT)) { raceFinish = clock; raceMoveD = distance; raceMoveT = clock }
        else if clock - raceMoveT > 15 { raceMoveD = distance; raceMoveT = clock }
        if o.done {
            if !saidDone { saidDone = true; dev.play(.success) }
            targetState = .inZone
            return
        }
        // A split at every marker: time for it, and where he stands.
        let n = Int(o.d / raceUnit)
        if n > raceMark {
            let lap = clock - raceMarkT; raceMark = n; raceMarkT = clock
            dev.play(.notification)
            note("\(raceUnitName.uppercased()) \(n)  \(fmtTime(lap))", 8)
        }
        if !saidLast, r.dist > 3 * raceUnit, o.left <= raceUnit { saidLast = true; dev.play(.start); note("LAST \(raceUnitName.uppercased())", 6) }
        if !saidEnd, r.rehearsal != true, o.d / r.dist >= 0.95 { saidEnd = true; dev.play(.start); note("EMPTY THE TANK", 8) }
        // The goal can't be made any more (for 90 s): say the new finish, and pace that. Again only when it got clearly worse.
        outOfReach = o.reach || r.rehearsal == true || o.d / r.dist < 0.15 ? 0 : outOfReach + dt
        if outOfReach > 90, !saidReach || (Double(o.best) >= raceBest + max(60, 0.015 * r.goal) && clock - raceBestAt > 480) {
            saidReach = true; raceBest = Double(o.best); raceBestAt = clock; dev.play(.notification); note("BEST NOW \(fmtTime(Double(o.best)))", 10)
        }
        // HOLD / PUSH / EASE OFF: a tap when it leaves HOLD, then after 45, 90 and 180 s while it goes on (hills, crowds and
        // a bad day would tap all race otherwise); a minute on HOLD starts it afresh. No PUSH taps in the first 10%: the pacer itself doesn't chase there.
        targetState = o.state == "push" ? .under : o.state == "ease" ? .over : .inZone
        workSecs += dt
        switch targetState { case .inZone: inZoneSecs += dt; case .under: underSecs += dt; case .over: overSecs += dt }
        raceCalm = o.state == "hold" ? raceCalm + dt : 0
        if raceCalm > 60 { raceNudges = 0 }
        let quiet = o.state == "push" && o.d / r.dist < 0.1, since = now.timeIntervalSince(raceNudge)
        if o.state != "hold", !quiet, since > (raceNudges == 0 ? 30 : min(180, 45 * pow(2, Double(raceNudges - 1)))) {
            raceNudge = now; raceNudges += 1; dev.play(o.state == "push" ? .directionUp : .directionDown)
        }
        raceWas = o.state
    }

    // A pool swim. The watch counts lengths itself (pool length set here); water lock goes on so the screen ignores water.
    func startSwim(_ w: SwimWorkout?, pool p: Pool) {
        let cfg = HKWorkoutConfiguration()
        cfg.activityType = .swimming
        cfg.locationType = .indoor
        cfg.swimmingLocationType = .pool
        cfg.lapLength = HKQuantity(unit: p.yards ? .yard() : .meter(), doubleValue: p.length)
        pool = p
        swim = w
        begin(cfg, mode: .swim, workout: nil)
        if mode == .swim { WKInterfaceDevice.current().enableWaterLock() }
    }

    // Swim steps that are lengths, for "step 3 of 9" and how much of the set got done.
    var swimSwimSteps: Int { swim?.steps.filter { !$0.isRest }.count ?? 0 }
    var swimStepsDone: Int {
        guard let w = swim else { return 0 }
        return w.steps.prefix(min(swimIdx, w.steps.count)).filter { !$0.isRest }.count
    }
    var swimStep: SwimStep? {
        guard let w = swim, !finishedPlan, swimIdx < w.steps.count else { return nil }
        return w.steps[swimIdx]
    }
    // Lengths of this step rounded to whole lengths of the pool.
    func swimNeed(_ s: SwimStep) -> Double { max(1, (s.m / pool.length).rounded()) * pool.length }

    // Also the "Next" button, for when the watch missed a length (it can't count every stroke well).
    func nextSwimStep() {
        guard let w = swim, !finishedPlan else { return }
        swimIdx += 1
        swimStepStartT = elapsed
        swimStepStartDist = swimDist
        restWarned = false
        keepSoon()
        if swimIdx >= w.steps.count {
            finishedPlan = true
            WKInterfaceDevice.current().play(.success)
        } else {
            WKInterfaceDevice.current().play(w.steps[swimIdx].isRest ? .stop : .start)
        }
    }

    private func followSwim() {
        guard let s = swimStep else { return }
        if s.isRest {
            let left = s.s - (elapsed - swimStepStartT)
            if left <= 5, !restWarned { restWarned = true; WKInterfaceDevice.current().play(.click) }
            if left <= 0 { nextSwimStep() }
        } else if swimDist - swimStepStartDist >= swimNeed(s) - 0.5 {
            nextSwimStep()
        }
    }

    // A heart-rate feed for the phone. Ride HR is discarded (the phone records the ride); strength HR is saved to
    // Apple Health as a strength workout (the phone's gym session has no Health workout of its own).
    @Published var feedLabel = "RIDE HR"
    var feedSaves = false
    var endedByPhone = false
    var discardNext = false              // the phone discarded the session: don't save it to Apple Health
    var lastRef: String?                 // the newest set done (here or on the phone): what a rating is for
    var lastLocalEdit = Date.distantPast
    var strengthFeed: Bool { mode == .ride && feedSaves }
    func beginHrFeed(_ cfg: HKWorkoutConfiguration, label: String) {
        begin(cfg, mode: .ride, workout: nil)
        guard mode == .ride else { return }
        feedSaves = cfg.activityType != .cycling
        feedLabel = label
        if feedSaves { askPhoneToMirror() }
    }

    func startRide() {
        let cfg = HKWorkoutConfiguration()
        cfg.activityType = .cycling
        cfg.locationType = .indoor
        begin(cfg, mode: .ride, workout: nil)
    }

    // Also used when the iPhone launches the watch app with a workout configuration (Ride HR from Forge).
    func begin(_ cfg: HKWorkoutConfiguration, mode m: Mode, workout w: RunWorkout?, race r: RacePlan? = nil) {
        guard session == nil, !recovering else { return }
        // A finished run still waiting for ✓ (e.g. the phone starts the next one within the 3 min): save it first,
        // or the new workout would wipe it — never sent, its record and route lost.
        if summary != nil && runChoice == nil { keepRun(true) }
        do {
            let s = try HKWorkoutSession(healthStore: store, configuration: cfg)
            let b = s.associatedWorkoutBuilder()
            b.dataSource = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: cfg)
            s.delegate = self
            b.delegate = self
            session = s; builder = b
            reset()
            if let n = notice { say(n) }      // what became of the last one: a few seconds more
            mode = m
            workout = w
            planCp = w == nil ? nil : ContextStore.shared.ctx.cp
            steps = w.map { compile($0, cp: planCp ?? 0) } ?? []
            if m == .run, let r = r, r.dist > 0, r.goal > 0, r.eff > 0, r.cp > 0 { race = r; pacer = RacePacer(r); target = pacer?.target } else { race = nil; pacer = nil }
            if m != .swim { swim = nil }
            if m != .lift { lift = nil; liftSets = [] }
            feedSaves = false; feedLabel = "RIDE HR"; endedByPhone = false; discardNext = false; lastRef = nil
            outdoor = cfg.locationType == .outdoor
            timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.tick() }
            if m == .run {
                RunTrack.shared.prepare(outdoor: outdoor, store: store)
                // Stryd check first (Korey: "a Stryd pop before starting run … to show it's connected"): the session is
                // only prepared, so nothing is timed or recorded until Start.
                Stryd.shared.onPower = { [weak self] in self?.livePower() }
                Stryd.shared.start()
                holding = true
                s.prepare()
                return
            }
            go(s, b)
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func reset() {
        elapsed = 0; hr = nil; hrAt = nil; hrStats = HrStats(); power3 = nil; paceSpeed = nil; distance = 0; stepIndex = 0; target = nil; targetState = .inZone
        finishedPlan = false; summary = nil; runAsk = nil; error = nil; paused = false; holding = false
        swimIdx = 0; swimDist = 0; swimStepStartT = 0; swimStepStartDist = 0; swimSummary = nil; restWarned = false
        lastTick = nil; builderDistance = 0; strydDistance = 0; podSpeed = 0; podBase = nil; gapSinceBase = false; gapAt = nil; gapWristAt = nil; gapWrist = nil; strydHealth = false; healthDist = 0; speedSince = nil; answered = []
        powerSum = 0; powerN = 0; hrSum = 0; hrN = 0; inZoneSecs = 0; workSecs = 0; underSecs = 0; overSecs = 0; offSince = nil; lastNudge = .distantPast; warnedStep = -1; lastCount = 0
        rampStep = -1; rampRef = 0; cue = nil; cueUntil = .distantPast
        pace = nil; raceNote = nil; raceMark = 0; raceMarkT = 0; raceWas = "hold"; raceNudge = .distantPast; raceCalm = 99; raceNudges = 0; raceBest = 0; raceBestAt = 0; markAsk = nil; raceMoveD = 0; raceMoveT = 0; raceDoneD = nil; outOfReach = 0; saidReach = false; saidLast = false; saidEnd = false; saidDone = false; raceFinish = nil
        efP = []; efH = []; runStart = Date(); marks = []; owed = []; owedAt = nil; stateN = 0; planCp = nil; savedAt = .distantPast; resumedAt = nil
        timeOver = Carried(); distOver = Carried(); swimOver = Carried(); kcalOver = Carried(); awayFor = 0; bridging = nil; wrist = nil
        liftIdx = 0; liftDone = []; miss = nil; restEnd = nil; restFor = 0; liftSummary = nil; restBeeped = 0; hrMax = 0
    }

    private func go(_ s: HKWorkoutSession, _ b: HKLiveWorkoutBuilder) {
        let start = Date()
        runStart = start
        Stryd.shared.resetStats()
        s.startActivity(with: start)
        let st = Stryd.shared
        if mode == .run, !outdoor, st.state == .connected, start.timeIntervalSince(st.lastSpeedAt) < 4,
           store.authorizationStatus(for: walkRun) == .sharingAuthorized, let ds = b.dataSource {
            ds.disableCollection(for: walkRun)
            strydHealth = true; healthDist = 0; healthAt = start
        }
        b.beginCollection(withStart: start) { _, _ in }
        WKInterfaceDevice.current().play(.start)
        keepSoon()
    }

    // Start tapped on the Stryd check (or on the phone).
    func startHeld() {
        guard holding, let s = session, let b = builder else { return }
        holding = false
        go(s, b)
    }

    // Back out of the Stryd check: nothing was recorded, nothing is saved or sent.
    func cancelHeld() {
        guard holding, let s = session else { return }
        holding = false
        timer?.invalidate(); timer = nil
        Stryd.shared.stop()
        RunTrack.shared.stop(); RunTrack.shared.takeRoute()?.discard()
        s.end()
        session = nil; builder = nil
        PhoneLink.shared.send(["mode": "run", "ended": true, "cancelled": true])
        mode = nil
    }

    func pause() { if !holding { closeBridge(Date()); flushDistance(builder, upTo: Date()); session?.pause() } }
    func resume() { session?.resume() }

    // Treadmill run: Apple Health takes the pod's distance while it sends speed, the wrist's otherwise.
    private func strydToHealth(_ now: Date) {
        guard mode == .run, !outdoor, let b = builder, let ds = b.dataSource else { return }
        let st = Stryd.shared
        let fresh = st.state == .connected && now.timeIntervalSince(st.lastSpeedAt) < 4
        if strydHealth {
            if fresh { if now.timeIntervalSince(healthAt) >= 30 { flushDistance(b, upTo: now) }; return }
            guard now.timeIntervalSince(st.lastSpeedAt) >= 15 else { return }
            flushDistance(b, upTo: min(now, max(healthAt, st.lastSpeedAt)))
            ds.enableCollection(for: walkRun, predicate: nil)
            strydHealth = false; speedSince = nil
        } else {
            guard fresh else { speedSince = nil; return }
            if speedSince == nil { speedSince = now }
            guard let since = speedSince, now.timeIntervalSince(since) >= 5,
                  store.authorizationStatus(for: walkRun) == .sharingAuthorized else { return }
            ds.disableCollection(for: walkRun)
            strydHealth = true; healthDist = strydDistance; healthAt = now
        }
    }

    // The pod went quiet mid-run: the distance keeps going from the wrist (it used to stand still until the pod came
    // back). On a treadmill the wrist only takes over in Apple Health after 15 s (strydToHealth), and the pod's last
    // piece lands in Health's total a moment later — so the first seconds go by the pod's last speed, and the wrist's
    // gain counts from 3 s after it took over, never the pod's own piece twice.
    private func podGap(now: Date, dt: Double) {
        if gapAt == nil { gapAt = now }
        gapSinceBase = true
        if !strydHealth && gapWristAt == nil { gapWristAt = now }
        if let w = gapWristAt, !outdoor, timeOver.was > 0, now.timeIntervalSince(w) >= 3 {
            askWrist(since: w.addingTimeInterval(3), now)
            if let x = wrist, x.found > x.used { strydDistance += x.found - x.used; wrist?.used = x.found }
        } else if let w = gapWristAt, outdoor || now.timeIntervalSince(w) >= 3 {
            if let last = gapWrist, builderDistance > last { strydDistance += builderDistance - last }
            gapWrist = builderDistance
        } else if let g = gapAt, now.timeIntervalSince(g) < 20 { strydDistance += podSpeed * dt }
    }

    // On a treadmill after a restart: Apple's live total stays with the pod's pieces from before and never counts the wrist's
    // (seen Dec 28 2026; without a restart it does). So the wrist's own samples are added up here, every 4 s.
    private func askWrist(since: Date, _ now: Date) {
        if wrist?.since != since { wrist = (since, .distantPast, 0, 0) }
        guard let x = wrist, now.timeIntervalSince(x.asked) >= 4 else { return }
        wrist?.asked = now
        let mine = NSCompoundPredicate(notPredicateWithSubpredicate: HKQuery.predicateForObjects(from: HKSource.default()))
        let p = NSCompoundPredicate(andPredicateWithSubpredicates: [HKQuery.predicateForSamples(withStart: since, end: nil, options: .strictStartDate), mine])
        store.execute(HKStatisticsQuery(quantityType: walkRun, quantitySamplePredicate: p, options: .cumulativeSum) { _, s, _ in
            guard let m = s?.sumQuantity()?.doubleValue(for: .meter()) else { return }
            DispatchQueue.main.async { if let x = self.wrist, x.since == since { self.wrist?.found = max(x.found, m) } }
        })
    }

    // Back after a dropout: the pod kept counting, so its own distance replaces the wrist's for that stretch.
    private func settleGap() {
        let st = Stryd.shared
        guard let t = st.total, st.totalAt > (podBase?.at ?? .distantPast) else { return }
        if bridging != nil {
            // After a restart its word counts whatever we guessed (he may have stood still) — unless the counter began again.
            bridging = .distantPast
            if let b = podBase, t >= b.total, t - b.total <= 7 * st.totalAt.timeIntervalSince(b.at) + 20 { strydDistance = b.dist + t - b.total }
        } else if gapSinceBase, let b = podBase, let d = PodTotal.settle(real: t - b.total, estimate: strydDistance - b.dist) { strydDistance = b.dist + d }
        podBase = (t, strydDistance, st.totalAt); gapSinceBase = false
    }

    // Back after a restart: the time away goes into the record, Health and the race pacer in one piece (also when he pauses or
    // ends before the pod has spoken).
    private func closeBridge(_ now: Date) {
        guard bridging != nil else { return }
        bridging = nil
        let t = now.timeIntervalSince(runStart), e = elapsed
        RunTrack.shared.bridge(to: t, dist: distance) { x in
            let el = e - (t - x)
            return self.steps.isEmpty || el >= self.total ? -1 : self.steps.lastIndex { $0.start <= el } ?? 0
        }
        flushDistance(builder, upTo: now)
        _ = pacer?.tick(t: raceClock, raw: distance, p: nil)
    }

    // The Stryd distance since the last piece, as one Apple Health sample on the workout.
    private func flushDistance(_ b: HKLiveWorkoutBuilder?, upTo now: Date) {
        guard strydHealth, let b = b, now > healthAt else { return }
        let d = strydDistance - healthDist, from = healthAt
        healthAt = now
        guard d >= 1 else { return }
        healthDist = strydDistance
        keepNow(wait: true)       // on disk first: a stop right here must not give Health this piece twice
        let q = HKQuantity(unit: .meter(), doubleValue: d)
        b.add([HKQuantitySample(type: HKQuantityType(.distanceWalkingRunning), quantity: q, start: from, end: now)]) { _, _ in }
    }

    // The finished run saves itself after 3 minutes, or `secs`.
    func autoSave(_ secs: TimeInterval? = nil) {
        guard summary != nil, runSession != nil, runChoice == nil else { return }
        let t = secs ?? autoSaveAfter
        autoSaveAt = Date().addingTimeInterval(t)
        autoSaveTimer?.invalidate()
        autoSaveTimer = Timer.scheduledTimer(withTimeInterval: t, repeats: false) { [weak self] _ in self?.keepRun(true) }
    }

    // ✓ or 🗑 on the finish screen of a run.
    // `ask`: he tapped ✓ himself, so the watch asks how hard it was next (saved by itself, Forge on the iPhone asks).
    func keepRun(_ save: Bool, ask: Bool = false) {
        guard let sum = summary, runChoice == nil else { return }
        runChoice = save
        let began = runStart
        if !save { LiveFile.clear(began) }
        autoSaveTimer?.invalidate(); autoSaveTimer = nil; autoSaveAt = nil
        if save { let at = sendRun(sum); done(began); WKInterfaceDevice.current().play(.success); if ask { runAsk = RunAsk(at: at, name: sum.name) } }
        summary = nil
        let route = RunTrack.shared.takeRoute()
        guard let s = runSession, let b = runBuilder else { route?.discard(); return }
        runSession = nil; runBuilder = nil
        // Paused since End, so the time on the finish screen isn't counted as running time.
        s.end()
        b.endCollection(withEnd: Date()) { _, _ in
            if save {
                // The GPS route goes with the workout into Apple Health (map in the Fitness app too).
                b.finishWorkout { w, _ in if let w = w { route?.finishRoute(with: w, metadata: nil) { _, _ in } } else { route?.discard() } }
            } else { b.discardWorkout(); route?.discard() }
        }
    }

    // Active calories so far in this workout (Apple's estimate from heart rate and movement).
    func activeKcal(_ b: HKLiveWorkoutBuilder?) -> Int? {
        guard let b = b, let t = HKQuantityType.quantityType(forIdentifier: .activeEnergyBurned),
              let v = b.statistics(for: t)?.sumQuantity()?.doubleValue(for: .kilocalorie()), v > 0 else { return kcalOver.was > 0 ? Int(kcalOver.was) : nil }
        return Int(kcalOver.total(v).rounded())
    }

    func end() {
        if holding { cancelHeld(); return }
        guard let s = session, let b = builder, let m = mode else { return }
        miss = nil      // (a Save after the end would come too late for the summary)
        if m == .lift, mirrored, let id = lift?.id { WorkoutManager.noteOver(id) }
        timer?.invalidate(); timer = nil
        let save = (m != .ride || feedSaves) && !discardNext   // Ride HR is only a heart-rate feed: Forge on the phone records the ride itself.
        if m == .swim {
            swimSummary = swimNow(at: Date())
            // To the phone now, like a run or a strength session: its effort follows (sendSwimEffort).
            if let ss = swimSummary { sendSwim(ss) }
        }
        if m == .lift, let l = lift, endedByPhone {
            var d: [String: Any] = ["id": l.id]
            if hrN > 0 { d["avgHr"] = Int((hrSum / Double(hrN)).rounded()) }
            if hrMax > 0 { d["maxHr"] = hrMax }
            if let data = try? JSONSerialization.data(withJSONObject: d), let json = String(data: data, encoding: .utf8) { PhoneLink.shared.sendInfo(["liftHr": json]) }
            restEnd = nil
        } else if m == .lift, let l = lift {
            liftSummary = liftNow(l, at: Date(), kcal: activeKcal(b))
            // Sent to the phone now, not when "How did that feel?" is answered: a workout ended with the wrist down
            // (or followed by another one, which clears this screen) must still reach Forge (Today, Body, strain).
            if let ls = liftSummary { sendLift(ls, feel: nil, clear: false); if ls.sets > 0 { ContextStore.shared.noteLiftDone() } }
            restEnd = nil
        }
        if m == .run {
            closeBridge(Date())
            summary = runNow(kcal: activeKcal(b))
            flushDistance(b, upTo: Date())
            Stryd.shared.stop()
            RunTrack.shared.stop()
            // Nothing is saved or sent yet: the finish screen asks ✓ (save + send to the phone) or 🗑 (discard), and
            // saves by itself if neither is tapped. The session is paused (not ended) meanwhile so Forge stays running.
            runSession = s; runBuilder = b; runChoice = nil
            s.pause()
            autoSave()
            keepNow(all: true)      // waiting for ✓: kept until then
        } else {
            done(runStart)
            s.end()
            b.endCollection(withEnd: Date()) { _, _ in
                if save { b.finishWorkout { _, _ in } } else { b.discardWorkout() }
            }
        }
        session = nil; builder = nil
        PhoneLink.shared.dropLive { ($0["ev"] as? String) == "want" }
        if m == .run || m == .ride { PhoneLink.shared.send(["mode": m == .run ? "run" : feedSaves ? "lift" : "ride", "ended": true]) }
        mode = nil
        WKInterfaceDevice.current().play(.stop)
    }

    // MARK: every second
    private func tick() {
        guard let m = mode else { lastTick = nil; return }
        if !holding, Date().timeIntervalSince(savedAt) >= (paused ? 60 : 5) { keepNow() }
        if m == .run && (holding || paused) {
            // The phone's live card shows the Stryd check / "Paused" (and offers Start / Resume).
            lastTick = nil
            RunTrack.shared.live = false
            var msg: [String: Any] = ["mode": "run", "t": Int(elapsed), "name": race?.name ?? workout?.name ?? "Free run"]
            if holding {
                let st = Stryd.shared
                msg["hold"] = true
                msg["stryd"] = st.state == .connected && Date().timeIntervalSince(st.lastData) < 3 ? "ok" : st.state.rawValue
                if let p = st.power { msg["power"] = p }
            } else {
                msg["paused"] = true
                msg["dist"] = Int(distance.rounded())
                if !steps.isEmpty && !finishedPlan { msg["si"] = stepIndex; msg["sn"] = steps.count }
            }
            PhoneLink.shared.send(msg)
            return
        }
        guard !paused else { if m == .lift { followRest(now: Date()) }; lastTick = nil; return }      // (a rest runs out in a pause too)
        let now = Date()
        let dt = min(5, lastTick.map { now.timeIntervalSince($0) } ?? 1)
        lastTick = now
        elapsed = builder.map { clock($0, now) } ?? (elapsed + dt)
        #if DEBUG
        if Demo.has("-fakeSession") { awayFor += dt }      // (its clock stands still)
        #endif

        // The strength heart-rate feed reports as "lift", so the phone's gym session takes its heart rate.
        var msg: [String: Any] = ["mode": m == .run ? "run" : strengthFeed ? "lift" : "ride", "t": Int(elapsed)]
        let hrAge = hrAt.map { now.timeIntervalSince($0) }
        if hr != nil, (hrAge ?? .infinity) > hrStale { hr = nil }   // no new sample for 15 s (swim 60 s): "--", count nothing
        if m == .run {
            let st = Stryd.shared
            let cad = now.timeIntervalSince(st.lastData) < 4 ? st.cadence : nil
            hrStats.note(hr: hr, age: hrAge, cadence: cad)
        }
        if let h = hr { hrSum += Double(h); hrN += 1; hrMax = max(hrMax, h); msg["hr"] = h }
        if m == .run, let p = Stryd.shared.smooth(over: 5), let h = hr, h > 60, p > 0 { efP.append(p); efH.append(Double(h)) }
        if m == .swim { followSwim(); return }   // the phone stays in the locker
        if m == .lift {
            followRest(now: now)
            // A minute with the phone in reach is long enough for it to list the sets told again; from then on its word counts.
            if !owed.isEmpty {
                if !PhoneLink.shared.reachable { owedAt = nil } else if now.timeIntervalSince(owedAt ?? now) > 60 { owed = [] } else { owedAt = owedAt ?? now }
            }
            if mirrored, let h = hr { PhoneLink.shared.send(["mode": "lift", "t": Int(elapsed), "hr": h, "id": lift?.id ?? ""]) }
            return
        }

        if m == .run {
            let st = Stryd.shared
            // The pod's own readings, each counted once, with a little slack in the number (Korey: power "moving around
            // a lot", then "still inconsistent and bouncing too much" — see PowerSmooth in Stryd.swift). The zone
            // (IN ZONE / PUSH), the wrist taps and the phone's card all go by this same number.
            let raw = st.raw(over: max(1, dt))
            if let p = st.shown(over: Double(powerWindow)) {
                power3 = p
                powerSum += Double(raw ?? p); powerN += 1
                msg["power"] = p
            } else { power3 = nil }
            if bridging == nil { strydToHealth(now) }
            if let v = st.speed, now.timeIntervalSince(st.lastData) < 4 {
                // A pod that joins late carries on from the wrist's distance instead of starting again at zero.
                if strydDistance == 0 && v > 0 { strydDistance = builderDistance; if strydHealth { healthDist = strydDistance } }
                strydDistance += v * dt
                podSpeed = v; gapAt = nil; gapWristAt = nil; gapWrist = nil
                settleGap()
            } else if strydDistance > 0 { podGap(now: now, dt: dt) }
            distance = strydDistance > 0 ? strydDistance : builderDistance
            // Distance takes every speed reading as it comes; the pace shown (here and on the phone) is steadied.
            paceSpeed = st.paceSpeed()
            if let v = paceSpeed { msg["speed"] = v }
            if let s = bridging {
                // The pod has spoken, or 20 s are up: the time away goes into the record, Health and the race pacer in one piece.
                if now.timeIntervalSince(s) >= 20 { closeBridge(now) }
            }
            if bridging != nil, race != nil {} else if race != nil { followRace(now: now, dt: dt, power: raw ?? power3) } else { followPlan(now: now, dt: dt) }
            // Second by second for the Strava file (map, splits, pace graph): wall-clock time since the start, so pauses
            // show as gaps; power = the pod's own readings of the last second, unsmoothed.
            RunTrack.shared.live = true
            if bridging == nil { RunTrack.shared.add(t: now.timeIntervalSince(runStart), dist: distance, power: raw,
                                hr: hr, cad: now.timeIntervalSince(st.lastData) < 4 ? st.cadence : nil,
                                step: !steps.isEmpty && !finishedPlan ? stepIndex : -1) }
            // So the phone can show the run live (Run tab).
            msg["dist"] = Int(distance.rounded())
            msg["name"] = race?.name ?? workout?.name ?? "Free run"
            if let o = pace { msg["proj"] = o.proj; msg["gap"] = o.gap; msg["togo"] = Int(o.left.rounded()); msg["word"] = o.state }
            if let t = target { msg["target"] = Int(t.rounded()) }
            if !steps.isEmpty && !finishedPlan {
                let s = steps[stepIndex]
                msg["step"] = s.label
                msg["left"] = Int((s.start + s.d - elapsed).rounded())
                msg["si"] = stepIndex          // so the phone can show "Step 3 of 9" and light it in the step list
                msg["sn"] = steps.count
            }
        }
        PhoneLink.shared.send(msg)
    }

    private func followPlan(now: Date, dt: Double) {
        guard !steps.isEmpty else { target = nil; return }
        if elapsed >= total {
            if !finishedPlan { finishedPlan = true; target = nil; WKInterfaceDevice.current().play(.success) }
            return
        }
        let i = steps.lastIndex { $0.start <= elapsed } ?? 0
        if i != stepIndex { stepIndex = i; offSince = nil; targetState = .inZone; WKInterfaceDevice.current().play(.notification) }
        let s = steps[i]
        let t = s.target(at: elapsed)
        target = t
        // Heads-up before the interval changes (Korey: "vibrate when interval is ending to notify me to look at upcoming
        // interval power"): a strong buzz 10 s out (the screen then shows NEXT and its power range), then a tap at 3, 2, 1;
        // the step change itself plays .notification above. Not before the end of the plan (that has its own .success).
        let left = s.start + s.d - elapsed
        let endsInto = i + 1 < steps.count
        if endsInto, left > 0, left <= 10, s.d >= 20, warnedStep != i {
            warnedStep = i
            WKInterfaceDevice.current().play(.notification)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { WKInterfaceDevice.current().play(.start) }
        }
        let count = Int(left.rounded(.up))
        if endsInto, (1...3).contains(count), count != lastCount { lastCount = count; WKInterfaceDevice.current().play(.click) }
        if count > 3 { lastCount = 0 }
        if cue != nil, now >= cueUntil { cue = nil }
        // A ramp: every ~4% the target moves (at least 5 W; about every 1–1½ min on a 10-min warm-up), up taps + SPEED UP
        // or down taps + SLOW DOWN — unless the power is already at the new target. Not in the 10 s before a step change
        // (that has its own buzz and NEXT).
        let ramp = abs(s.to - s.from) >= 0.03 * max(s.from, s.to)
        if ramp {
            if rampStep != i { rampStep = i; rampRef = t }
            else if abs(t - rampRef) >= max(5, 0.04 * rampRef), !(endsInto && left <= 13) {
                let up = t > rampRef
                rampRef = t
                let there = power3.map { up ? Double($0) >= t : Double($0) <= t } ?? false
                if !there {
                    // Not on top of another tap (an off-band nudge a moment ago): the words still show.
                    if now.timeIntervalSince(lastNudge) >= 3 { WKInterfaceDevice.current().play(up ? .directionUp : .directionDown) }
                    cue = up ? "▲ SPEED UP" : "▼ SLOW DOWN"; cueUntil = now.addingTimeInterval(4)
                    lastNudge = now; offSince = nil   // the cue stands for the off-band tap
                }
            }
        }
        guard let p = power3 else { offSince = nil; return }   // Stryd dropped out: start the clock again when it's back
        let e = (Double(p) - t) / t
        // 1% hysteresis at the band's edges so a number sitting on the edge doesn't flicker IN ZONE / PUSH.
        // Narrower only on the side it's out on; a new step starts from IN ZONE (set above).
        let lo = targetState == .under ? runBand - 0.01 : runBand + 0.01
        let hi = targetState == .over ? runBand - 0.01 : runBand + 0.01
        targetState = e < -lo ? .under : e > hi ? .over : .inZone
        if s.pct >= 0.75 {
            workSecs += dt
            switch targetState { case .inZone: inZoneSecs += dt; case .under: underSecs += dt; case .over: overSecs += dt }
        }
        // A tap on the wrist when you've been out of the band: under it for 3 s (Korey: "vibrate if I get too low on power
        // for more than three seconds"; again every 10 s while still low), over it for 10 s (at most every 25 s). Quiet in the
        // first 5 s of a step (power is still coming up; 15 s for over) and in the last 10 s before a step change.
        // An all-out piece of a CP test has no upper limit: the watts are only where to start, so no taps either way.
        if s.label.lowercased().contains("all-out") { targetState = .inZone }
        if targetState == .inZone { offSince = nil; return }
        if offSince == nil || offWas != targetState { offSince = now; offWas = targetState }   // over → under restarts the 3 s
        let low = targetState == .under && s.pct >= 0.75   // quick "too low" on work steps; easy jogs keep the slow nudge
        // Warm-ups, cool-downs and ramps (Korey: a bump to know when to speed up or down): off the band for 5 s (either
        // side) taps, again every 15 s — the pace is still being found there, so sooner than an easy jog's 10 s.
        let name = s.label.lowercased()
        let lead = ramp || name.contains("warm") || name.contains("cool")
        let (grace, after, every): (Double, Double, Double) = low ? (5, 3, 10) : lead ? (8, 5, 15) : (15, 10, 25)
        if elapsed - s.start > grace, !(endsInto && left <= 10), let since = offSince, now.timeIntervalSince(since) > after, now.timeIntervalSince(lastNudge) > every {
            lastNudge = now
            WKInterfaceDevice.current().play(targetState == .under ? .directionUp : .directionDown)
        }
    }

    // MARK: HKWorkoutSessionDelegate
    func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState, from fromState: HKWorkoutSessionState, date: Date) {
        // Only the live session drives "paused" (a finished run waits paused on its finish screen).
        DispatchQueue.main.async {
            guard workoutSession === self.session else { return }
            // Ended from outside (another workout app took over, or watchOS stopped it): finished here too, not a frozen clock.
            if toState == .ended || toState == .stopped { self.end(); return }
            self.paused = toState == .paused
            self.keepSoon()
            if toState == .paused { self.closeBridge(Date()); self.podBase = nil }   // the pod counts on while he walks about in a pause
            // Back from a pause: the next distance sample starts now, not across the pause.
            if toState == .running && self.strydHealth { self.healthAt = max(self.healthAt, Date()) }
        }
    }

    func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        DispatchQueue.main.async { self.error = error.localizedDescription }
    }

    // MARK: HKLiveWorkoutBuilderDelegate
    func workoutBuilder(_ workoutBuilder: HKLiveWorkoutBuilder, didCollectDataOf collectedTypes: Set<HKSampleType>) {
        let hrType = HKQuantityType(.heartRate)
        // The newest sample and its own time (the builder delivers them in batches, about every few seconds), so a
        // reading's age is known and an old one is never shown as current.
        if collectedTypes.contains(hrType), let st = workoutBuilder.statistics(for: hrType), let q = st.mostRecentQuantity() {
            let v = Int(q.doubleValue(for: HKUnit.count().unitDivided(by: .minute())).rounded())
            let at = st.mostRecentQuantityDateInterval()?.end ?? Date()
            DispatchQueue.main.async { self.noteHr(v, at: at) }
        }
        let swimType = HKQuantityType(.distanceSwimming)
        if collectedTypes.contains(swimType), let q = workoutBuilder.statistics(for: swimType)?.sumQuantity() {
            let d = q.doubleValue(for: pool.yards ? .yard() : .meter())
            DispatchQueue.main.async { self.swimDist = self.swimOver.total(d) }
        }
        let distType = HKQuantityType(.distanceWalkingRunning)
        #if DEBUG
        if Demo.has("-live") {
            let v = workoutBuilder.statistics(for: distType)?.sumQuantity()?.doubleValue(for: .meter()) ?? -1, on = workoutBuilder.dataSource?.typesToCollect.contains(distType) == true
            let names = collectedTypes.map { $0.identifier.replacingOccurrences(of: "HKQuantityTypeIdentifier", with: "") }.sorted().joined(separator: ",")
            DispatchQueue.main.async { Demo.log("GOT \(names) dist=\(Int(v)) on=\(on)") }
        }
        #endif
        if collectedTypes.contains(distType), let q = workoutBuilder.statistics(for: distType)?.sumQuantity() {
            let m = q.doubleValue(for: .meter())
            DispatchQueue.main.async { self.builderDistance = self.distOver.total(m) }
        }
    }

    func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {}

    // Main thread. A sample no newer than the last one (the statistics repeat it, or a late batch) changes nothing.
    private func noteHr(_ v: Int, at: Date) {
        guard v > 0 else { return }
        if let prev = hrAt {
            guard at > prev else { return }
            hrStats.gap(at.timeIntervalSince(prev))
        }
        hrAt = at
        hr = Date().timeIntervalSince(at) <= hrStale ? v : nil
    }
}

// How the heart rate came in during a run — sent with runDone as `hrq` and kept in the phone's run log, so a lagging or
// patchy wrist reading can be told apart from a real change: seconds with a reading (`n`) and without (`stale`), the
// average and largest age of the reading in use (`age`, `maxAge`, s), the longest wait between new samples (`maxGap`),
// and seconds with heart rate within 2 of the Stryd cadence (`lock`: an optical sensor can lock onto the footstrike).
struct HrStats: Codable {
    var fresh = 0, stale = 0, lock = 0
    var ageSum = 0.0, maxAge = 0.0, maxGap = 0.0
    mutating func note(hr: Int?, age: TimeInterval?, cadence: Int?) {
        guard let h = hr else { stale += 1; return }
        fresh += 1
        let a = max(0, age ?? 0)
        ageSum += a; maxAge = max(maxAge, a)
        if let c = cadence, c >= 120, abs(h - c) <= 2 { lock += 1 }
    }
    mutating func gap(_ g: TimeInterval) { maxGap = max(maxGap, g) }
    var dict: [String: Any] {
        ["n": fresh, "stale": stale, "age": fresh > 0 ? (ageSum / Double(fresh) * 10).rounded() / 10 : 0.0,
         "maxAge": (maxAge * 10).rounded() / 10, "maxGap": (maxGap * 10).rounded() / 10, "lock": lock]
    }
}

extension WorkoutManager {
    // The finished swim → Forge on the phone (queued until the phone app opens), which logs it.
    func sendSwim(_ s: SwimSummary) {
        let m = pool.yards ? s.distance * 0.9144 : s.distance
        var d: [String: Any] = ["at": s.at, "name": s.name, "level": s.level, "meters": Int(m.rounded()), "secs": Int(s.time.rounded()), "done": s.done]
        if let id = s.id { d["id"] = id }
        if let data = try? JSONSerialization.data(withJSONObject: d), let json = String(data: data, encoding: .utf8) {
            PhoneLink.shared.sendInfo(["swimDone": json])
        }
    }
    // How hard it was, for the swim already sent: moves the swim level.
    func sendSwimEffort(_ s: SwimSummary, _ effort: Effort?) {
        swimSummary = nil
        guard let f = effort else { return }
        var d: [String: Any] = ["feelOnly": true, "at": s.at]
        f.add(to: &d)
        if let data = try? JSONSerialization.data(withJSONObject: d), let json = String(data: data, encoding: .utf8) {
            PhoneLink.shared.sendInfo(["swimDone": json])
        }
    }
}

extension WorkoutManager {
    // Power per heartbeat in the first half vs the second half of the run (needs 20 min of both).
    func hrDrift() -> Double? {
        guard efP.count >= 1200 else { return nil }
        let h = efP.count / 2
        func ef(_ r: Range<Int>) -> Double { efP[r].reduce(0, +) / efH[r].reduce(0, +) }
        let e1 = ef(0..<h), e2 = ef(h..<efP.count)
        guard e1 > 0 else { return nil }
        return ((e1 - e2) / e1 * 1000).rounded() / 10
    }

    // The run's numbers → Forge on the phone (queued until the phone app opens): it shows a run check and asks how it felt.
    // `ended`: when it really ended, for one sent later; `cut`: Forge stopped in the middle, this is everything up to then.
    @discardableResult func sendRun(_ s: RunSummary, ended: Date = Date(), cut: Bool = false) -> Double {
        let at = (ended.timeIntervalSince1970 * 1000).rounded()
        var d: [String: Any] = ["at": at, "start": runStart.timeIntervalSince1970 * 1000,
                                "name": s.name, "secs": Int(s.time.rounded()), "miles": (s.miles * 100).rounded() / 100]
        if let v = s.avgPower { d["avgPower"] = v }
        if let v = s.avgHr { d["avgHr"] = v }
        if let v = s.inZone { d["comp"] = v }
        if let v = s.under { d["under"] = v }
        if let v = s.over { d["over"] = v }
        if let v = s.drift { d["drift"] = v }
        if let v = s.kcal { d["kcal"] = v }
        d["outdoor"] = outdoor      // treadmill vs outdoor, for the Strava upload
        if cut { d["cut"] = true }
        if let r = s.race {
            var x: [String: Any] = ["dist": r.dist, "goal": r.goal]
            if let f = s.finish { x["finish"] = Int(f.rounded()) }
            if r.rehearsal == true { x["rehearsal"] = true }
            d["race"] = x
        }
        // How the Stryd's power came in (readings, gaps, bursts, drops — kept in the phone's run log, `ble`).
        if Stryd.shared.stats.n > 0 { d["ble"] = Stryd.shared.stats.dict }
        // How the heart rate came in (fresh / missing seconds, age, longest gap, cadence lock) — `hrq` in the run log.
        if hrStats.fresh + hrStats.stale > 0 { d["hrq"] = hrStats.dict }
        // The second-by-second record goes as a file (WatchConnectivity file transfer, queued like the result); the phone
        // turns it into the Strava upload with map, splits and graphs. `track` tells the phone to wait for it.
        if let url = RunTrack.shared.write(at: at, start: runStart.timeIntervalSince1970 * 1000, outdoor: outdoor) {
            d["track"] = true
            PhoneLink.shared.sendTrack(url: url, at: at)
        }
        // Which workout it was (Korey: "It needs to list the name and description of the workouts"); none = free run.
        // Its description, zone and steps go along: ids like "tri:run-long:auto" mean a different workout later.
        if let v = s.workoutId { d["workoutId"] = v }
        if let w = s.plan {
            d["desc"] = w.desc; d["cat"] = w.cat
            d["steps"] = w.steps.map { ["d": $0.d, "label": $0.label] as [String: Any] }
        }
        if let data = try? JSONSerialization.data(withJSONObject: d), let json = String(data: data, encoding: .utf8) {
            PhoneLink.shared.sendInfo(["runDone": json])
        }
        if s.time >= 600, localDay(ended) == localDay() { ContextStore.shared.noteRunDone() }
        RunHistory.add(s, at: at / 1000)
        return at
    }
    // How hard the run just saved was: follows it to the phone on its own, like a strength session's.
    func sendRunEffort(_ a: RunAsk, _ effort: Effort?) {
        runAsk = nil
        guard let f = effort else { return }
        var d: [String: Any] = ["feelOnly": true, "at": a.at]
        f.add(to: &d)
        if let data = try? JSONSerialization.data(withJSONObject: d), let json = String(data: data, encoding: .utf8) {
            PhoneLink.shared.sendInfo(["runDone": json])
        }
    }
}

// MARK: - Strength
extension WorkoutManager {
    // Strength from Forge (watch home, or the phone's "Do it on Apple Watch").
    func startLift(_ w: LiftWorkout) {
        let cfg = HKWorkoutConfiguration()
        cfg.activityType = .traditionalStrengthTraining
        cfg.locationType = .indoor
        beginLift(cfg, lift: w)
    }

    func beginLift(_ cfg: HKWorkoutConfiguration, lift w: LiftWorkout) {
        // Already in a strength workout (or its heart-rate feed): a session started on the phone takes it over.
        if session != nil { if w.mirror == true { adopt(PhoneLink.shared.lastLiftState?.id == w.id ? PhoneLink.shared.lastLiftState! : w) }; return }
        begin(cfg, mode: .lift, workout: nil)
        guard mode == .lift else { return }
        lift = w
        liftSets = w.sets
        if w.mirror == true { applyLiftState(PhoneLink.shared.lastLiftState?.id == w.id ? PhoneLink.shared.lastLiftState! : w) }
        else { askPhoneToMirror() }
    }

    // A strength workout started on the watch (watch home, or a heart-rate feed): ask Forge on the iPhone to open the
    // same workout as a live session (Korey: "the current workout needs to be in progress that I could update on phone
    // or watch and be able to watch demos"). The phone then sends its session and the watch takes it over (`adopt`,
    // sets already done here go with it). Queued until the phone is in reach; dropped if the workout ends first.
    func askPhoneToMirror() {
        PhoneLink.shared.sendLive(["ev": "want", "id": lift?.id ?? "", "t": Date().timeIntervalSince1970 * 1000])
    }

    // MARK: mirrored with the phone (a session started on the phone — Korey: "phone and watch gym screens should
    // communicate real time"). The phone holds the session; the watch sends what's done/changed here and takes the
    // phone's state back (its weights for the next sets win, it computes them from the ratings).
    var mirrored: Bool { lift?.mirror == true }
    private func tell(_ m: [String: Any]) {
        guard mirrored, let id = lift?.id else { return }
        var x = m; x["id"] = id
        PhoneLink.shared.sendLive(x)
    }
    func applyLiftState(_ w: LiftWorkout) {
        guard w.mirror == true, session != nil else { return }
        // A session that is over on either side never comes back (the phone's last word on it can still arrive).
        if WorkoutManager.over.contains(w.id), lift?.id != w.id { return }
        if mode == .lift, lift?.id == w.id, w.ended != true, let n = w.n { if n <= stateN { return }; stateN = n }
        if w.ended == true {
            if mode == .lift, lift?.id == w.id { discardNext = w.discard == true; endedByPhone = true; end() }
            else if strengthFeed, let ms = Double(w.id.dropFirst()), runStart.timeIntervalSince1970 * 1000 > ms - 120_000 {
                // The phone's session this heart-rate feed was opened for has finished: stop, and give the phone its heart rate.
                var d: [String: Any] = ["id": w.id]
                if hrN > 0 { d["avgHr"] = Int((hrSum / Double(hrN)).rounded()) }
                if hrMax > 0 { d["maxHr"] = hrMax }
                if let data = try? JSONSerialization.data(withJSONObject: d), let json = String(data: data, encoding: .utf8) { PhoneLink.shared.sendInfo(["liftHr": json]) }
                WorkoutManager.noteOver(w.id); discardNext = w.discard == true; end()
            }
            return
        }
        // The phone's session reached the watch after it had opened something else (the start came late): switch.
        if strengthFeed || (mode == .lift && lift?.id != w.id && (lift?.mirror != true || liftDone.isEmpty)) { adopt(w); return }
        guard mode == .lift, let cur = lift, cur.id == w.id else { return }
        let keepCur = Date().timeIntervalSince(lastLocalEdit) < 2.5 ? liftSet : nil
        lift = w
        var sets = w.sets
        let old = Dictionary(liftDone.compactMap { d in d.ref.map { ($0, d) } }, uniquingKeysWith: { a, _ in a })
        // After a restart the phone's last word can be older than what was done here: those sets stay until it lists them.
        let keepLast = owed.isEmpty ? nil : lastRef, catching = !owed.isEmpty
        for i in sets.indices { guard let r = sets[i].ref, owed.contains(r) else { continue }
            if sets[i].d != nil { owed.remove(r) }
            else if let d = old[r] { sets[i].d = LiftSetDone(w: d.w, reps: d.reps, rating: d.rating, a: d.rated ? true : nil, left: d.left, goal: d.goal) }
        }
        liftDone = sets.compactMap { s in
            guard let d = s.d, let r = s.ref else { return nil }
            if d.a == true || (d.rating.map { $0 != "right" } ?? false) { answered.insert(r) }
            // An answer given here that the phone hasn't got yet stays (also with a phone app that doesn't know reps left).
            let mine = d.left == nil ? old[r] : nil
            return DoneSet(e: s.e, w: d.w, reps: mine?.goal != nil ? mine!.reps : d.reps, rating: mine?.left != nil ? mine!.rating : d.rating ?? "right", t: old[r]?.t ?? Date().timeIntervalSince1970 * 1000, warm: s.isWarm, ref: r,
                           rated: (old[r]?.rated ?? false) || answered.contains(r), left: d.left ?? mine?.left, goal: d.goal ?? mine?.goal)
        }
        if let l = keepLast ?? w.last { lastRef = l }
        // The current set is the one the phone shows (its open block), else the first not done.
        let undone = sets.indices.filter { sets[$0].d == nil }
        let next = w.next.flatMap { n in sets.firstIndex { $0.ref == n && $0.d == nil } } ?? (undone.first ?? sets.count)
        if let k = keepCur, next < sets.count, sets[next].ref == k.ref { sets[next].w = k.w; sets[next].reps = k.reps }
        liftSets = sets
        if next != liftIdx { liftIdx = next }
        finishedPlan = undone.isEmpty
        if let re = w.restEnd, re > Date().timeIntervalSince1970 * 1000 {
            let end = Date(timeIntervalSince1970: re / 1000)
            if restEnd == nil || abs(end.timeIntervalSince(restEnd!)) > 2 { restFor = max(restFor, end.timeIntervalSinceNow); restEnd = end; restBeeped = 0 }
        } else if w.restEnd == nil, !catching, let e = restEnd, !finishedPlan, e.timeIntervalSinceNow > 2 {
            restEnd = nil   // skipped on the phone (a rest that is just running out ends here with its own alert)
        }
    }

    // Take over the phone's session. Sets already done in the watch's own session go to the phone's by exercise
    // (first not-done set of the same exercise), so nothing is lost or logged twice.
    private func adopt(_ w0: LiftWorkout) {
        guard w0.mirror == true, w0.ended != true, session != nil, mode == .lift || strengthFeed else { return }
        var w = w0
        let before = lift?.mirror == true ? [] : liftDone
        stateN = 0
        let oldEx = lift?.exercises ?? []
        // Place every set already done here first. If one has no place in the phone's session (an exercise it doesn't
        // have), don't take it over: this session stays, and the phone folds it in at the end (mergeWatchSets).
        var placed: [(String, DoneSet)] = []
        for d in before {
            guard d.e < oldEx.count else { return }
            let exId = oldEx[d.e].id
            guard let i = w.sets.indices.first(where: { j in
                let s = w.sets[j]
                return s.d == nil && s.ref != nil && s.isWarm == d.warm && s.e < w.exercises.count && w.exercises[s.e].id == exId
            }), let r = w.sets[i].ref else { return }
            w.sets[i].d = LiftSetDone(w: d.w, reps: d.reps, rating: d.rating, left: d.left, goal: d.goal)
            placed.append((r, d))
        }
        mode = .lift; feedSaves = false; feedLabel = "RIDE HR"
        lift = w; liftSets = w.sets; liftIdx = 0; liftDone = []; miss = nil
        restEnd = nil; restFor = 0; liftSummary = nil; restBeeped = 0; lastRef = nil; finishedPlan = false; endedByPhone = false; discardNext = false
        for (r, d) in placed {
            tell(doneMsg(r, d))
            lastRef = r
        }
        let keepLast = lastRef
        applyLiftState(w)
        if lastRef == nil { lastRef = keepLast }
        // A Just right given here before the phone's session took over stays answered (the phone only says "right").
        for (r, d) in placed where d.rated { answered.insert(r); if let k = liftDone.lastIndex(where: { $0.ref == r }) { liftDone[k].rated = true } }
    }
    private func doneMsg(_ r: String, _ d: DoneSet) -> [String: Any] {
        var m: [String: Any] = ["ev": "done", "ref": r, "w": d.w, "reps": d.reps, "rating": d.rating, "t": d.t]
        if let l = d.left { m["left"] = l }
        if let g = d.goal { m["goal"] = g }
        return m
    }
    private func tellEdits(e: Int) {
        let list = liftSets.indices.filter { $0 >= liftIdx && liftSets[$0].e == e }.compactMap { i -> [String: Any]? in
            guard let r = liftSets[i].ref else { return nil }
            return ["ref": r, "w": liftSets[i].w, "reps": liftSets[i].reps]
        }
        if !list.isEmpty { tell(["ev": "edit", "sets": list]) }
    }

    // The last phone sessions that ended.
    static var over: [String] { UserDefaults.standard.stringArray(forKey: "forge.liftsOver") ?? [] }
    static func noteOver(_ id: String) { UserDefaults.standard.set(Array((over.filter { $0 != id } + [id]).suffix(6)), forKey: "forge.liftsOver") }

    var liftSet: LiftSet? { liftIdx < liftSets.count ? liftSets[liftIdx] : nil }

    #if DEBUG
    // Simulator screenshots only (debug builds): `-demoLift warm|set|rest|done|bw` shows a strength screen with sample
    // data and no HealthKit session.
    // `-live run|race|outdoor|lift|mirror|swim`: a real workout (Apple's session and all) with a pretend pod, for testing that it is
    // picked up again after a crash. `-watch`: only the pod and the lines, for the start after it. Once a second a line on the console.
    func demoLive(_ kind: String) {
        Stryd.shared.demoPod(watts: 210, mps: 2.5)
        let st = [Step(d: 20, p: 0.7, p2: 0.8, label: "Warm-up"), Step(d: 60, p: 1, p2: 1, label: "Threshold"), Step(d: 30, p: 0.7, p2: 0.7, label: "Easy"), Step(d: 600, p: 1, p2: 1, label: "Threshold")]
        let ex = [LiftExercise(id: "bb-front-squat", name: "Barbell front squat", unit: "lb", step: 5, bw: false, timed: false, lo: 4, hi: 6, cue: nil), LiftExercise(id: "pullup", name: "Pull-up", unit: "reps", step: 0, bw: true, timed: false, lo: 6, hi: 10, cue: nil)]
        var l = LiftWorkout(id: kind == "mirror" ? "g\(Int(Date().timeIntervalSince1970 * 1000))" : "w1", name: "Legs A", mins: 45, exercises: ex, sets: (0..<8).map { LiftSet(e: $0 / 4, w: $0 < 4 ? 185 : 0, reps: 5, rest: 20, warm: $0 == 0, ref: "x\($0 / 4 + 1).\($0 % 4)") })
        if kind == "mirror" { l.mirror = true }
        switch kind {
        case "run", "outdoor": startRun(RunWorkout(id: "t1", name: "Threshold test", cat: "Threshold", desc: "d", mins: 12, steps: st), outdoor: kind == "outdoor")
        case "race": startRun(nil, outdoor: false, race: RacePlan(name: "River 10K", dist: 10000, goal: 4000, eff: 0.0119, cp: 212, tau: 60, hrMax: 185, date: nil, unit: 200))
        case "lift", "mirror": startLift(l)
        case "swim": startSwim(nil, pool: .m25)
        case "ride": startRide()
        default: break
        }
        var n = 0
        let args = Demo.args, endAt = Int(Demo.value("-endAt") ?? -1)
        // `-stale`: the phone's last word on a mirrored session, from before anything was done here.
        if args.contains("-stale"), let id = lift?.id { l = LiftWorkout(id: id, name: l.name, mins: 45, exercises: ex, sets: l.sets, mirror: true); applyLiftState(l) }
        Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in
            n += 1
            // Every 10 s: the workouts Apple Health has from the last two hours (length, distance, calories).
            if n % 10 == 0 {
                let q = HKSampleQuery(sampleType: .workoutType(), predicate: HKQuery.predicateForSamples(withStart: Date().addingTimeInterval(-7200), end: nil), limit: 20, sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: true)]) { _, xs, e in
                    let s = (xs as? [HKWorkout] ?? []).map { x in "\(x.workoutActivityType.rawValue):\(Int(x.duration))s/\(Int(x.statistics(for: self.walkRun)?.sumQuantity()?.doubleValue(for: .meter()) ?? 0))m/\(Int(x.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie()) ?? 0))kcal" }
                    DispatchQueue.main.async { Demo.log("HEALTH " + s.joined(separator: " ") + (e.map { " \($0.localizedDescription)" } ?? "")) }
                }
                self.store.execute(q)
            }
            if Demo.again, self.session != nil, Double(n) == Demo.value("-finish") ?? 90 { self.end(); DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.keepRun(true) } }
            // `-again` (with mirror): the phone's state, a weight and a rest changed here, then the same state again and an older one.
            if args.contains("-again"), kind == "mirror" {
                let say = { (t: String) in Demo.log("AGAIN \(t): \(self.liftSet.map { "\($0.w) × \($0.reps)" } ?? "-") rest \(self.restEnd == nil ? "off" : "on") mode \(self.mode.map { "\($0)" } ?? "none")") }
                l.n = 2000; l.restEnd = nil
                let json = { (w: LiftWorkout) in String(data: try! JSONEncoder().encode(w), encoding: .utf8)! }
                if n == 5 { PhoneLink.shared.demoState(json(l)) }
                if n == 6 { self.skipRest(); self.bumpWeight(1); self.bumpWeight(1); say("dialled up twice") }
                if n == 10 { PhoneLink.shared.demoState(json(l)) }
                if n == 11 { say("same state again"); l.n = 1000; PhoneLink.shared.demoState(json(l)) }
                if n == 12 { say("an older state") ; l.n = 3000; PhoneLink.shared.demoState(json(l)) }
                if n == 13 { say("a newer state"); let id = l.id; self.end(); l.n = 4000; l.ended = true; PhoneLink.shared.demoState(json(l)); self.liftSummary = nil; l = LiftWorkout(id: "w2", name: "Next", mins: 30, exercises: ex, sets: l.sets); self.startLift(l); l = LiftWorkout(id: id, name: "Old", mins: 30, exercises: ex, sets: l.sets, mirror: true) }
                if n == 16 { l.n = 5000; PhoneLink.shared.demoState(json(l)) }
                if n == 14 {
                    let o = NextSet.Weights(step: 5, min: 5, max: 100, list: []), k = NextSet.Weights(step: 9, min: 0, max: .infinity, list: [18, 26, 35, 44, 53, 62, 70])
                    let go = { (o: NextSet.Weights, w: Double, d: Double) -> Double in let n = o.near(w, d > 0 ? 1 : -1); return (n - w) * d > 0.01 ? n : o.step(w, d > 0 ? 1 : -1) }
                    Demo.log("AGAIN crown 47.5 up \(go(o, 47.5, 1)) down \(go(o, 47.5, -1)), 50 up \(go(o, 50, 1)) down \(go(o, 50, -1)), 100 up \(go(o, 100, 1)), 5 down \(go(o, 5, -1)), kettlebell 18 up \(go(k, 18, 1)), 62 up \(go(k, 62, 1)), 20 up \(go(k, 20, 1)) down \(go(k, 20, -1))")
                }
                if n == 17 { say("next workout, old session's state comes: still \(self.lift?.id ?? "-")"); self.end() }
                if n < 18 { return }
            }
            if n == endAt { self.end() }
            if Double(n) == Demo.value("-crashAt") { fatalError("test crash") }
            if n == endAt + 3, args.contains("-tick") { self.keepRun(true, ask: true) }
            if n == endAt + 3, args.contains("-bin") { self.keepRun(false) }
            if self.mode == .swim { self.swimDist = max(self.swimDist, (self.elapsed / 25).rounded(.down) * 25) }
            if self.holding, n > 2 { self.startHeld() }
            if self.mode == .lift, n % 4 == 0 { if self.askIndex != nil, n % 8 == 0 { self.answer(1) } else { self.completeSet() } }
            if let k = self.nearMark, k > self.marks.count { self.atMarker() }
            let line: [String] = ["LIVE", "\(ProcessInfo.processInfo.processIdentifier)", self.recovering ? "recovering" : self.mode.map { "\($0)" } ?? "none", "s=\(self.session.map { "\($0.state.rawValue)" } ?? "-")", "t=\(Int(self.elapsed))", "d=\(Int(self.distance))", "p=\(self.power3 ?? 0)", "avg=\(self.powerN > 0 ? Int(self.powerSum / Double(self.powerN)) : 0)/\(self.powerN)", "hr=\(self.hr ?? 0)", "step=\(self.stepIndex)", "rows=\(RunTrack.shared.rows.count)",
                  "sets=\(self.liftDone.count)@\(self.liftIdx)", "left=\(self.liftDone.filter { $0.left != nil }.count)", "swim=\(Int(self.swimDist))", "race=\(self.pace.map { "\(Int($0.d))/\($0.target)/\($0.proj)/\(String(format: "%.4f", $0.tank))" } ?? "-")", "marks=\(self.marks.count)", "kcal=\(self.activeKcal(self.builder) ?? 0)", "ask=\(self.runAsk != nil ? 1 : 0)", "owed=\(self.owed.count)", "auto=\(Int(self.autoSaveAt?.timeIntervalSinceNow ?? 0))", "sum=\(self.summary != nil ? 1 : 0)\(self.liftSummary != nil ? 1 : 0)\(self.swimSummary != nil ? 1 : 0)", "out=\(PhoneLink.shared.demoOut())", "w=\(Int(self.wrist?.found ?? -1)) bd=\(Int(self.builderDistance))/\(self.strydHealth ? "pod" : "wrist")", self.notice ?? "", self.error ?? ""]
            Demo.log(line.joined(separator: " "))
        }
    }
    func demoLift(_ screen: String) {
        let exs = [LiftExercise(id: "bb-front-squat", name: "Barbell front squat", unit: "lb", step: 5, bw: false, timed: false, lo: 4, hi: 6, cue: nil),
                   LiftExercise(id: "pullup", name: "Pull-up", unit: "reps", step: 0, bw: true, timed: false, lo: 6, hi: 10, cue: nil)]
        var sets = [LiftSet(e: 0, w: 95, reps: 8, rest: 60, warm: true), LiftSet(e: 0, w: 140, reps: 5, rest: 60, warm: true)]
        for _ in 0..<3 { sets.append(LiftSet(e: 0, w: 185, reps: 5, rest: 150, warm: false)) }
        for _ in 0..<3 { sets.append(LiftSet(e: 1, w: 0, reps: 8, rest: 90, warm: false)) }
        if screen == "effort" { runAsk = RunAsk(at: 0, name: "Threshold 3×8"); return }
        if screen.hasPrefix("race") {   // race | racepush | racemark | racelast | racedone | racesum
            let r = RacePlan(name: "River 10K", dist: 10000, goal: 4140, eff: 0.01165, cp: 212, tau: 60, hrMax: 185, date: nil, unit: 1609.344)
            if screen == "racestart" { demoStart = r; return }
            race = r; hr = 163; power3 = screen == "racepush" ? 193 : 209; paceSpeed = 2.43; mode = .run; elapsed = 2010
            var o = PacerOut(); o.d = 4830; o.left = 5170; o.target = 208; o.lo = 202; o.hi = 214; o.proj = 4122; o.gap = 9; o.tank = 0.7
            if screen == "racepush" { o.state = "push"; o.gap = -74; o.proj = 4208 }
            if screen == "racemark" { raceNote = "MILE 3  11:04" }
            if screen == "racelast" { o.d = 9560; o.left = 440; raceNote = "EMPTY THE TANK" }
            if screen == "racedone" { o.done = true; o.d = 10000; o.left = 0; o.gap = 21; raceFinish = 4119 }
            pace = o
            if screen == "racesum" { mode = nil; summary = RunSummary(name: r.name, time: 4180, miles: 6.31, avgPower: 208, avgHr: 158, inZone: 81, under: 8, over: 11, drift: 4.2, saved: false, kcal: 702, race: r, finish: 4119) }
            return
        }
        if screen == "run" || screen == "runnext" || screen == "ride" {
            hr = 151; elapsed = screen == "runnext" ? 1074 : 850; distance = 2900
            if screen == "ride" { feedLabel = "RIDE HR"; mode = .ride; return }
            steps = [LiveStep(start: 0, d: 600, from: 180, to: 180, pct: 0.65, label: "Warm up"),
                     LiveStep(start: 600, d: 480, from: 250, to: 250, pct: 0.9, label: "Threshold"),
                     LiveStep(start: 1080, d: 240, from: 180, to: 180, pct: 0.65, label: "Easy")]
            stepIndex = 1; target = 250; power3 = 262; targetState = .inZone; mode = .run
            return
        }
        if screen == "rsum" {
            let d = try? JSONEncoder().encode([RunHistory.Entry(t: Date().timeIntervalSince1970 - 3 * 86400, secs: 2400, miles: 4.1, w: 238, hr: 146),
                                               RunHistory.Entry(t: Date().timeIntervalSince1970 - 6 * 86400, secs: 1800, miles: 3.0, w: 230, hr: 144)])
            UserDefaults.standard.set(d, forKey: "forge.runHist.v1")
            summary = RunSummary(name: "Threshold 3×8", time: 2710, miles: 4.62, avgPower: 246, avgHr: 147, inZone: 81, under: 11, over: 8,
                                 drift: 3.2, saved: false, kcal: 486)
            autoSaveAt = Date().addingTimeInterval(160)
            return
        }
        if screen == "lsum" {
            var e2 = exs
            e2[0].prev = "180×5"; e2[0].prevE1 = 222; e2[0].bestE1 = 225
            e2[1].prev = "8 reps"; e2[1].prevE1 = 144; e2[1].bestE1 = 150; e2[1].base = 108
            let l = LiftWorkout(id: "w1", name: "Legs A · heavy", mins: 45, exercises: e2, sets: sets)
            let done = sets.enumerated().map { i, s in DoneSet(e: s.e, w: s.w, reps: s.e == 1 && i == 7 ? 9 : s.reps, rating: "right", t: 0, warm: s.isWarm, ref: nil) }
            liftSummary = LiftSummary(lift: l, done: done, time: 2950, avgHr: 118, maxHr: 156, start: 0, at: 0, kcal: 312)
            return
        }
        lift = LiftWorkout(id: "w1", name: "Legs A · heavy", mins: 45, exercises: exs, sets: sets)
        liftSets = sets; hr = 128; elapsed = 754; mode = .lift
        switch screen {
        case "warm": liftIdx = 0
        case "bw": liftIdx = 5
        case "done":
            liftDone = sets.map { DoneSet(e: $0.e, w: $0.w, reps: $0.reps, rating: "right", t: 0, warm: $0.isWarm, ref: nil) }
            liftIdx = sets.count; finishedPlan = true
        case "rest":
            liftDone = [DoneSet(e: 0, w: 185, reps: 5, rating: "right", t: 0, warm: false, ref: nil)]
            liftIdx = 3; restFor = 150; restEnd = Date().addingTimeInterval(97); answer(2)
        case "missed":
            liftDone = [DoneSet(e: 0, w: 185, reps: 5, rating: "right", t: 0, warm: false, ref: nil)]
            liftIdx = 3; restFor = 150; restEnd = Date().addingTimeInterval(97); answer(0, got: 3)
        case "miss":
            liftDone = [DoneSet(e: 0, w: 185, reps: 5, rating: "right", t: 0, warm: false, ref: nil)]
            liftIdx = 3; restFor = 150; restEnd = Date().addingTimeInterval(97); askMissed()
        default: liftIdx = 2
        }
    }
    #endif
    // On a warm-up: the weight × reps of this exercise's first working set, so the ramp is clear.
    func workingTarget(_ s: LiftSet) -> LiftSet? { liftSets.first { $0.e == s.e && !$0.isWarm } }

    // Total workout time on the strength screens, from the very start (Korey: "timer needs to start at beginning of
    // the workout"): a session started on the phone counts from the phone's start (its id is "g<ms>"), else the watch's.
    func liftClock(at now: Date = Date()) -> Double {
        if mirrored, let id = lift?.id, id.hasPrefix("g"), let ms = Double(id.dropFirst()) {
            let t = now.timeIntervalSince1970 - ms / 1000
            if t >= elapsed, t < 6 * 3600 { return t }
        }
        return elapsed
    }

    // The set an answer is for: the newest done one, on either screen. nil: nothing to ask (a warm-up, jumps).
    var askIndex: Int? {
        guard !liftDone.isEmpty else { return nil }
        let di = lastRef.flatMap { r in liftDone.lastIndex { $0.ref == r } } ?? liftDone.count - 1
        guard !liftDone[di].warm, let exs = lift?.exercises, liftDone[di].e < exs.count, exs[liftDone[di].e].ask != false else { return nil }
        return di
    }
    var askSet: DoneSet? { askIndex.map { liftDone[$0] } }
    var askTimed: Bool { askSet.flatMap { d in lift?.exercises[d.e].timed } ?? false }
    func liftExercise(_ s: LiftSet) -> LiftExercise? { lift.flatMap { s.e < $0.exercises.count ? $0.exercises[s.e] : nil } }

    // "Set 2 of 4" for the current exercise (working sets), or "Warm-up".
    func setLabel(_ i: Int) -> String {
        guard i < liftSets.count else { return "" }
        let s = liftSets[i]
        if s.isWarm {
            let warm = liftSets.indices.filter { liftSets[$0].e == s.e && liftSets[$0].isWarm }
            return warm.count > 1 ? "Warm \((warm.firstIndex(of: i) ?? 0) + 1)/\(warm.count)" : "Warm-up"
        }
        let same = liftSets.indices.filter { liftSets[$0].e == s.e && !liftSets[$0].isWarm }
        let n = (same.firstIndex(of: i) ?? 0) + 1
        return "Set \(n) of \(same.count)"
    }

    // − / + on the watch. The change carries to the later sets of the same exercise that had the same value.
    func bumpWeight(_ dir: Double, haptic: Bool = true) {
        guard var s = liftSet, let ex = liftExercise(s), !ex.bw else { return }
        let old = s.w
        // The next weight there is (kettlebells, the lightest and heaviest dumbbell); from one in between (47.5), the nearest on that side.
        let o = ex.weights, n = o.near(s.w, dir > 0 ? 1 : -1)
        s.w = (n - s.w) * dir > 0.01 ? n : o.step(s.w, dir > 0 ? 1 : -1)
        liftSets[liftIdx] = s
        carry(e: s.e, from: liftIdx, warm: s.isWarm) { if $0.w == old { $0.w = s.w } }
        lastLocalEdit = Date(); tellEdits(e: s.e)
        if haptic { WKInterfaceDevice.current().play(.click) }
    }

    func bumpReps(_ dir: Int, haptic: Bool = true) {
        guard var s = liftSet, let ex = liftExercise(s) else { return }
        let old = s.reps
        s.reps = max(1, s.reps + dir * (ex.timed ? 5 : 1))
        liftSets[liftIdx] = s
        carry(e: s.e, from: liftIdx, warm: s.isWarm) { if $0.reps == old { $0.reps = s.reps } }
        lastLocalEdit = Date(); tellEdits(e: s.e)
        if haptic { WKInterfaceDevice.current().play(.click) }
    }

    private func carry(e: Int, from i: Int, warm: Bool, _ f: (inout LiftSet) -> Void) {
        guard !warm else { return }
        for j in liftSets.indices where j > i && liftSets[j].e == e && !liftSets[j].isWarm { f(&liftSets[j]) }
    }

    // Set done → it's logged and the rest timer starts on its own.
    func completeSet() {
        guard let s = liftSet else { return }
        let cur = liftIdx, now = Date().timeIntervalSince1970 * 1000
        liftDone.append(DoneSet(e: s.e, w: s.w, reps: s.reps, rating: "right", t: now, warm: s.isWarm, ref: s.ref))
        liftSets[cur].d = LiftSetDone(w: s.w, reps: s.reps, rating: "right")
        lastRef = s.ref
        if let r = s.ref { tell(["ev": "done", "ref": r, "w": s.w, "reps": s.reps, "rating": "right", "t": now]) }
        // Next: the following set not done yet (a mirrored session can have sets done out of order on the phone).
        guard let n = liftSets.indices.first(where: { $0 > cur && liftSets[$0].d == nil }) ?? liftSets.indices.first(where: { liftSets[$0].d == nil }) else {
            liftIdx = liftSets.count
            restEnd = nil
            finishedPlan = true
            WKInterfaceDevice.current().play(.success)
            keepNow()
            return
        }
        liftIdx = n
        let r = Double(s.rest)
        if r > 0 {
            restFor = r
            restEnd = Date().addingTimeInterval(r)
            restBeeped = 0
        }
        WKInterfaceDevice.current().play(.start)
        keepNow()
    }

    // How many more he could have done (Korey: "ask how many more reps could have been done in a one, two, 3+ format"), or
    // `got`: how many he did when he couldn't do them all. Optional, during the rest. The rest of this exercise's sets follow
    // at once (NextSet — the phone's own numbers replace them when it runs the session). Tapping the lit answer takes it back.
    func answer(_ k: Int, got: Int? = nil, for m: Miss? = nil) {
        let at = m.flatMap { m in m.ref.flatMap { r in liftDone.lastIndex { $0.ref == r } } ?? (m.index < liftDone.count ? m.index : nil) }
        guard let di = m == nil ? askIndex : at, let ex = lift?.exercises[liftDone[di].e] else { return }
        var d = liftDone[di]
        let planned = d.goal ?? d.reps, back = got == nil && d.goal == nil && d.left == k
        d.left = back ? nil : k; d.rated = !back
        d.goal = got == nil ? nil : planned; d.reps = got ?? planned
        let target = ex.rir ?? 2
        d.rating = back ? "right" : k == 0 ? "max" : k == 3 && target < 3 ? "easy" : "right"
        liftDone[di] = d
        if let r = d.ref {
            if back { answered.remove(r) } else { answered.insert(r) }
            if let i = liftSets.firstIndex(where: { $0.ref == r }) { liftSets[i].d = LiftSetDone(w: d.w, reps: d.reps, rating: d.rating, a: !back, left: d.left, goal: d.goal) }
            var m: [String: Any] = ["ev": "rate", "ref": r, "rating": d.rating, "left": back ? -1 : k]
            if let g = d.goal { m["goal"] = g; m["reps"] = d.reps }
            tell(m)
        }
        // The later sets of this exercise.
        let same = liftDone[..<di].filter { $0.e == d.e && !$0.warm }
        let run = same.reversed().prefix { $0.left == 3 }.count
        let n = back ? NextSet(w: d.w, reps: d.reps, why: "hold")
            : NextSet.after(w: d.w, reps: d.reps, goal: d.goal ?? 0, left: k, run: run, fresh: ex.fresh == true && !same.contains { $0.left == 0 }, lo: ex.lo ?? 1, hi: ex.hi ?? 99,
                            base: ex.body ?? 0, target: target, bw: ex.bw, timed: ex.timed, o: ex.weights)
        for j in liftSets.indices where liftSets[j].e == d.e && !liftSets[j].isWarm && liftSets[j].d == nil && j >= liftIdx { liftSets[j].w = n.w; liftSets[j].reps = n.reps }
        WKInterfaceDevice.current().play(.click)
        keepNow()
    }

    func askMissed() {
        guard let di = askIndex else { return }
        let d = liftDone[di]
        miss = Miss(index: di, ref: d.ref, planned: d.goal ?? d.reps, timed: askTimed)
    }

    func addRest(_ secs: Double) {
        guard let e = restEnd else { return }
        restEnd = e.addingTimeInterval(secs)
        restFor += max(0, secs)
        tellRest()
    }

    func skipRest() { restEnd = nil; tellRest() }
    // The phone's rest timer follows the watch's +30 s / Skip.
    private func tellRest() { tell(["ev": "rest", "restEnd": restEnd.map { $0.timeIntervalSince1970 * 1000 } ?? 0]) }

    // Countdown taps in the last 3 s, then a strong alert when the rest is over.
    fileprivate func followRest(now: Date) {
        guard let e = restEnd else { return }
        let left = e.timeIntervalSince(now)
        if left <= 3, left > 0, restBeeped < 3 { restBeeped += 1; WKInterfaceDevice.current().play(.click) }
        if left <= 0 {
            restEnd = nil
            let dev = WKInterfaceDevice.current()
            dev.play(.notification)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { dev.play(.start) }
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.4) { dev.play(.notification) }
        }
    }

    // The finished workout → Forge on the phone (queued until the phone app opens): logged as a gym session.
    // The answer to "How did that feel?" for a session already sent (sendLift at the end).
    func sendLiftFeel(_ s: LiftSummary, effort: Effort?) {
        defer { liftSummary = nil }
        guard let f = effort else { return }
        var d: [String: Any] = ["feelOnly": true, "at": s.at, "start": s.start, "id": s.lift.id]
        f.add(to: &d)
        if s.lift.mirror == true { d["mirror"] = true }
        if let data = try? JSONSerialization.data(withJSONObject: d), let json = String(data: data, encoding: .utf8) {
            PhoneLink.shared.sendInfo(["gymDone": json])
        }
    }
    func sendLift(_ s: LiftSummary, feel: String?, clear: Bool = true, cut: Bool = false) {
        var d: [String: Any] = ["at": s.at, "start": s.start, "secs": Int(s.time.rounded()), "id": s.lift.id, "name": s.lift.name, "lv": 1]   // lv: sets carry reps left
        if let v = s.avgHr { d["avgHr"] = v }
        if let v = s.maxHr { d["maxHr"] = v }
        if let v = s.kcal { d["kcal"] = v }
        if let f = feel { d["feel"] = f }
        if cut { d["cut"] = true }      // Forge stopped in the middle: a session still going on the phone goes on there
        d["exercises"] = s.lift.exercises.map { ex -> [String: Any] in
            var x: [String: Any] = ["id": ex.id, "name": ex.name]
            if let lo = ex.lo { x["lo"] = lo }
            if let hi = ex.hi { x["hi"] = hi }
            return x
        }
        d["sets"] = s.done.map { x -> [String: Any] in
            var o: [String: Any] = ["e": x.e, "w": x.w, "reps": x.reps, "rating": x.rating, "t": x.t, "warm": x.warm]
            if let l = x.left { o["left"] = l }
            if let g = x.goal { o["goal"] = g }
            if let r = x.ref { o["ref"] = r }
            return o
        }
        if s.lift.mirror == true { d["mirror"] = true }
        if let data = try? JSONSerialization.data(withJSONObject: d), let json = String(data: data, encoding: .utf8) {
            PhoneLink.shared.sendInfo(["gymDone": json])
        }
        if clear { liftSummary = nil }
    }
}

// MARK: - Picked up again (Korey, Dec 28 2026: "Fix the watch issue")
// Forge stopping in the middle of a workout (a crash, the watch restarting) used to lose it. The workout is kept on disk
// (Recovery.swift). When Forge starts and finds one: Apple's workout still runs → it goes on where it was; it is gone →
// what was done is saved and sent, as if he had ended it there.
extension WorkoutManager {
    // What was done, as the finish screens and the phone get it.
    fileprivate func runNow(kcal: Int?, cut: Bool = false) -> RunSummary {
        let pct = { (x: Double) -> Int? in self.workSecs >= 60 ? Int((x / self.workSecs * 100).rounded()) : nil }
        return RunSummary(
            name: race?.name ?? workout?.name ?? "Free run", time: elapsed, miles: distance / 1609.344,
            avgPower: powerN > 0 ? Int((powerSum / Double(powerN)).rounded()) : nil,
            avgHr: hrN > 0 ? Int((hrSum / Double(hrN)).rounded()) : nil,
            inZone: pct(inZoneSecs), under: pct(underSecs), over: pct(overSecs), drift: hrDrift(),
            saved: false, kcal: kcal, workoutId: workout?.id, plan: workout, race: race,
            // (Cut short by a stop of Forge before the distance was covered: when he finished isn't known.)
            finish: (pace?.d ?? 0) >= 0.92 * (race?.dist ?? .infinity) && (!cut || raceDoneD != nil) ? raceFinish ?? raceClock : nil)
    }
    fileprivate func swimNow(at: Date) -> SwimSummary {
        SwimSummary(id: swim?.id, name: swim?.name ?? "Pool swim", level: swim?.level ?? ContextStore.shared.ctx.swimLevel ?? 1,
                    time: elapsed, distance: swimDist, unit: pool.unit,
                    avgHr: hrN > 0 ? Int((hrSum / Double(hrN)).rounded()) : nil,
                    stepsDone: finishedPlan ? swimSwimSteps : swimStepsDone, stepsTotal: swimSwimSteps,
                    at: at.timeIntervalSince1970 * 1000)
    }
    fileprivate func liftNow(_ l: LiftWorkout, at: Date, kcal: Int?) -> LiftSummary {
        LiftSummary(lift: l, done: liftDone, time: liftClock(at: at),
                    avgHr: hrN > 0 ? Int((hrSum / Double(hrN)).rounded()) : nil, maxHr: hrMax > 0 ? hrMax : nil,
                    start: runStart.timeIntervalSince1970 * 1000, at: at.timeIntervalSince1970 * 1000, kcal: kcal)
    }

    // MARK: keeping it
    fileprivate func keepSoon() { savedAt = .distantPast }       // with the next second
    fileprivate func keepNow(all: Bool = false, wait: Bool = false) {
        guard let b = builder ?? runBuilder, !holding else { return }
        savedAt = Date()
        // Going well since it was picked up: the next stop is a new one.
        if let r = resumedAt, savedAt.timeIntervalSince(r) > 120 { resumedAt = nil; LiveFile.fine() }
        var w = SavedWorkout()
        w.start = runStart; w.at = savedAt; w.elapsed = elapsed; w.paused = paused; w.outdoor = outdoor; w.kcal = activeKcal(b)
        w.hrSum = hrSum; w.hrN = hrN; w.hrMax = hrMax; w.finishedPlan = finishedPlan
        let m = mode ?? .run
        switch m {
        case .run:
            w.mode = "run"; w.workout = workout; w.cp = planCp
            w.distance = distance; w.builderDistance = builderDistance; w.strydDistance = strydDistance; w.podSpeed = podSpeed
            if let p = podBase { w.podTotal = p.total; w.podDist = p.dist; w.podAt = p.at }
            w.gapSinceBase = gapSinceBase; w.strydHealth = strydHealth; w.healthDist = healthDist; w.healthAt = healthAt
            w.powerSum = powerSum; w.powerN = powerN; w.inZone = inZoneSecs; w.work = workSecs; w.under = underSecs; w.over = overSecs
            w.hrStats = hrStats; w.pod = Stryd.shared.stats
            w.race = race; w.marks = marks; w.raceMark = raceMark; w.raceMarkT = raceMarkT; w.raceBest = raceBest; w.raceBestAt = raceBestAt
            w.raceMoveD = raceMoveD; w.raceMoveT = raceMoveT; w.outOfReach = outOfReach; w.raceDoneD = raceDoneD; w.raceFinish = raceFinish
            w.saidReach = saidReach; w.saidLast = saidLast; w.saidEnd = saidEnd; w.saidDone = saidDone
            w.summary = summary; w.autoSaveAt = autoSaveAt
        case .swim:
            w.mode = "swim"; w.swim = swim; w.pool = pool.rawValue; w.swimIdx = swimIdx; w.swimDist = swimDist
            w.swimStepStartT = swimStepStartT; w.swimStepStartDist = swimStepStartDist
        case .lift:
            w.mode = "lift"; w.lift = lift; w.liftSets = liftSets; w.liftIdx = liftIdx; w.liftDone = liftDone
            w.restEnd = restEnd; w.restFor = restFor; w.answered = Array(answered); w.lastRef = lastRef; w.stateN = stateN
        case .ride:
            w.mode = "ride"; w.feedSaves = feedSaves; w.feedLabel = feedLabel
        }
        LiveFile.save(w, add: m == .run ? RunTrack.shared.unkept(all: all) : [], wait: wait)
    }
    // Handed to the phone link, which puts it on disk on its next turn: only then does this copy go.
    fileprivate func done(_ start: Date) { DispatchQueue.main.async { LiveFile.clear(start) } }

    // The workout's clock. Should Apple's have begun again with the restart, the time before it and the time away come on top.
    fileprivate func clock(_ b: HKLiveWorkoutBuilder, _ now: Date) -> Double {
        let t = timeOver.total(b.elapsedTime(at: now))
        return t + (timeOver.add > 0 ? awayFor : 0)
    }

    // MARK: finding it
    /// At every start of the app, and when watchOS says it started Forge again after a crash in a workout.
    func recover(relaunched: Bool = false) {
        guard session == nil, runSession == nil, mode == nil, !recovering else { return }
        if !LiveFile.there, !relaunched {
            // Nothing on disk. Asked once, unseen: a session Apple still runs for Forge (it answered too late the last time) must not go on for ever.
            store.recoverActiveWorkoutSession { s, _ in
                DispatchQueue.main.async {
                    guard let s = s, self.session == nil, self.runSession == nil, self.mode == nil, !self.recovering else { return }
                    let b = s.associatedWorkoutBuilder()
                    // Only one that has just begun is still his workout; an old one would open with hours on its clock.
                    if let from = b.startDate, Date().timeIntervalSince(from) < 900 { self.found(s, nil, tries: 0) } else { s.end(); b.discardWorkout() }
                }
            }
            return
        }
        recovering = true
        let found = LiveFile.load(), n = found == nil ? 0 : LiveFile.tried()
        let recent = relaunched || (found.map { Date().timeIntervalSince($0.0.at) < 6 * 3600 } ?? false)
        var answered = false
        let go = { (s: HKWorkoutSession?) in
            guard !answered else {
                // An answer after we stopped waiting: what was done is saved already, so Apple's side is closed without a second copy.
                if let s = s { s.end(); s.associatedWorkoutBuilder().discardWorkout() }
                return
            }
            answered = true
            self.found(s, found, tries: n)
            self.recovering = false
        }
        ask(recent ? 0 : 3, go)
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { go(nil) }     // no answer at all: his sets and miles don't wait for one
    }
    // Apple's side can need a moment after the start: asked four times over six seconds before it counts as gone.
    private func ask(_ k: Int, _ then: @escaping (HKWorkoutSession?) -> Void) {
        #if DEBUG
        // Simulator tests only: a session of our own in the place of the one Apple hands back.
        if Demo.has("-fakeSession"), let w = LiveFile.load()?.0 {
            let c = HKWorkoutConfiguration(); c.activityType = w.mode == "run" ? .running : w.mode == "swim" ? .swimming : w.mode == "lift" ? .traditionalStrengthTraining : .cycling
            c.locationType = w.outdoor ? .outdoor : .indoor; if w.mode == "swim" { c.swimmingLocationType = .pool; c.lapLength = HKQuantity(unit: .meter(), doubleValue: 25) }
            then(try? HKWorkoutSession(healthStore: store, configuration: c)); return
        }
        #endif
        store.recoverActiveWorkoutSession { s, _ in
            DispatchQueue.main.async {
                if s != nil || k >= 3 { then(s); return }
                DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.ask(k + 1, then) }
            }
        }
    }
    private func found(_ s: HKWorkoutSession?, _ f: (SavedWorkout, [[Double]])?, tries: Int) {
        var live = s.map { $0.state == .running || $0.state == .paused } ?? false
        #if DEBUG
        if Demo.has("-fakeSession") { live = s != nil }
        #endif
        guard let (w, rows) = f else {
            // Nothing readable on disk: go on with what Apple Health has.
            let broken = LiveFile.there
            if broken { LiveFile.setAside() }
            defer { if broken { notice = "Forge couldn’t read back your last workout."; if running { say(notice ?? "") } } }
            guard let s = s else { return }
            // A session with nothing recorded, or one that was finished a moment ago (Apple can still hand it back): only closed.
            if live, let from = s.associatedWorkoutBuilder().startDate, !LiveFile.closed(from) { resumeBare(s) } else { s.end() }
            return
        }
        // Already sent (Forge stopped right after): only Apple's side is still to be closed.
        if LiveFile.closed(w.start) { finish(s, nil); LiveFile.clear(w.start); return }
        // Picking it up stopped Forge three times: put away, and Apple Health keeps its part.
        if tries > 3 { finish(s, nil); LiveFile.setAside(); notice = "Forge couldn’t read back your last workout. Its time and heart rate are in Apple Health."; return }
        var limit = w.paused ? 3600.0 : w.mode == "lift" ? 1800 : 900
        #if DEBUG
        if Demo.has("-late") { limit = -1 }      // as if it were too long ago
        #endif
        if let sum = w.summary { waiting(w, rows, sum, live ? s : nil) }
        // Away too long to be the same workout still (Apple's clock ran on all the while): what was done, not a three-hour run.
        else if live, let s = s, tries < 3, Date().timeIntervalSince(w.at) < limit { resume(s, w, rows) }
        else { saveCut(s, w, rows) }
    }

    // MARK: going on with it
    // `pod`: Health was taking the distance from the pod, so not from the wrist too.
    private func attach(_ s: HKWorkoutSession, pod: Bool = false) -> HKLiveWorkoutBuilder {
        let b = s.associatedWorkoutBuilder(), ds = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: s.workoutConfiguration)
        if pod { ds.disableCollection(for: walkRun) }
        b.dataSource = ds
        s.delegate = self; b.delegate = self
        session = s; builder = b
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.tick() }
        return b
    }
    // Every number back as it was written.
    private func restore(_ w: SavedWorkout, _ rows: [[Double]]) {
        reset()
        runStart = w.start; elapsed = w.elapsed; outdoor = w.outdoor; finishedPlan = w.finishedPlan
        hrSum = w.hrSum; hrN = w.hrN; hrMax = w.hrMax
        workout = w.workout; planCp = w.cp; steps = w.workout.map { compile($0, cp: w.cp ?? ContextStore.shared.ctx.cp) } ?? []
        stepIndex = steps.lastIndex { $0.start <= elapsed } ?? 0
        distance = w.distance; builderDistance = w.builderDistance; strydDistance = w.strydDistance; podSpeed = w.podSpeed
        podBase = w.podTotal.map { ($0, w.podDist, w.podAt) }; gapSinceBase = w.gapSinceBase
        strydHealth = w.strydHealth; healthDist = w.healthDist; healthAt = w.healthAt
        powerSum = w.powerSum; powerN = w.powerN; inZoneSecs = w.inZone; workSecs = w.work; underSecs = w.under; overSecs = w.over
        hrStats = w.hrStats; Stryd.shared.setStats(w.pod)
        for r in rows where r[2] > 0 && r[3] > 60 { efP.append(r[2]); efH.append(r[3]) }
        race = w.race; pacer = nil
        if let r = w.race {
            // The pacer sees the race once more, second by second, with the markers where he tapped them.
            let P = RacePacer(r); var left = w.marks, last = 0.0, clock = 0.0
            for x in rows {
                clock = r.rehearsal == true ? clock + (x[0] - last <= 5 ? x[0] - last : 1) : x[0]; last = x[0]
                while let m = left.first, m[0] <= clock { P.mark(m[1]); left.removeFirst() }
                pace = P.tick(t: clock, raw: x[1], p: x[2] >= 0 ? x[2] : nil, hr: x[3] > 0 ? x[3] : nil)
            }
            for m in left { P.mark(m[1]) }      // tapped in the last seconds, after the last row
            pacer = P; target = P.target; marks = w.marks
            raceMark = w.raceMark; raceMarkT = w.raceMarkT; raceBest = w.raceBest; raceBestAt = w.raceBestAt; raceMoveD = w.raceMoveD; raceMoveT = w.raceMoveT
            outOfReach = w.outOfReach; raceDoneD = w.raceDoneD; raceFinish = w.raceFinish
            saidReach = w.saidReach; saidLast = w.saidLast; saidEnd = w.saidEnd; saidDone = w.saidDone
        }
        swim = w.swim; pool = Pool(rawValue: w.pool) ?? .m25; swimIdx = w.swimIdx; swimDist = w.swimDist
        swimStepStartT = w.swimStepStartT; swimStepStartDist = w.swimStepStartDist
        lift = w.lift; liftSets = w.liftSets; liftDone = w.liftDone; answered = Set(w.answered); lastRef = w.lastRef; stateN = w.stateN
        liftIdx = min(max(0, w.liftIdx), w.liftSets.count)
        if let e = w.restEnd, e > Date() { restEnd = e; restFor = w.restFor }
        feedSaves = w.feedSaves; feedLabel = w.feedLabel; endedByPhone = false; discardNext = false
    }
    private func resume(_ s: HKWorkoutSession, _ w: SavedWorkout, _ rows: [[Double]]) {
        restore(w, rows)
        let now = Date(), away = max(0, now.timeIntervalSince(w.at)), b = attach(s, pod: w.mode == "run" && w.strydHealth)
        resumedAt = now
        paused = s.state == .paused
        timeOver.was = w.elapsed; distOver.was = w.builderDistance; swimOver.was = w.swimDist; kcalOver.was = Double(w.kcal ?? 0)
        awayFor = paused || w.paused ? 0 : away
        elapsed = clock(b, now)
        LiveFile.adopt(w.start, rows: rows)
        switch w.mode {
        case "run":
            mode = .run
            RunTrack.shared.resume(outdoor: w.outdoor, store: store, rows: rows, start: w.start, go: true)
            Stryd.shared.onPower = { [weak self] in self?.livePower() }
            Stryd.shared.start()
            if !w.paused, !paused, strydDistance > 0 {
                // At the pod's last speed for a moment (never a guess of minutes: he may have stopped); then the pod's own
                // counter says how far it really was (settleGap).
                strydDistance += podSpeed * min(away, 20); gapSinceBase = true; bridging = now
                distance = strydDistance
            }
        case "swim":
            mode = .swim
            WKInterfaceDevice.current().enableWaterLock()
        case "lift":
            mode = .lift
            tellAgain()
        default:
            mode = .ride
        }
        WKInterfaceDevice.current().play(.start)
        say("Forge restarted. Your \(w.mode == "ride" ? "heart rate" : w.mode == "lift" ? "workout" : w.mode) is still going.")
        keepNow()
    }
    // A mirrored session: every set done here is told to the phone again (it skips those it has), and its last known state
    // doesn't take them away meanwhile.
    private func tellAgain() {
        guard mirrored else { return }
        for d in liftDone { if let r = d.ref { owed.insert(r); tell(doneMsg(r, d)) } }
        if let st = PhoneLink.shared.lastLiftState, st.id == lift?.id { applyLiftState(st) }
    }
    private func say(_ s: String) {
        notice = s
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { if self.notice == s { self.notice = nil } }
    }
    // Apple's workout runs but nothing of ours is left: a free run, a free swim, or heart rate for a strength session.
    private func resumeBare(_ s: HKWorkoutSession) {
        reset()
        let c = s.workoutConfiguration
        workout = nil; steps = []; race = nil; pacer = nil; swim = nil; lift = nil; liftSets = []
        feedSaves = false; feedLabel = "RIDE HR"; endedByPhone = false; discardNext = false; lastRef = nil
        outdoor = c.locationType == .outdoor
        let b = attach(s)
        runStart = b.startDate ?? Date(); resumedAt = Date(); paused = s.state == .paused
        switch c.activityType {
        case .running:
            mode = .run
            RunTrack.shared.resume(outdoor: outdoor, store: store, rows: [], start: runStart, go: true)
            Stryd.shared.onPower = { [weak self] in self?.livePower() }
            Stryd.shared.start()
        case .swimming: mode = .swim
        case .cycling: mode = .ride
        default: mode = .ride; feedSaves = true; feedLabel = "STRENGTH HR"; askPhoneToMirror()
        }
        keepNow()
    }

    // MARK: saving what was done
    // The run was over and waited for ✓: so it does again, or it is saved now.
    private func waiting(_ w: SavedWorkout, _ rows: [[Double]], _ sum: RunSummary, _ s: HKWorkoutSession?) {
        restore(w, rows)
        race = nil; pacer = nil; pace = nil
        RunTrack.shared.resume(outdoor: w.outdoor, store: store, rows: rows, start: w.start, go: false)
        guard let s = s else {
            RunTrack.shared.takeRoute()?.discard()
            sendRun(sum, ended: w.at); done(w.start); health(w, rows)
            tidy(); notice = "Your run is saved."
            return
        }
        LiveFile.adopt(w.start, rows: rows)
        runSession = s; runBuilder = s.associatedWorkoutBuilder(); runChoice = nil
        summary = sum
        autoSave(max(30, w.autoSaveAt?.timeIntervalSinceNow ?? 0))
    }
    // The workout is gone (the watch restarted, or watchOS closed it): what was done up to then is saved and sent.
    private func saveCut(_ s: HKWorkoutSession?, _ w: SavedWorkout, _ rows: [[Double]]) {
        restore(w, rows)
        let fresh = Date().timeIntervalSince(w.at) < 1800
        var keep = false
        switch w.mode {
        case "run" where w.elapsed >= 120:
            keep = true
            let sum = runNow(kcal: w.kcal, cut: true)
            RunTrack.shared.resume(outdoor: w.outdoor, store: store, rows: rows, start: w.start, go: false)
            RunTrack.shared.takeRoute()?.discard()
            let at = sendRun(sum, ended: w.at, cut: true)
            if fresh { runAsk = RunAsk(at: at, name: sum.name) }
            notice = "Forge stopped during your run. The \(String(format: "%.1f", sum.miles)) miles up to then are saved."
        case "swim" where w.swimDist > 0:
            keep = true
            let sum = swimNow(at: w.at)
            sendSwim(sum)
            if fresh { swimSummary = sum }
            notice = "Forge stopped during your swim. The \(Int(sum.distance)) \(sum.unit) up to then are saved."
        case "lift" where w.liftDone.contains { !$0.warm }:
            guard let l = w.lift else { break }
            keep = true
            let sum = liftNow(l, at: w.at, kcal: w.kcal)
            sendLift(sum, feel: nil, clear: false, cut: true)
            if fresh, l.mirror != true { liftSummary = sum }
            notice = "Forge stopped during your workout. The \(sum.sets) set\(sum.sets == 1 ? "" : "s") you did are saved.\(l.mirror == true ? " Carry on with it on your iPhone." : "")"
        default: break
        }
        done(w.start)
        finish(s, keep || (w.mode == "ride" && w.feedSaves) ? w : nil, rows)
        tidy()
    }
    // Apple Health's side: its own workout closed if there still is one, else one made from what we kept (nil: none).
    private func finish(_ s: HKWorkoutSession?, _ w: SavedWorkout?, _ rows: [[Double]] = []) {
        guard let s = s else { if let w = w { health(w, rows) }; return }
        let b = s.associatedWorkoutBuilder(), ride = s.workoutConfiguration.activityType == .cycling
        s.end()
        let close = {
            if ride { b.discardWorkout() } else { b.finishWorkout { x, e in if x == nil, e != nil, let w = w { self.health(w, rows) } } }
        }
        // It ended when Forge stopped; if Apple won't take an end in the past, now.
        b.endCollection(withEnd: w?.at ?? Date()) { ok, _ in if ok { close() } else { b.endCollection(withEnd: Date()) { _, _ in close() } } }
    }
    private func health(_ w: SavedWorkout, _ rows: [[Double]]) {
        let c = HKWorkoutConfiguration()
        c.locationType = w.mode == "run" && w.outdoor ? .outdoor : .indoor
        switch w.mode {
        case "run": c.activityType = .running
        case "swim":
            guard let p = Pool(rawValue: w.pool) else { return }
            c.activityType = .swimming; c.swimmingLocationType = .pool; c.lapLength = HKQuantity(unit: p.yards ? .yard() : .meter(), doubleValue: p.length)
        default: c.activityType = .traditionalStrengthTraining
        }
        let b = HKWorkoutBuilder(healthStore: store, configuration: c, device: .local())
        // It lasted `elapsed`: when the pauses were isn't known any more, so they go in as one, at the end.
        let from = w.start, off = w.at.timeIntervalSince(w.start) - w.elapsed
        b.beginCollection(withStart: from) { ok, _ in
            guard ok else { return }
            var add: [HKSample] = []
            if let k = w.kcal { add.append(HKQuantitySample(type: HKQuantityType(.activeEnergyBurned), quantity: HKQuantity(unit: .kilocalorie(), doubleValue: Double(k)), start: from, end: w.at)) }
            if w.mode == "run", w.distance > 0 { add.append(HKQuantitySample(type: HKQuantityType(.distanceWalkingRunning), quantity: HKQuantity(unit: .meter(), doubleValue: w.distance), start: from, end: w.at)) }
            if w.mode == "swim", let p = Pool(rawValue: w.pool) { add.append(HKQuantitySample(type: HKQuantityType(.distanceSwimming), quantity: HKQuantity(unit: p.yards ? .yard() : .meter(), doubleValue: w.swimDist), start: from, end: w.at)) }
            let close = { b.endCollection(withEnd: w.at) { _, _ in
                b.finishWorkout { x, _ in
                    let ls = RunTrack.fixes(rows, start: w.start)
                    guard let x = x, !ls.isEmpty else { return }
                    let r = HKWorkoutRouteBuilder(healthStore: self.store, device: nil)
                    r.insertRouteData(ls) { ok, _ in if ok { r.finishRoute(with: x, metadata: nil) { _, _ in } } else { r.discard() } }
                }
            } }
            let stops = off < 5 ? [] : [HKWorkoutEvent(type: .pause, dateInterval: DateInterval(start: w.at.addingTimeInterval(-off), duration: 0), metadata: nil),
                                        HKWorkoutEvent(type: .resume, dateInterval: DateInterval(start: w.at.addingTimeInterval(-0.5), duration: 0), metadata: nil)]
            let events = { if stops.isEmpty { close() } else { b.addWorkoutEvents(stops) { _, _ in close() } } }
            if add.isEmpty { events() } else { b.add(add) { _, _ in events() } }
        }
    }
    // Back to the watch home, with nothing of the old workout behind.
    private func tidy() {
        mode = nil; restEnd = nil; race = nil; pacer = nil; pace = nil; target = nil; steps = []; workout = nil
        if swimSummary == nil { swim = nil }
        lift = nil; liftSets = []; liftDone = []; liftIdx = 0
    }
}

// The watch's own record of saved runs (last 30), so the run overview can show progress without the phone.
enum RunHistory {
    // id / name = the workout that was run (optional: entries saved before they existed still decode).
    struct Entry: Codable { let t: Double; let secs: Double; let miles: Double; let w: Int?; let hr: Int?; var id: String? = nil; var name: String? = nil }
    private static let key = "forge.runHist.v1"
    static func all() -> [Entry] {
        guard let d = UserDefaults.standard.data(forKey: key), let a = try? JSONDecoder().decode([Entry].self, from: d) else { return [] }
        return a
    }
    static func add(_ s: RunSummary, at: Double = Date().timeIntervalSince1970) {
        guard s.time >= 300 else { return }
        var a = all()
        a.append(Entry(t: at, secs: s.time, miles: s.miles, w: s.avgPower, hr: s.avgHr, id: s.workoutId, name: s.name))
        if let d = try? JSONEncoder().encode(Array(a.suffix(30))) { UserDefaults.standard.set(d, forKey: key) }
    }
    // Progress lines for a finished run, against the saved ones before it.
    static func progress(_ s: RunSummary) -> [(String, Bool?)] {
        let past = all().filter { $0.secs >= 300 }
        guard !past.isEmpty else { return [("First run saved here — the baseline for next time", nil)] }
        var out: [(String, Bool?)] = []
        if let w = s.avgPower, let h = s.avgHr, h > 0 {
            let eff = Double(w) / Double(h)
            let prev = past.suffix(5).compactMap { e -> Double? in guard let w = e.w, let h = e.hr, h > 0 else { return nil }; return Double(w) / Double(h) }
            if !prev.isEmpty {
                let avg = prev.reduce(0, +) / Double(prev.count), pct = Int(((eff / avg - 1) * 100).rounded())
                out.append((String(format: "%.2f W per beat · ", eff) + (pct == 0 ? "same as your last runs" : "\(pct > 0 ? "↑" : "↓") \(abs(pct))% on your last \(prev.count)"), pct == 0 ? nil : pct > 0))
            }
        }
        let month = past.filter { $0.t > Date().timeIntervalSince1970 - 30 * 86400 }
        if s.miles > 0.5, let far = month.map(\.miles).max(), s.miles > far { out.append(("Longest run in 30 days", true)) }
        if s.miles > 0.5, s.time > 0 {
            let pace = s.time / s.miles
            let similar = past.filter { $0.miles > 0.5 && abs($0.miles - s.miles) / s.miles < 0.25 }.map { $0.secs / $0.miles }
            if let best = similar.min(), pace < best - 2 { out.append(("Fastest pace at this distance", true)) }
        }
        return out
    }
}

// A run second by second (Korey: map, splits and pace graphs on Strava — "I want Forge to do it all"):
// [t s since the start (wall clock), distance m, power W, heart rate, cadence spm, step index (-1 = none),
//  latitude, longitude, altitude m] — missing values are -1, the last three only on outdoor runs with a GPS fix.
// Outdoor runs also build an Apple Health route (HKWorkoutRouteBuilder), saved with the workout.
final class RunTrack: NSObject, CLLocationManagerDelegate {
    static let shared = RunTrack()
    private let loc = CLLocationManager()
    private(set) var rows: [[Double]] = []
    private var last: CLLocation?
    private var gps = false
    private var route: HKWorkoutRouteBuilder?
    var live = false        // recording (not on the Stryd check, not paused): only then do fixes go into the route
    private var kept = 0    // rows already on disk
    /// Rows not on disk yet. The newest one can still change within its second, so it waits (unless the run is over).
    func unkept(all: Bool) -> [[Double]] {
        let n = all ? rows.count : max(kept, rows.count - 1)
        defer { kept = n }
        return Array(rows[kept..<n])
    }
    /// After a restart: the record so far; outdoors GPS goes on (`go`) and the route is laid again from the record.
    func resume(outdoor: Bool, store: HKHealthStore, rows old: [[Double]], start: Date, go: Bool) {
        prepare(outdoor: outdoor && go, store: store)
        rows = old; kept = old.count
        guard outdoor else { return }
        if route == nil { route = HKWorkoutRouteBuilder(healthStore: store, device: nil) }
        let ls = RunTrack.fixes(old, start: start)
        if !ls.isEmpty { route?.insertRouteData(ls) { _, _ in } }
    }
    static func fixes(_ rows: [[Double]], start: Date) -> [CLLocation] {
        rows.compactMap { r in
            r.count < 9 ? nil : CLLocation(coordinate: CLLocationCoordinate2D(latitude: r[6], longitude: r[7]), altitude: r[8] > -9999 ? r[8] : 0,
                                           horizontalAccuracy: 10, verticalAccuracy: r[8] > -9999 ? 10 : -1, timestamp: start.addingTimeInterval(r[0]))
        }
    }
    /// The time Forge was away while he ran on: distance spread evenly, nothing else known.
    func bridge(to t: Double, dist: Double, step: (Double) -> Int) {
        guard let l = rows.last, t - l[0] > 5, dist >= l[1] else { return }
        for k in stride(from: l[0] + 5, to: t - 1, by: 5) {
            rows.append([k.rounded(), ((l[1] + (dist - l[1]) * (k - l[0]) / (t - l[0])) * 10).rounded() / 10, -1, -1, -1, Double(step(k))])
        }
    }

    func prepare(outdoor: Bool, store: HKHealthStore) {
        rows = []; kept = 0; last = nil; live = false; gps = outdoor
        route?.discard(); route = nil
        guard outdoor else { return }
        loc.delegate = self
        loc.desiredAccuracy = kCLLocationAccuracyBest
        loc.activityType = .fitness
        loc.distanceFilter = kCLDistanceFilterNone
        // Fixes keep coming with the wrist down (needs UIBackgroundModes "location" in Info.plist — set together, or it crashes).
        loc.allowsBackgroundLocationUpdates = true
        if loc.authorizationStatus == .notDetermined { loc.requestWhenInUseAuthorization() }
        loc.startUpdatingLocation()      // warms up during the Stryd check, so the fix is there at Start
        route = HKWorkoutRouteBuilder(healthStore: store, device: nil)
    }
    func stop() { live = false; if gps { loc.stopUpdatingLocation() } }
    // The route of the run just finished (the next run's prepare must not touch it).
    @discardableResult func takeRoute() -> HKWorkoutRouteBuilder? { let r = route; route = nil; return r }

    func add(t: Double, dist: Double, power: Int?, hr: Int?, cad: Int?, step: Int) {
        guard rows.count < 6 * 3600 else { return }       // 6 h is plenty
        // Never backwards (the distance source can switch from the watch's to the Stryd's mid-run).
        let d = max((dist * 10).rounded() / 10, rows.last?[1] ?? 0)
        var r: [Double] = [t.rounded(), d, Double(power ?? -1), Double(hr ?? -1), Double(cad ?? -1), Double(step)]
        if gps, let l = last, Date().timeIntervalSince(l.timestamp) < 5 {
            r += [(l.coordinate.latitude * 1e6).rounded() / 1e6, (l.coordinate.longitude * 1e6).rounded() / 1e6,
                  l.verticalAccuracy >= 0 ? (l.altitude * 10).rounded() / 10 : -9999]
        }
        if let p = rows.last, p[0] == r[0] { rows[rows.count - 1] = r } else { rows.append(r) }
    }

    // Written to a file for WatchConnectivity (at least a minute of running), kept until the phone has it.
    func write(at: Double, start: Double, outdoor: Bool) -> URL? {
        guard rows.count >= 60 else { return nil }
        let o: [String: Any] = ["v": 1, "at": at, "start": start, "outdoor": outdoor, "rows": rows.map { $0.map { $0.isFinite ? $0 : -1 } }]
        guard JSONSerialization.isValidJSONObject(o), let data = try? JSONSerialization.data(withJSONObject: o),
              let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first?.appendingPathComponent("tracks") else { return nil }
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let url = dir.appendingPathComponent("track-\(Int64(at)).json")
        do { try data.write(to: url, options: .atomic) } catch { return nil }
        return url
    }

    func locationManager(_ m: CLLocationManager, didUpdateLocations ls: [CLLocation]) {
        let good = ls.filter { $0.horizontalAccuracy >= 0 && $0.horizontalAccuracy <= 50 }
        guard let newest = good.last else { return }
        DispatchQueue.main.async {
            self.last = newest
            if self.live, let r = self.route { r.insertRouteData(good) { _, _ in } }
        }
    }
    func locationManager(_ m: CLLocationManager, didFailWithError error: Error) {}
}

// How hard a workout was: 1–10, or not finished (Korey, Dec 28 2026: "add perceived effort from 1-10 after each workout").
// The phone reads the number against what the session should feel like (js/effort.js).
enum Effort {
    case rpe(Int), failed
    func add(to d: inout [String: Any]) {
        switch self { case .rpe(let n): d["rpe"] = n; case .failed: d["feel"] = "fail" }
    }
}
struct RunAsk: Equatable {
    let at: Double; let name: String
    // Not asked for ever: half an hour on, the watch home is what he opened Forge for (Today on the phone still asks).
    var old: Bool { at > 0 && Date().timeIntervalSince1970 - at / 1000 > 1800 }
}
