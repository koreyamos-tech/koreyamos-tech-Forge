#!/bin/bash
# The watch's race pacer (RacePacer.swift) against js/racepace.js: bumpy races, every second the same. On the Mac: bash tests/racepace-parity.sh
# Each race: a walk break, the pod gone for a while (or all race), a stop, marker taps (good, early, wrong, none), heart rate at its ceiling.
set -e
cd "$(dirname "$0")/.."; D=$(mktemp -d)
cat > "$D/races.txt" <<'TXT'
10000 4140 0.01167 212 185 0 1.012 1609.344
10000 4140 0.01167 212 0 0 1.03 1000
5000 1980 0.01167 212 180 0 0.98 1609.344
21097.5 9473 0.01167 212 0 0 1.03 1609.344
42195 21900 0.01167 212 183 0 1.01 1000
3218.688 1336 0.01167 212 0 1 1 1609.344
10000 3600 0.01167 212 0 0 1 1609.344
10000 4140 0.01167 212 0 2 1.01 1609.344
10000 3960 0.01167 212 185 0 1.01 1609.344 1
10000 4180 0.01167 212 0 0 1.02 1609.344 2
21097.5 9300 0.01167 212 183 0 1.01 1000 2
21097.5 9000 0.01167 212 0 0 1.01 1609.344 1
42195 19800 0.01167 212 183 0 1.01 1609.344 1
TXT
cat > "$D/j.mjs" <<JS
import { RacePacer } from '$PWD/js/racepace.js';
import { readFileSync } from 'fs';
for (const line of readFileSync('$D/races.txt', 'utf8').trim().split('\\n')) {
  const [dist, goal, eff, cp, hrMax, mode, long, unit, way = 0] = line.split(' ').map(Number), P = new RacePacer({ dist, goal, eff, cp, tau: 60, hrMax, steady: mode === 1, way: [null, 'go', 'safe'][way] }); let raw = 0, next = 1;
  for (let t = 1; t < 30000; t++) {
    const base = dist / goal / eff, walk = t % 3000 > 1000 && t % 3000 < 1120, stop = t % 5000 > 2500 && t % 5000 < 2540, gone = mode === 2 || (t > 1500 && t < 1800);
    const w = stop ? 0 : walk ? 70 : Math.floor(base + 14 * Math.sin(t / 90) + 9 * Math.sin(t / 7) - (t > 2600 && t < 3000 ? 24 : 0) + 0.5); raw += w * eff * long;
    const at = (raw / long) / unit; if (at >= next) { if (next % 4 !== 3) P.mark(next * unit); if (next % 5 === 2) P.mark(next * unit + 0.5 * unit); if (next % 6 === 1) P.mark((next + 1) * unit); next++; }
    const o = P.tick({ t, raw, p: gone ? null : w, hr: t > 2000 && t < 2400 ? 181 : 150 });
    console.log([o.done ? 1 : 0, o.target, o.lo, o.hi, o.state, o.proj, o.best, o.gap, o.tank.toFixed(4), o.reach ? 1 : 0, o.d.toFixed(1)].join(' ')); if (o.done) break;
  }
}
JS
cat > "$D/main.swift" <<'SW'
import Foundation
let file = try! String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8)
var text = ""
for line in file.split(separator: "\n") {
  let v = line.split(separator: " ").map { Double($0)! }, dist = v[0], goal = v[1], eff = v[2], mode = v[5], long = v[6], unit = v[7]
  let P = RacePacer(dist: dist, goal: goal, eff: eff, cp: v[3], tau: 60, hrMax: v[4], steady: mode == 1, way: v.count > 8 ? [nil, "go", "safe"][Int(v[8])] : nil); var raw = 0.0, next = 1
  for i in 1..<30000 {
    let t = Double(i), base = dist / goal / eff, walk = i % 3000 > 1000 && i % 3000 < 1120, stop = i % 5000 > 2500 && i % 5000 < 2540, gone = mode == 2 || (i > 1500 && i < 1800)
    let bump = 14 * sin(t / 90) + 9 * sin(t / 7) - (i > 2600 && i < 3000 ? 24 : 0)
    let w: Double = stop ? 0 : walk ? 70 : (base + bump + 0.5).rounded(.down); raw += w * eff * long
    let at = (raw / long) / unit
    if at >= Double(next) { let n = Double(next); if next % 4 != 3 { P.mark(n * unit) }; if next % 5 == 2 { P.mark(n * unit + 0.5 * unit) }; if next % 6 == 1 { P.mark((n + 1) * unit) }; next += 1 }
    let o = P.tick(t: t, raw: raw, p: gone ? nil : w, hr: i > 2000 && i < 2400 ? 181 : 150)
    text += "\(o.done ? 1 : 0) \(o.target) \(o.lo) \(o.hi) \(o.state) \(o.proj) \(o.best) \(o.gap) \(String(format: "%.4f", o.tank)) \(o.reach ? 1 : 0) \(String(format: "%.1f", o.d))\n"; if o.done { break }
  }
}
print(text, terminator: "")
SW
cp native/forge-watch-app/ForgeWatch/RacePacer.swift "$D/"
node "$D/j.mjs" > "$D/j.txt"; (cd "$D" && swiftc -O -o r RacePacer.swift main.swift && ./r races.txt > s.txt)
if diff "$D/j.txt" "$D/s.txt" > "$D/diff.txt"; then echo "same: $(wc -l < "$D/j.txt") seconds of racing"; else echo "DIFFERENT"; head -6 "$D/diff.txt"; exit 1; fi
