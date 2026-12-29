// Stryd footpod straight to the watch over Bluetooth: Cycling Power (0x1818 → 0x2A63) for power,
// Running Speed & Cadence (0x1814 → 0x2A53) for speed and cadence. The pod is remembered after the first find.
import Foundation
import CoreBluetooth

/// One power reading from the pod: when it arrived (seconds on the watch's steady clock) and its watts.
struct PowerReading {
    let t: TimeInterval
    let w: Int
}

/// The shown power, worked out from the pod's readings (Korey: "The Stryd pod live data is still inconsistent and
/// bouncing too much"). Pure; `js/smooth.js` does the same and `tests/smooth.test.mjs` tests it — keep the two alike.
///
/// 1. Every reading counts once. Bluetooth from the foot to the wrist comes late and in bursts, so readings are
///    averaged by count (the last `secs × the pod's rate`), not by how long each stood on the watch.
/// 2. A real change is followed at once: three readings in a row well off the average start a new average there,
///    so 10 s is as quick at an interval start as 3 s.
/// 3. The shown number has ±2 W of slack (1% over 200 W): it only moves when the average pulls it along.
enum PowerSmooth {
    /// No power for this long → nothing shown.
    static let hold: TimeInterval = 6

    // Neighbours only count when they're close in time (not across a Bluetooth gap).
    private static func near(_ a: PowerReading, _ b: PowerReading) -> Bool { abs(a.t - b.t) < 3 }

    /// Readings with glitches out: a lone spike or dip (35%+ off two agreeing neighbours) is dropped, and a sudden
    /// newest reading is held at the one before until the next confirms it (a real change shows ~1 s later).
    static func cleaned(_ rs: [PowerReading]) -> [PowerReading] {
        var out: [PowerReading] = []
        out.reserveCapacity(rs.count)
        for i in rs.indices {
            var w = rs[i].w
            let x = Double(w)
            if i > 0, i + 1 < rs.count, near(rs[i], rs[i - 1]), near(rs[i], rs[i + 1]) {
                let a = Double(rs[i - 1].w), c = Double(rs[i + 1].w)
                if a > 0, c > 0, abs(a - c) <= 0.25 * max(a, c), abs(x - a) > 0.35 * a, abs(x - c) > 0.35 * c { continue }
            } else if i >= 2, i + 1 == rs.count, near(rs[i], rs[i - 1]), near(rs[i - 1], rs[i - 2]) {
                let a = Double(rs[i - 1].w), b = Double(rs[i - 2].w)
                if a > 0, b > 0, abs(a - b) <= 0.25 * max(a, b), abs(x - a) > 0.35 * a { w = rs[i - 1].w }
            }
            out.append(PowerReading(t: rs[i].t, w: w))
        }
        return out
    }

    /// Readings per second the pod sends (about 1): readings ÷ time, each wait counted up to 2.5 s — so a dropout
    /// doesn't slow it and readings delivered late, in pairs or bursts, don't halve it.
    static func rate(_ rs: [PowerReading]) -> Double {
        var n = 0.0, sum = 0.0
        if rs.count >= 2 {
            for i in 1..<rs.count {
                n += 1
                sum += min(2.5, rs[i].t - rs[i - 1].t)
            }
        }
        guard n >= 3, sum >= 3 else { return 1 }
        return min(4.0, max(0.4, n / sum))
    }

    /// Where a real change began, or nil: the last 3 cleaned readings (`c`, all since the last change) are all above
    /// or all below the up-to-8 before them by more than 6% (at least 6 W, and 2.5× how much those wobble themselves).
    static func changePoint(_ c: [PowerReading]) -> TimeInterval? {
        guard c.count >= 5 else { return nil }
        let last = Array(c[(c.count - 3)...])
        var old: [Double] = []
        for r in c[max(0, c.count - 11)..<(c.count - 3)] where last[0].t - r.t <= 15 { old.append(Double(r.w)) }
        guard old.count >= 2 else { return nil }
        let n = Double(old.count)
        var sum = 0.0
        for v in old { sum += v }
        let m = sum / n
        var sq = 0.0
        for v in old { sq += (v - m) * (v - m) }
        let sd = (sq / n).squareRoot()
        let th = max(6.0, max(0.06 * m, 2.5 * sd))
        let up = last.allSatisfy { Double($0.w) - m > th }
        let down = last.allSatisfy { m - Double($0.w) > th }
        return (up || down) ? last[0].t : nil
    }

