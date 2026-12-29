// Race pacer: goal → watts, second by second. The same maths as js/racepace.js (keep the two alike; the reasons are
// written there). `bash tests/racepace-parity.sh` on the Mac runs both on the same race and compares every second.
import Foundation

struct RacePlan: Codable, Hashable {
    let name: String
    let dist: Double          // metres
    let goal: Double          // seconds
    let eff: Double           // metres per second per watt, from his steady running
    let cp: Double
    let tau: Double           // W′ as seconds of CP
    var hrMax: Double? = nil
    var date: String? = nil   // race day, yyyy-mm-dd
    var unit: Double? = nil   // the course's markers: 1609.344 (miles) or 1000 (km)
    var rehearsal: Bool? = nil
    var way: String? = nil    // go | steady | safe: how the effort is spread (nil = steady)
    var today: Double? = nil  // the same race at today's fitness, seconds: what a practice is run at (goal looks ahead to race day)
    var at: Double? = nil     // when the phone made this, ms
    var old: Bool { at.map { Date().timeIntervalSince1970 * 1000 - $0 > 7 * 864e5 } ?? false }
}

struct PacerOut {
    var done = false
    var d = 0.0, left = 0.0
    var target = 0, lo = 0, hi = 0
    var state = "hold"        // hold | push | ease
    var proj = 0              // finish time, seconds
    var best = 0              // the best finish still possible
    var gap = 0               // seconds ahead of the plan (+) or behind (−)
    var tank = 1.0            // 0…1 of what's left above CP
    var reach = true          // can the goal still be made?
}

final class RacePacer {
    typealias Shape = [(Double, Double)]
    static let shape: Shape = [(0.1, 0.985), (0.7, 1), (0.9, 1.005), (1, 1.02)]
    static func shapeOf(_ way: String?) -> Shape {      // racepace.js WAYS
        switch way {
        case "go": return [(0.1, 0.995), (0.8, 1), (1, 1.01)]
        case "safe": return [(0.2, 0.97), (0.5, 0.99), (0.8, 1.01), (1, 1.03)]
        default: return shape
        }
    }
    static let band = 0.03, chase = 1.04, prior = 300.0

    static func fraction(_ t: Double) -> Double {      // runcp.js fractionFor
        if t <= 2400 { return 1 }
        let x = log2(t / 2400)
        return 1 - 0.02195 * x - 0.01398 * x * x
    }
    static func power(_ t: Double, _ cp: Double, _ tau: Double) -> Double { cp * (fraction(t) + tau / t) }
    static func best(_ dist: Double, cp: Double, tau: Double, eff: Double) -> Double {
        var t = dist / (cp * eff)
        for _ in 0..<40 { t = dist / (eff * power(t, cp, tau)) }
        return t
    }
    static func clamp(_ v: Double, _ a: Double, _ b: Double) -> Double { max(a, min(b, v)) }
    static func round(_ v: Double) -> Int { v.isFinite ? Int((v + 0.5).rounded(.down)) : 0 }
    static func shapeAt(_ x: Double, _ sh: Shape) -> Double { (sh.first { x < $0.0 } ?? sh[sh.count - 1]).1 }
    static func restNorm(_ x: Double, _ sh: Shape) -> Double {
        var from = clamp(x, 0, 0.999), w = 0.0, t = 0.0
        for (to, f) in sh { if to <= from { continue }; w += to - from; t += (to - from) / f; from = to }
        return t / w
    }
    static func planTime(_ d: Double, _ dist: Double, _ goal: Double, _ sh: Shape) -> Double {
        let x = clamp(d / dist, 0, 1), n = restNorm(0, sh)
        var from = 0.0, t = 0.0
        for (to, f) in sh { if x <= from { break }; t += (min(x, to) - from) / (f * n); from = to }
        return t * goal
    }

