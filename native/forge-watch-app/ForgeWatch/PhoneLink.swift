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
    }

    private func handle(_ m: [String: Any]) {
        if m["cmd"] as? String == "stopRide" { DispatchQueue.main.async { self.onStopRide?() } }
        if m["cmd"] as? String == "startRun", let st = m["start"] as? String { parseStart(st) }
        if m["cmd"] as? String == "startLift", let l = m["lift"] as? String { parseLift(l) }
    }

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        load(session.receivedApplicationContext)
        DispatchQueue.main.async { self.reachable = session.isReachable }
    }
    func sessionReachabilityDidChange(_ session: WCSession) {
        DispatchQueue.main.async { self.reachable = session.isReachable }
    }
    func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) { load(applicationContext) }
    func session(_ session: WCSession, didReceiveMessage message: [String: Any]) { handle(message) }
    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) { handle(userInfo) }
}
