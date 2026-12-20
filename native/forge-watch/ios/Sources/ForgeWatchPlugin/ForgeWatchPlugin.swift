// The iPhone end of the Forge Apple Watch link (WatchConnectivity).
// Phone → watch: CP, FTP and the run workouts (application context), "start ride HR" (launches the watch app
// into an indoor-cycling workout through HealthKit) and "stop".
// Watch → phone: live heart rate (and run power/pace) once a second while the phone app is open → JS event "live";
// finished swims, runs and strength workouts (transferUserInfo, queued) → JS event "info".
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
        CAPPluginMethod(name: "startRun", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startLift", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "liftSync", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "runControl", returnType: CAPPluginReturnPromise),
    ]

    private let health = HKHealthStore()
    // A new application context replaces the old one, so every update carries all the parts still current: the
    // watch context, a run or strength start request (2 min) and the mirrored strength state (until 10 min after it
    // ended, so a watch that was out of reach still learns the phone finished).
    private var lastLiftStart: (json: String, at: Date)?
    private var lastRunStart: (json: String, at: Date)?
    private var lastLiftSync: (json: String, at: Date, ended: Bool)?
    private var lastCtx: String?

    private func pushContext() throws {
        var c: [String: Any] = [:]
        if let x = lastCtx { c["ctx"] = x }
        if let l = lastLiftStart, Date().timeIntervalSince(l.at) < 120 { c["liftStart"] = l.json }
        if let r = lastRunStart, Date().timeIntervalSince(r.at) < 120 { c["start"] = r.json }
        if let l = lastLiftSync, Date().timeIntervalSince(l.at) < (l.ended ? 600 : 6 * 3600) { c["liftSync"] = l.json }
        try WCSession.default.updateApplicationContext(c)
    }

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
            let json = call.getString("json") ?? "{}"
            lastCtx = json
            try pushContext()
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

    // startRun({ start: JSON {at, outdoor, workout|null}, outdoor }) — the Run tab starting a run on the watch:
    // the request goes over WatchConnectivity (context + message), then HealthKit opens Forge on the watch into a
    // running workout, which picks the request up.
    @objc func startRun(_ call: CAPPluginCall) {
        let start = call.getString("start") ?? "{}"
        let outdoor = call.getBool("outdoor") ?? false
        let s = WCSession.default
        if WCSession.isSupported(), s.activationState == .activated, s.isPaired, s.isWatchAppInstalled {
            lastRunStart = (start, Date())
            try? pushContext()
            if s.isReachable { s.sendMessage(["cmd": "startRun", "start": start], replyHandler: nil, errorHandler: nil) }
        }
        let cfg = HKWorkoutConfiguration()
        cfg.activityType = .running
        cfg.locationType = outdoor ? .outdoor : .indoor
        health.startWatchApp(with: cfg) { ok, err in
            if let err = err { call.reject(err.localizedDescription); return }
            call.resolve(["ok": ok])
        }
    }

    // startLift({ lift: JSON {at, lift} }) — Strength → "Do it on Apple Watch": the workout goes over WatchConnectivity,
    // then HealthKit opens Forge on the watch into a strength workout, which picks it up.
    @objc func startLift(_ call: CAPPluginCall) {
        let lift = call.getString("lift") ?? "{}"
        let s = WCSession.default
        if WCSession.isSupported(), s.activationState == .activated, s.isPaired, s.isWatchAppInstalled {
            lastLiftStart = (lift, Date())
            try? pushContext()
            if s.isReachable { s.sendMessage(["cmd": "startLift", "lift": lift], replyHandler: nil, errorHandler: nil) }
        }
        let cfg = HKWorkoutConfiguration()
        cfg.activityType = .traditionalStrengthTraining
        cfg.locationType = .indoor
        health.startWatchApp(with: cfg) { ok, err in
            if let err = err { call.reject(err.localizedDescription); return }
            call.resolve(["ok": ok])
        }
    }

    // liftSync({ state: JSON }) — a strength session running on the phone AND the watch (mirrored): the phone's latest
    // state (every set, weights, what's done, the rest timer). Sent as a message when the watch is reachable, and
    // always kept in the application context so a watch that was out of reach catches up when it wakes.
    @objc func liftSync(_ call: CAPPluginCall) {
        let state = call.getString("state") ?? "{}"
        let s = WCSession.default
        guard WCSession.isSupported(), s.activationState == .activated, s.isPaired, s.isWatchAppInstalled else { call.resolve(["sent": false]); return }
        if s.isReachable { s.sendMessage(["cmd": "liftSync", "state": state], replyHandler: nil, errorHandler: nil) }
        lastLiftSync = (state, Date(), state.contains("\"ended\":true"))
        try? pushContext()
        call.resolve(["sent": true])
    }

    // runControl({ cmd: 'pause' | 'resume' | 'start' }) — the Run tab's live card driving a run on the watch
    // (Start = past the watch's Stryd check). Only while the watch is in reach: a late pause would be wrong.
    @objc func runControl(_ call: CAPPluginCall) {
        let map = ["pause": "runPause", "resume": "runResume", "start": "runStart"]
        guard let cmd = map[call.getString("cmd") ?? ""] else { call.reject("Unknown command"); return }
        let s = WCSession.default
        guard WCSession.isSupported(), s.activationState == .activated, s.isReachable else { call.resolve(["sent": false]); return }
        s.sendMessage(["cmd": cmd], replyHandler: nil, errorHandler: nil)
        call.resolve(["sent": true])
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
    // A run's second-by-second record (file transfer) → JS as {runTrack: JSON}, kept until the page listens. The file
    // is deleted when this returns, so it's read here.
    public func session(_ session: WCSession, didReceive file: WCSessionFile) {
        guard (file.metadata?["kind"] as? String) == "runTrack", let json = try? String(contentsOf: file.fileURL, encoding: .utf8) else { return }
        notifyListeners("info", data: ["runTrack": json], retainUntilConsumed: true)
    }
    public func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        // Kept until Forge's page listens (a swim result can arrive before the page has loaded).
        notifyListeners("info", data: userInfo, retainUntilConsumed: true)
    }
}
