#!/bin/bash
# The watch's next-set rule (NextSet.swift) against js/gym/nextset.js: every kind of lift, answer and missed rep. On the Mac: bash tests/nextset-parity.sh
set -e
cd "$(dirname "$0")/.."; D=$(mktemp -d)
cat > "$D/j.mjs" <<JS
import { nextSet } from '$PWD/js/gym/nextset.js';
import { writeFileSync } from 'fs';
const kinds = [ // step min max list base bw timed weights ranges
  { o: { step: 5, min: 45 }, w: [45, 95, 135, 185, 200, 225, 315, 405] }, { o: { step: 5, min: 5, max: 100 }, w: [5, 10, 15, 20, 35, 50, 65, 95, 100] }, { o: { step: 2.5, min: 2.5, max: 50 }, w: [2.5, 12.5, 32.5, 50] },
  { o: { step: 10, min: 10 }, w: [10, 40, 60, 130, 200] }, { o: { step: 9, list: [18, 26, 35, 44, 53, 62, 70] }, w: [18, 35, 44, 70] }, { o: { step: 5, min: 0, max: 100 }, base: 165.3, w: [0, 5, 25, 70] },
  { o: {}, bw: true, w: [0] }, { o: {}, bw: true, timed: true, w: [0] }, { o: { step: 5, min: 5, max: 100 }, timed: true, w: [20, 60, 100] }];
const inp = [], out = [];
for (const k of kinds) for (const w of k.w) for (const [lo, hi] of k.timed ? [[20, 40], [30, 60]] : [[3, 5], [4, 6], [6, 10], [8, 12], [10, 15], [15, 25]]) for (let reps = 1; reps <= hi + 6; reps += k.timed ? 5 : 1)
  for (const target of [1, 2, 3]) for (const [left, goal] of [[0, 0], [1, 0], [2, 0], [3, 0], [0, reps + 1], [0, reps + 2], [0, reps + 5]]) for (const run of left === 3 ? [0, 1, 2, 4] : [0]) for (const fresh of left === 3 ? [false, true] : [false]) {
    const x = { w, reps, goal, left, run, fresh, lo, hi, base: k.base || 0, target, bw: !!k.bw, timed: !!k.timed, o: k.o }, r = nextSet(x);
    inp.push([w, reps, goal, left, run, fresh ? 1 : 0, lo, hi, x.base, target, x.bw ? 1 : 0, x.timed ? 1 : 0, k.o.step || 5, k.o.min || 0, k.o.max || 0, (k.o.list || []).join(',') || '-'].join(' ')); out.push(r.w.toFixed(2) + ' ' + r.reps + ' ' + r.why); }
writeFileSync('$D/in.txt', inp.join('\\n')); writeFileSync('$D/js.txt', out.join('\\n') + '\\n');
JS
cat > "$D/main.swift" <<'SW'
import Foundation
var text = ""
for line in try! String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8).split(separator: "\n") {
  let f = line.split(separator: " ").map(String.init), v = f.dropLast().map { Double($0)! }
  let o = NextSet.Weights(step: v[12], min: v[13], max: v[14] > 0 ? v[14] : .infinity, list: f[15] == "-" ? [] : f[15].split(separator: ",").map { Double($0)! })
  let n = NextSet.after(w: v[0], reps: Int(v[1]), goal: Int(v[2]), left: Int(v[3]), run: Int(v[4]), fresh: v[5] == 1, lo: Int(v[6]), hi: Int(v[7]), base: v[8], target: Int(v[9]), bw: v[10] == 1, timed: v[11] == 1, o: o)
  text += String(format: "%.2f", n.w) + " \(n.reps) \(n.why)\n"
}
try! text.write(toFile: CommandLine.arguments[2], atomically: true, encoding: .utf8)
SW
node "$D/j.mjs"
swiftc -O -o "$D/a" native/forge-watch-app/ForgeWatch/NextSet.swift "$D/main.swift"
"$D/a" "$D/in.txt" "$D/swift.txt"
if cmp -s "$D/js.txt" "$D/swift.txt"; then echo "same:    $(wc -l < "$D/js.txt" | tr -d ' ') sets"; else echo "DIFFERENT"; paste -d '|' "$D/in.txt" "$D/js.txt" "$D/swift.txt" | awk -F'|' '$2 != $3' | head -12; exit 1; fi