    /// After a change the first kept values are still on the way up (or down) and would hold the average back for
    /// ~10 s. `vals` = the values since the change: while there are 4–8 and the newest 3 are all more than `margin`
    /// beyond the first, the first is let go (true → start from the second). Used for power and for speed.
    static func shedFirst(_ vals: [Double], margin: Double) -> Bool {
        guard vals.count >= 4, vals.count <= 8 else { return false }
        let f = vals[0]
        let last = vals[(vals.count - 3)...]
        let up = last.allSatisfy { $0 - f > margin }
        let down = last.allSatisfy { f - $0 > margin }
        return up || down
    }

    /// Average of the last `secs` of readings (those since `changeAt`); nil when the newest (`lastAt`) is 6 s old.
    static func smooth(_ rs: [PowerReading], changeAt: TimeInterval, lastAt: TimeInterval, over secs: Double, at now: TimeInterval) -> Double? {
        guard now - lastAt < hold else { return nil }
        let all = cleaned(rs)
        var c = all.filter { $0.t >= changeAt && now - $0.t <= secs + 3 }
        if c.isEmpty, let l = all.last { c = [l] }
        guard !c.isEmpty else { return nil }
        // One reading since a dropout: wait (up to 2.5 s) for a second before showing a number.
        if c.count < 2, now - changeAt < 2.5 { return nil }
        let n = max(2, Int((secs * rate(rs)).rounded()))
        var sum = 0.0, k = 0.0
        for r in c.suffix(n) { sum += Double(r.w); k += 1 }
        return sum / k
    }

    /// Live power (the default; Korey: "The Stryd power is still not how I want it. It's not responsive enough"): the
    /// number follows the pod reading by reading. A reading within 2 W (1%) of it is ordinary wobble and moves it 40% of
    /// the way; one 6 W (3%) or more away is a real change and is taken whole; in between, in between.
    static func follow(_ live: Double?, _ w: Double) -> Double {
        guard let l = live, w != 0 else { return w }
        let off = abs(w - l), lo = max(2.0, 0.01 * l), hi = max(6.0, 0.03 * l)
        let part = max(0.0, min(1.0, (off - lo) / (hi - lo)))
        return l + (0.4 + 0.6 * part) * (w - l)
    }
    /// The live number in whole watts: stays while `live` is within 1.5 W (0.75%) of it.
    static func settleLive(_ shown: Int?, _ live: Double) -> Int {
        guard let s = shown, live >= 0.5, abs(live - Double(s)) <= max(1.5, 0.0075 * live) else { return Int(live.rounded()) }
        return s
    }

    /// The number to show: `shown` stays while `value` is within ±max(2 W, 1%) of it, is pulled along at that
    /// distance when `value` goes further, and jumps straight to it on a big move (4× that).
    static func stick(_ shown: Int?, _ value: Double) -> Int {
        if value < 0.5 { return 0 }   // stopped: 0, not held at the slack distance (2 W)
        let d = max(2.0, 0.01 * value)
        guard let was = shown else { return Int(value.rounded()) }
        let s = Double(was)
        if abs(value - s) >= 4 * d { return Int(value.rounded()) }
        if value - s > d { return Int((value - d).rounded()) }
        if s - value > d { return Int((value + d).rounded()) }
        return was
    }
}

