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
        CAPPluginMethod(name: "pending", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ack", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "askWatch", returnType: CAPPluginReturnPromise),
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

    // MARK: finished workouts, kept until the page has them
    // Korey, Dec 25 2026: "Forge isn't syncing my run from watch to app". The event to the page was the only copy on the
    // phone: with the app asleep iOS can stop the page, and the result was gone until the watch sent it again. Now every
    // result is written to disk first; the page takes them (`pending`) whenever it opens and says which it has (`ack`).
    private let keys = ["runDone", "gymDone", "swimDone", "runTrack"]
    private func heldDir() -> URL? {
        guard let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else { return nil }
        let d = base.appendingPathComponent("forge-watch-held", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }
    // Same id as infoId in native-watch.js (kind:at in ms, ":f" for a strength feel answer), as a file name.
    private func heldName(_ key: String, _ json: String) -> String? {
        guard keys.contains(key), let d = json.data(using: .utf8), let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any],
              let at = (o["at"] as? NSNumber)?.doubleValue else { return nil }
        return "\(key)_\(Int64(at.rounded()))" + ((o["feelOnly"] as? Bool) == true ? "_f" : "") + ".json"
    }
    @discardableResult private func hold(_ info: [String: Any]) -> Bool {
        guard let dir = heldDir() else { return false }
        var ok = true, any = false
        for (k, v) in info {
            guard let json = v as? String, let name = heldName(k, json), let d = json.data(using: .utf8) else { continue }
            any = true
            do { try d.write(to: dir.appendingPathComponent(name), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]) } catch { ok = false }
        }
        return any && ok
    }
    // pending() → { items: [{ runDone: JSON }, …] }, oldest first (a run's second-by-second record after the results).
    @objc func pending(_ call: CAPPluginCall) {
        var items: [[String: Any]] = []
        if let dir = heldDir(), let files = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey]) {
            let old = Date().addingTimeInterval(-14 * 86400)
            for f in files.sorted(by: { ($0.lastPathComponent.hasPrefix("runTrack") ? 1 : 0, $0.lastPathComponent) < ($1.lastPathComponent.hasPrefix("runTrack") ? 1 : 0, $1.lastPathComponent) }) {
                if let t = try? f.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate, t < old { try? FileManager.default.removeItem(at: f); continue }
                let key = f.lastPathComponent.components(separatedBy: "_")[0]
                if keys.contains(key), let json = try? String(contentsOf: f, encoding: .utf8) { items.append([key: json]) }
            }
        }
        call.resolve(["items": items])
    }
    // ack({ ids: ['runDone:1798…', …] }): the page has them.
    @objc func ack(_ call: CAPPluginCall) {
        if let dir = heldDir() {
            for id in call.getArray("ids", String.self) ?? [] {
                let name = id.replacingOccurrences(of: ":", with: "_")
                guard name.range(of: "^[A-Za-z0-9_]+$", options: .regularExpression) != nil else { continue }
                try? FileManager.default.removeItem(at: dir.appendingPathComponent(name + ".json"))
            }
        }
        call.resolve()
    }
    // askWatch(): Forge was opened — a watch in reach sends what it still has.
    @objc func askWatch(_ call: CAPPluginCall) {
        let s = WCSession.default
        guard WCSession.isSupported(), s.activationState == .activated, s.isReachable else { call.resolve(["sent": false]); return }
        s.sendMessage(["cmd": "resend"], replyHandler: nil, errorHandler: nil)
        call.resolve(["sent": true])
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
    // A finished workout sent directly, with an answer: "ok" once it's on this phone's disk (the watch can stop then).
    public func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
        guard let info = message["info"] as? [String: Any] else { notifyListeners("live", data: message); replyHandler([:]); return }
        replyHandler(["ok": hold(info)])
        notifyListeners("info", data: info, retainUntilConsumed: true)
    }
    // A run's second-by-second record (file transfer) → JS as {runTrack: JSON}, kept until the page listens. The file
    // is deleted when this returns, so it's read here.
    public func session(_ session: WCSession, didReceive file: WCSessionFile) {
        guard (file.metadata?["kind"] as? String) == "runTrack", let json = try? String(contentsOf: file.fileURL, encoding: .utf8) else { return }
        hold(["runTrack": json])
        notifyListeners("info", data: ["runTrack": json], retainUntilConsumed: true)
    }
    public func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        hold(userInfo)
        // Kept until Forge's page listens (a swim result can arrive before the page has loaded).
        notifyListeners("info", data: userInfo, retainUntilConsumed: true)
    }
}
