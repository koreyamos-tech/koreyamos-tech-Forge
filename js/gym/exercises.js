// Exercise library for gym strength sessions (offshore gym: dumbbells, bench, barbell + rack, GHD, cables…).
// muscles: share of the work per muscle group (Forge's 12 groups). 1 = prime mover; ≥0.5 counts as half a set.
// load: 'bb' barbell total · 'db' per hand (two dumbbells) · 'db1' one dumbbell · 'cable' stack · 'kb' kettlebell
//       'bw' bodyweight only (reps progress) · 'bwplus' bodyweight + optional added weight · 'machine' stack
// bw: share of bodyweight moved (for bodyweight lifts). start: first-time guess as a fraction of bodyweight.
// stretch: loads the muscle at long lengths (Maeo 2021/2023, Wolf 2023 — tends to grow more muscle).
// acc: rotates in as an accessory, never picked as a block's main lift (★) while an older lift fits — so adding exercises
//      to the library doesn't change the main lifts Korey is partway through a block with.
// top: backed by a growth, strength or economy trial — rotates in more often. low: weaker or awkward pick — rarely planned, still in Add.
// travel: needs room to walk, or a fiddly set-up (Nordic curl) — never planned, still in Add.
// tiny: cuff-sized weights that never double on their own.
// timed: reps are seconds. uni: done one side at a time (sets take twice as long).

export const EQUIPMENT = [
  ['dumbbells', 'Dumbbells'], ['bench', 'Flat bench'], ['incline', 'Adjustable / incline bench'],
  ['barbell', 'Barbell + plates'], ['rack', 'Squat rack'], ['ghd', 'GHD (glute-ham developer)'],
  ['cable', 'Cable machine'], ['pullup', 'Pull-up bar'], ['dipbars', 'Dip bars'],
  ['kettlebell', 'Kettlebells'], ['box', 'Plyo box / step'], ['medball', 'Medicine ball'],
  ['legpress', 'Leg press'], ['legext', 'Leg extension machine'], ['legcurl', 'Leg curl machine'],
];

export const PATTERNS = {
  squat: 'Squat', hinge: 'Hinge', lunge: 'Single-leg', hips: 'Hips', hamcurl: 'Hamstring curl', quadiso: 'Quad isolation', calf: 'Calves',
  hpush: 'Horizontal press', fly: 'Chest fly', vpush: 'Overhead press', lateral: 'Side delts', reardelt: 'Rear delts + rotator cuff',
  vpull: 'Vertical pull', hpull: 'Row', biceps: 'Biceps', triceps: 'Triceps', core: 'Core', carry: 'Grip + carry', power: 'Power', hyrox: 'Hyrox',
};

const X = (id, name, pattern, equip, muscles, o = {}) => ({ id, name, pattern, equip, muscles, kind: o.kind || 'iso', load: o.load || 'db', ...o });

