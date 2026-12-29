// The watch end of the Forge link (WatchConnectivity): receives CP + workouts from the phone,
// sends live heart rate (and run power) to the phone once a second while the phone app is open.
import Foundation
import WatchConnectivity

final class PhoneLink: NSObject, WCSessionDelegate, ObservableObject {
    static let shared = PhoneLink()
    @Published var reachable = false
    @Published var waiting = 0     // finished workouts the phone hasn't confirmed yet (watch home)
    @Published var problem: String?   // why the last try failed (shown with them)
    var onStopRide: (() -> Void)?

    // A run the phone asked for (Run tab → Treadmill/Outdoor on the watch). Arrives in the application context and,
    // when the watch app is already open, as a message too; each request is used once (by its timestamp).
    struct StartRequest: Decodable { let at: Double; let outdoor: Bool; let workout: RunWorkout?; var race: RacePlan? = nil }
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
        DispatchQueue.main.async {
            // The phone hands over its last state with everything it sends (each time Forge opens there): one that was taken in
            // already would undo a weight or a rest changed here since.
            let wm = WorkoutManager.shared, again = json == self.lastLiftJson && wm.mode == .lift && wm.lift?.id == w.id
            self.lastLiftState = w; self.lastLiftJson = json
            if !again { wm.applyLiftState(w) }
        }
    }

    // Set done / weight changed / rating on the watch → the phone, in order. Queued while the phone is out of reach
    // (in the locker) and sent when it's back, so nothing entered on the watch is lost.
    private var lastLiftJson = ""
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
        return fresh(r.at) ? r.lift : nil
    }

    // Main thread only.
    func takeStart() -> StartRequest? {
        guard let r = pending else { return nil }
        pending = nil; usedAt = r.at
        UserDefaults.standard.set(r.at, forKey: "forge.startUsedAt")
        return fresh(r.at) ? r : nil
    }
    // A request that came after the watch had stopped waiting for it must not start the next workout instead.
    private func fresh(_ at: Double) -> Bool { Date().timeIntervalSince1970 * 1000 - at < 120_000 }

    func start() {
        seedFromRunHistory()
        #if DEBUG
        // Simulator tests only: a finished run, as at the end of a real one.
        if ProcessInfo.processInfo.arguments.contains("-demoOut") {
            let at = (Date().timeIntervalSince1970 * 1000).rounded()
            sendInfo(["runDone": "{\"at\":\(at),\"start\":\(at - 1_800_000),\"name\":\"Easy run 30 min\",\"secs\":1800,\"miles\":2.4,\"avgPower\":150,\"avgHr\":128,\"outdoor\":false}"])
        }
        #endif
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
        Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { [weak self] _ in self?.pushOutbox() }
    }

    func send(_ msg: [String: Any]) {
        let s = WCSession.default
        guard s.activationState == .activated, s.isReachable else { return }
        s.sendMessage(msg, replyHandler: nil, errorHandler: nil)
    }

    // Delivered even when the phone app isn't open (queued by WatchConnectivity), exactly once.
    // Every finished workout is also kept in the outbox (14 days) until the phone lists it as received (`got` in
    // the context it sends); anything missing is sent again. Dec 2026: a run and a strength session done on the watch
    // alone never reached the phone (the phone handed them to the wrong listener) — this way nothing is lost for good.
    func sendInfo(_ info: [String: Any]) {
        DispatchQueue.main.async {
            let s = WCSession.default
            // Not queued with the system now (link still starting): due at once, not in 10 minutes.
            for (k, v) in info { if let json = v as? String { self.keep(k, json, queued: s.activationState == .activated) } }
            if s.activationState == .activated { s.transferUserInfo(info) }
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.pushOutbox(force: true) }
        }
    }

    // MARK: run tracks (second-by-second files for the Strava upload)
    // Sent with transferFile and kept (7 days) until the phone lists "runTrack:<at>" in `got`; sent again if missing.
    struct TrackItem: Codable { let id: String; let file: String; let at: Double; let t: Double; var sentAt: Double; var tries: Int }
    private let trackKey = "forge.tracks.v1"
    private func tracks() -> [TrackItem] {
        guard let d = UserDefaults.standard.data(forKey: trackKey), let a = try? JSONDecoder().decode([TrackItem].self, from: d) else { return [] }
        return a
    }
    private func trackURL(_ file: String) -> URL? {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first?.appendingPathComponent("tracks").appendingPathComponent(file)
    }
    private func saveTracks(_ a: [TrackItem]) {
        let cut = Date().timeIntervalSince1970 - 7 * 86400
        let keep = Array(a.filter { $0.t >= cut }.suffix(20))
        for x in a where !keep.contains(where: { $0.id == x.id }) { if let u = trackURL(x.file) { try? FileManager.default.removeItem(at: u) } }
        if let d = try? JSONEncoder().encode(keep) { UserDefaults.standard.set(d, forKey: trackKey) }
    }
    func sendTrack(url: URL, at: Double) {
        DispatchQueue.main.async {
            let now = Date().timeIntervalSince1970
            var a = self.tracks()
            let id = "runTrack:\(Int64(at.rounded()))"
            guard !a.contains(where: { $0.id == id }) else { return }
            a.append(TrackItem(id: id, file: url.lastPathComponent, at: at, t: now, sentAt: now, tries: 1))
            self.saveTracks(a)
            let s = WCSession.default
            if s.activationState == .activated { s.transferFile(url, metadata: ["kind": "runTrack", "at": at]) }
        }
    }
    private func reconcileTracks(_ have: Set<String>) {
        let now = Date().timeIntervalSince1970
        var a = tracks()
        for x in a where have.contains(x.id) { if let u = trackURL(x.file) { try? FileManager.default.removeItem(at: u) } }
        a = a.filter { !have.contains($0.id) }
        let s = WCSession.default
        if s.activationState == .activated {
            let queued = Set(s.outstandingFileTransfers.map { $0.file.fileURL.lastPathComponent })
            for i in a.indices where now - a[i].t > 180 && now - a[i].sentAt > 600 && a[i].tries < 6 && !queued.contains(a[i].file) {
                guard let u = trackURL(a[i].file), FileManager.default.fileExists(atPath: u.path) else { continue }
                s.transferFile(u, metadata: ["kind": "runTrack", "at": a[i].at])
                a[i].sentAt = now; a[i].tries += 1
            }
        }
        saveTracks(a)
    }

    // MARK: outbox
    // held = the phone answered that it has it on its disk: not sent again (it leaves the outbox once the page has it, `got`).
    struct OutItem: Codable { let id: String; let key: String; let json: String; let t: Double; var sentAt: Double; var held: Bool? = nil }
    private var pushedAt: [String: Double] = [:], failed: [String: Int] = [:]
    private let outKey = "forge.outbox.v1"
    private func outbox() -> [OutItem] {
        guard let d = UserDefaults.standard.data(forKey: outKey), let a = try? JSONDecoder().decode([OutItem].self, from: d) else { return [] }
        return a
    }
    #if DEBUG
    func demoState(_ json: String) { parseLiftState(json) }
    func demoOut() -> String { outbox().map { $0.id }.joined(separator: ",") }
    #endif
    private func saveOut(_ a: [OutItem]) {
        let cut = Date().timeIntervalSince1970 - 14 * 86400
        if let d = try? JSONEncoder().encode(Array(a.filter { $0.t >= cut }.suffix(60))) { UserDefaults.standard.set(d, forKey: outKey) }
    }
    // Same id the phone gives it (infoId in native-watch.js): kind:at in ms, ":f" for a strength feel answer.
    static func outId(_ key: String, _ json: String) -> String? {
        guard let d = json.data(using: .utf8), let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any],
              let at = (o["at"] as? NSNumber)?.doubleValue else { return nil }
        return "\(key):\(Int64(at.rounded()))" + ((o["feelOnly"] as? Bool) == true ? ":f" : "")
    }
    private func keep(_ key: String, _ json: String, queued: Bool) {
        guard ["runDone", "gymDone", "swimDone"].contains(key), let id = PhoneLink.outId(key, json) else { return }
        var a = outbox()
        guard !a.contains(where: { $0.id == id }) else { return }
        let now = Date().timeIntervalSince1970
        a.append(OutItem(id: id, key: key, json: json, t: now, sentAt: queued ? now : 0))
        saveOut(a)
    }
    /// Sends what the phone hasn't confirmed straight to it (a message wakes Forge on the iPhone), with an answer — besides
    /// the queued transfer, which can sit for long. On finishing a workout, when the phone comes into reach, when Forge opens
    /// on either device, every 30 s while it's open, and from the watch home's button.
    func pushOutbox(force: Bool = false) {
        DispatchQueue.main.async {
            let s = WCSession.default, now = Date().timeIntervalSince1970
            let a = self.outbox().filter { $0.held != true }
            let n = a.filter { now - $0.t > 45 && !$0.id.hasSuffix(":f") }.count      // workouts, not the effort answers that follow them
            if self.waiting != n { self.waiting = n }
            if a.isEmpty { self.problem = nil }
            guard s.activationState == .activated, !a.isEmpty else { return }
            // The queued transfer failed, or its 10 minutes are up without a word from the phone: queued again.
            let queued = Set(s.outstandingUserInfoTransfers.flatMap { tr in tr.userInfo.values.compactMap { $0 as? String } })
            var all = self.outbox(), requeued = false
            for i in all.indices where all[i].held != true && now - all[i].sentAt > 600 && !queued.contains(all[i].json) {
                s.transferUserInfo([all[i].key: all[i].json]); all[i].sentAt = now; requeued = true
            }
            if requeued { self.saveOut(all) }
            guard s.isReachable else { return }
            // A message can go unanswered for minutes (the phone's app starting up), so an earlier try never blocks the next.
            for x in a where now - (self.pushedAt[x.id] ?? 0) > (force ? 3 : 25) {
                self.pushedAt[x.id] = now
                s.sendMessage(["info": [x.key: x.json]], replyHandler: { r in
                    DispatchQueue.main.async {
                        guard r["ok"] as? Bool == true else { return }
                        self.problem = nil
                        var b = self.outbox()
                        if let i = b.firstIndex(where: { $0.id == x.id }) { b[i].held = true; self.saveOut(b) }
                        self.waiting = b.filter { $0.held != true && now - $0.t > 45 && !$0.id.hasSuffix(":f") }.count
                    }
                }, errorHandler: { e in DispatchQueue.main.async { self.problem = e.localizedDescription } })      // tried again in 30 s
            }
            self.reconcileTracks([])
        }
    }
    // The phone's context lists what it has received: drop those, send again what's missing (not in the first 3 min,
    // at most every 10 min each, and not while the same one is still queued).
    private func reconcile(ctxJson: String) {
        guard let d = ctxJson.data(using: .utf8), let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any],
              let got = o["got"] as? [String] else { return }   // an older phone app sends no list: leave it
        DispatchQueue.main.async {
            let have = Set(got), now = Date().timeIntervalSince1970
            let s = WCSession.default
            let before = self.outbox()
            var a = before.filter { !have.contains($0.id) }
            if a.count < before.count { self.problem = nil }      // something got through
            if s.activationState == .activated {
                let queued = Set(s.outstandingUserInfoTransfers.flatMap { tr in tr.userInfo.values.compactMap { $0 as? String } })
                for i in a.indices where a[i].held != true && now - a[i].t > 180 && now - a[i].sentAt > 600 && !queued.contains(a[i].json) {
                    s.transferUserInfo([a[i].key: a[i].json])
                    a[i].sentAt = now
                }
            }
            self.saveOut(a)
            self.reconcileTracks(have)
            self.pushOutbox()
        }
    }
    // Once, on the first start of this version (again in Dec 2026: a phone with full storage could say it had a run it then
    // lost): the runs of the last 4 days from the watch's own run record go into
    // the outbox, so a run lost before the outbox existed still reaches the phone (it skips one it already has).
    private func seedFromRunHistory() {
        let flag = "forge.outboxSeeded.v2"
        guard !UserDefaults.standard.bool(forKey: flag) else { return }
        UserDefaults.standard.set(true, forKey: flag)
        let now = Date().timeIntervalSince1970
        var a = outbox()
        for e in RunHistory.all() where now - e.t < 4 * 86400 {
            var d: [String: Any] = ["at": (e.t * 1000).rounded(), "start": ((e.t - e.secs) * 1000).rounded(), "name": e.name ?? "Watch run",
                                    "secs": Int(e.secs.rounded()), "miles": (e.miles * 100).rounded() / 100, "recovered": true]
            if let w = e.w { d["avgPower"] = w }
            if let h = e.hr { d["avgHr"] = h }
            if let v = e.id { d["workoutId"] = v }
            guard let data = try? JSONSerialization.data(withJSONObject: d), let json = String(data: data, encoding: .utf8),
                  let id = PhoneLink.outId("runDone", json), !a.contains(where: { $0.id == id }) else { continue }
            a.append(OutItem(id: id, key: "runDone", json: json, t: now - 3600, sentAt: 0))
        }
        saveOut(a)
    }

    private func load(_ c: [String: Any]) {
        if let json = c["ctx"] as? String { ContextStore.shared.update(json: json); reconcile(ctxJson: json) }
        if let st = c["start"] as? String { parseStart(st) }
        if let l = c["liftStart"] as? String { parseLift(l) }
        if let st = c["liftSync"] as? String { parseLiftState(st) }
    }

    private func handle(_ m: [String: Any]) {
        if m["cmd"] as? String == "resend" { pushOutbox(force: true) }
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
        pushOutbox(force: true)
    }
    func sessionReachabilityDidChange(_ session: WCSession) {
        DispatchQueue.main.async { self.reachable = session.isReachable }
        if session.isReachable { flushLive(); pushOutbox(force: true) }
    }
    // A queued transfer ended. With an error it never got there (nobody noticed before): queued again after 30 s, 1 min,
    // 2 min … at most every 10 minutes.
    func session(_ session: WCSession, didFinish userInfoTransfer: WCSessionUserInfoTransfer, error: Error?) {
        guard let error = error else { return }
        let jsons = userInfoTransfer.userInfo.values.compactMap { $0 as? String }
        DispatchQueue.main.async {
            self.problem = error.localizedDescription
            var a = self.outbox(); let now = Date().timeIntervalSince1970
            for i in a.indices where jsons.contains(a[i].json) {
                let n = self.failed[a[i].id] ?? 0; self.failed[a[i].id] = n + 1
                a[i].sentAt = now - 600 + min(600, 30 * pow(2, Double(min(n, 5))))
            }
            self.saveOut(a)
        }
    }
    func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) { load(applicationContext) }
    func session(_ session: WCSession, didReceiveMessage message: [String: Any]) { handle(message) }
    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) { handle(userInfo) }
}
