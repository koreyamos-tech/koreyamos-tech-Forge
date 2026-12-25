#!/bin/bash
# The watch's race pacer (RacePacer.swift) against js/racepace.js: one bumpy race, every second the same. On the Mac: bash tests/racepace-parity.sh
set -e
cd "$(dirname "$0")/.."; D=$(mktemp -d)
cat > "$D/j.mjs" <<JS
import { RacePacer } from '$PWD/js/racepace.js';
const P = new RacePacer({ dist: 10000, goal: 4140, eff: 0.01167, cp: 212, tau: 60, hrMax: 185 }); let raw = 0;
for (let t = 1; t < 4600; t++) { const p = t > 1500 && t < 1560 ? null : Math.round(207 + 14 * Math.sin(t / 90) + 9 * Math.sin(t / 7) - (t > 2600 && t < 3000 ? 24 : 0)); raw += (p || 200) * 0.0117;
  if ([1609, 3218, 4827].includes(Math.floor(raw / 1.012)) && P.raw) P.mark(Math.floor(raw / 1.012) + 0.344); const o = P.tick({ t, raw, p, hr: t > 2000 && t < 2200 ? 181 : 150 });
  console.log([o.done ? 1 : 0, o.target, o.lo, o.hi, o.state, o.proj, o.gap, o.tank.toFixed(4), o.reach ? 1 : 0, o.d.toFixed(1)].join(' ')); if (o.done) break; }
JS
cat > "$D/main.swift" <<'SW'
import Foundation
let P = RacePacer(dist: 10000, goal: 4140, eff: 0.01167, cp: 212, tau: 60, hrMax: 185); var raw = 0.0
for t in 1..<4600 { let x = Double(t); let p: Double? = t > 1500 && t < 1560 ? nil : (207 + 14 * sin(x / 90) + 9 * sin(x / 7) - (t > 2600 && t < 3000 ? 24 : 0) + 0.5).rounded(.down); raw += (p ?? 200) * 0.0117
  let k = Int((raw / 1.012).rounded(.down)); if [1609, 3218, 4827].contains(k) && P.raw > 0 { P.mark(Double(k) + 0.344) }; let o = P.tick(t: x, raw: raw, p: p, hr: t > 2000 && t < 2200 ? 181 : 150)
  print("\(o.done ? 1 : 0) \(o.target) \(o.lo) \(o.hi) \(o.state) \(o.proj) \(o.gap) \(String(format: "%.4f", o.tank)) \(o.reach ? 1 : 0) \(String(format: "%.1f", o.d))"); if o.done { break } }
SW
cp native/forge-watch-app/ForgeWatch/RacePacer.swift "$D/"
node "$D/j.mjs" > "$D/j.txt"; (cd "$D" && swiftc -O -o r RacePacer.swift main.swift && ./r > s.txt)
if diff "$D/j.txt" "$D/s.txt" > "$D/diff.txt"; then echo "same: $(wc -l < "$D/j.txt") seconds"; else echo "DIFFERENT"; head -6 "$D/diff.txt"; exit 1; fi
