// The watch end of the Forge link (WatchConnectivity): receives CP + workouts from the phone,
// sends live heart rate (and run power) to the phone once a second while the phone app is open.
import Foundation
import WatchConnectivity

final class PhoneLink: NSObject, WCSessionDelegate, ObservableObject {
    static let shared = PhoneLink()
    @Published var reachable = false
    var onStopRide: (() -> Void)?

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

    private func load(_ c: [String: Any]) {
        if let json = c["ctx"] as? String { ContextStore.shared.update(json: json) }
    }

    private func handle(_ m: [String: Any]) {
        if m["cmd"] as? String == "stopRide" { DispatchQueue.main.async { self.onStopRide?() } }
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
