// The workout in progress, kept on the watch's disk (Korey, Dec 28 2026: "Fix the watch issue" — a crash in the middle of a
// workout lost all of it). Written every 5 s and after every set; a run's second-by-second record is added to a second
// file. When Forge starts and finds one, WorkoutManager.recover picks the workout up, or saves what was done.
import Foundation

struct SavedWorkout: Codable {
    var v = 1
    var mode = "run"                    // run | swim | lift | ride
    var start = Date()                  // when it started: one workout, one start
    var at = Date()                     // when this was written
    var elapsed = 0.0
    var paused = false
    var outdoor = false
    var kcal: Int? = nil
    var hrSum = 0.0, hrN = 0, hrMax = 0
    var finishedPlan = false
    // Run
    var workout: RunWorkout? = nil
    var cp: Double? = nil               // the CP its watts were worked out with
    var distance = 0.0, builderDistance = 0.0, strydDistance = 0.0, podSpeed = 0.0
    var podTotal: Double? = nil, podDist = 0.0, podAt = Date.distantPast, gapSinceBase = false
    var strydHealth = false, healthDist = 0.0, healthAt = Date()
    var powerSum = 0.0, powerN = 0, inZone = 0.0, work = 0.0, under = 0.0, over = 0.0
    var hrStats = HrStats(), pod = StrydStats()
    // Race
    var race: RacePlan? = nil
    var marks: [[Double]] = []          // [race clock, metres]: markers tapped
    var raceMark = 0, raceMarkT = 0.0, raceBest = 0.0, raceBestAt = 0.0, raceMoveD = 0.0, raceMoveT = 0.0, outOfReach = 0.0
    var raceDoneD: Double? = nil, raceFinish: Double? = nil
    var saidReach = false, saidLast = false, saidEnd = false, saidDone = false
    // A run that is over and waits for ✓ or the bin
    var summary: RunSummary? = nil
    var autoSaveAt: Date? = nil
    // Swim
    var swim: SwimWorkout? = nil
    var pool = "25m", swimIdx = 0, swimDist = 0.0, swimStepStartT = 0.0, swimStepStartDist = 0.0
    // Strength
    var lift: LiftWorkout? = nil
    var liftSets: [LiftSet] = [], liftIdx = 0, liftDone: [DoneSet] = []
    var restEnd: Date? = nil, restFor = 0.0, answered: [String] = [], lastRef: String? = nil
    // Heart rate for the phone
    var feedSaves = false, feedLabel = "RIDE HR"
}

/// The files. Called from the main thread; the disk work is done one after the other on its own queue.
enum LiveFile {
    private static let q = DispatchQueue(label: "forge.live")
    private static var current: Date?       // the workout the files belong to
    static let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("live")
    private static let state = dir.appendingPathComponent("workout.json"), rows = dir.appendingPathComponent("rows.txt"), tries = dir.appendingPathComponent("tries")
    private static let closedKey = "forge.live.closed"

    static func save(_ w: SavedWorkout, add: [[Double]]) {
        let fresh = current != w.start
        current = w.start
        let enc = JSONEncoder()
        enc.nonConformingFloatEncodingStrategy = .convertToString(positiveInfinity: "inf", negativeInfinity: "-inf", nan: "nan")
        guard let d = try? enc.encode(w) else { return }
        q.async {
            let fm = FileManager.default
            if fresh { try? fm.removeItem(at: dir) }
            try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
            // The record first: a state on disk never speaks of seconds that aren't there.
            if !add.isEmpty, let text = lines(add).data(using: .utf8) {
                if let h = try? FileHandle(forWritingTo: rows) { _ = try? h.seekToEnd(); try? h.write(contentsOf: text); try? h.close() }
                else { try? text.write(to: rows, options: .atomic) }
            }
            try? d.write(to: state, options: .atomic)
        }
    }
    private static func lines(_ a: [[Double]]) -> String { a.map { $0.map { "\($0)" }.joined(separator: ",") + "\n" }.joined() }

    /// This workout is over and handed on (or thrown away). A newer one's files are left alone.
    static func clear(_ start: Date) {
        UserDefaults.standard.set(start.timeIntervalSince1970, forKey: closedKey)
        guard current == nil || current == start else { return }
        current = nil
        q.sync { try? FileManager.default.removeItem(at: dir) }
    }
    static func closed(_ start: Date) -> Bool { abs(UserDefaults.standard.double(forKey: closedKey) - start.timeIntervalSince1970) < 0.01 }

    static var there: Bool { FileManager.default.fileExists(atPath: state.path) }
    /// The workout on disk and its record, up to the last whole second (a line cut off by the crash is dropped).
    static func load() -> (SavedWorkout, [[Double]])? {
        let dec = JSONDecoder()
        dec.nonConformingFloatDecodingStrategy = .convertFromString(positiveInfinity: "inf", negativeInfinity: "-inf", nan: "nan")
        guard let d = try? Data(contentsOf: state), let w = try? dec.decode(SavedWorkout.self, from: d) else { return nil }
        var out: [[Double]] = []
        if let text = try? String(contentsOf: rows, encoding: .utf8) {
            for l in text.split(separator: "\n") {
                let r = l.split(separator: ",").compactMap { Double($0) }
                guard r.count == 6 || r.count == 9, r.allSatisfy(\.isFinite), r[0] > (out.last?[0] ?? -1), r[1] >= (out.last?[1] ?? 0) else { continue }
                out.append(r)
            }
        }
        return (w, out)
    }
    /// The record written afresh (after a crash: without the cut-off line), from here on added to.
    static func adopt(_ start: Date, rows a: [[Double]]) {
        current = start
        let text = lines(a)
        q.async { try? text.write(to: rows, atomically: true, encoding: .utf8) }
    }

    /// How often this workout has been picked up since it last ran well, this time included. If picking it up is itself what
    /// stops Forge, it must not do so for ever.
    static func tried() -> Int {
        let n = ((try? String(contentsOf: tries, encoding: .utf8)).flatMap { Int($0) } ?? 0) + 1
        try? "\(n)".write(to: tries, atomically: true, encoding: .utf8)
        return n
    }
    static func fine() { q.async { try? FileManager.default.removeItem(at: tries) } }
    /// Put out of the way, not deleted.
    static func setAside() {
        current = nil
        q.sync {
            let fm = FileManager.default, to = dir.deletingLastPathComponent().appendingPathComponent("live-stuck")
            try? fm.removeItem(at: to); try? fm.moveItem(at: dir, to: to)
        }
    }
}
