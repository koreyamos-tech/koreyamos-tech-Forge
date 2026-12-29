// What the phone tells the watch (CP, FTP, run workouts, today's run), kept between launches,
// plus Forge's run power zones (Stryd-style, % of Critical Power).
import Foundation
import SwiftUI

struct Step: Codable, Hashable {
    let d: Double        // seconds
    let p: Double        // fraction of CP at the start
    let p2: Double       // fraction of CP at the end (ramps)
    let label: String
}

struct RunWorkout: Codable, Identifiable, Hashable {
    let id: String
    let name: String
    let cat: String
    let desc: String
    let mins: Int
    let steps: [Step]
}

// A pool swim from Forge: lengths of one stroke (k = free / breast / side, m = metres or yards — the pool's unit)
// or a timed rest (k = rest, s = seconds).
struct SwimStep: Codable, Hashable {
    let k: String
    let m: Double
    let s: Double
    let label: String
    let note: String
    var isRest: Bool { k == "rest" }
}

struct SwimWorkout: Codable, Identifiable, Hashable {
    let id: String
    let name: String
    let level: Int
    let mins: Int
    let meters: Double
    let desc: String
    let steps: [SwimStep]
}

// A strength workout from Forge: the exercises, then every set in order with its default weight/reps and the rest after it.
struct LiftExercise: Codable, Hashable {
    let id: String
    let name: String
    let unit: String       // "lb", "lb each" (dumbbells), "+lb" (added to bodyweight)
    let step: Double       // weight jump for − / +
    let bw: Bool           // bodyweight only: no weight to set
    let timed: Bool        // reps are seconds
    let lo: Int?
    let hi: Int?
    let cue: String?
    // Progress (from the phone's history): last session's top set ("185×5"), its best estimated max and the best
    // ever, and the bodyweight part of the load (bodyweight lifts) — the overview compares today's sets with them.
    var prev: String? = nil
    var prevE1: Double? = nil
    var bestE1: Double? = nil
    var base: Double? = nil
    // For the next set (NextSet.swift): reps left the plan wants, first time on this lift, bodyweight part of a loaded
    // bodyweight lift, the weights there are; ask false = jumps, nothing to ask after a set.
    var rir: Int? = nil
    var ask: Bool? = nil
    var fresh: Bool? = nil
    var body: Double? = nil
    var wMin: Double? = nil
    var wMax: Double? = nil
    var wList: [Double]? = nil
    var weights: NextSet.Weights { NextSet.Weights(step: step, min: wMin ?? 0, max: wMax ?? .infinity, list: wList ?? []) }
}

struct LiftSet: Codable, Hashable {
    let e: Int             // index into exercises
    var w: Double
    var reps: Int
    let rest: Int          // seconds of rest after this set
    let warm: Bool?
    var ref: String? = nil       // mirrored sessions: the phone's id for this set ("block.item.set", warm-ups "…w0")
    var d: LiftSetDone? = nil    // mirrored sessions: already done (on the phone or here)
    var isWarm: Bool { warm ?? false }
}
// a = answered (phone), not the default "right"; left = reps left (0–3, 3 = 3+); goal = the plan, when he couldn't do it all.
struct LiftSetDone: Codable, Hashable { let w: Double; let reps: Int; let rating: String?; var a: Bool? = nil; var left: Int? = nil; var goal: Int? = nil }

struct LiftWorkout: Codable, Identifiable, Hashable {
    let id: String
    let name: String
    let mins: Int
    let exercises: [LiftExercise]
    var sets: [LiftSet]
    var mirror: Bool? = nil      // started on the phone: both screens show the same session, live
    var restEnd: Double? = nil   // mirrored: the phone's rest timer (ms since 1970)
    var ended: Bool? = nil       // mirrored: finished on the phone
    var discard: Bool? = nil     // mirrored: discarded on the phone (nothing logged) — not saved to Apple Health either
    var next: String? = nil      // mirrored: the set the phone shows as current (its open block)
    var n: Double? = nil         // mirrored: when the phone wrote this state (ms), so an older one changes nothing
    var last: String? = nil      // mirrored: the newest set done on either screen (the one a rating is for)
}

struct ForgeContext: Codable {
    var cp: Double = 280
    var ftp: Double = 250
    var today: String? = nil
    var workouts: [RunWorkout] = []
    var swims: [SwimWorkout]? = nil
    var todaySwim: String? = nil
    var swimLevel: Int? = nil
    var lift: LiftWorkout? = nil
    // The next 7 days from the phone ("YYYY-MM-DD" → workout id), so the watch picks today's run or swim by its own
    // date even when the phone app hasn't been opened for days (Korey: the watch must start a run without the phone).
    var todayDate: String? = nil
    var days: [String: String]? = nil
    var swimDays: [String: String]? = nil
    var race: RacePlan? = nil      // the race with his goal (Race tab), for the race pacer
}

// Local calendar date as the phone writes it ("YYYY-MM-DD").
func localDay(_ d: Date = Date()) -> String {
    let c = Calendar.current.dateComponents([.year, .month, .day], from: d)
    return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
}

// Pool length, picked on the watch before a swim and remembered.
enum Pool: String, CaseIterable, Identifiable {
    case m25 = "25m", yd25 = "25yd", m50 = "50m"
    var id: String { rawValue }
    var length: Double { self == .m50 ? 50 : 25 }
    var yards: Bool { self == .yd25 }
    var unit: String { yards ? "yd" : "m" }
    var label: String { self == .m25 ? "25 m" : self == .yd25 ? "25 yd" : "50 m" }
}

