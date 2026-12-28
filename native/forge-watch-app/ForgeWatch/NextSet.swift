import Foundation

// What the next set should be, from the set just done: the same rule as js/gym/nextset.js (the reasons are there).
// Keep the two alike — tests/nextset-parity.sh compares them on the Mac.
struct NextSet: Equatable {
    var w: Double
    var reps: Int
    var why: String        // hold | up | reps | less | down

    // Reps left (0, 1, 2, 3+) as the estimate counts them.
    static let left: [Double] = [0, 1, 2, 4]

    // The weights there are for a lift.
    struct Weights {
        var step = 5.0
        var min = 0.0
        var max = Double.infinity
        var list: [Double] = []     // kettlebells

        func near(_ w: Double, _ dir: Int = 0) -> Double {
            if let first = list.first { return list.reduce(first) { abs($1 - w) < abs($0 - w) ? $1 : $0 } }
            let s = step > 0 ? step : 5, q = w / s
            let r = (dir < 0 ? (q + 1e-9).rounded(.down) : dir > 0 ? (q - 1e-9).rounded(.up) : (q + 0.5).rounded(.down)) * s
            return Swift.min(max, Swift.max(min, r))
        }
        func step(_ w: Double, _ n: Int) -> Double {
            if !list.isEmpty { let i = list.firstIndex(of: near(w)) ?? 0; return list[Swift.max(0, Swift.min(list.count - 1, i + n))] }
            return near(w + Double(n) * (step > 0 ? step : 5))
        }
    }

    // left 0–3 (3 = 3+); goal: the plan, when he couldn't do it all (else 0); run: sets of this lift just before that were 3+ too;
    // fresh: never done before; base: bodyweight part of the load; target: reps left the plan wants.
    static func after(w: Double, reps: Int, goal: Int = 0, left k: Int, run: Int = 0, fresh: Bool = false, lo: Int, hi: Int,
                      base: Double = 0, target: Int = 2, bw: Bool = false, timed: Bool = false, o: Weights = Weights()) -> NextSet {
        let easy = k == 3 && target < 3, miss = k == 0 && goal > reps ? goal - reps : 0
        let up = bw ? w : o.step(w, 1), down = bw ? w : o.step(w, -1)
        let fewer = { (r: Int) -> Int in max(1, r > 4 ? r - 2 : r - 1) }
        if timed {
            if easy { return !bw && up > w ? NextSet(w: up, reps: reps, why: "up") : NextSet(w: w, reps: reps + 10, why: "reps") }
            if k > 0 { return NextSet(w: w, reps: reps, why: "hold") }
            if !bw, down < w, miss > 0 || reps - 5 < lo { return NextSet(w: down, reps: max(10, goal > 0 ? goal : reps), why: "down") }
            return NextSet(w: w, reps: max(10, reps - 5), why: "less")
        }
        let clamp = { (r: Int) -> Int in max(lo, min(hi, r)) }
        if bw {
            if easy { return NextSet(w: w, reps: max(reps, min(hi + 5, reps + 2)), why: "reps") }
            return k > 0 ? NextSet(w: w, reps: reps, why: "hold") : NextSet(w: w, reps: fewer(reps), why: "less")
        }
        let L = { (y: Double) -> Double in base + y }
        let said = k == 3 ? 4 * min(2, max(0, run - 1) + (fresh ? 1 : 0)) : 0
        let est = L(w) * (1 + (Double(reps) + left[k] + Double(said)) / 30)
        // Reps at weight y with l left.
        let can = { (y: Double, l: Int) -> Int in
            let v = 30 * (est / L(y) - 1) - Double(l) + 1e-6
            return v.isFinite ? Int(max(-1000, min(1000, v.rounded(.down)))) : 0
        }
        if easy {
            let more = { (top: Int) -> NextSet in NextSet(w: w, reps: max(reps, min(top, reps + 2)), why: "reps") }
            if up <= w { return more(hi + 5) }
            if base > 0, w == 0, reps < hi { return more(hi) }
            let light = run > 0 || fresh, jump = L(w) > 0 ? (up - w) / L(w) : 0
            if jump > 0.05 + 1e-6, !light, reps < hi { return NextSet(w: w, reps: reps + 1, why: "reps") }
            if L(w) > 0, can(up, 1) < lo { return more(hi + 5) }
            guard L(w) > 0 else { return NextSet(w: up, reps: clamp(reps), why: "up") }
            let nw = max(up, o.near(L(w) * (1.025 + 0.05 * Double(min(2, run) + (fresh ? 1 : 0))) - base, -1))
            return NextSet(w: nw, reps: clamp(min(reps, can(nw, 1))), why: "up")
        }
        let short = max(miss, lo - reps - k)
        if k > 0, short <= 0 {
            if reps >= hi + 2, up > w, can(up, 1) >= lo { return NextSet(w: up, reps: clamp(min(hi - 2, can(up, 1))), why: "up") }
            if k == 1, reps > lo { return NextSet(w: w, reps: reps - 1, why: "less") }
            return NextSet(w: w, reps: reps < lo ? min(lo, reps + k - 1) : reps, why: "hold")
        }
        let want = clamp(max(goal, reps)), aim = miss == 0 && reps > lo ? max(lo, reps - 2) : reps - 2
        if aim >= lo, want - aim <= 3 { return NextSet(w: w, reps: min(hi, aim), why: "less") }
        if down >= w { return k > 0 ? NextSet(w: w, reps: reps, why: "hold") : NextSet(w: w, reps: fewer(reps), why: "less") }
        let cut = min(0.2, 0.04 * Double(1 + max(0, short))), ideal = L(w) * (1 - cut) - base, nw = min(down, o.near(ideal))
        let fit = min(want, can(nw, 1)), low = o.step(nw, -1) >= nw
        let r = L(nw) < L(ideal) * 0.95 ? clamp(max(want, can(nw, 2))) : L(nw) > L(ideal) + 1e-6 ? (low ? max(1, fit) : clamp(fit)) : want
        return NextSet(w: nw, reps: r, why: "down")
    }
}
