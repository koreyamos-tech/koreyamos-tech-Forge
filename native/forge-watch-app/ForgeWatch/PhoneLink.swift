// The watch end of the Forge link (WatchConnectivity): receives CP + workouts from the phone,
// sends live heart rate (and run power) to the phone once a second while the phone app is open.
import Foundation
import WatchConnectivity

final class PhoneLink: NSObject, WCSessionDelegate, ObservableObject {
    static let shared = PhoneLink()
    @Published var reachable = false
    var onStopRide: (() -> Void)?

    // A run the phone asked for (Run tab → Treadmill/Outdoor on the watch). Arrives in the application context and,
    // when the watch app is already open, as a message too; each request is used once (by its timestamp).
    struct StartRequest: Decodable { let at: Double; let outdoor: Bool; let workout: RunWorkout? }
    private var pending: StartRequest?
    private var usedAt: Double = UserDefaults.standard.double(forKey: "forge.startUsedAt")

    private func parseStart(_ json: String) {
        guard let d = json.data(using: .utf8), let r = try? JSONDecoder().decode(StartRequest.self, from: d) else { return }
        let ageMs = Date().timeIntervalSince1970 * 1000 - r.at
        guard r.at > usedAt, ageMs < 120_000 else { return }
        DispatchQueue.main.async { self.pending = r }
    }

    // A strength workout the phone asked for (Strength → "Do it on Apple Watch"); used once, by its timestamp.
    struct LiftRequest: Decodable { let at: Double; let lift: LiftWorkout }
    private var pendingLift: LiftRequest?
    private var liftUsedAt: Double = UserDefaults.standard.double(forKey: "forge.liftUsedAt")

    private func parseLift(_ json: String) {
        guard let d = json.data(using: .utf8), let r = try? JSONDecoder().decode(LiftRequest.self, from: d) else { return }
        let ageMs = Date().timeIntervalSince1970 * 1000 - r.at
        guard r.at > liftUsedAt, ageMs < 120_000 else { return }
        DispatchQueue.main.async { self.pendingLift = r }
    }

    // The phone's state of a mirrored strength session → the watch screen follows it.
    private func parseLiftState(_ json: String) {
        guard let d = json.data(using: .utf8), let w = try? JSONDecoder().decode(LiftWorkout.self, from: d) else { return }
        DispatchQueue.main.async { self.lastLiftState = w; WorkoutManager.shared.applyLiftState(w) }
    }

    // Set done / weight changed / rating on the watch → the phone, in order. Queued while the phone is out of reach
    // (in the locker) and sent when it's back, so nothing entered on the watch is lost.
    var lastLiftState: LiftWorkout?   // newest phone state (it can arrive before the watch session has started)
    private var liveQueue: [[String: Any]] = []
    func sendLive(_ msg: [String: Any]) {
        DispatchQueue.main.async {
            self.liveQueue.append(msg)
            if self.liveQueue.count > 300 { self.liveQueue.removeFirst(self.liveQueue.count - 300) }
            self.flushLive()
        }
    }
    // Drop queued messages that no longer apply (a "start it on the phone too" request for a workout that has ended).
    func dropLive(_ match: @escaping ([String: Any]) -> Bool) {
        DispatchQueue.main.async { self.liveQueue.removeAll(where: match) }
    }
    private func flushLive() {
        DispatchQueue.main.async {
            let s = WCSession.default
            guard s.activationState == .activated, s.isReachable, !self.liveQueue.isEmpty else { return }
            let batch = self.liveQueue; self.liveQueue = []
            s.sendMessage(["mode": "lift", "events": batch], replyHandler: nil) { _ in
                DispatchQueue.main.async { self.liveQueue = batch + self.liveQueue }
            }
        }
    }

    // Main thread only.
    func takeLift() -> LiftWorkout? {
        guard let r = pendingLift else { return nil }
        pendingLift = nil; liftUsedAt = r.at
        UserDefaults.standard.set(r.at, forKey: "forge.liftUsedAt")
        return r.lift
    }

    // Main thread only.
    func takeStart() -> StartRequest? {
        guard let r = pending else { return nil }
        pending = nil; usedAt = r.at
        UserDefaults.standard.set(r.at, forKey: "forge.startUsedAt")
        return r
    }

    func start() {
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    func send(_ msg: [String: Any]) {
        let s = WCSession.default
        guard s.activationState == .activated, s.isReachable else { return }
        s.sendMessage(msg, replyHandler: nil, errorHandler: nil)
    }

    // Delivered even when the phone app isn't open (queued by WatchConnectivity), exactly once.
    func sendInfo(_ info: [String: Any]) {
        let s = WCSession.default
        guard s.activationState == .activated else { return }
        s.transferUserInfo(info)
    }

    private func load(_ c: [String: Any]) {
        if let json = c["ctx"] as? String { ContextStore.shared.update(json: json) }
        if let st = c["start"] as? String { parseStart(st) }
        if let l = c["liftStart"] as? String { parseLift(l) }
        if let st = c["liftSync"] as? String { parseLiftState(st) }
    }

    private func handle(_ m: [String: Any]) {
        if m["cmd"] as? String == "stopRide" { DispatchQueue.main.async { self.onStopRide?() } }
        if m["cmd"] as? String == "startRun", let st = m["start"] as? String { parseStart(st) }
        if m["cmd"] as? String == "startLift", let l = m["lift"] as? String { parseLift(l) }
        if m["cmd"] as? String == "liftSync", let st = m["state"] as? String { parseLiftState(st) }
        // Pause / Resume / Start (from the Stryd check) on the phone's live card for a watch run.
        if let c = m["cmd"] as? String, ["runPause", "runResume", "runStart"].contains(c) {
            DispatchQueue.main.async {
                let wm = WorkoutManager.shared
                guard wm.mode == .run else { return }
                if c == "runStart" { wm.startHeld() } else if c == "runPause" { wm.pause() } else { wm.resume() }
            }
        }
    }

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        load(session.receivedApplicationContext)
        DispatchQueue.main.async { self.reachable = session.isReachable }
    }
    func sessionReachabilityDidChange(_ session: WCSession) {
        DispatchQueue.main.async { self.reachable = session.isReachable }
        if session.isReachable { flushLive() }
    }
    func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) { load(applicationContext) }
    func session(_ session: WCSession, didReceiveMessage message: [String: Any]) { handle(message) }
    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) { handle(userInfo) }
}
