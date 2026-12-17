// One Apple workout session at a time: a run (free or a Forge workout, power from Stryd), "Ride HR"
// (an indoor-cycling session that only streams heart rate to Forge on the iPhone) or a pool swim (free, or a Forge
// swim whose steps move on as the watch counts lengths; rests are timed).
import Foundation
import HealthKit
import WatchKit

enum Mode { case run, ride, swim }
enum TargetState { case inZone, under, over }

// Korey's rule for runs: within ±15 % of the power target (3 s power) is "in zone".
let runBand = 0.15

struct RunSummary {
    let name: String
    let time: Double
    let miles: Double
    let avgPower: Int?
    let avgHr: Int?
    let inZone: Int?      // % of work time within ±15 % of target
    let under: Int?       // % of work time below the band
    let over: Int?        // % of work time above the band
    let drift: Double?    // heart-rate drift %: power per beat, first half vs second half (needs 20 min)
    let saved: Bool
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

final class WorkoutManager: NSObject, ObservableObject, HKWorkoutSessionDelegate, HKLiveWorkoutBuilderDelegate {
    static let shared = WorkoutManager()
    let store = HKHealthStore()

    @Published var mode: Mode?
    @Published var paused = false
    @Published var elapsed: Double = 0
    @Published var hr: Int?
    @Published var power3: Int?          // 3-second average, like Forge
    @Published var distance: Double = 0  // metres
    @Published var workout: RunWorkout?
    @Published var steps: [LiveStep] = []
    @Published var stepIndex = 0
    @Published var target: Double?
    @Published var targetState: TargetState = .inZone
    @Published var finishedPlan = false
    @Published var summary: RunSummary?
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

    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private var timer: Timer?
    private var lastTick: Date?
    private var powerBuf: [Int] = []
    private var builderDistance: Double = 0
    private var strydDistance: Double = 0
    private var powerSum = 0.0, powerN = 0, hrSum = 0.0, hrN = 0, inZoneSecs = 0.0, workSecs = 0.0, underSecs = 0.0, overSecs = 0.0
    private var efP: [Double] = [], efH: [Double] = []   // per second, when both power and heart rate are there
    private var runStart = Date()
    private var offSince: Date?
    private var lastNudge = Date.distantPast

    var running: Bool { mode != nil }
    var total: Double { steps.last.map { $0.start + $0.d } ?? 0 }

    func requestAuth() async {
        let read: Set<HKObjectType> = [
            HKQuantityType(.heartRate), HKQuantityType(.distanceWalkingRunning), HKQuantityType(.activeEnergyBurned),
            HKQuantityType(.distanceCycling), HKQuantityType(.distanceSwimming), HKQuantityType(.swimmingStrokeCount), HKObjectType.workoutType(),
        ]
        let share: Set<HKSampleType> = [HKObjectType.workoutType(), HKQuantityType(.distanceWalkingRunning), HKQuantityType(.activeEnergyBurned),
                                        HKQuantityType(.distanceSwimming), HKQuantityType(.swimmingStrokeCount)]
        try? await store.requestAuthorization(toShare: share, read: read)
    }