final class ContextStore: ObservableObject {
    static let shared = ContextStore()
    private let key = "forge.context"
    @Published private(set) var ctx: ForgeContext
    @Published private(set) var fromPhone: Bool

    init() {
        if let data = UserDefaults.standard.data(forKey: key), let c = try? JSONDecoder().decode(ForgeContext.self, from: data) {
            ctx = c; fromPhone = true
        } else {
            ctx = ForgeContext(); fromPhone = false
        }
    }

    func update(json: String) {
        guard let data = json.data(using: .utf8), let c = try? JSONDecoder().decode(ForgeContext.self, from: data) else { return }
        UserDefaults.standard.set(data, forKey: key)
        DispatchQueue.main.async { self.ctx = c; self.fromPhone = true }
    }

    // Today's ids: from the 7-day plan by the watch's own date; the phone's single "today" only counts on the day it was sent.
    var todayRunId: String? {
        let d = localDay()
        if let days = ctx.days { return days[d] }
        return ctx.todayDate == nil || ctx.todayDate == d ? ctx.today : nil
    }
    var todaySwimId: String? {
        let d = localDay()
        if let days = ctx.swimDays { return days[d] }
        return ctx.todayDate == nil || ctx.todayDate == d ? ctx.todaySwim : nil
    }

    var todaySwim: SwimWorkout? {
        guard let id = todaySwimId else { return nil }
        return ctx.swims?.first { $0.id == id }
    }

    var todayWorkout: RunWorkout? {
        guard let id = todayRunId else { return nil }
        return ctx.workouts.first { $0.id == id }
    }

    // Today's strength: only on the day it was sent for (a night shift's until 4 in the morning).
    var todayLift: LiftWorkout? {
        guard let d = ctx.todayDate else { return ctx.lift }
        return d == localDay() || d == localDay(Date().addingTimeInterval(-4 * 3600)) ? ctx.lift : nil
    }
    var liftDoneToday: Bool { UserDefaults.standard.string(forKey: "forge.liftDoneDay") == localDay() }
    func noteLiftDone() {
        UserDefaults.standard.set(localDay(), forKey: "forge.liftDoneDay")
        DispatchQueue.main.async { self.objectWillChange.send() }
    }

    // A run of 10 min or more finished on the watch today (so the home shows today's run as done).
    var runDoneToday: Bool { UserDefaults.standard.string(forKey: "forge.runDoneDay") == localDay() }
    func noteRunDone() {
        UserDefaults.standard.set(localDay(), forKey: "forge.runDoneDay")
        DispatchQueue.main.async { self.objectWillChange.send() }
    }
    // How old the phone's plan is, in days (0 = sent today), for the home screen hint.
    var planAgeDays: Int? {
        guard let s = ctx.todayDate else { return nil }
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; f.timeZone = .current
        guard let d = f.date(from: s) else { return nil }
        return Calendar.current.dateComponents([.day], from: d, to: Calendar.current.startOfDay(for: Date())).day
    }
}

struct Zone {
    let n: Int
    let name: String
    let color: Color
}

enum Zones {
    // Same bands as Forge's run zones (js/workouts.js zoneColor): Easy < 80 % CP, Moderate < 90, Threshold < 100,
    // Interval < 115, Repetition above.
    static func of(_ pct: Double) -> Zone {
        if pct < 0.80 { return Zone(n: 1, name: "Easy", color: Color(red: 0.42, green: 0.50, blue: 0.53)) }
        if pct < 0.90 { return Zone(n: 2, name: "Moderate", color: Color(red: 0.53, green: 0.63, blue: 0.66)) }
        if pct < 1.00 { return Zone(n: 3, name: "Threshold", color: Color(red: 0.66, green: 0.78, blue: 0.82)) }
        if pct < 1.15 { return Zone(n: 4, name: "Interval", color: Color(red: 0.796, green: 0.937, blue: 0.973)) }
        return Zone(n: 5, name: "Repetition", color: Color.white)
    }
}

// A workout turned into watts for this CP, with start times.
struct LiveStep {
    let start: Double
    let d: Double
    let from: Double
    let to: Double
    let pct: Double
    let label: String
    func target(at t: Double) -> Double {
        let f = d > 0 ? min(1, max(0, (t - start) / d)) : 0
        return from + (to - from) * f
    }
}

func compile(_ w: RunWorkout, cp: Double) -> [LiveStep] {
    var t = 0.0
    return w.steps.map { s in
        defer { t += s.d }
        return LiveStep(start: t, d: s.d, from: (s.p * cp).rounded(), to: (s.p2 * cp).rounded(), pct: s.p, label: s.label)
    }
}

func fmtTime(_ s: Double) -> String {
    let x = max(0, Int(s.rounded()))
    let h = x / 3600, m = (x % 3600) / 60, sec = x % 60
    return h > 0 ? String(format: "%d:%02d:%02d", h, m, sec) : String(format: "%d:%02d", m, sec)
}

// Seconds per mile from metres per second.
func fmtPace(_ v: Double?) -> String {
    guard let v = v, v > 0.5 else { return "--" }
    return fmtTime(1609.344 / v)
}

func fmtMiles(_ m: Double) -> String { String(format: "%.2f", m / 1609.344) }

func fmtSwimPace(_ secsPer100: Double?) -> String {
    guard let v = secsPer100, v.isFinite, v > 30, v < 900 else { return "--" }
    return fmtTime(v)
}
