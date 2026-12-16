// The iPhone end of the Forge Apple Watch link (WatchConnectivity).
// Phone → watch: CP, FTP and the run workouts (application context), "start ride HR" (launches the watch app
// into an indoor-cycling workout through HealthKit) and "stop".
// Watch → phone: live heart rate (and run power/pace) once a second while the phone app is open → JS event "live".
import Foundation
import Capacitor
import WatchConnectivity
import HealthKit

@objc(ForgeWatchPlugin)
public class ForgeWatchPlugin: CAPPlugin, CAPBridgedPlugin, WCSessionDelegate {
    public let identifier = "ForgeWatchPlugin"
    public let jsName = "ForgeWatch"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setContext", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startRide", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopRide", returnType: CAPPluginReturnPromise),
    ]

    private let health = HKHealthStore()

    override public func load() {
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    private func statusDict() -> [String: Any] {
        guard WCSession.isSupported() else { return ["supported": false] }
        let s = WCSession.default
        let active = s.activationState == .activated
        return ["supported": true, "paired": active && s.isPaired, "installed": active && s.isWatchAppInstalled, "reachable": s.isReachable]
    }

    @objc func status(_ call: CAPPluginCall) { call.resolve(statusDict()) }

    // setContext({ json }) — the latest context replaces the previous one; the watch gets it whenever it wakes.
    @objc func setContext(_ call: CAPPluginCall) {
        guard WCSession.isSupported(), WCSession.default.activationState == .activated else { call.reject("Watch link not ready"); return }
        guard WCSession.default.isPaired, WCSession.default.isWatchAppInstalled else { call.resolve(["sent": false]); return }
        do {
            try WCSession.default.updateApplicationContext(["ctx": call.getString("json") ?? "{}"])
            call.resolve(["sent": true])
        } catch { call.reject(error.localizedDescription) }
    }

    // Opens Forge on the watch straight into an indoor-cycling workout, which streams heart rate back here.
    @objc func startRide(_ call: CAPPluginCall) {
        let cfg = HKWorkoutConfiguration()
        cfg.activityType = .cycling
        cfg.locationType = .indoor
        health.startWatchApp(with: cfg) { ok, err in
            if let err = err { call.reject(err.localizedDescription); return }
            call.resolve(["ok": ok])
        }
    }

    @objc func stopRide(_ call: CAPPluginCall) {
        let msg: [String: Any] = ["cmd": "stopRide"]
        if WCSession.default.isReachable {
            WCSession.default.sendMessage(msg, replyHandler: nil) { _ in WCSession.default.transferUserInfo(msg) }
        } else {
            WCSession.default.transferUserInfo(msg)
        }
        call.resolve()
    }

    // MARK: WCSessionDelegate
    public func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        notifyListeners("status", data: statusDict())
    }
    public func sessionDidBecomeInactive(_ session: WCSession) {}
    public func sessionDidDeactivate(_ session: WCSession) { WCSession.default.activate() }
    public func sessionReachabilityDidChange(_ session: WCSession) { notifyListeners("status", data: statusDict()) }
    public func sessionWatchStateDidChange(_ session: WCSession) { notifyListeners("status", data: statusDict()) }

    public func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        notifyListeners("live", data: message)
    }
    public func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        notifyListeners("info", data: userInfo)
    }
}
