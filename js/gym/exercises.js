// Exercise library for gym strength sessions (offshore gym: dumbbells, bench, barbell + rack, GHD, cables…).
// muscles: share of the work per muscle group (Forge's 12 groups). 1 = prime mover; ≥0.5 counts as half a set.
// load: 'bb' barbell total · 'db' per hand (two dumbbells) · 'db1' one dumbbell · 'cable' stack · 'kb' kettlebell
//       'bw' bodyweight only (reps progress) · 'bwplus' bodyweight + optional added weight · 'machine' stack
// bw: share of bodyweight moved (for bodyweight lifts). start: first-time guess as a fraction of bodyweight.
// stretch: loads the muscle at long lengths (Maeo 2021/2023, Wolf 2023 — tends to grow more muscle).
// timed: reps are seconds. uni: done one side at a time (sets take twice as long).

export const EQUIPMENT = [
  ['dumbbells', 'Dumbbells'], ['bench', 'Flat bench'], ['incline', 'Adjustable / incline bench'],
  ['barbell', 'Barbell + plates'], ['rack', 'Squat rack'], ['ghd', 'GHD (glute-ham developer)'],
  ['cable', 'Cable machine'], ['pullup', 'Pull-up bar'], ['dipbars', 'Dip bars'],
  ['kettlebell', 'Kettlebells'], ['box', 'Plyo box / step'], ['medball', 'Medicine ball'],
  ['legpress', 'Leg press'], ['legext', 'Leg extension machine'], ['legcurl', 'Leg curl machine'],
];

export const PATTERNS = {
  squat: 'Squat', hinge: 'Hinge', lunge: 'Single-leg', hamcurl: 'Hamstring curl', quadiso: 'Quad isolation', calf: 'Calves',
  hpush: 'Horizontal press', fly: 'Chest fly', vpush: 'Overhead press', lateral: 'Side delts', reardelt: 'Rear delts',
  vpull: 'Vertical pull', hpull: 'Row', biceps: 'Biceps', triceps: 'Triceps', core: 'Core', carry: 'Carry', power: 'Power', hyrox: 'Hyrox',
};

const X = (id, name, pattern, equip, muscles, o = {}) => ({ id, name, pattern, equip, muscles, kind: o.kind || 'iso', load: o.load || 'db', ...o });