    let dist: Double, goal: Double, eff0: Double, cp: Double, tau: Double, hrMax: Double, steady: Bool, open: Double, sh: Shape, over: Double
    private(set) var raw = 0.0, scale = 1.0, baseRaw = 0.0, base = 0.0
    private(set) var t = 0.0
    private var work = 0.0, workT = 0.0, w: Double
    private var cpHeld: Double, held0: Double
    private var recent: [(Double, Double)] = []
    private(set) var target = 0.0
    private(set) var state = "hold"
    private var off = 0.0, offWas = "hold", hot = 0.0, low = 0.0, proj: Double, best = 0.0
    private var blind = 0.0, dWas = 0.0, trail: [(Double, Double)] = []
    private var drops = 0, dropAt = -1e9

    init(dist: Double, goal: Double, eff: Double, cp: Double, tau: Double = 60, hrMax: Double = 0, steady: Bool = false, way: String? = nil) {
        sh = Self.shapeOf(way); over = way != "go" || dist > 25000 ? 0 : dist <= 12000 ? 0.045 : 0.025      // WAYS.go.over
        self.dist = dist; self.goal = goal; eff0 = eff; self.cp = cp; self.tau = tau; self.hrMax = hrMax; self.steady = steady
        open = dist <= 12000 ? 0.6 : dist <= 25000 ? 0.7 : 0.8
        w = tau * cp
        cpHeld = cp * Self.fraction(max(goal, Self.best(dist, cp: cp, tau: tau, eff: eff)))
        held0 = cpHeld
        proj = goal
        target = planW(0)
    }
    convenience init(_ p: RacePlan) { self.init(dist: p.dist, goal: p.goal, eff: p.eff, cp: p.cp, tau: p.tau, hrMax: p.hrMax ?? 0, steady: p.rehearsal == true, way: p.way) }

    var d: Double { min(dist, base + (raw - baseRaw) * scale) }
    var eff: Double {
        guard workT > 60, work > 0 else { return eff0 }
        return Self.clamp((eff0 * Self.prior + (max(0, d - blind) / work) * workT) / (Self.prior + workT), eff0 * 0.88, eff0 * 1.12)
    }
    func planW(_ x: Double) -> Double { (dist / goal / eff) * Self.shapeAt(x, sh) * Self.restNorm(0, sh) }
    private func hold(_ left: Double) -> Double { cpHeld + w / max(left, 60) }

    /// At a course marker: the watch reads a little long or short — corrected from here on. False when he isn't near it.
    @discardableResult func mark(_ m: Double) -> Bool {
        guard near(m) else { return false }
        scale = Self.clamp((m + 1000) / (raw + 1000), 0.95, 1.05)
        base = m; baseRaw = raw; dWas = d; trail = []
        return true
    }
    func near(_ m: Double) -> Bool { m > base && abs(m - d) <= 0.04 * (m - base) + 60 }