/// How the pod's power came in during a run (sent with the run, kept in the phone's run log): tells a noisy pod from
/// a patchy Bluetooth link the next time the numbers look wrong.
struct StrydStats: Codable {
    var n = 0            // power readings
    var gaps = 0         // waits over 2.5 s between two readings
    var maxGap = 0.0     // the longest wait, s
    var bursts = 0       // readings under 0.25 s after the one before (delivered late, together)
    var zeros = 0        // 0 W readings
    var jumps = 0        // readings 15%+ away from the one before
    var drops = 0        // disconnects
    var absDiff = 0.0    // sum of |change| between readings under 2.5 s apart, W
    var diffN = 0
    var dict: [String: Any] {
        ["n": n, "gaps": gaps, "maxGap": (maxGap * 10).rounded() / 10, "bursts": bursts, "zeros": zeros, "jumps": jumps,
         "drops": drops, "step": diffN > 0 ? (absDiff / Double(diffN) * 10).rounded() / 10 : 0.0]
    }
}

/// Korey: "Stryd distance needs to be used" (his treadmills differ, offshore and at home). After a dropout the pod's own
/// counter says how far he really went: `real` replaces the estimate made meanwhile — unless the counter clearly started
/// again or stood still while it was away (nil: keep the estimate).
enum PodTotal {
    static func settle(real: Double, estimate: Double) -> Double? {
        guard estimate >= 5, real >= 0.6 * estimate, real <= 1.6 * estimate else { return nil }
        return real
    }
}

final class Stryd: NSObject, ObservableObject, CBCentralManagerDelegate, CBPeripheralDelegate {
    static let shared = Stryd()

    enum State: String { case off, bluetoothOff, searching, connecting, connected }
    @Published var state: State = .off
    @Published var name = ""
    @Published var power: Int?
    @Published var speed: Double?     // m/s
    @Published var cadence: Int?
    private(set) var lastData = Date.distantPast
    private(set) var lastPowerAt = Date.distantPast   // power only (speed notifications don't keep stale power alive)
    private(set) var lastSpeedAt = Date.distantPast   // speed only (whether Apple Health can take the pod's distance)
    private(set) var total: Double?                   // the pod's own distance counter, metres (nil: it doesn't send one)
    private(set) var totalAt = Date.distantPast
    /// Every power reading the pod sent in the last 35 s, with its arrival time on the steady clock (`Stryd.clock`:
    /// a watch clock correction can't stretch or squeeze the average).
    private var readings: [PowerReading] = []
    private var lastPowerUp = -TimeInterval.infinity    // arrival of the newest power notification (steady clock)
    private var changeAt = -TimeInterval.infinity       // a real change of power began here: the average starts here
    private var shownW: Int?                            // the number on screen (see PowerSmooth.stick)
    private var live: Double?, liveW: Int?              // live power and the whole number shown for it (PowerSmooth.follow)
    /// Called on the main thread with every power reading, so the screen moves when the pod does, not on the next tick.
    var onPower: (() -> Void)?
    private var lastWasZero = false
    /// The pod's speed readings of the last 12 s, for a pace that sits still.
    private var speeds: [(t: TimeInterval, v: Double)] = []
    private var speedStart = -TimeInterval.infinity     // a real change of speed began here: the pace average starts here
    private var shownPace: Double?                      // s per mile on screen
    private(set) var stats = StrydStats()
    private var statW: Int?                             // the reading before, for `stats`