export const EXERCISES = [
  // ---- squat
  X('bb-back-squat', 'Barbell back squat', 'squat', ['barbell', 'rack'], { Quads: 1, Glutes: 0.7, Hamstrings: 0.2 }, { kind: 'big', load: 'bb', start: 0.6, stretch: true, cue: 'Brace, sit between your heels, hips and chest rise together.' }),
  X('bb-front-squat', 'Barbell front squat', 'squat', ['barbell', 'rack'], { Quads: 1, Glutes: 0.5, Abs: 0.3 }, { kind: 'big', load: 'bb', start: 0.45, stretch: true, cue: 'Elbows high, stay upright, knees forward.' }),
  X('db-goblet-squat', 'Goblet squat', 'squat', ['dumbbells'], { Quads: 1, Glutes: 0.6 }, { kind: 'compound', load: 'db1', start: 0.22, stretch: true, cue: 'Dumbbell at your chest, elbows inside knees, sit deep.' }),
  X('legpress', 'Leg press', 'squat', ['legpress'], { Quads: 1, Glutes: 0.5 }, { kind: 'compound', load: 'machine', start: 1.0, stretch: true, cue: 'Feet mid-platform, lower until hips start to curl.' }),
  X('bb-pause-squat', 'Paused back squat', 'squat', ['barbell', 'rack'], { Quads: 1, Glutes: 0.7, Hamstrings: 0.2 }, { acc: true, kind: 'compound', load: 'bb', start: 0.5, stretch: true, cue: 'Two full seconds at the bottom, stay tight, then drive.' }),
  X('bb-box-squat', 'Barbell box squat (to the bench)', 'squat', ['barbell', 'rack', 'bench'], { Quads: 0.9, Glutes: 0.9, Hamstrings: 0.4 }, { acc: true, kind: 'compound', load: 'bb', start: 0.5, cue: 'Sit back to the bench, touch without relaxing, stand up.' }),
  X('db-front-squat', 'Dumbbell front squat', 'squat', ['dumbbells'], { Quads: 1, Glutes: 0.5, Abs: 0.3 }, { acc: true, kind: 'compound', load: 'db', start: 0.14, stretch: true, cue: 'Dumbbells on your shoulders, elbows up, tall chest.' }),
  X('db-heel-squat', 'Heels-raised goblet squat', 'squat', ['dumbbells'], { Quads: 1, Glutes: 0.4 }, { acc: true, kind: 'compound', load: 'db1', start: 0.2, stretch: true, cue: 'Heels on a small plate, knees travel far forward, stay upright.' }),
  X('bb-half-squat', 'Barbell half squat (to the pins)', 'squat', ['barbell', 'rack'], { Quads: 1, Glutes: 0.5 }, { acc: true, top: true, kind: 'compound', load: 'bb', start: 0.7, cue: 'Pins at a 90° knee. Touch, then drive up fast. Used in the running- and cycling-economy trials.' }),
  // ---- hinge
  X('bb-rdl', 'Barbell Romanian deadlift', 'hinge', ['barbell'], { Hamstrings: 1, Glutes: 0.8, Back: 0.3 }, { kind: 'big', load: 'bb', start: 0.55, stretch: true, top: true, cue: 'Soft knees, push hips back until hamstrings are long, bar close.' }),
  X('db-rdl', 'Dumbbell Romanian deadlift', 'hinge', ['dumbbells'], { Hamstrings: 1, Glutes: 0.8, Back: 0.3 }, { kind: 'compound', load: 'db', start: 0.22, stretch: true, top: true, cue: 'Dumbbells slide down your thighs, hips back, flat back.' }),
  X('bb-deadlift', 'Barbell deadlift', 'hinge', ['barbell'], { Glutes: 0.8, Hamstrings: 0.7, Back: 0.6, Quads: 0.4, Forearms: 0.3 }, { kind: 'big', load: 'bb', start: 0.8, cue: 'Bar over mid-foot, push the floor away, lock out with glutes.', goals: ['strength', 'endurance'] }),
  X('db-sl-rdl', 'Single-leg dumbbell RDL', 'hinge', ['dumbbells'], { Hamstrings: 0.9, Glutes: 1 }, { kind: 'compound', load: 'db', start: 0.15, uni: true, stretch: true, cue: 'Hips square, reach the free leg back, slow lower.' }),
  X('ghd-hip-ext', 'GHD hip extension', 'hinge', ['ghd'], { Glutes: 1, Hamstrings: 0.8, Back: 0.4 }, { kind: 'compound', load: 'bwplus', bw: 0.5, start: 0.15, top: true, cue: 'Hips just past the pads, feet flat on the plate. Fold down, squeeze glutes to come up. Hold a dumbbell to add load.' }),
  X('bb-hip-thrust', 'Barbell hip thrust', 'hinge', ['barbell', 'bench'], { Glutes: 1, Hamstrings: 0.3 }, { kind: 'compound', load: 'bb', start: 0.7, top: true, cue: 'Upper back on the bench, chin tucked, full lockout, 1 s squeeze.' }),
  X('db-hip-thrust', 'Dumbbell hip thrust', 'hinge', ['dumbbells', 'bench'], { Glutes: 1, Hamstrings: 0.3 }, { kind: 'compound', load: 'db1', start: 0.3, cue: 'Dumbbell on hips, drive through heels, pause at the top.' }),
  X('cable-pull-through', 'Cable pull-through', 'hinge', ['cable'], { Glutes: 1, Hamstrings: 0.5 }, { kind: 'iso', load: 'cable', start: 0.3, cue: 'Rope between legs, hips back, snap hips through.' }),
  X('kb-swing', 'Kettlebell swing', 'hinge', ['kettlebell'], { Glutes: 1, Hamstrings: 0.6, Back: 0.3 }, { kind: 'compound', load: 'kb', start: 0.25, cue: 'Hike it back, snap the hips — arms just guide.' }),
  X('bb-sumo-deadlift', 'Sumo deadlift', 'hinge', ['barbell'], { Glutes: 0.9, Quads: 0.6, Hamstrings: 0.5, Back: 0.5, Forearms: 0.3 }, { acc: true, kind: 'big', load: 'bb', start: 0.75, cue: 'Wide stance, knees out over your toes, chest up.', goals: ['strength', 'endurance'] }),
  X('bb-good-morning', 'Barbell good morning', 'hinge', ['barbell', 'rack'], { Hamstrings: 1, Glutes: 0.7, Back: 0.5 }, { acc: true, load: 'bb', start: 0.28, rep: [8, 12], stretch: true, cue: 'Start light. Hips back, soft knees, flat back.' }),
  X('db-bstance-rdl', 'Staggered-stance dumbbell RDL', 'hinge', ['dumbbells'], { Hamstrings: 1, Glutes: 0.9 }, { acc: true, kind: 'compound', load: 'db', start: 0.18, uni: true, stretch: true, cue: 'Most of your weight on the front leg; the back foot is a kickstand.' }),
  X('sl-hip-thrust', 'Single-leg hip thrust', 'hinge', ['bench'], { Glutes: 1, Hamstrings: 0.4 }, { acc: true, load: 'bw', bw: 0.6, uni: true, rep: [8, 15], cue: 'Drive through one heel, keep both hips level.' }),
  X('ghd-sl-hip-ext', 'Single-leg GHD hip extension', 'hinge', ['ghd'], { Glutes: 1, Hamstrings: 0.9, Back: 0.3 }, { acc: true, load: 'bw', bw: 0.7, uni: true, rep: [6, 12], stretch: true, cue: 'One foot locked in, hips square, come up to a straight line.' }),
  X('ghd-back-ext', 'GHD back extension', 'hinge', ['ghd'], { Back: 0.6, Glutes: 0.7, Hamstrings: 0.5 }, { acc: true, load: 'bwplus', bw: 0.45, start: 0.08, rep: [12, 20], cue: 'Flat back the whole way, stop in a straight line. Holds your bike position late in the ride.' }),
  X('cable-kickback', 'Cable glute kickback', 'hips', ['cable'], { Glutes: 1, Hamstrings: 0.3 }, { acc: true, load: 'cable', start: 0.08, uni: true, rep: [10, 15], top: true, cue: 'Push the heel back, not up — no arching.' }),
  // ---- single leg
  X('db-bulgarian', 'Bulgarian split squat', 'lunge', ['dumbbells', 'bench'], { Quads: 1, Glutes: 0.9 }, { kind: 'compound', load: 'db', start: 0.13, uni: true, stretch: true, top: true, cue: 'Rear foot on the bench, lean slightly forward for glutes, deep front knee.' }),
  X('db-reverse-lunge', 'Dumbbell reverse lunge', 'lunge', ['dumbbells'], { Quads: 0.8, Glutes: 0.9 }, { kind: 'compound', load: 'db', start: 0.15, uni: true, stretch: true, cue: 'Long step back, back knee to just above the floor.' }),
  X('db-walking-lunge', 'Dumbbell walking lunge', 'lunge', ['dumbbells'], { Quads: 0.8, Glutes: 0.9 }, { kind: 'compound', load: 'db', start: 0.15, uni: true, travel: true, cue: 'Steady stride, upright torso. Hyrox-specific.' }),
  X('db-step-up', 'Dumbbell step-up', 'lunge', ['dumbbells', 'bench'], { Quads: 0.9, Glutes: 0.8 }, { kind: 'compound', load: 'db', start: 0.12, uni: true, cue: 'Whole foot on the bench, drive through the heel, don’t push off the back leg.' }),
  X('db-forward-lunge', 'Dumbbell forward lunge', 'lunge', ['dumbbells'], { Quads: 1, Glutes: 0.8 }, { acc: true, kind: 'compound', load: 'db', start: 0.13, uni: true, cue: 'Step out, sink straight down, push back to the start.' }),
  X('db-split-squat', 'Dumbbell split squat', 'lunge', ['dumbbells'], { Quads: 0.9, Glutes: 0.8 }, { acc: true, kind: 'compound', load: 'db', start: 0.15, uni: true, stretch: true, cue: 'Feet stay put, drop straight down, front foot does the work.' }),
  X('bb-reverse-lunge', 'Barbell reverse lunge', 'lunge', ['barbell', 'rack'], { Quads: 0.8, Glutes: 1 }, { acc: true, kind: 'compound', load: 'bb', start: 0.32, uni: true, stretch: true, cue: 'Bar on your back, long step back, drive through the front heel.' }),
  X('db-lateral-lunge', 'Goblet lateral lunge', 'lunge', ['dumbbells'], { Quads: 0.9, Glutes: 0.9 }, { acc: true, load: 'db1', start: 0.14, uni: true, rep: [8, 12], stretch: true, cue: 'Big step sideways, sit into that hip, other leg stays straight.' }),
  X('sl-box-squat', 'Single-leg squat to the bench', 'lunge', ['bench'], { Quads: 1, Glutes: 0.9 }, { acc: true, load: 'bw', bw: 0.85, uni: true, rep: [5, 10], cue: 'Sit down slowly on one leg, touch, stand without rocking.' }),
  X('bb-bulgarian', 'Barbell Bulgarian split squat', 'lunge', ['barbell', 'rack', 'bench'], { Quads: 1, Glutes: 0.9 }, { acc: true, kind: 'compound', load: 'bb', start: 0.3, uni: true, stretch: true, cue: 'For when the dumbbells get too light. Rear foot on the bench, front foot planted.' }),
  // ---- hips
  X('cable-hip-abd', 'Standing cable hip abduction', 'hips', ['cable'], { Glutes: 1 }, { acc: true, top: true, load: 'cable', start: 0.06, uni: true, rep: [10, 15], cue: 'Leg out to the side, toes forward, no leaning. The side glute keeps your hips level when you run.' }),
  X('cable-hip-flex', 'Standing cable knee drive', 'hips', ['cable'], { Abs: 0.6, Quads: 0.5 }, { acc: true, load: 'cable', start: 0.08, uni: true, rep: [8, 12], cue: 'Ankle strap, knee up to hip height, stay tall. Works the hip flexors for running and pedalling.' }),
  X('side-hip-raise', 'Side-lying hip raise', 'hips', ['dumbbells'], { Glutes: 1 }, { acc: true, load: 'db1', start: 0.03, uni: true, rep: [12, 20], cue: 'Light dumbbell on the thigh, toes forward, leg slightly behind you.' }),
  // ---- hamstring curl
  X('ghd-ham-raise', 'GHD glute-ham raise', 'hamcurl', ['ghd'], { Hamstrings: 1, Calves: 0.2, Glutes: 0.3 }, { kind: 'iso', load: 'bw', bw: 0.6, rep: [4, 10], top: true, cue: 'Knees just behind the pads, press your toes into the foot plate, curl back up with hamstrings.' }),
  X('nordic', 'Nordic curl (heels under a loaded bar)', 'hamcurl', ['barbell', 'rack'], { Hamstrings: 1 }, { kind: 'iso', load: 'bw', bw: 0.7, rep: [3, 8], stretch: true, low: true, travel: true, cue: 'Lower as slowly as you can, catch with hands, push back up.' }),
  X('cable-leg-curl', 'Standing cable leg curl', 'hamcurl', ['cable'], { Hamstrings: 1 }, { kind: 'iso', load: 'cable', start: 0.1, uni: true, cue: 'Ankle strap, lean forward slightly so hips stay flexed (longer hamstring).' }),
  X('seated-leg-curl', 'Seated leg curl', 'hamcurl', ['legcurl'], { Hamstrings: 1 }, { kind: 'iso', load: 'machine', start: 0.4, stretch: true, cue: 'Seated beats lying for hamstring growth (Maeo 2021). Lean forward.' }),
  X('db-leg-curl', 'Lying dumbbell leg curl', 'hamcurl', ['dumbbells', 'bench'], { Hamstrings: 1 }, { acc: true, load: 'db1', start: 0.1, rep: [8, 15], low: true, cue: 'Dumbbell held between your feet, hips pressed into the bench.' }),
  X('slider-leg-curl', 'Sliding leg curl (towel)', 'hamcurl', [], { Hamstrings: 1, Glutes: 0.5 }, { acc: true, load: 'bw', bw: 0.45, rep: [6, 12], stretch: true, cue: 'Heels on a towel on a smooth floor, hips stay high.' }),
  X('cable-seated-curl', 'Seated cable leg curl', 'hamcurl', ['cable', 'bench'], { Hamstrings: 1 }, { acc: true, top: true, load: 'cable', start: 0.1, uni: true, rep: [10, 15], stretch: true, cue: 'Sit and lean forward: hamstrings grow more when trained seated.' }),
  // ---- quad isolation
  X('leg-ext', 'Leg extension', 'quadiso', ['legext'], { Quads: 1 }, { kind: 'iso', load: 'machine', start: 0.35, cue: 'Lean back to stretch the front of the thigh, 1 s squeeze at the top.' }),
  X('reverse-nordic', 'Reverse Nordic', 'quadiso', [], { Quads: 1 }, { kind: 'iso', load: 'bw', bw: 0.45, rep: [6, 15], stretch: true, cue: 'Kneel, body straight from knees to head, lean back slowly, return.' }),
  X('cable-leg-ext', 'Single-leg cable leg extension', 'quadiso', ['cable'], { Quads: 1 }, { acc: true, load: 'cable', start: 0.08, uni: true, rep: [10, 15], cue: 'Ankle strap, thigh still, straighten the knee all the way.' }),
  X('sissy-squat', 'Sissy squat (holding the rack)', 'quadiso', ['rack'], { Quads: 1 }, { acc: true, load: 'bw', bw: 0.6, rep: [8, 15], stretch: true, low: true, cue: 'Heels up, knees forward, straight line from knees to shoulders.' }),
  X('wall-sit', 'Wall sit', 'quadiso', [], { Quads: 1, Glutes: 0.3 }, { acc: true, load: 'bw', timed: true, rep: [30, 60], low: true, cue: 'Thighs level, back flat on the wall, hands off your legs.' }),
  // ---- calves
  X('db-calf-raise', 'Single-leg calf raise (step)', 'calf', ['dumbbells'], { Calves: 1 }, { kind: 'iso', load: 'db1', start: 0.1, uni: true, stretch: true, rep: [10, 20], top: true, cue: 'Ball of foot on a plate or step, full stretch at the bottom, 1 s pause.' }),
  X('legpress-calf', 'Leg press calf raise', 'calf', ['legpress'], { Calves: 1 }, { kind: 'iso', load: 'machine', start: 0.8, stretch: true, rep: [10, 20], cue: 'Deep stretch, pause, push through the big toe.' }),
  X('bb-calf-raise', 'Standing barbell calf raise', 'calf', ['barbell', 'rack'], { Calves: 1 }, { acc: true, load: 'bb', start: 0.5, stretch: true, rep: [10, 15], top: true, cue: 'Balls of your feet on a plate, full stretch, 1 s at the top.' }),
  X('db-seated-calf', 'Seated dumbbell calf raise', 'calf', ['dumbbells', 'bench'], { Calves: 1 }, { acc: true, load: 'db', start: 0.18, stretch: true, rep: [12, 20], cue: 'Knees bent to hit the deep calf (soleus), the one running leans on.' }),
  X('bb-calf-stretch', 'Bottom-half barbell calf raise', 'calf', ['barbell', 'rack'], { Calves: 1 }, { acc: true, top: true, load: 'bb', start: 0.4, stretch: true, rep: [12, 20], cue: 'Heels below the plate up to level, no higher. The stretched half grew calves most.' }),
  X('bb-seated-calf', 'Seated barbell calf raise', 'calf', ['barbell', 'bench'], { Calves: 1 }, { acc: true, load: 'bb', start: 0.5, stretch: true, rep: [10, 15], cue: 'Padded bar just above the knees, pause in the stretch. Heavier than dumbbells for the soleus.' }),
  // ---- horizontal press
  X('bb-bench', 'Barbell bench press', 'hpush', ['barbell', 'bench', 'rack'], { Chest: 1, Triceps: 0.5, Shoulders: 0.4 }, { kind: 'big', load: 'bb', start: 0.6, top: true, cue: 'Shoulder blades back and down, bar to lower chest, feet planted.' }),
  X('db-bench', 'Dumbbell bench press', 'hpush', ['dumbbells', 'bench'], { Chest: 1, Triceps: 0.4, Shoulders: 0.4 }, { kind: 'compound', load: 'db', start: 0.25, stretch: true, top: true, cue: 'Deep stretch at the bottom, press up and slightly in.' }),
  X('db-incline', 'Incline dumbbell press', 'hpush', ['dumbbells', 'incline'], { Chest: 0.9, Shoulders: 0.6, Triceps: 0.4 }, { kind: 'compound', load: 'db', start: 0.22, stretch: true, top: true, cue: 'Bench at 30°, elbows ~45° from your sides.' }),
  X('bb-incline', 'Incline barbell press', 'hpush', ['barbell', 'incline', 'rack'], { Chest: 0.9, Shoulders: 0.6, Triceps: 0.4 }, { kind: 'big', load: 'bb', start: 0.5, top: true, cue: 'Bench at 30°, bar to upper chest.' }),
  X('dips', 'Dips', 'hpush', ['dipbars'], { Chest: 0.8, Triceps: 0.9, Shoulders: 0.4 }, { kind: 'compound', load: 'bwplus', bw: 0.9, stretch: true, cue: 'Lean forward a little, lower until shoulders are below elbows.' }),
  X('pushup', 'Push-up (deficit on dumbbells)', 'hpush', [], { Chest: 1, Triceps: 0.5, Shoulders: 0.4 }, { kind: 'compound', load: 'bw', bw: 0.65, rep: [8, 25], stretch: true, cue: 'Hands on dumbbells for a deeper stretch, body rigid.' }),
  X('bb-pause-bench', 'Paused bench press', 'hpush', ['barbell', 'bench', 'rack'], { Chest: 1, Triceps: 0.5, Shoulders: 0.4 }, { acc: true, kind: 'compound', load: 'bb', start: 0.52, stretch: true, cue: 'Two seconds still on the chest, then press.' }),
  X('db-floor-press', 'Dumbbell floor press', 'hpush', ['dumbbells'], { Chest: 0.9, Triceps: 0.7, Shoulders: 0.3 }, { acc: true, kind: 'compound', load: 'db', start: 0.24, cue: 'Upper arms touch the floor softly, pause, press.' }),
  X('db-squeeze-press', 'Dumbbell squeeze press', 'hpush', ['dumbbells', 'bench'], { Chest: 1, Triceps: 0.6, Shoulders: 0.3 }, { acc: true, kind: 'compound', load: 'db', start: 0.18, cue: 'Push the dumbbells into each other the whole way.' }),
  X('cable-chest-press', 'Standing cable chest press', 'hpush', ['cable'], { Chest: 1, Triceps: 0.5, Shoulders: 0.4, Abs: 0.3 }, { acc: true, kind: 'compound', load: 'cable', start: 0.18, stretch: true, cue: 'Split stance, ribs down, press forward and in.' }),
  X('pushup-feet-up', 'Feet-elevated push-up', 'hpush', ['bench'], { Chest: 1, Shoulders: 0.6, Triceps: 0.5 }, { acc: true, kind: 'compound', load: 'bw', bw: 0.74, rep: [6, 20], cue: 'Feet on the bench, body rigid, nose just off the floor.' }),
  X('db-neutral-bench', 'Neutral-grip dumbbell bench press', 'hpush', ['dumbbells', 'bench'], { Chest: 1, Triceps: 0.6, Shoulders: 0.3 }, { acc: true, kind: 'compound', load: 'db', start: 0.22, stretch: true, cue: 'Palms facing, elbows about 45°. Often kinder to the shoulders.' }),
  X('pushup-plus', 'Push-up plus', 'hpush', [], { Chest: 0.7, Shoulders: 0.5, Triceps: 0.4 }, { acc: true, load: 'bw', bw: 0.64, rep: [8, 20], cue: 'At the top, push the floor away once more with straight elbows. Works the muscle that holds the shoulder blade.' }),
  // ---- chest fly
  X('cable-fly', 'Cable fly (low to high)', 'fly', ['cable'], { Chest: 1, Shoulders: 0.3 }, { kind: 'iso', load: 'cable', start: 0.1, stretch: true, cue: 'Step forward so arms are stretched behind you at the start.' }),
  X('db-fly', 'Dumbbell fly', 'fly', ['dumbbells', 'bench'], { Chest: 1 }, { kind: 'iso', load: 'db', start: 0.1, stretch: true, cue: 'Slight elbow bend, sink deep, squeeze up.' }),
  X('db-incline-fly', 'Incline dumbbell fly', 'fly', ['dumbbells', 'incline'], { Chest: 1, Shoulders: 0.3 }, { acc: true, load: 'db', start: 0.09, stretch: true, cue: 'Bench at 30°, open wide, soft elbows.' }),
  X('cable-high-fly', 'Cable fly (high to low)', 'fly', ['cable'], { Chest: 1 }, { acc: true, load: 'cable', start: 0.1, stretch: true, cue: 'Pulleys high, sweep down and together in front of your hips.' }),
  X('cable-sa-fly', 'Single-arm cable fly', 'fly', ['cable'], { Chest: 1, Shoulders: 0.3 }, { acc: true, load: 'cable', start: 0.08, uni: true, stretch: true, cue: 'Needs only one pulley. Hug a barrel, chest stays facing forward.' }),
  // ---- overhead press
  X('db-shoulder-press', 'Seated dumbbell shoulder press', 'vpush', ['dumbbells', 'incline'], { Shoulders: 1, Triceps: 0.5 }, { kind: 'compound', load: 'db', start: 0.2, cue: 'Bench upright, lower to ear level, press up.' }),
  X('bb-ohp', 'Barbell overhead press', 'vpush', ['barbell', 'rack'], { Shoulders: 1, Triceps: 0.5, Abs: 0.2 }, { kind: 'big', load: 'bb', start: 0.4, cue: 'Squeeze glutes, bar path close to your face, head through at the top.' }),
  X('db-standing-press', 'Standing dumbbell press', 'vpush', ['dumbbells'], { Shoulders: 1, Triceps: 0.5, Abs: 0.3 }, { kind: 'compound', load: 'db', start: 0.18, cue: 'Ribs down, press straight up.' }),
  X('bb-push-press', 'Barbell push press', 'vpush', ['barbell', 'rack'], { Shoulders: 1, Triceps: 0.5, Quads: 0.3 }, { acc: true, kind: 'compound', load: 'bb', start: 0.45, cue: 'Short dip, drive with the legs, finish with the arms.' }),
  X('db-arnold', 'Arnold press', 'vpush', ['dumbbells', 'incline'], { Shoulders: 1, Triceps: 0.4 }, { acc: true, kind: 'compound', load: 'db', start: 0.16, cue: 'Start palms facing you, turn them out as you press.' }),
  X('db-sa-press', 'Single-arm dumbbell press', 'vpush', ['dumbbells'], { Shoulders: 1, Triceps: 0.5, Obliques: 0.4 }, { acc: true, kind: 'compound', load: 'db1', start: 0.17, uni: true, cue: 'One side at a time — don’t lean away from the weight.' }),
  X('pike-pushup', 'Pike push-up', 'vpush', [], { Shoulders: 1, Triceps: 0.6 }, { acc: true, kind: 'compound', load: 'bw', bw: 0.6, rep: [5, 15], cue: 'Hips high, head goes down in front of your hands.' }),
  X('bb-seated-ohp', 'Seated barbell overhead press', 'vpush', ['barbell', 'rack', 'incline'], { Shoulders: 1, Triceps: 0.5 }, { acc: true, kind: 'compound', load: 'bb', start: 0.32, cue: 'Bench upright in the rack. Good under a low ceiling.' }),
  // ---- side / rear delts
  X('db-lateral', 'Dumbbell lateral raise', 'lateral', ['dumbbells'], { Shoulders: 1 }, { kind: 'iso', load: 'db', start: 0.07, rep: [12, 20], top: true, cue: 'Lead with elbows, stop at shoulder height, slow down.' }),
  X('cable-lateral', 'Cable lateral raise (behind the body)', 'lateral', ['cable'], { Shoulders: 1 }, { kind: 'iso', load: 'cable', start: 0.05, uni: true, stretch: true, rep: [12, 20], top: true, cue: 'Cable behind you so the delt is loaded at the bottom.' }),
  X('db-lean-lateral', 'Leaning lateral raise', 'lateral', ['dumbbells'], { Shoulders: 1 }, { acc: true, load: 'db1', start: 0.07, uni: true, rep: [10, 15], cue: 'Hold a post, lean away, raise to shoulder height.' }),
  X('cable-face-pull', 'Cable face pull', 'reardelt', ['cable'], { Shoulders: 0.7, Back: 0.5 }, { kind: 'iso', load: 'cable', start: 0.15, rep: [12, 20], cue: 'Rope to eyebrows, elbows high, rotate thumbs back.' }),
  X('cable-reverse-fly', 'Cable reverse fly', 'reardelt', ['cable'], { Shoulders: 0.8, Back: 0.4 }, { kind: 'iso', load: 'cable', start: 0.05, rep: [12, 20], cue: 'Cross the cables, sweep arms wide at shoulder height.' }),
  X('db-rear-fly', 'Chest-supported rear-delt fly', 'reardelt', ['dumbbells', 'incline'], { Shoulders: 0.8, Back: 0.4 }, { kind: 'iso', load: 'db', start: 0.06, rep: [12, 20], cue: 'Chest on the incline bench, pinkies lead, no swinging.' }),
  X('db-bent-fly', 'Bent-over rear-delt fly', 'reardelt', ['dumbbells'], { Shoulders: 0.9, Back: 0.4 }, { acc: true, load: 'db', start: 0.06, rep: [12, 20], cue: 'Hinge until your chest faces the floor, sweep wide.' }),
  X('db-y-raise', 'Chest-supported Y raise', 'reardelt', ['dumbbells', 'incline'], { Shoulders: 0.9, Back: 0.5 }, { acc: true, load: 'db', start: 0.03, rep: [10, 15], tiny: true, cue: 'Very light. Thumbs up, arms make a Y. Good for swim shoulders.' }),
  X('db-t-raise', 'Chest-supported T raise', 'reardelt', ['dumbbells', 'incline'], { Shoulders: 0.8, Back: 0.5 }, { acc: true, load: 'db', start: 0.03, rep: [10, 15], tiny: true, cue: 'Very light. Arms straight out, thumbs up, no shrugging.' }),
  X('side-er', 'Side-lying external rotation', 'reardelt', ['dumbbells'], { Shoulders: 0.9 }, { acc: true, top: true, load: 'db1', start: 0.03, uni: true, rep: [12, 20], tiny: true, cue: 'Elbow pinned to your side on a towel. Rotator cuff strength for swimming.' }),
  X('cable-er', 'Cable external rotation', 'reardelt', ['cable'], { Shoulders: 0.9 }, { acc: true, top: true, load: 'cable', start: 0.04, uni: true, rep: [12, 20], tiny: true, cue: 'Lightest pin. Forearm swings out, elbow stays at your side.' }),
  // ---- vertical pull
  X('pullup', 'Pull-up', 'vpull', ['pullup'], { Back: 1, Biceps: 0.6 }, { kind: 'compound', load: 'bwplus', bw: 0.95, stretch: true, top: true, cue: 'Full hang at the bottom, chest toward the bar.' }),
  X('chinup', 'Chin-up', 'vpull', ['pullup'], { Back: 0.9, Biceps: 0.8 }, { kind: 'compound', load: 'bwplus', bw: 0.95, stretch: true, cue: 'Palms facing you, full hang, chin over.' }),
  X('lat-pulldown', 'Lat pulldown (cable)', 'vpull', ['cable'], { Back: 1, Biceps: 0.5 }, { kind: 'compound', load: 'cable', start: 0.5, stretch: true, top: true, cue: 'Seated or kneeling under the high pulley, full stretch up, elbows to ribs.' }),
  X('cable-sa-pulldown', 'Single-arm cable pulldown', 'vpull', ['cable'], { Back: 1, Biceps: 0.4 }, { kind: 'compound', load: 'cable', start: 0.2, uni: true, stretch: true, cue: 'Reach up and across for a big lat stretch, pull elbow to hip.' }),
  X('straight-arm-pd', 'Straight-arm cable pulldown', 'vpull', ['cable'], { Back: 1 }, { kind: 'iso', load: 'cable', start: 0.15, stretch: true, rep: [10, 15], cue: 'Hinge slightly, arms long, sweep the bar to your thighs.' }),
  X('wide-pullup', 'Wide-grip pull-up', 'vpull', ['pullup'], { Back: 1, Biceps: 0.4 }, { acc: true, kind: 'compound', load: 'bwplus', bw: 0.95, stretch: true, cue: 'Hands well outside the shoulders, elbows down toward your ribs.' }),
  X('pullup-negative', 'Slow-lowering pull-up', 'vpull', ['pullup'], { Back: 1, Biceps: 0.6 }, { acc: true, load: 'bw', bw: 0.95, rep: [3, 6], stretch: true, cue: 'Step up to the top, then take 4–5 seconds to lower.' }),
  X('cg-pulldown', 'Close-grip pulldown', 'vpull', ['cable'], { Back: 1, Biceps: 0.6 }, { acc: true, kind: 'compound', load: 'cable', start: 0.5, stretch: true, cue: 'Hands close, long stretch at the top, handle to upper chest.' }),
  X('db-pullover', 'Dumbbell pullover', 'vpull', ['dumbbells', 'bench'], { Back: 0.9, Chest: 0.5 }, { acc: true, load: 'db1', start: 0.2, stretch: true, rep: [8, 15], cue: 'Arms long, lower behind your head, pull with the lats.' }),
  // ---- rows
  X('db-row', 'One-arm dumbbell row', 'hpull', ['dumbbells', 'bench'], { Back: 1, Biceps: 0.4 }, { kind: 'compound', load: 'db', start: 0.28, uni: true, stretch: true, top: true, cue: 'Hand and knee on the bench, let the shoulder drop forward, row to the hip.' }),
  X('db-cs-row', 'Chest-supported dumbbell row', 'hpull', ['dumbbells', 'incline'], { Back: 1, Biceps: 0.4, Shoulders: 0.3 }, { kind: 'compound', load: 'db', start: 0.22, stretch: true, top: true, cue: 'Chest on the incline bench — no lower-back strain after a long shift.' }),
  X('bb-row', 'Barbell row', 'hpull', ['barbell'], { Back: 1, Biceps: 0.4, Hamstrings: 0.2 }, { kind: 'big', load: 'bb', start: 0.45, cue: 'Hinge to ~45°, pull to the belly button.' }),
  X('cable-row', 'Seated cable row', 'hpull', ['cable'], { Back: 1, Biceps: 0.4 }, { kind: 'compound', load: 'cable', start: 0.45, stretch: true, top: true, cue: 'Let the shoulders reach forward, then row and squeeze.' }),
  X('inverted-row', 'Inverted row (bar in rack)', 'hpull', ['barbell', 'rack'], { Back: 1, Biceps: 0.4 }, { kind: 'compound', load: 'bw', bw: 0.55, rep: [8, 20], cue: 'Body straight, pull chest to the bar. Feet further forward = harder.' }),
  X('bb-pendlay-row', 'Pendlay row (from the floor)', 'hpull', ['barbell'], { Back: 1, Biceps: 0.4, Hamstrings: 0.2 }, { acc: true, kind: 'big', load: 'bb', start: 0.42, cue: 'Back level, every rep starts dead on the floor.' }),
  X('db-bent-row', 'Bent-over dumbbell row', 'hpull', ['dumbbells'], { Back: 1, Biceps: 0.4 }, { acc: true, kind: 'compound', load: 'db', start: 0.22, stretch: true, cue: 'Both arms at once, elbows to your back pockets.' }),
  X('cable-sa-row', 'Single-arm cable row', 'hpull', ['cable'], { Back: 1, Biceps: 0.4, Obliques: 0.3 }, { acc: true, kind: 'compound', load: 'cable', start: 0.22, uni: true, stretch: true, cue: 'Let the shoulder reach forward, row without twisting.' }),
  X('cable-wide-row', 'Wide-grip seated cable row', 'hpull', ['cable'], { Back: 1, Shoulders: 0.4, Biceps: 0.4 }, { acc: true, kind: 'compound', load: 'cable', start: 0.38, stretch: true, cue: 'Long bar, elbows out, pull to the lower chest. More mid-back.' }),
  X('db-wide-cs-row', 'Elbows-out chest-supported row', 'hpull', ['dumbbells', 'incline'], { Back: 1, Shoulders: 0.5, Biceps: 0.4 }, { acc: true, kind: 'compound', load: 'db', start: 0.15, stretch: true, cue: 'Chest on the bench, elbows wide, squeeze the shoulder blades. Easy on the lower back.' }),
  // ---- biceps
  X('db-incline-curl', 'Incline dumbbell curl', 'biceps', ['dumbbells', 'incline'], { Biceps: 1 }, { kind: 'iso', load: 'db', start: 0.08, stretch: true, top: true, cue: 'Arms hang behind you — big stretch on the biceps.' }),
  X('bayesian-curl', 'Bayesian cable curl', 'biceps', ['cable'], { Biceps: 1 }, { kind: 'iso', load: 'cable', start: 0.07, uni: true, stretch: true, cue: 'Face away from the cable, arm behind you, curl forward.' }),
  X('db-curl', 'Dumbbell curl', 'biceps', ['dumbbells'], { Biceps: 1, Forearms: 0.3 }, { kind: 'iso', load: 'db', start: 0.1, cue: 'Elbows still, full range, slow lower.' }),
  X('db-hammer', 'Hammer curl', 'biceps', ['dumbbells'], { Biceps: 0.7, Forearms: 0.7 }, { kind: 'iso', load: 'db', start: 0.11, cue: 'Thumbs up, elbows pinned.' }),
  X('bb-curl', 'Barbell curl', 'biceps', ['barbell'], { Biceps: 1, Forearms: 0.3 }, { kind: 'iso', load: 'bb', start: 0.3, cue: 'No swinging, squeeze at the top.' }),
  X('db-spider-curl', 'Spider curl', 'biceps', ['dumbbells', 'incline'], { Biceps: 1 }, { acc: true, load: 'db', start: 0.08, cue: 'Chest on the incline bench, arms hang straight down, no swing.' }),
  X('db-concentration', 'Concentration curl', 'biceps', ['dumbbells', 'bench'], { Biceps: 1 }, { acc: true, load: 'db1', start: 0.1, uni: true, cue: 'Upper arm braced on your thigh, squeeze at the top.' }),
  X('cable-curl', 'Cable bar curl', 'biceps', ['cable'], { Biceps: 1, Forearms: 0.3 }, { acc: true, load: 'cable', start: 0.2, cue: 'Constant tension — never let the stack rest.' }),
  X('cable-hammer', 'Cable rope hammer curl', 'biceps', ['cable'], { Biceps: 0.8, Forearms: 0.7 }, { acc: true, load: 'cable', start: 0.2, cue: 'Thumbs up, elbows pinned, spread the rope at the top.' }),
  X('bb-reverse-curl', 'Barbell reverse curl', 'biceps', ['barbell'], { Forearms: 1, Biceps: 0.6 }, { acc: true, load: 'bb', start: 0.2, cue: 'Palms down, wrists straight. Builds grip and forearms.' }),
  X('db-preacher', 'Single-arm preacher curl (on the incline bench)', 'biceps', ['dumbbells', 'incline'], { Biceps: 1, Forearms: 0.3 }, { acc: true, top: true, load: 'db1', start: 0.09, uni: true, rep: [8, 12], stretch: true, cue: 'Upper arm flat on the pad, lower almost to straight. Pairs well with incline curls.' }),
  // ---- triceps
  X('cable-oh-ext', 'Overhead cable triceps extension', 'triceps', ['cable'], { Triceps: 1 }, { kind: 'iso', load: 'cable', start: 0.15, stretch: true, top: true, cue: 'Overhead beats pushdowns for triceps growth (Maeo 2023). Deep stretch behind the head.' }),
  X('db-oh-ext', 'Overhead dumbbell triceps extension', 'triceps', ['dumbbells'], { Triceps: 1 }, { kind: 'iso', load: 'db1', start: 0.15, stretch: true, cue: 'One dumbbell, two hands, lower behind the head.' }),
  X('cable-pushdown', 'Cable pushdown', 'triceps', ['cable'], { Triceps: 1 }, { kind: 'iso', load: 'cable', start: 0.2, cue: 'Elbows pinned, full lockout.' }),
  X('db-skull', 'Dumbbell skull crusher', 'triceps', ['dumbbells', 'bench'], { Triceps: 1 }, { kind: 'iso', load: 'db', start: 0.08, stretch: true, top: true, cue: 'Lower beside your head, elbows slightly back.' }),
  X('cg-bench', 'Close-grip bench press', 'triceps', ['barbell', 'bench', 'rack'], { Triceps: 0.9, Chest: 0.6 }, { kind: 'compound', load: 'bb', start: 0.5, cue: 'Hands shoulder-width, elbows tucked.' }),
  X('bb-skull', 'Barbell skull crusher', 'triceps', ['barbell', 'bench'], { Triceps: 1 }, { acc: true, load: 'bb', start: 0.22, stretch: true, top: true, cue: 'Bar just behind the top of your head, elbows still.' }),
  X('db-kickback', 'Dumbbell triceps kickback', 'triceps', ['dumbbells'], { Triceps: 1 }, { acc: true, load: 'db', start: 0.06, rep: [12, 20], low: true, cue: 'Upper arms level with your back, straighten, squeeze.' }),
  X('bench-dip', 'Bench dip', 'triceps', ['bench'], { Triceps: 1, Chest: 0.4, Shoulders: 0.4 }, { acc: true, load: 'bw', bw: 0.5, rep: [8, 20], low: true, cue: 'Hips close to the bench, stop when elbows reach 90°.' }),
  X('cg-pushup', 'Close-grip push-up', 'triceps', [], { Triceps: 0.9, Chest: 0.7, Shoulders: 0.4 }, { acc: true, load: 'bw', bw: 0.65, rep: [8, 20], cue: 'Hands under your chest, elbows brush your ribs.' }),
  X('cable-sa-oh-ext', 'Single-arm overhead cable extension', 'triceps', ['cable'], { Triceps: 1 }, { acc: true, top: true, load: 'cable', start: 0.07, uni: true, rep: [10, 15], stretch: true, cue: 'Elbow by your ear, deep bend behind the head, reach long.' }),
  // ---- core
  X('ghd-hold', 'GHD back-extension hold', 'core', ['ghd'], { Back: 0.9, Glutes: 0.5, Hamstrings: 0.4 }, { acc: true, load: 'bw', bw: 0.45, timed: true, rep: [20, 60], cue: 'Face down, body in one straight line, hold. Back endurance for the bike position.' }),
  X('ghd-situp', 'GHD sit-up', 'core', ['ghd'], { Abs: 1, Obliques: 0.3 }, { kind: 'iso', load: 'bw', bw: 0.35, rep: [10, 20], stretch: true, cue: 'Start small: lean back to parallel, sit up. Full range once your abs are used to it.' }),
  X('hanging-knee-raise', 'Hanging knee raise', 'core', ['pullup'], { Abs: 1, Obliques: 0.4 }, { kind: 'iso', load: 'bw', bw: 0.3, rep: [8, 20], cue: 'Curl the pelvis up, not just the knees.' }),
  X('cable-crunch', 'Kneeling cable crunch', 'core', ['cable'], { Abs: 1 }, { kind: 'iso', load: 'cable', start: 0.35, rep: [10, 20], cue: 'Hips still, curl ribs to pelvis.' }),
  X('pallof', 'Pallof press', 'core', ['cable'], { Obliques: 1, Abs: 0.5 }, { kind: 'iso', load: 'cable', start: 0.1, uni: true, rep: [10, 15], cue: 'Side-on to the cable, press out and resist the twist.' }),
  X('woodchop', 'Cable woodchop', 'core', ['cable'], { Obliques: 1, Abs: 0.4 }, { kind: 'iso', load: 'cable', start: 0.12, uni: true, rep: [10, 15], cue: 'Rotate through the trunk, arms long.' }),
  X('plank', 'Plank', 'core', [], { Abs: 1, Obliques: 0.3 }, { kind: 'iso', load: 'bw', timed: true, rep: [30, 60], cue: 'Squeeze glutes, ribs down.' }),
  X('side-plank', 'Side plank', 'core', [], { Obliques: 1, Abs: 0.3 }, { kind: 'iso', load: 'bw', timed: true, uni: true, rep: [20, 45], cue: 'Hips high, straight line.' }),
  X('dead-bug', 'Dead bug', 'core', [], { Abs: 1, Obliques: 0.4 }, { acc: true, load: 'bw', bw: 0.2, uni: true, rep: [6, 12], cue: 'Lower back stays glued to the floor.' }),
  X('bird-dog', 'Bird dog', 'core', [], { Abs: 0.6, Back: 0.6, Glutes: 0.5, Obliques: 0.9 }, { acc: true, load: 'bw', bw: 0.2, uni: true, rep: [6, 12], cue: 'Opposite arm and leg, hips level, pause 2 s.' }),
  X('hollow-hold', 'Hollow hold', 'core', [], { Abs: 1, Obliques: 0.3 }, { acc: true, load: 'bw', timed: true, rep: [20, 45], cue: 'Lower back flat, shoulders and legs off the floor. Same shape as a good swim line.' }),
  X('reverse-crunch', 'Reverse crunch', 'core', [], { Abs: 1 }, { acc: true, load: 'bw', bw: 0.3, rep: [10, 20], cue: 'Curl the hips off the floor, lower slowly.' }),
  X('cable-lift', 'Cable lift (low to high)', 'core', ['cable'], { Obliques: 1, Abs: 0.4 }, { kind: 'iso', load: 'cable', start: 0.1, uni: true, rep: [10, 15], cue: 'From your hip to over the other shoulder, arms long, turn through the trunk.' }),
  X('russian-twist', 'Dumbbell Russian twist', 'core', ['dumbbells'], { Obliques: 1, Abs: 0.6 }, { acc: true, load: 'db1', start: 0.08, uni: true, rep: [8, 15], low: true, cue: 'Lean back, turn your ribs — not just your arms.' }),
  X('bb-rollout', 'Barbell rollout', 'core', ['barbell'], { Abs: 1, Back: 0.3, Obliques: 0.3 }, { acc: true, load: 'bw', bw: 0.5, rep: [5, 12], stretch: true, cue: 'Kneel, roll the bar out as far as you can with a flat back.' }),
  X('hanging-leg-raise', 'Hanging straight-leg raise', 'core', ['pullup'], { Abs: 1, Obliques: 0.3 }, { acc: true, load: 'bw', bw: 0.4, rep: [5, 12], cue: 'Legs long, lift to hip height, no swinging.' }),
  X('copenhagen', 'Copenhagen plank', 'core', ['bench'], { Obliques: 1, Abs: 0.4 }, { acc: true, load: 'bw', timed: true, uni: true, rep: [10, 30], top: true, cue: 'Top leg on the bench, hips high. Strengthens the groin for running.' }),
  X('copenhagen-reps', 'Copenhagen raise (moving)', 'core', ['bench'], { Obliques: 0.9, Abs: 0.4, Glutes: 0.3 }, { acc: true, load: 'bw', bw: 0.5, uni: true, rep: [5, 10], cue: 'Lower the hips slowly, squeeze back up with the top leg. Inner thigh and groin strength.' }),
  // ---- carry / power / Hyrox
  X('farmer-carry', 'Farmer carry', 'carry', ['dumbbells'], { Forearms: 1, Back: 0.4, Abs: 0.3 }, { kind: 'compound', load: 'db', start: 0.3, timed: true, rep: [30, 60], travel: true, cue: 'Heavy dumbbells, tall posture, quick steps. Hyrox-specific.' }),
  X('suitcase-carry', 'Suitcase carry', 'carry', ['dumbbells'], { Obliques: 1, Forearms: 0.9, Abs: 0.4 }, { acc: true, kind: 'compound', load: 'db1', start: 0.3, uni: true, timed: true, rep: [20, 45], cue: 'One heavy dumbbell, march in place without leaning. Walk if you have the room.' }),
  X('db-rack-carry', 'Front-rack carry', 'carry', ['dumbbells'], { Abs: 0.9, Back: 0.5, Shoulders: 0.4 }, { acc: true, kind: 'compound', load: 'db', start: 0.18, timed: true, rep: [30, 60], cue: 'Dumbbells on your shoulders, ribs down, march in place. Walk if you have the room.' }),
  X('db-farmer-hold', 'Heavy dumbbell hold', 'carry', ['dumbbells'], { Forearms: 1, Back: 0.4, Abs: 0.3 }, { acc: true, kind: 'compound', load: 'db', start: 0.35, timed: true, rep: [20, 45], cue: 'A farmer carry without the walking: stand tall and don’t let go.' }),
  X('db-shrug', 'Dumbbell shrug', 'carry', ['dumbbells'], { Back: 0.9, Forearms: 0.5 }, { acc: true, load: 'db', start: 0.28, rep: [8, 15], cue: 'Straight up toward your ears, hold 1 s, lower slowly. No rolling.' }),
  X('db-wrist-curl', 'Dumbbell wrist curl', 'carry', ['dumbbells', 'bench'], { Forearms: 1 }, { acc: true, load: 'db', start: 0.09, rep: [12, 20], cue: 'Forearms on your thighs, palms up, only the wrists move.' }),
  X('db-wrist-ext', 'Dumbbell wrist extension', 'carry', ['dumbbells', 'bench'], { Forearms: 1 }, { acc: true, load: 'db', start: 0.05, rep: [12, 20], cue: 'Palms down, lift the knuckles, lower slowly.' }),
  X('jump-squat', 'Jump squat', 'power', [], { Quads: 0.6, Glutes: 0.6, Calves: 0.4 }, { kind: 'compound', load: 'bw', bw: 0.6, rep: [5, 8], cue: 'Explode up, land soft, reset each rep. Quality over fatigue.' }),
  X('box-jump', 'Box jump', 'power', ['box'], { Quads: 0.6, Glutes: 0.6, Calves: 0.4 }, { kind: 'compound', load: 'bw', bw: 0.6, rep: [4, 6], cue: 'Jump up, step down. Full rest between sets.' }),
  X('split-jump', 'Split squat jump', 'power', [], { Quads: 0.6, Glutes: 0.6, Calves: 0.4 }, { acc: true, kind: 'compound', load: 'bw', bw: 0.6, rep: [6, 10], cue: 'Jump from a split stance, switch legs in the air, land soft. Count every jump.' }),
  X('pogo-hop', 'Pogo hops', 'power', [], { Calves: 0.8, Quads: 0.3 }, { acc: true, kind: 'compound', load: 'bw', bw: 0.6, rep: [10, 20], cue: 'Quick, stiff-ankle hops. Trains the spring you run on.' }),
  X('skater-jump', 'Skater jump', 'power', [], { Glutes: 0.7, Quads: 0.6, Calves: 0.4 }, { acc: true, kind: 'compound', load: 'bw', bw: 0.6, rep: [6, 10], low: true, cue: 'Bound side to side, stick each landing for a second. Count every jump.' }),
  X('burpee-broad-jump', 'Burpee broad jump', 'hyrox', [], { Quads: 0.5, Glutes: 0.5, Chest: 0.3 }, { kind: 'compound', load: 'bw', bw: 0.6, rep: [6, 12], cue: 'Hyrox station: chest to floor, jump forward, keep a steady rhythm.' }),
  X('wall-ball', 'Wall ball', 'hyrox', ['medball'], { Quads: 0.7, Shoulders: 0.5, Glutes: 0.4 }, { kind: 'compound', load: 'bw', bw: 0.3, rep: [12, 25], cue: 'Full squat, drive the ball to the target. Hyrox station.' }),
  X('db-thruster', 'Dumbbell thruster', 'hyrox', ['dumbbells'], { Quads: 0.7, Shoulders: 0.7, Glutes: 0.4, Triceps: 0.3 }, { kind: 'compound', load: 'db', start: 0.12, rep: [10, 15], cue: 'Front squat into press in one motion.' }),
];

export const byId = Object.fromEntries(EXERCISES.map((e) => [e.id, e]));
// Leg work is always weighted (Korey, Jan 1 2027: "No leg bodywork"; push-ups stay): no jumps, Nordics, sissy squats or wall sits in
// a workout, a swap or the add list, nor what is listed as core and done by the hips and legs ("The bird dog is still in my legs workout"). They stay in EXERCISES, so old sessions still read right.
const LEG_PAT = new Set(['squat', 'hinge', 'lunge', 'hips', 'hamcurl', 'quadiso', 'calf', 'power']);
export const isLegMove = (ex) => LEG_PAT.has(ex.pattern);
const HIP_CORE = new Set(['bird-dog', 'copenhagen', 'copenhagen-reps', 'ghd-hold', 'burpee-broad-jump']);
export const bodyLeg = (ex) => ex.load === 'bw' && (isLegMove(ex) || HIP_CORE.has(ex.id));
export const bodyCore = (ex) => ex.load === 'bw' && ex.pattern === 'core';
export const canDo = (ex, eq) => !bodyLeg(ex) && ex.equip.every((k) => eq.includes(k));