    func tick(t now: Double, raw r: Double, p: Double?, hr: Double? = nil) -> PacerOut {
        let dt = Self.clamp(now - t, 0, 5); t = now
        if r > raw { raw = r }
        if let p = p, p > 0, dt > 0 {
            work += p * dt; workT += dt
            let full = tau * cp
            w = p > cpHeld ? max(0, w - (p - cpHeld) * dt) : min(full, w + (cpHeld - p) * ((full - w) / full) * dt)
            recent.append((t, p))
        }
        while let f = recent.first, t - f.0 > 120 { recent.removeFirst() }
        let d = self.d
        if (p ?? 0) <= 0, dt > 0 { blind += max(0, d - dWas) }
        dWas = d
        trail.append((t, d)); while let f = trail.first, t - f.0 > 120 { trail.removeFirst() }
        let x = d / dist, left = max(0, dist - d), eff = self.eff
        if left <= 0 { return out(done: true, left: 0, gap: goal - t) }
        let plan = planW(x), clock = goal - t
        let need = clock > 1 ? (left / clock / eff) * Self.shapeAt(x, sh) * Self.restNorm(x, sh) : Double.infinity
        let can = hold(left / (eff * cpHeld))
        let top = drops > 0 ? can : over > 0 ? max(can * 1.025, min(plan, can * (1 + over))) : x < 0.4 ? can * 1.025 : can
        var aim: Double
        let run = mean(120, 0.8 * target, 60), noPower = recent.isEmpty
        if steady { aim = min(plan, top) }
        else if x >= 0.95 { aim = top }
        else if x < 0.1 { aim = min(plan, top) }
        else if need <= plan { aim = x < open || noPower ? min(plan, max(need, 0.985 * can)) : max(min(plan, can), min(0.985 * can, plan * 1.03)) }
        else { aim = min(need, top, x < 0.8 ? plan * Self.chase : Double.infinity) }
        aim = min(aim, 1.12 * cp)
        if drops >= 2, x < 0.95, let r = run { aim = min(aim, r * 1.03) }
        hot = hrMax > 0 && (hr ?? 0) >= 0.98 * hrMax && x < 0.75 ? hot + dt : 0
        if hot > 120 { aim *= 0.98 }
        let easyNow = 0.8 * target, p10 = mean(10), pace = speed(120), wait = dist <= 6000 ? 180.0 : 240.0
        if state != "push" || x < 0.1 || x >= 0.95 { low = 0 }
        else if (p10 ?? 0) >= easyNow, pace > 0, pace < 0.96 * eff * target { low += dt }
        if low > wait {
            if let m = mean(120, easyNow), m < cpHeld {
                cpHeld -= 0.35 * (cpHeld - m); w *= 0.8
                if t - dropAt > 150 { drops += 1 }
                dropAt = t
            }
            low = wait - 60
        } else if state != "push" { cpHeld += (held0 - cpHeld) * dt / (state == "ease" || drops <= 1 ? 180 : 900) }
        target += Self.clamp(aim - target, -0.25 * dt, 0.25 * dt)
        let sp = p10 != nil ? 0 : speed(60)
        let e = p10 != nil ? (mean(20) ?? target) / target - 1 : (sp > 0 ? sp / (eff * target) - 1 : 0)
        func edge(_ s: String) -> Double { Self.band + (p10 != nil ? 0 : 0.02) + (state == s ? -0.01 : 0.01) }
        let s = e > edge("ease") ? "ease" : e < -edge("push") ? "push" : "hold"
        if s == state || s != offWas { off = 0 } else { off += dt }
        offWas = s
        if off >= 6 || s == "hold" { state = s; if s == "hold" { off = 0 } }
        let now2 = mean(120, 0.8 * target, 30), far = recent.isEmpty ? speed(120) : 0
        let v = now2.map { eff * min($0 / (Self.shapeAt(x, sh) * Self.restNorm(x, sh)), can) } ?? (far > 0 ? far : eff * min(target, can)), pr = t + left / v
        best = t + left / (eff * top)
        proj = t < 60 ? goal : proj + (pr - proj) * min(1, dt / 20)
        return out(done: false, left: left, gap: Self.planTime(d, dist, goal, sh) - t)
    }
    private func mean(_ secs: Double, _ floor: Double = 0, _ least: Double = 1) -> Double? {
        var s = 0.0, n = 0.0
        for (at, p) in recent where t - at < secs && p >= floor { s += p; n += 1 }
        return n >= least ? s / n : nil
    }
    private func speed(_ secs: Double) -> Double {
        guard let a = trail.first(where: { t - $0.0 <= secs }), let b = trail.last, b.0 - a.0 >= 30 else { return 0 }
        return max(0, (b.1 - a.1) / (b.0 - a.0))
    }
    private func out(done: Bool, left: Double, gap: Double) -> PacerOut {
        PacerOut(done: done, d: d, left: left, target: Self.round(target), lo: Self.round(target * (1 - Self.band)), hi: Self.round(target * (1 + Self.band)),
                 state: state, proj: Self.round(done ? t : proj), best: Self.round(done ? t : best), gap: Self.round(gap), tank: w / (tau * cp), reach: done ? gap >= 0 : best <= goal + max(20, 0.006 * goal))
    }
}
