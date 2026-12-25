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
}

struct PacerOut {
    var done = false
    var d = 0.0, left = 0.0
    var target = 0, lo = 0, hi = 0
    var state = "hold"        // hold | push | ease
    var proj = 0              // finish time, seconds
    var gap = 0               // seconds ahead of the plan (+) or behind (−)
    var tank = 1.0            // 0…1 of what's left above CP
    var reach = true          // can the goal still be made?
}

final class RacePacer {
    static let shape: [(Double, Double)] = [(0.1, 0.985), (0.7, 1), (0.9, 1.005), (1, 1.02)]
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
    static func shapeAt(_ x: Double) -> Double { (shape.first { x < $0.0 } ?? shape[shape.count - 1]).1 }
    static func restNorm(_ x: Double) -> Double {
        var from = clamp(x, 0, 0.999), w = 0.0, t = 0.0
        for (to, f) in shape { if to <= from { continue }; w += to - from; t += (to - from) / f; from = to }
        return t / w
    }
    static func planTime(_ d: Double, _ dist: Double, _ goal: Double) -> Double {
        let x = clamp(d / dist, 0, 1), n = restNorm(0)
        var from = 0.0, t = 0.0
        for (to, f) in shape { if x <= from { break }; t += (min(x, to) - from) / (f * n); from = to }
        return t * goal
    }

    let dist: Double, goal: Double, eff0: Double, cp: Double, tau: Double, hrMax: Double
    private(set) var raw = 0.0, scale = 1.0, baseRaw = 0.0, base = 0.0
    private(set) var t = 0.0
    private var work = 0.0, workT = 0.0, w: Double
    private var cpHeld: Double, held0: Double
    private var recent: [(Double, Double)] = []
    private(set) var target = 0.0
    private(set) var state = "hold"
    private var off = 0.0, offWas = "hold", hot = 0.0, low = 0.0, proj: Double

    init(dist: Double, goal: Double, eff: Double, cp: Double, tau: Double = 60, hrMax: Double = 0) {
        self.dist = dist; self.goal = goal; eff0 = eff; self.cp = cp; self.tau = tau; self.hrMax = hrMax
        w = tau * cp
        cpHeld = cp * Self.fraction(max(goal, Self.best(dist, cp: cp, tau: tau, eff: eff)))
        held0 = cpHeld
        proj = goal
        target = planW(0)
    }
    convenience init(_ p: RacePlan) { self.init(dist: p.dist, goal: p.goal, eff: p.eff, cp: p.cp, tau: p.tau, hrMax: p.hrMax ?? 0) }

    var d: Double { min(dist, base + (raw - baseRaw) * scale) }
    var eff: Double {
        guard workT > 60, work > 0 else { return eff0 }
        return Self.clamp((eff0 * Self.prior + (d / work) * workT) / (Self.prior + workT), eff0 * 0.88, eff0 * 1.12)
    }
    func planW(_ x: Double) -> Double { (dist / goal / eff) * Self.shapeAt(x) * Self.restNorm(0) }
    private func hold(_ left: Double) -> Double { cpHeld + w / max(left, 60) }

    /// At a course marker: the watch reads a little long or short — corrected from here on. False when he isn't near it.
    @discardableResult func mark(_ m: Double) -> Bool {
        let seen = raw - baseRaw, was = d
        guard m > base, abs(m - was) <= 0.06 * m + 60 else { return false }
        if seen > 400 { scale = Self.clamp((m - base) / seen, 0.95, 1.05) }
        base = m; baseRaw = raw
        return true
    }

    func tick(t now: Double, raw r: Double, p: Double?, hr: Double? = nil) -> PacerOut {
        let dt = Self.clamp(now - t, 0, 5); t = now
        if r > raw { raw = r }
        if let p = p, p > 0, dt > 0 {
            work += p * dt; workT += dt
            let full = tau * cp
            w = p > cpHeld ? max(0, w - (p - cpHeld) * dt) : min(full, w + (cpHeld - p) * ((full - w) / full) * dt)
            recent.append((t, p)); while let f = recent.first, t - f.0 > 120 { recent.removeFirst() }
        }
        let d = self.d, x = d / dist, left = max(0, dist - d), eff = self.eff
        if left <= 0 { return out(done: true, left: 0, gap: goal - t, can: 0, need: 0) }
        let plan = planW(x), clock = goal - t
        let need = clock > 1 ? (left / clock / eff) * Self.shapeAt(x) * Self.restNorm(x) : Double.infinity
        let can = hold(left / (eff * cpHeld))
        var aim: Double
        if x >= 0.95 { aim = min(can, 1.12 * cp) }
        else if x < 0.1 { aim = min(plan, can) }
        else if need <= plan { aim = x < 0.6 ? min(plan, max(need, 0.985 * can)) : max(min(plan, can), 0.985 * can) }
        else { aim = min(need, can, x < 0.8 ? plan * Self.chase : Double.infinity) }
        hot = hrMax > 0 && (hr ?? 0) >= 0.97 * hrMax && x < 0.75 ? hot + dt : 0
        if hot > 60 { aim *= 0.98 }
        low = state == "push" && x >= 0.1 && x < 0.95 ? low + dt : 0
        if low > 120 {
            if let m = mean(120), m < cpHeld { cpHeld -= 0.35 * (cpHeld - m) }
            low = 60
        } else if state == "hold" { cpHeld += (held0 - cpHeld) * dt / 900 }
        target += Self.clamp(aim - target, -0.25 * dt, 0.25 * dt)
        let p10 = mean(10), avg = mean(120)
        let e = p10.map { $0 / target - 1 } ?? 0
        func edge(_ s: String) -> Double { Self.band + (state == s ? -0.01 : 0.01) }
        let s = p10 == nil ? "hold" : e > edge("ease") ? "ease" : e < -edge("push") ? "push" : "hold"
        if s == state || s != offWas { off = 0 } else { off += dt }
        offWas = s
        if off >= 6 || s == "hold" { state = s; if s == "hold" { off = 0 } }
        let v = eff * (avg.map { min($0, can) } ?? target), pr = t + left / v
        proj = t < 60 ? goal : proj + (pr - proj) * min(1, dt / 20)
        return out(done: false, left: left, gap: Self.planTime(d, dist, goal) - t, can: can, need: need)
    }
    private func mean(_ secs: Double) -> Double? {
        var s = 0.0, n = 0.0
        for (at, p) in recent where t - at < secs { s += p; n += 1 }
        return n > 0 ? s / n : nil
    }
    private func out(done: Bool, left: Double, gap: Double, can: Double, need: Double) -> PacerOut {
        PacerOut(done: done, d: d, left: left, target: Self.round(target), lo: Self.round(target * (1 - Self.band)), hi: Self.round(target * (1 + Self.band)),
                 state: state, proj: Self.round(done ? t : proj), gap: Self.round(gap), tank: w / (tau * cp), reach: done ? gap >= 0 : need <= can * 1.01)
    }
}