export const EXERCISES = [
  // ---- squat
  X('bb-back-squat', 'Barbell back squat', 'squat', ['barbell', 'rack'], { Quads: 1, Glutes: 0.7, Hamstrings: 0.2 }, { kind: 'big', load: 'bb', start: 0.6, stretch: true, cue: 'Brace, sit between your heels, hips and chest rise together.' }),
  X('bb-front-squat', 'Barbell front squat', 'squat', ['barbell', 'rack'], { Quads: 1, Glutes: 0.5, Abs: 0.3 }, { kind: 'big', load: 'bb', start: 0.45, stretch: true, cue: 'Elbows high, stay upright, knees forward.' }),
  X('db-goblet-squat', 'Goblet squat', 'squat', ['dumbbells'], { Quads: 1, Glutes: 0.6 }, { kind: 'compound', load: 'db1', start: 0.22, stretch: true, cue: 'Dumbbell at your chest, elbows inside knees, sit deep.' }),
  X('legpress', 'Leg press', 'squat', ['legpress'], { Quads: 1, Glutes: 0.5 }, { kind: 'compound', load: 'machine', start: 1.0, stretch: true, cue: 'Feet mid-platform, lower until hips start to curl.' }),
  // ---- hinge
  X('bb-rdl', 'Barbell Romanian deadlift', 'hinge', ['barbell'], { Hamstrings: 1, Glutes: 0.8, Back: 0.3 }, { kind: 'big', load: 'bb', start: 0.55, stretch: true, cue: 'Soft knees, push hips back until hamstrings are long, bar close.' }),
  X('db-rdl', 'Dumbbell Romanian deadlift', 'hinge', ['dumbbells'], { Hamstrings: 1, Glutes: 0.8, Back: 0.3 }, { kind: 'compound', load: 'db', start: 0.22, stretch: true, cue: 'Dumbbells slide down your thighs, hips back, flat back.' }),
  X('bb-deadlift', 'Barbell deadlift', 'hinge', ['barbell'], { Glutes: 0.8, Hamstrings: 0.7, Back: 0.6, Quads: 0.4, Forearms: 0.3 }, { kind: 'big', load: 'bb', start: 0.8, cue: 'Bar over mid-foot, push the floor away, lock out with glutes.', goals: ['strength', 'endurance'] }),
  X('db-sl-rdl', 'Single-leg dumbbell RDL', 'hinge', ['dumbbells'], { Hamstrings: 0.9, Glutes: 1 }, { kind: 'compound', load: 'db', start: 0.15, uni: true, stretch: true, cue: 'Hips square, reach the free leg back, slow lower.' }),
  X('ghd-hip-ext', 'GHD hip extension', 'hinge', ['ghd'], { Glutes: 1, Hamstrings: 0.8, Back: 0.4 }, { kind: 'compound', load: 'bwplus', bw: 0.5, cue: 'Pad at hip crease, round down, squeeze glutes to come up. Hold a dumbbell to add load.' }),
  X('bb-hip-thrust', 'Barbell hip thrust', 'hinge', ['barbell', 'bench'], { Glutes: 1, Hamstrings: 0.3 }, { kind: 'compound', load: 'bb', start: 0.7, cue: 'Upper back on the bench, chin tucked, full lockout, 1 s squeeze.' }),
  X('db-hip-thrust', 'Dumbbell hip thrust', 'hinge', ['dumbbells', 'bench'], { Glutes: 1, Hamstrings: 0.3 }, { kind: 'compound', load: 'db1', start: 0.3, cue: 'Dumbbell on hips, drive through heels, pause at the top.' }),
  X('cable-pull-through', 'Cable pull-through', 'hinge', ['cable'], { Glutes: 1, Hamstrings: 0.5 }, { kind: 'iso', load: 'cable', start: 0.3, cue: 'Rope between legs, hips back, snap hips through.' }),
  X('kb-swing', 'Kettlebell swing', 'hinge', ['kettlebell'], { Glutes: 1, Hamstrings: 0.6, Back: 0.3 }, { kind: 'compound', load: 'kb', start: 0.25, cue: 'Hike it back, snap the hips — arms just guide.' }),
  // ---- single leg
  X('db-bulgarian', 'Bulgarian split squat', 'lunge', ['dumbbells', 'bench'], { Quads: 1, Glutes: 0.9 }, { kind: 'compound', load: 'db', start: 0.13, uni: true, stretch: true, cue: 'Rear foot on the bench, lean slightly forward for glutes, deep front knee.' }),
  X('db-reverse-lunge', 'Dumbbell reverse lunge', 'lunge', ['dumbbells'], { Quads: 0.8, Glutes: 0.9 }, { kind: 'compound', load: 'db', start: 0.15, uni: true, stretch: true, cue: 'Long step back, back knee to just above the floor.' }),
  X('db-walking-lunge', 'Dumbbell walking lunge', 'lunge', ['dumbbells'], { Quads: 0.8, Glutes: 0.9 }, { kind: 'compound', load: 'db', start: 0.15, uni: true, cue: 'Steady stride, upright torso. Hyrox-specific.' }),
  X('db-step-up', 'Dumbbell step-up', 'lunge', ['dumbbells', 'bench'], { Quads: 0.9, Glutes: 0.8 }, { kind: 'compound', load: 'db', start: 0.12, uni: true, cue: 'Whole foot on the bench, drive through the heel, don’t push off the back leg.' }),
  // ---- hamstring curl
  X('ghd-ham-raise', 'GHD glute-ham raise', 'hamcurl', ['ghd'], { Hamstrings: 1, Calves: 0.2, Glutes: 0.3 }, { kind: 'iso', load: 'bw', bw: 0.6, rep: [4, 10], cue: 'Knees just behind the pad, lower with a straight body, curl back up with hamstrings.' }),
  X('nordic', 'Nordic curl (GHD-anchored)', 'hamcurl', ['ghd'], { Hamstrings: 1 }, { kind: 'iso', load: 'bw', bw: 0.7, rep: [3, 8], stretch: true, cue: 'Lower as slowly as you can, catch with hands, push back up.' }),
  X('cable-leg-curl', 'Standing cable leg curl', 'hamcurl', ['cable'], { Hamstrings: 1 }, { kind: 'iso', load: 'cable', start: 0.1, uni: true, cue: 'Ankle strap, lean forward slightly so hips stay flexed (longer hamstring).' }),
  X('seated-leg-curl', 'Seated leg curl', 'hamcurl', ['legcurl'], { Hamstrings: 1 }, { kind: 'iso', load: 'machine', start: 0.4, stretch: true, cue: 'Seated beats lying for hamstring growth (Maeo 2021). Lean forward.' }),
  // ---- quad isolation
  X('leg-ext', 'Leg extension', 'quadiso', ['legext'], { Quads: 1 }, { kind: 'iso', load: 'machine', start: 0.35, cue: 'Lean back to stretch the front of the thigh, 1 s squeeze at the top.' }),
  X('reverse-nordic', 'Reverse Nordic', 'quadiso', [], { Quads: 1 }, { kind: 'iso', load: 'bw', bw: 0.45, rep: [6, 15], stretch: true, cue: 'Kneel, body straight from knees to head, lean back slowly, return.' }),
  // ---- calves
  X('db-calf-raise', 'Single-leg calf raise (step)', 'calf', ['dumbbells'], { Calves: 1 }, { kind: 'iso', load: 'db1', start: 0.1, uni: true, stretch: true, rep: [10, 20], cue: 'Ball of foot on a plate or step, full stretch at the bottom, 1 s pause.' }),
  X('legpress-calf', 'Leg press calf raise', 'calf', ['legpress'], { Calves: 1 }, { kind: 'iso', load: 'machine', start: 0.8, stretch: true, rep: [10, 20], cue: 'Deep stretch, pause, push through the big toe.' }),
  // ---- horizontal press
  X('bb-bench', 'Barbell bench press', 'hpush', ['barbell', 'bench', 'rack'], { Chest: 1, Triceps: 0.5, Shoulders: 0.4 }, { kind: 'big', load: 'bb', start: 0.6, cue: 'Shoulder blades back and down, bar to lower chest, feet planted.' }),
  X('db-bench', 'Dumbbell bench press', 'hpush', ['dumbbells', 'bench'], { Chest: 1, Triceps: 0.4, Shoulders: 0.4 }, { kind: 'compound', load: 'db', start: 0.25, stretch: true, cue: 'Deep stretch at the bottom, press up and slightly in.' }),
  X('db-incline', 'Incline dumbbell press', 'hpush', ['dumbbells', 'incline'], { Chest: 0.9, Shoulders: 0.6, Triceps: 0.4 }, { kind: 'compound', load: 'db', start: 0.22, stretch: true, cue: 'Bench at 30°, elbows ~45° from your sides.' }),
  X('bb-incline', 'Incline barbell press', 'hpush', ['barbell', 'incline', 'rack'], { Chest: 0.9, Shoulders: 0.6, Triceps: 0.4 }, { kind: 'big', load: 'bb', start: 0.5, cue: 'Bench at 30°, bar to upper chest.' }),
  X('dips', 'Dips', 'hpush', ['dipbars'], { Chest: 0.8, Triceps: 0.9, Shoulders: 0.4 }, { kind: 'compound', load: 'bwplus', bw: 0.9, stretch: true, cue: 'Lean forward a little, lower until shoulders are below elbows.' }),
  X('pushup', 'Push-up (deficit on dumbbells)', 'hpush', [], { Chest: 1, Triceps: 0.5, Shoulders: 0.4 }, { kind: 'compound', load: 'bw', bw: 0.65, rep: [8, 25], stretch: true, cue: 'Hands on dumbbells for a deeper stretch, body rigid.' }),
  // ---- chest fly
  X('cable-fly', 'Cable fly (low to high)', 'fly', ['cable'], { Chest: 1, Shoulders: 0.3 }, { kind: 'iso', load: 'cable', start: 0.1, stretch: true, cue: 'Step forward so arms are stretched behind you at the start.' }),
  X('db-fly', 'Dumbbell fly', 'fly', ['dumbbells', 'bench'], { Chest: 1 }, { kind: 'iso', load: 'db', start: 0.1, stretch: true, cue: 'Slight elbow bend, sink deep, squeeze up.' }),
  // ---- overhead press
  X('db-shoulder-press', 'Seated dumbbell shoulder press', 'vpush', ['dumbbells', 'incline'], { Shoulders: 1, Triceps: 0.5 }, { kind: 'compound', load: 'db', start: 0.2, cue: 'Bench upright, lower to ear level, press up.' }),
  X('bb-ohp', 'Barbell overhead press', 'vpush', ['barbell', 'rack'], { Shoulders: 1, Triceps: 0.5, Abs: 0.2 }, { kind: 'big', load: 'bb', start: 0.4, cue: 'Squeeze glutes, bar path close to your face, head through at the top.' }),
  X('db-standing-press', 'Standing dumbbell press', 'vpush', ['dumbbells'], { Shoulders: 1, Triceps: 0.5, Abs: 0.3 }, { kind: 'compound', load: 'db', start: 0.18, cue: 'Ribs down, press straight up.' }),
  // ---- side / rear delts
  X('db-lateral', 'Dumbbell lateral raise', 'lateral', ['dumbbells'], { Shoulders: 1 }, { kind: 'iso', load: 'db', start: 0.07, rep: [12, 20], cue: 'Lead with elbows, stop at shoulder height, slow down.' }),
  X('cable-lateral', 'Cable lateral raise (behind the body)', 'lateral', ['cable'], { Shoulders: 1 }, { kind: 'iso', load: 'cable', start: 0.05, uni: true, stretch: true, rep: [12, 20], cue: 'Cable behind you so the delt is loaded at the bottom.' }),
  X('cable-face-pull', 'Cable face pull', 'reardelt', ['cable'], { Shoulders: 0.7, Back: 0.5 }, { kind: 'iso', load: 'cable', start: 0.15, rep: [12, 20], cue: 'Rope to eyebrows, elbows high, rotate thumbs back.' }),
  X('cable-reverse-fly', 'Cable reverse fly', 'reardelt', ['cable'], { Shoulders: 0.8, Back: 0.4 }, { kind: 'iso', load: 'cable', start: 0.05, rep: [12, 20], cue: 'Cross the cables, sweep arms wide at shoulder height.' }),
  X('db-rear-fly', 'Chest-supported rear-delt fly', 'reardelt', ['dumbbells', 'incline'], { Shoulders: 0.8, Back: 0.4 }, { kind: 'iso', load: 'db', start: 0.06, rep: [12, 20], cue: 'Chest on the incline bench, pinkies lead, no swinging.' }),
  // ---- vertical pull
  X('pullup', 'Pull-up', 'vpull', ['pullup'], { Back: 1, Biceps: 0.6 }, { kind: 'compound', load: 'bwplus', bw: 0.95, stretch: true, cue: 'Full hang at the bottom, chest toward the bar.' }),
  X('chinup', 'Chin-up', 'vpull', ['pullup'], { Back: 0.9, Biceps: 0.8 }, { kind: 'compound', load: 'bwplus', bw: 0.95, stretch: true, cue: 'Palms facing you, full hang, chin over.' }),
  X('lat-pulldown', 'Lat pulldown (cable)', 'vpull', ['cable'], { Back: 1, Biceps: 0.5 }, { kind: 'compound', load: 'cable', start: 0.5, stretch: true, cue: 'Seated or kneeling under the high pulley, full stretch up, elbows to ribs.' }),
  X('cable-sa-pulldown', 'Single-arm cable pulldown', 'vpull', ['cable'], { Back: 1, Biceps: 0.4 }, { kind: 'compound', load: 'cable', start: 0.2, uni: true, stretch: true, cue: 'Reach up and across for a big lat stretch, pull elbow to hip.' }),
  X('straight-arm-pd', 'Straight-arm cable pulldown', 'vpull', ['cable'], { Back: 1 }, { kind: 'iso', load: 'cable', start: 0.15, stretch: true, rep: [10, 15], cue: 'Hinge slightly, arms long, sweep the bar to your thighs.' }),
  // ---- rows
  X('db-row', 'One-arm dumbbell row', 'hpull', ['dumbbells', 'bench'], { Back: 1, Biceps: 0.4 }, { kind: 'compound', load: 'db', start: 0.28, uni: true, stretch: true, cue: 'Hand and knee on the bench, let the shoulder drop forward, row to the hip.' }),
  X('db-cs-row', 'Chest-supported dumbbell row', 'hpull', ['dumbbells', 'incline'], { Back: 1, Biceps: 0.4, Shoulders: 0.3 }, { kind: 'compound', load: 'db', start: 0.22, stretch: true, cue: 'Chest on the incline bench — no lower-back strain after a long shift.' }),
  X('bb-row', 'Barbell row', 'hpull', ['barbell'], { Back: 1, Biceps: 0.4, Hamstrings: 0.2 }, { kind: 'big', load: 'bb', start: 0.45, cue: 'Hinge to ~45°, pull to the belly button.' }),
  X('cable-row', 'Seated cable row', 'hpull', ['cable'], { Back: 1, Biceps: 0.4 }, { kind: 'compound', load: 'cable', start: 0.45, stretch: true, cue: 'Let the shoulders reach forward, then row and squeeze.' }),
  X('inverted-row', 'Inverted row (bar in rack)', 'hpull', ['barbell', 'rack'], { Back: 1, Biceps: 0.4 }, { kind: 'compound', load: 'bw', bw: 0.55, rep: [8, 20], cue: 'Body straight, pull chest to the bar. Feet further forward = harder.' }),
  // ---- biceps
  X('db-incline-curl', 'Incline dumbbell curl', 'biceps', ['dumbbells', 'incline'], { Biceps: 1 }, { kind: 'iso', load: 'db', start: 0.08, stretch: true, cue: 'Arms hang behind you — big stretch on the biceps.' }),
  X('bayesian-curl', 'Bayesian cable curl', 'biceps', ['cable'], { Biceps: 1 }, { kind: 'iso', load: 'cable', start: 0.07, uni: true, stretch: true, cue: 'Face away from the cable, arm behind you, curl forward.' }),
  X('db-curl', 'Dumbbell curl', 'biceps', ['dumbbells'], { Biceps: 1, Forearms: 0.3 }, { kind: 'iso', load: 'db', start: 0.1, cue: 'Elbows still, full range, slow lower.' }),
  X('db-hammer', 'Hammer curl', 'biceps', ['dumbbells'], { Biceps: 0.7, Forearms: 0.7 }, { kind: 'iso', load: 'db', start: 0.11, cue: 'Thumbs up, elbows pinned.' }),
  X('bb-curl', 'Barbell curl', 'biceps', ['barbell'], { Biceps: 1, Forearms: 0.3 }, { kind: 'iso', load: 'bb', start: 0.3, cue: 'No swinging, squeeze at the top.' }),
  // ---- triceps
  X('cable-oh-ext', 'Overhead cable triceps extension', 'triceps', ['cable'], { Triceps: 1 }, { kind: 'iso', load: 'cable', start: 0.15, stretch: true, cue: 'Overhead beats pushdowns for triceps growth (Maeo 2023). Deep stretch behind the head.' }),
  X('db-oh-ext', 'Overhead dumbbell triceps extension', 'triceps', ['dumbbells'], { Triceps: 1 }, { kind: 'iso', load: 'db1', start: 0.15, stretch: true, cue: 'One dumbbell, two hands, lower behind the head.' }),
  X('cable-pushdown', 'Cable pushdown', 'triceps', ['cable'], { Triceps: 1 }, { kind: 'iso', load: 'cable', start: 0.2, cue: 'Elbows pinned, full lockout.' }),
  X('db-skull', 'Dumbbell skull crusher', 'triceps', ['dumbbells', 'bench'], { Triceps: 1 }, { kind: 'iso', load: 'db', start: 0.08, stretch: true, cue: 'Lower beside your head, elbows slightly back.' }),
  X('cg-bench', 'Close-grip bench press', 'triceps', ['barbell', 'bench', 'rack'], { Triceps: 0.9, Chest: 0.6 }, { kind: 'compound', load: 'bb', start: 0.5, cue: 'Hands shoulder-width, elbows tucked.' }),
  // ---- core
  X('ghd-situp', 'GHD sit-up', 'core', ['ghd'], { Abs: 1, Obliques: 0.3 }, { kind: 'iso', load: 'bw', bw: 0.35, rep: [10, 20], stretch: true, cue: 'Start small: lean back to parallel, sit up. Full range once your abs are used to it.' }),
  X('hanging-knee-raise', 'Hanging knee raise', 'core', ['pullup'], { Abs: 1, Obliques: 0.4 }, { kind: 'iso', load: 'bw', bw: 0.3, rep: [8, 20], cue: 'Curl the pelvis up, not just the knees.' }),
  X('cable-crunch', 'Kneeling cable crunch', 'core', ['cable'], { Abs: 1 }, { kind: 'iso', load: 'cable', start: 0.35, rep: [10, 20], cue: 'Hips still, curl ribs to pelvis.' }),
  X('pallof', 'Pallof press', 'core', ['cable'], { Obliques: 1, Abs: 0.5 }, { kind: 'iso', load: 'cable', start: 0.1, uni: true, rep: [10, 15], cue: 'Side-on to the cable, press out and resist the twist.' }),
  X('woodchop', 'Cable woodchop', 'core', ['cable'], { Obliques: 1, Abs: 0.4 }, { kind: 'iso', load: 'cable', start: 0.12, uni: true, rep: [10, 15], cue: 'Rotate through the trunk, arms long.' }),
  X('plank', 'Plank', 'core', [], { Abs: 1, Obliques: 0.3 }, { kind: 'iso', load: 'bw', timed: true, rep: [30, 60], cue: 'Squeeze glutes, ribs down.' }),
  X('side-plank', 'Side plank', 'core', [], { Obliques: 1, Abs: 0.3 }, { kind: 'iso', load: 'bw', timed: true, uni: true, rep: [20, 45], cue: 'Hips high, straight line.' }),
  // ---- carry / power / Hyrox
  X('farmer-carry', 'Farmer carry', 'carry', ['dumbbells'], { Forearms: 1, Back: 0.4, Abs: 0.3 }, { kind: 'compound', load: 'db', start: 0.3, timed: true, rep: [30, 60], cue: 'Heavy dumbbells, tall posture, quick steps. Hyrox-specific.' }),
  X('jump-squat', 'Jump squat', 'power', [], { Quads: 0.6, Glutes: 0.6, Calves: 0.4 }, { kind: 'compound', load: 'bw', bw: 0.6, rep: [5, 8], cue: 'Explode up, land soft, reset each rep. Quality over fatigue.' }),
  X('box-jump', 'Box jump', 'power', ['box'], { Quads: 0.6, Glutes: 0.6, Calves: 0.4 }, { kind: 'compound', load: 'bw', bw: 0.6, rep: [4, 6], cue: 'Jump up, step down. Full rest between sets.' }),
  X('burpee-broad-jump', 'Burpee broad jump', 'hyrox', [], { Quads: 0.5, Glutes: 0.5, Chest: 0.3 }, { kind: 'compound', load: 'bw', bw: 0.6, rep: [6, 12], cue: 'Hyrox station: chest to floor, jump forward, keep a steady rhythm.' }),
  X('wall-ball', 'Wall ball', 'hyrox', ['medball'], { Quads: 0.7, Shoulders: 0.5, Glutes: 0.4 }, { kind: 'compound', load: 'bw', bw: 0.3, rep: [12, 25], cue: 'Full squat, drive the ball to the target. Hyrox station.' }),
  X('db-thruster', 'Dumbbell thruster', 'hyrox', ['dumbbells'], { Quads: 0.7, Shoulders: 0.7, Glutes: 0.4, Triceps: 0.3 }, { kind: 'compound', load: 'db', start: 0.12, rep: [10, 15], cue: 'Front squat into press in one motion.' }),
];

export const byId = Object.fromEntries(EXERCISES.map((e) => [e.id, e]));
export const canDo = (ex, eq) => ex.equip.every((k) => eq.includes(k));