    func startRun(_ w: RunWorkout?, outdoor: Bool) {
        let cfg = HKWorkoutConfiguration()
        cfg.activityType = .running
        cfg.locationType = outdoor ? .outdoor : .indoor
        begin(cfg, mode: .run, workout: w)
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

    func startRide() {
        let cfg = HKWorkoutConfiguration()
        cfg.activityType = .cycling
        cfg.locationType = .indoor
        begin(cfg, mode: .ride, workout: nil)
    }

    // Also used when the iPhone launches the watch app with a workout configuration (Ride HR from Forge).
    func begin(_ cfg: HKWorkoutConfiguration, mode m: Mode, workout w: RunWorkout?) {
        guard session == nil else { return }
        do {
            let s = try HKWorkoutSession(healthStore: store, configuration: cfg)
            let b = s.associatedWorkoutBuilder()
            b.dataSource = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: cfg)
            s.delegate = self
            b.delegate = self
            session = s; builder = b
            reset()
            mode = m
            workout = w
            steps = w.map { compile($0, cp: ContextStore.shared.ctx.cp) } ?? []
            if m != .swim { swim = nil }
            if m == .run { Stryd.shared.start() }
            let start = Date()
            s.startActivity(with: start)
            b.beginCollection(withStart: start) { _, _ in }
            timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.tick() }
            WKInterfaceDevice.current().play(.start)
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func reset() {
        elapsed = 0; hr = nil; power3 = nil; distance = 0; stepIndex = 0; target = nil; targetState = .inZone
        finishedPlan = false; summary = nil; error = nil; paused = false
        swimIdx = 0; swimDist = 0; swimStepStartT = 0; swimStepStartDist = 0; swimSummary = nil; restWarned = false
        lastTick = nil; powerBuf = []; builderDistance = 0; strydDistance = 0
        powerSum = 0; powerN = 0; hrSum = 0; hrN = 0; inZoneSecs = 0; workSecs = 0; underSecs = 0; overSecs = 0; offSince = nil; lastNudge = .distantPast
        efP = []; efH = []; runStart = Date()
    }

    func pause() { session?.pause() }
    func resume() { session?.resume() }

    func end() {
        guard let s = session, let b = builder, let m = mode else { return }
        timer?.invalidate(); timer = nil
        let save = m != .ride   // Ride HR is only a heart-rate feed: Forge on the phone records the ride itself.
        if m == .swim {
            swimSummary = SwimSummary(id: swim?.id, name: swim?.name ?? "Pool swim", level: swim?.level ?? ContextStore.shared.ctx.swimLevel ?? 1,
                                      time: elapsed, distance: swimDist, unit: pool.unit,
                                      avgHr: hrN > 0 ? Int((hrSum / Double(hrN)).rounded()) : nil,
                                      stepsDone: finishedPlan ? swimSwimSteps : swimStepsDone, stepsTotal: swimSwimSteps,
                                      at: Date().timeIntervalSince1970 * 1000)
        }
        if m == .run {
            let pct = { (x: Double) -> Int? in self.workSecs >= 60 ? Int((x / self.workSecs * 100).rounded()) : nil }
            let sum = RunSummary(
                name: workout?.name ?? "Run", time: elapsed, miles: distance / 1609.344,
                avgPower: powerN > 0 ? Int((powerSum / Double(powerN)).rounded()) : nil,
                avgHr: hrN > 0 ? Int((hrSum / Double(hrN)).rounded()) : nil,
                inZone: pct(inZoneSecs), under: pct(underSecs), over: pct(overSecs), drift: hrDrift(),
                saved: save)
            summary = sum
            Stryd.shared.stop()
            sendRun(sum)
        }
        s.end()
        b.endCollection(withEnd: Date()) { _, _ in
            if save { b.finishWorkout { _, _ in } } else { b.discardWorkout() }
        }
        session = nil; builder = nil
        if m != .swim { PhoneLink.shared.send(["mode": m == .run ? "run" : "ride", "ended": true]) }
        mode = nil
        WKInterfaceDevice.current().play(.stop)
    }

    // MARK: every second
    private func tick() {
        guard let m = mode, !paused else { lastTick = nil; return }
        let now = Date()
        let dt = min(5, lastTick.map { now.timeIntervalSince($0) } ?? 1)
        lastTick = now
        elapsed = builder?.elapsedTime(at: now) ?? (elapsed + dt)

        var msg: [String: Any] = ["mode": m == .run ? "run" : "ride", "t": Int(elapsed)]
        if let h = hr { hrSum += Double(h); hrN += 1; msg["hr"] = h }
        if m == .run, let p = Stryd.shared.power, let h = hr, h > 60, p > 0, now.timeIntervalSince(Stryd.shared.lastData) < 4 { efP.append(Double(p)); efH.append(Double(h)) }
        if m == .swim { followSwim(); return }   // the phone stays in the locker

        if m == .run {
            let st = Stryd.shared
            if let p = st.power, now.timeIntervalSince(st.lastData) < 4 {
                powerBuf.append(p); if powerBuf.count > 3 { powerBuf.removeFirst() }
                power3 = powerBuf.reduce(0, +) / powerBuf.count
                powerSum += Double(p); powerN += 1
                msg["power"] = power3
            } else { powerBuf = []; power3 = nil }
            if let v = st.speed, now.timeIntervalSince(st.lastData) < 4 { strydDistance += v * dt }
            distance = strydDistance > 0 ? strydDistance : builderDistance
            if let v = st.speed { msg["speed"] = v }
            followPlan(now: now, dt: dt)
            // So the phone can show the run live (Run tab).
            msg["dist"] = Int(distance.rounded())
            msg["name"] = workout?.name ?? "Free run"
            if let t = target { msg["target"] = Int(t.rounded()) }
            if !steps.isEmpty && !finishedPlan {
                let s = steps[stepIndex]
                msg["step"] = s.label
                msg["left"] = Int((s.start + s.d - elapsed).rounded())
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
        if i != stepIndex { stepIndex = i; offSince = nil; WKInterfaceDevice.current().play(.notification) }
        let s = steps[i]
        let t = s.target(at: elapsed)
        target = t
        guard let p = power3 else { return }
        let e = (Double(p) - t) / t
        targetState = abs(e) <= runBand ? .inZone : (e < 0 ? .under : .over)
        if s.pct >= 0.75 {
            workSecs += dt
            switch targetState { case .inZone: inZoneSecs += dt; case .under: underSecs += dt; case .over: overSecs += dt }
        }
        // A tap on the wrist when you've been out of the band for 10 s (not in the first 15 s of a step), at most every 25 s.
        if targetState == .inZone { offSince = nil; return }
        if offSince == nil { offSince = now }
        if elapsed - s.start > 15, let since = offSince, now.timeIntervalSince(since) > 10, now.timeIntervalSince(lastNudge) > 25 {
            lastNudge = now
            WKInterfaceDevice.current().play(targetState == .under ? .directionUp : .directionDown)
        }
    }

    // MARK: HKWorkoutSessionDelegate
    func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState, from fromState: HKWorkoutSessionState, date: Date) {
        DispatchQueue.main.async { self.paused = toState == .paused }
    }

    func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        DispatchQueue.main.async { self.error = error.localizedDescription }
    }

    // MARK: HKLiveWorkoutBuilderDelegate
    func workoutBuilder(_ workoutBuilder: HKLiveWorkoutBuilder, didCollectDataOf collectedTypes: Set<HKSampleType>) {
        let hrType = HKQuantityType(.heartRate)
        if collectedTypes.contains(hrType), let q = workoutBuilder.statistics(for: hrType)?.mostRecentQuantity() {
            let v = Int(q.doubleValue(for: HKUnit.count().unitDivided(by: .minute())).rounded())
            DispatchQueue.main.async { self.hr = v }
        }
        let swimType = HKQuantityType(.distanceSwimming)
        if collectedTypes.contains(swimType), let q = workoutBuilder.statistics(for: swimType)?.sumQuantity() {
            let d = q.doubleValue(for: pool.yards ? .yard() : .meter())
            DispatchQueue.main.async { self.swimDist = d }
        }
        let distType = HKQuantityType(.distanceWalkingRunning)
        if collectedTypes.contains(distType), let q = workoutBuilder.statistics(for: distType)?.sumQuantity() {
            let m = q.doubleValue(for: .meter())
            DispatchQueue.main.async { self.builderDistance = m }
        }
    }

    func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {}
}

extension WorkoutManager {
    // "How did that feel?" from the swim summary → Forge on the phone (queued until the phone app opens), which
    // moves the swim level and logs the swim.
    func sendSwim(_ s: SwimSummary, feel: String?) {
        let m = pool.yards ? s.distance * 0.9144 : s.distance
        var d: [String: Any] = ["at": s.at, "name": s.name, "level": s.level, "meters": Int(m.rounded()), "secs": Int(s.time.rounded()), "done": s.done]
        if let id = s.id { d["id"] = id }
        if let f = feel { d["feel"] = f }
        if let data = try? JSONSerialization.data(withJSONObject: d), let json = String(data: data, encoding: .utf8) {
            PhoneLink.shared.sendInfo(["swimDone": json])
        }
        swimSummary = nil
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
    func sendRun(_ s: RunSummary) {
        var d: [String: Any] = ["at": Date().timeIntervalSince1970 * 1000, "start": runStart.timeIntervalSince1970 * 1000,
                                "name": s.name, "secs": Int(s.time.rounded()), "miles": (s.miles * 100).rounded() / 100]
        if let v = s.avgPower { d["avgPower"] = v }
        if let v = s.avgHr { d["avgHr"] = v }
        if let v = s.inZone { d["comp"] = v }
        if let v = s.under { d["under"] = v }
        if let v = s.over { d["over"] = v }
        if let v = s.drift { d["drift"] = v }
        if let data = try? JSONSerialization.data(withJSONObject: d), let json = String(data: data, encoding: .utf8) {
            PhoneLink.shared.sendInfo(["runDone": json])
        }
    }
}