    /// Seconds on a clock that never jumps (unlike Date()) and keeps counting if the watch's processor naps
    /// (unlike ProcessInfo.systemUptime, which would make a Bluetooth gap look shorter than it was).
    static var clock: TimeInterval { Double(clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW)) / 1_000_000_000 }

    private var central: CBCentralManager?
    private var peripheral: CBPeripheral?
    private var want = false
    private let savedKey = "forge.stryd.id"
    private let cps = CBUUID(string: "1818"), cpsMeasure = CBUUID(string: "2A63")
    private let rsc = CBUUID(string: "1814"), rscMeasure = CBUUID(string: "2A53")

    var hasSaved: Bool { UserDefaults.standard.string(forKey: savedKey) != nil }

    func start() {
        want = true
        if let c = central { if c.state == .poweredOn { connectOrScan() } }
        else { central = CBCentralManager(delegate: self, queue: .main) }
    }

    func stop() {
        want = false
        central?.stopScan()
        if let p = peripheral { central?.cancelPeripheralConnection(p) }
        state = .off
        power = nil; speed = nil; cadence = nil; total = nil
        readings = []; lastWasZero = false; shownW = nil; live = nil; liveW = nil; speeds = []; shownPace = nil
        changeAt = -TimeInterval.infinity; lastPowerUp = -TimeInterval.infinity; speedStart = -TimeInterval.infinity
    }

    /// At the start of a run (`stats` stay after `stop()`, so the finished run can send them).
    func resetStats() { stats = StrydStats(); statW = nil }
    /// After a restart in the middle of a run: the count goes on.
    func setStats(_ s: StrydStats) { stats = s; statW = nil }

    // Use when a different pod should be found next time.
    func forget() {
        stop()
        UserDefaults.standard.removeObject(forKey: savedKey)
        peripheral = nil
        name = ""
    }

    private func connectOrScan() {
        guard let c = central, c.state == .poweredOn, want else { return }
        if let s = UserDefaults.standard.string(forKey: savedKey), let id = UUID(uuidString: s),
           let p = c.retrievePeripherals(withIdentifiers: [id]).first {
            connect(p)
            // Also scan, in case the remembered pod is out of range or was replaced.
        }
        state = peripheral == nil ? .searching : state
        c.scanForPeripherals(withServices: [cps, rsc], options: nil)
    }

    private func connect(_ p: CBPeripheral) {
        peripheral = p
        p.delegate = self
        name = p.name ?? "Stryd"
        state = .connecting
        central?.connect(p, options: nil)
    }

    // MARK: CBCentralManagerDelegate
    func centralManagerDidUpdateState(_ c: CBCentralManager) {
        if c.state == .poweredOn { connectOrScan() } else { state = want ? .bluetoothOff : .off }
    }

    func centralManager(_ c: CBCentralManager, didDiscover p: CBPeripheral, advertisementData: [String: Any], rssi RSSI: NSNumber) {
        let n = p.name ?? (advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? ""
        guard n.lowercased().contains("stryd") else { return }
        if peripheral?.identifier == p.identifier && state == .connected { c.stopScan(); return }
        c.stopScan()
        if let old = peripheral, old.identifier != p.identifier { c.cancelPeripheralConnection(old) }
        connect(p)
    }

    func centralManager(_ c: CBCentralManager, didConnect p: CBPeripheral) {
        c.stopScan()
        UserDefaults.standard.set(p.identifier.uuidString, forKey: savedKey)
        p.discoverServices([cps, rsc])
    }

    func centralManager(_ c: CBCentralManager, didFailToConnect p: CBPeripheral, error: Error?) { retry(p) }

    func centralManager(_ c: CBCentralManager, didDisconnectPeripheral p: CBPeripheral, error: Error?) {
        // The readings stay: after a short drop the average carries on (old ones age out by themselves).
        power = nil; speed = nil; cadence = nil; lastWasZero = false; statW = nil
        if want { stats.drops += 1 }   // not the disconnect `stop()` asked for
        retry(p)
    }

    // A pending connect never times out, so this reconnects by itself when the pod is back in range.
    private func retry(_ p: CBPeripheral) {
        guard want else { state = .off; return }
        state = .connecting
        central?.connect(p, options: nil)
    }

    // MARK: CBPeripheralDelegate
    func peripheral(_ p: CBPeripheral, didDiscoverServices error: Error?) {
        for s in p.services ?? [] {
            p.discoverCharacteristics(s.uuid == cps ? [cpsMeasure] : [rscMeasure], for: s)
        }
    }

    func peripheral(_ p: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        for ch in service.characteristics ?? [] where ch.uuid == cpsMeasure || ch.uuid == rscMeasure {
            p.setNotifyValue(true, for: ch)
        }
        state = .connected
    }

    /// The watts to show: the pod's readings over the last `secs`, steadied (`PowerSmooth`). Nil when no power came
    /// for 6 s. Remembers what it showed last — call it once a second, from the run's tick.
    /// `secs` ≤ 1: live — already worked out as each reading came.
    func shown(over secs: Double) -> Int? {
        if secs <= 1 { return Stryd.clock - lastPowerUp < PowerSmooth.hold ? liveW : nil }
        guard let v = smooth(over: secs) else { shownW = nil; return nil }
        let w = PowerSmooth.stick(shownW, v)
        shownW = w
        return w
    }
    /// After the averaging time was changed: show the new average at once.
    func resetShown() { shownW = nil }
    /// The average behind `shown`, without the slack.
    func smooth(over secs: Double) -> Double? {
        PowerSmooth.smooth(readings, changeAt: changeAt, lastAt: lastPowerUp, over: secs, at: Stryd.clock)
    }
    /// The pod's own readings over the last `secs`, unsmoothed — for the run's record and its average power.
    /// The newest one when none came in that time (and it's under 3 s old).
    func raw(over secs: Double) -> Int? {
        let now = Stryd.clock
        var sum = 0.0, k = 0.0
        for r in readings where now - r.t <= secs { sum += Double(r.w); k += 1 }
        if k > 0 { return Int((sum / k).rounded()) }
        if let l = readings.last, now - l.t < 3 { return l.w }
        return nil
    }

    /// Pace as speed (m/s): the pod's speed over 10 s (since the last real change of speed), in 5 s/mi steps that
    /// only change once pace is 4 s/mi (0.6% at walking paces) away — the raw speed moved the pace by several seconds
    /// every second. Nil with no speed for 6 s, and as soon as the newest speed is under 0.5 m/s (stopped — no
    /// slower and slower paces on the way down).
    func paceSpeed() -> Double? {
        let now = Stryd.clock
        guard let l = speeds.last, now - l.t < 6, l.v >= 0.5 else { shownPace = nil; return nil }
        var sum = 0.0, k = 0.0
        for r in speeds where r.t >= speedStart && now - r.t <= 10 { sum += r.v; k += 1 }
        let v = k > 0 ? sum / k : l.v
        guard v >= 0.5 else { shownPace = nil; return nil }
        let pace = 1609.344 / v
        if let was = shownPace, abs(pace - was) < max(4.0, 0.006 * pace) { return 1609.344 / was }
        let p = (pace / 5).rounded() * 5
        shownPace = p
        return 1609.344 / p
    }

    /// A speed reading: like power, a real change of speed restarts the pace average (the last 3 speeds all 10%+
    /// above, or all below, the up-to-8 before them), and the first values after it are let go while still rising.
    private func noteSpeed(_ v: Double, at up: TimeInterval) {
        if let l = speeds.last { if up - l.t > 6 { speedStart = up } } else { speedStart = up }
        speeds.append((t: up, v: v))
        speeds.removeAll { up - $0.t > 12 }
        var c: [Double] = []
        for r in speeds where r.t >= speedStart { c.append(r.v) }
        if c.count >= 5 {
            let last = Array(c[(c.count - 3)...])
            let old = Array(c[max(0, c.count - 11)..<(c.count - 3)])
            if old.count >= 2 {
                var sum = 0.0
                for x in old { sum += x }
                let m = sum / Double(old.count)
                let up3 = last.allSatisfy { $0 > 1.1 * m }
                let down3 = last.allSatisfy { $0 < 0.9 * m }
                if up3 || down3 {
                    speedStart = speeds[speeds.count - 3].t
                    c = last
                }
            }
        }
        if let f = c.first, PowerSmooth.shedFirst(c, margin: 0.06 * f) { speedStart = speeds[speeds.count - c.count + 1].t }
    }

    func peripheral(_ p: CBPeripheral, didUpdateValueFor ch: CBCharacteristic, error: Error?) {
        guard let data = ch.value, data.count >= 4 else { return }
        take([UInt8](data), power: ch.uuid == cpsMeasure, speed: ch.uuid == rscMeasure)
    }
    #if DEBUG
    // Simulator tests only: a pod at an even pace whose own counter goes on whether Forge runs or not.
    func demoPod(watts: Int, mps: Double) {
        var n = 0.0
        Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            guard let self = self, self.want else { return }
            // `-podStop s`: the pod is gone from s seconds after this start.
            n += 1; if let s = Demo.value("-podStop"), n > s { self.power = nil; self.speed = nil; return }
            self.state = .connected
            // `-podBack m`: its counter m metres lower (he stood still for a while); `-noTotal`: a pod without a counter.
            let back = Demo.value("-podBack") ?? 0
            let w = UInt16(watts + Int.random(in: -2...2)), v = UInt16(mps * 256), t = UInt32(((Date().timeIntervalSince1970.truncatingRemainder(dividingBy: 1e6)) * mps - back) * 10)
            self.take([0, 0, UInt8(w & 255), UInt8(w >> 8)], power: true, speed: false)
            self.take([Demo.has("-noTotal") ? 0 : 2, UInt8(v & 255), UInt8(v >> 8), 88, UInt8(t & 255), UInt8((t >> 8) & 255), UInt8((t >> 16) & 255), UInt8((t >> 24) & 255)], power: false, speed: true)
        }
    }
    #endif
    private func take(_ b: [UInt8], power isPower: Bool, speed isSpeed: Bool) {
        lastData = Date()
        if isPower {
            // flags (2 bytes), then instantaneous power, sint16 little-endian
            let w = max(0, Int(Int16(bitPattern: UInt16(b[2]) | (UInt16(b[3]) << 8))))
            let up = Stryd.clock
            let since = up - lastPowerUp
            // A lone 0 W while still running (speed > 1 m/s) is a missed reading, not a stop: keep the last one.
            // Only the first 0 of a run: a real stop (a crossing) shows one reading later.
            let lone = w == 0 && !lastWasZero && (speed ?? 0) > 1 && since < 3
            lastWasZero = w == 0
            // Back after a dropout (or the first reading): what came before says nothing about now — start again here.
            if since > PowerSmooth.hold { changeAt = up; shownW = nil; live = nil; liveW = nil }
            stats.n += 1
            if w == 0 { stats.zeros += 1 }
            if since.isFinite {
                if since > 2.5 { stats.gaps += 1; stats.maxGap = max(stats.maxGap, since) }
                if since < 0.25 { stats.bursts += 1 }
                if let was = statW, since <= 2.5 {
                    stats.absDiff += Double(abs(w - was)); stats.diffN += 1
                    if was > 0, Double(abs(w - was)) >= 0.15 * Double(was) { stats.jumps += 1 }
                }
            }
            statW = w
            lastPowerAt = Date(); lastPowerUp = up
            readings.removeAll { up - $0.t > 35 }
            if !lone {
                readings.append(PowerReading(t: up, w: w)); power = w
                let all = PowerSmooth.cleaned(readings)
                let v = PowerSmooth.follow(live, w == 0 ? 0 : Double(all.last?.w ?? w))   // a sudden spike waits for the next reading
                live = v; liveW = PowerSmooth.settleLive(liveW, v)
                var c = all.filter({ $0.t >= changeAt })
                if let cp = PowerSmooth.changePoint(c) {
                    changeAt = cp
                    c = c.filter({ $0.t >= cp })
                }
                if let f = c.first, PowerSmooth.shedFirst(c.map({ Double($0.w) }), margin: max(6.0, 0.06 * Double(f.w))) { changeAt = c[1].t }
                onPower?()
            }
        } else if isSpeed {
            // flags, speed uint16 (1/256 m/s), cadence uint8
            let v = Double(UInt16(b[1]) | (UInt16(b[2]) << 8)) / 256
            let up = Stryd.clock
            speed = v; lastSpeedAt = Date()
            cadence = Int(b[3])
            // Then, when the pod sends them: stride length (uint16) and its own running total (uint32, 0.1 m).
            let i = b[0] & 1 != 0 ? 6 : 4
            if b[0] & 2 != 0, b.count >= i + 4 {
                let raw = UInt32(b[i]) | (UInt32(b[i + 1]) << 8) | (UInt32(b[i + 2]) << 16) | (UInt32(b[i + 3]) << 24)
                total = Double(raw) / 10; totalAt = Date()
            }
            noteSpeed(v, at: up)
        }
    }
}
