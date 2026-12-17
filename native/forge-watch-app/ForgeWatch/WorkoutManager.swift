// One Apple workout session at a time: a run (free or a Forge workout, power from Stryd) or "Ride HR"
// (an indoor-cycling session that only streams heart rate to Forge on the iPhone).
import Foundation
import HealthKit
import WatchKit

enum Mode { case run, ride }
enum TargetState { case inZone, under, over }

struct RunSummary {
    let name: String
    let time: Double
    let miles: Double
    let avgPower: Int?
    let avgHr: Int?
    let inZone: Int?      // % of work time within ±5 % of target
    let saved: Bool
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

    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private var timer: Timer?
    private var lastTick: Date?
    private var powerBuf: [Int] = []
    private var builderDistance: Double = 0
    private var strydDistance: Double = 0
    private var powerSum = 0.0, powerN = 0, hrSum = 0.0, hrN = 0, inZoneSecs = 0.0, workSecs = 0.0
    private var offSince: Date?
    private var lastNudge = Date.distantPast

    var running: Bool { mode != nil }
    var total: Double { steps.last.map { $0.start + $0.d } ?? 0 }

    func requestAuth() async {
        let read: Set<HKObjectType> = [
            HKQuantityType(.heartRate), HKQuantityType(.distanceWalkingRunning), HKQuantityType(.activeEnergyBurned),
            HKQuantityType(.distanceCycling), HKObjectType.workoutType(),
        ]
        let share: Set<HKSampleType> = [HKObjectType.workoutType(), HKQuantityType(.distanceWalkingRunning), HKQuantityType(.activeEnergyBurned)]
        try? await store.requestAuthorization(toShare: share, read: read)
    }

    func startRun(_ w: RunWorkout?, outdoor: Bool) {
        let cfg = HKWorkoutConfiguration()
        cfg.activityType = .running
        cfg.locationType = outdoor ? .outdoor : .indoor
        begin(cfg, mode: .run, workout: w)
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
        lastTick = nil; powerBuf = []; builderDistance = 0; strydDistance = 0
        powerSum = 0; powerN = 0; hrSum = 0; hrN = 0; inZoneSecs = 0; workSecs = 0; offSince = nil; lastNudge = .distantPast
    }

    func pause() { session?.pause() }
    func resume() { session?.resume() }

    func end() {
        guard let s = session, let b = builder, let m = mode else { return }
        timer?.invalidate(); timer = nil
        let save = m == .run   // Ride HR is only a heart-rate feed: Forge on the phone records the ride itself.
        if m == .run {
            summary = RunSummary(
                name: workout?.name ?? "Run", time: elapsed, miles: distance / 1609.344,
                avgPower: powerN > 0 ? Int((powerSum / Double(powerN)).rounded()) : nil,
                avgHr: hrN > 0 ? Int((hrSum / Double(hrN)).rounded()) : nil,
                inZone: workSecs >= 60 ? Int((inZoneSecs / workSecs * 100).rounded()) : nil,
                saved: save)
            Stryd.shared.stop()
        }
        s.end()
        b.endCollection(withEnd: Date()) { _, _ in
            if save { b.finishWorkout { _, _ in } } else { b.discardWorkout() }
        }
        session = nil; builder = nil
        PhoneLink.shared.send(["mode": m == .run ? "run" : "ride", "ended": true])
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
        targetState = abs(e) <= 0.05 ? .inZone : (e < 0 ? .under : .over)
        if s.pct >= 0.75 {
            workSecs += dt
            if targetState == .inZone { inZoneSecs += dt }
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
        let distType = HKQuantityType(.distanceWalkingRunning)
        if collectedTypes.contains(distType), let q = workoutBuilder.statistics(for: distType)?.sumQuantity() {
            let m = q.doubleValue(for: .meter())
            DispatchQueue.main.async { self.builderDistance = m }
        }
    }

    func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {}
}
