// Step-by-step technique for every gym exercise, written in the style of the NSCA Exercise Technique Manual and
// Delavier's Strength Training Anatomy: setup, the movement, breathing, and the mistakes coaches see most.
// s = setup, d = doing it, b = breathing, x = common mistakes.
const BRACE = 'Big breath into your belly and brace before each rep; breathe out past the hardest part.';
const EXHALE = 'Breathe out as you lift, in as you lower.';
const HOLD = 'Breathe slowly and steadily — never hold your breath for the whole set.';

export const HOWTO = {
  'bb-back-squat': {
    s: ['Bar at mid-chest height in the rack, safety pins just below your bottom position.', 'Bar on your upper traps, hands just outside shoulders, elbows under the bar.', 'Walk it out in 2–3 steps; feet shoulder-width, toes out 15–30°.'],
    d: ['Brace, then sit down between your heels — hips and knees bend together.', 'Knees track over your toes; go as deep as you can with a neutral spine.', 'Drive the floor away; hips and chest rise at the same speed.'],
    b: BRACE, x: ['Knees caving in', 'Hips shooting up first (turns it into a good morning)', 'Heels lifting', 'Rounding the lower back at the bottom'] },
  'bb-front-squat': {
    s: ['Bar on the front of your shoulders, touching your throat; fingertips under the bar, elbows high.', 'Feet shoulder-width, toes slightly out.'],
    d: ['Keep elbows up the whole time — they lead the way.', 'Sit straight down with a tall torso; knees travel well forward.', 'Drive up, chest and elbows first.'],
    b: BRACE, x: ['Elbows dropping so the bar rolls forward', 'Leaning forward like a back squat', 'Death-gripping the bar with the palms'] },
  'db-goblet-squat': {
    s: ['Hold one dumbbell vertically at your chest by the top head, elbows pointing down.', 'Feet a little wider than shoulders, toes out.'],
    d: ['Sit down between your legs, elbows brushing the inside of your knees.', 'Stay tall; pause briefly at the bottom.', 'Stand by pushing through your whole foot.'],
    b: BRACE, x: ['Dumbbell drifting away from the chest', 'Knees caving', 'Cutting depth short'] },
  legpress: {
    s: ['Back and hips flat on the pad, feet mid-platform at shoulder width.', 'Unlock the safety handles.'],
    d: ['Lower the sled under control until your hips are about to peel off the pad.', 'Press back up through your whole foot; stop just short of locking the knees.'],
    b: EXHALE, x: ['Lower back rounding off the pad at the bottom', 'Slamming the knees straight', 'Pushing through the toes only'] },
  'bb-rdl': {
    s: ['Start standing with the bar at your hips, overhand grip just outside the thighs.', 'Feet hip-width, knees soft.'],
    d: ['Push your hips straight back; the bar slides down your thighs.', 'Stop when the hamstrings are fully stretched — usually just below the knee.', 'Drive the hips forward to stand; squeeze the glutes at the top.'],
    b: BRACE, x: ['Rounding the back to reach lower', 'Bar drifting away from the legs', 'Bending the knees into a squat'] },
  'db-rdl': {
    s: ['A dumbbell in each hand in front of your thighs, palms facing you.', 'Feet hip-width, knees soft.'],
    d: ['Hips back, dumbbells slide down the front of your legs.', 'Feel the stretch in the hamstrings, keep the back flat.', 'Hips forward to stand tall.'],
    b: BRACE, x: ['Rounding the back', 'Dumbbells swinging away from the legs', 'Squatting the weight down'] },
  'bb-deadlift': {
    s: ['Bar over the middle of your foot, shins about 2–3 cm away.', 'Hinge down and grip just outside your legs; shins touch the bar.', 'Chest up, lats tight ("bend the bar"), hips just above knees.'],
    d: ['Push the floor away — the bar rises in a straight line up your legs.', 'Hips and shoulders rise together; once past the knees, drive the hips through.', 'Stand tall without leaning back. Lower by hips back first, then knees.'],
    b: BRACE, x: ['Bar drifting forward', 'Hips rising before the bar moves', 'Rounding the lower back', 'Hyper-extending at the top'] },
  'db-sl-rdl': {
    s: ['Dumbbell in the hand opposite the standing leg (or one in each).', 'Stand on one leg, knee soft.'],
    d: ['Hinge forward while the free leg reaches straight back.', 'Keep hips square to the floor — toes of the back foot point down.', 'Return to standing with control.'],
    b: EXHALE, x: ['Hips opening to the side', 'Rushing the lower and losing balance', 'Rounding the back'] },
  'ghd-hip-ext': {
    s: ['Set the pad so your hip crease is just over its edge, feet locked under the rollers.', 'Arms crossed or holding a dumbbell to your chest.'],
    d: ['Lower your torso toward the floor, letting the hips bend.', 'Squeeze the glutes and hamstrings to raise your body to a straight line.', 'Stop at straight — don’t arch past it.'],
    b: EXHALE, x: ['Pad too high (blocks the hip hinge)', 'Swinging up with momentum', 'Over-arching the lower back at the top'] },
  'bb-hip-thrust': {
    s: ['Sit with your upper back against the bench edge, bar (padded) over your hip crease.', 'Feet flat, about shoulder-width, so shins are vertical at the top.'],
    d: ['Tuck your chin, ribs down, and drive through your heels.', 'Lift until hips are fully extended; squeeze the glutes for 1 s.', 'Lower under control until the plates almost touch.'],
    b: EXHALE, x: ['Arching the lower back instead of extending the hips', 'Feet too far away (turns into hamstrings)', 'Head thrown back'] },
  'db-hip-thrust': {
    s: ['Upper back on the bench, dumbbell held across your hip crease.', 'Feet flat, shins vertical at the top.'],
    d: ['Chin tucked, drive through your heels.', 'Lock out the hips and squeeze for 1 s.', 'Lower slowly.'],
    b: EXHALE, x: ['Arching the lower back', 'Rushing the top squeeze'] },
  'cable-pull-through': {
    s: ['Rope on a low pulley; face away from the stack and hold the rope between your legs.', 'Walk out two steps, feet a little wider than hips.'],
    d: ['Push your hips back and let the rope pull your hands through your legs.', 'Snap the hips forward to stand tall; arms stay long.'],
    b: EXHALE, x: ['Squatting instead of hinging', 'Pulling with the arms', 'Leaning back at the top'] },
  'kb-swing': {
    s: ['Kettlebell a foot in front of you; feet a little wider than hips.', 'Hinge and grab the handle with both hands, back flat.'],
    d: ['Hike the bell back between your legs like a football snap.', 'Snap the hips forward hard — the bell floats to chest height.', 'Let it fall back and hinge again; arms just guide it.'],
    b: 'Sharp breath out at the top of each swing.', x: ['Squatting the swing', 'Lifting with the arms or shoulders', 'Leaning back at the top'] },
  'db-bulgarian': {
    s: ['Stand about a stride in front of the bench; rest the top of your back foot on it.', 'A dumbbell in each hand.'],
    d: ['Drop straight down until the front thigh is about parallel.', 'A slight forward lean loads the glutes more.', 'Push through the front heel to stand.'],
    b: EXHALE, x: ['Front foot too close to the bench', 'Pushing off the back leg', 'Front knee caving in'] },
  'db-reverse-lunge': {
    s: ['Stand tall with a dumbbell in each hand.'],
    d: ['Take a long step back and lower until the back knee nearly touches the floor.', 'Front shin stays fairly vertical.', 'Drive through the front heel to step back up.'],
    b: EXHALE, x: ['Short step that crams the front knee', 'Torso collapsing forward', 'Back knee slamming the floor'] },
  'db-walking-lunge': {
    s: ['A dumbbell in each hand, standing tall.'],
    d: ['Step forward into a lunge, back knee just above the floor.', 'Drive through the front foot and bring the back leg through into the next step.', 'Keep a steady rhythm and an upright torso.'],
    b: 'One breath per step.', x: ['Steps too short', 'Leaning forward as you tire', 'Wobbling knees'] },
  'db-step-up': {
    s: ['Bench or box at about knee height; dumbbells at your sides.', 'Whole working foot on the bench.'],
    d: ['Lean slightly forward and drive through the heel on the bench.', 'Stand fully on top; the trailing leg just follows.', 'Step down slowly with the same leg.'],
    b: EXHALE, x: ['Pushing off the back leg', 'Only half the foot on the bench', 'Knee caving inward'] },
  'ghd-ham-raise': {
    s: ['Set the foot plate so your knees sit just behind the pad.', 'Start upright, body straight from knees to head.'],
    d: ['Lower forward as a straight plank by letting the knees extend.', 'At horizontal, curl yourself back up with your hamstrings, keeping the hips straight.'],
    b: EXHALE, x: ['Bending at the hips', 'Knees on top of the pad (kills the hamstring curl)', 'Dropping fast'] },
  nordic: {
    s: ['Kneel on a pad with your heels hooked under the GHD rollers.', 'Body straight from knees to head, hands ready at your chest.'],
    d: ['Lower forward as slowly as you possibly can.', 'Catch yourself with your hands when you can’t hold it.', 'Push off lightly and curl back up with the hamstrings.'],
    b: HOLD, x: ['Bending at the hips', 'Falling fast at the start', 'Skipping it because it’s hard — start with just the slow lowering'] },
  'cable-leg-curl': {
    s: ['Ankle strap on a low pulley; face the stack and hold the frame.', 'Lean the torso forward slightly so the hips stay bent.'],
    d: ['Curl the heel toward your glute, thigh still.', 'Squeeze 1 s, then lower slowly to full straight.'],
    b: EXHALE, x: ['Thigh swinging forward', 'Arching the lower back', 'Cutting the stretch short'] },
  'seated-leg-curl': {
    s: ['Back pad set so your knees line up with the machine’s pivot.', 'Thigh pad snug, roller just above the heels.'],
    d: ['Lean the torso forward a little — longer hamstrings, more growth.', 'Curl down as far as you can, squeeze, then return slowly.'],
    b: EXHALE, x: ['Knee not lined up with the pivot', 'Lifting the hips off the seat', 'Fast lowering'] },
  'leg-ext': {
    s: ['Back pad set so the knee lines up with the machine pivot; roller on the lower shin.', 'Hold the handles.'],
    d: ['Lean back a little to stretch the front of the thigh.', 'Extend fully and squeeze 1 s.', 'Lower slowly until the knee is deeply bent.'],
    b: EXHALE, x: ['Kicking the weight up', 'Hips lifting off the seat', 'Half reps'] },
  'reverse-nordic': {
    s: ['Kneel on a pad, knees hip-width, toes tucked or flat.', 'Body straight from knees to head.'],
    d: ['Lean back slowly as one piece — don’t bend at the hips.', 'Go as far as you can control, then pull yourself back up with the thighs.'],
    b: HOLD, x: ['Bending at the hips', 'Arching the lower back', 'Going too deep too soon'] },
  'db-calf-raise': {
    s: ['Ball of one foot on a plate or step, heel hanging off.', 'Dumbbell in the same-side hand; other hand holds something for balance.'],
    d: ['Lower the heel to a full stretch and pause.', 'Rise as high as you can and hold 1 s.'],
    b: EXHALE, x: ['Bouncing at the bottom', 'Bending the knee to help', 'Short range'] },
  'legpress-calf': {
    s: ['In the leg press, balls of the feet on the bottom edge of the platform, knees straight but not locked.', 'Keep the safety handles in reach.'],
    d: ['Let the platform push your toes back to a deep stretch; pause.', 'Push through the big toe as far as you can.'],
    b: EXHALE, x: ['Bending the knees', 'Bouncing', 'Feet slipping — keep them planted'] },
  'bb-bench': {
    s: ['Lie with eyes under the bar; feet planted.', 'Shoulder blades squeezed back and down, slight arch.', 'Grip a little wider than shoulders; unrack with straight arms.'],
    d: ['Lower the bar to your lower chest, elbows about 45–70° from your body.', 'Touch lightly, then press up and slightly back over the shoulders.'],
    b: 'Breath in and hold on the way down, breathe out past the sticking point.', x: ['Bouncing off the chest', 'Elbows flared straight out', 'Butt lifting off the bench'] },
  'db-bench': {
    s: ['Sit with the dumbbells on your thighs, then roll back and bring them to your chest.', 'Shoulder blades back and down, feet planted.'],
    d: ['Lower until you feel a deep stretch across the chest.', 'Press up and slightly inward until the arms are straight.'],
    b: EXHALE, x: ['Short range', 'Elbows flared at 90°', 'Clanging the dumbbells together'] },
  'db-incline': {
    s: ['Bench at about 30°.', 'Kick the dumbbells up and set your shoulder blades back.'],
    d: ['Lower to the upper chest, elbows about 45° from your sides.', 'Press up over the shoulders.'],
    b: EXHALE, x: ['Bench too steep (turns into shoulder press)', 'Shoulders rolling forward'] },
  'bb-incline': {
    s: ['Bench at about 30° in the rack; eyes under the bar.', 'Grip a little wider than shoulders.'],
    d: ['Lower to the upper chest, just below the collarbone.', 'Press straight up.'],
    b: BRACE, x: ['Bench too steep', 'Bouncing off the chest'] },
  dips: {
    s: ['Grip the bars, jump up to straight arms, shoulders down.', 'Lean forward slightly for chest, stay upright for triceps.'],
    d: ['Bend the elbows and lower until your shoulders dip just below the elbows.', 'Press back to straight arms.'],
    b: EXHALE, x: ['Shoulders shrugging up to the ears', 'Dropping too deep with pain at the front of the shoulder', 'Swinging the legs'] },
  pushup: {
    s: ['Two dumbbells on the floor at shoulder width as handles.', 'Body in a straight line from head to heels, glutes tight.'],
    d: ['Lower until your chest is below your hands — the extra stretch is the point.', 'Push back up as one piece.'],
    b: EXHALE, x: ['Hips sagging', 'Elbows flared straight out', 'Half reps'] },
  'cable-fly': {
    s: ['Pulleys set low on both sides; grab a handle in each hand.', 'Step forward into a split stance so your arms are stretched behind you.'],
    d: ['With a slight bend in the elbows, sweep the hands up and together to chin height.', 'Squeeze, then let the arms open slowly back to the stretch.'],
    b: EXHALE, x: ['Turning it into a press', 'Not stepping forward enough to get the stretch'] },
  'db-fly': {
    s: ['Lie on a flat bench with dumbbells over your chest, palms facing each other.', 'Slight bend in the elbows — keep it fixed.'],
    d: ['Open the arms wide until you feel a deep chest stretch.', 'Hug the weights back up over your chest.'],
    b: EXHALE, x: ['Bending the elbows more as you lower (turns into a press)', 'Going too heavy'] },
  'db-shoulder-press': {
    s: ['Bench upright (about 80–90°); dumbbells at shoulder level, palms forward.', 'Back against the pad, feet planted.'],
    d: ['Press the dumbbells up and slightly together.', 'Lower to about ear level.'],
    b: EXHALE, x: ['Arching off the pad', 'Lowering only halfway'] },
  'bb-ohp': {
    s: ['Bar in the rack at collarbone height; grip just outside shoulders.', 'Unrack, feet hip-width, glutes and abs squeezed.'],
    d: ['Press the bar straight up, moving your face back out of the way.', 'Push your head through once the bar passes it; lock out over mid-foot.', 'Lower to the collarbone.'],
    b: BRACE, x: ['Leaning back into a standing bench press', 'Bar drifting forward', 'Soft lockout'] },
  'db-standing-press': {
    s: ['Stand tall, dumbbells at shoulder height.', 'Ribs down, glutes squeezed.'],
    d: ['Press straight up until the arms are straight.', 'Lower under control to the shoulders.'],
    b: BRACE, x: ['Arching the back', 'Pressing forward instead of up'] },
  'db-lateral': {
    s: ['Stand tall with light dumbbells at your sides, slight bend in the elbows.'],
    d: ['Raise the arms out to the side, leading with the elbows.', 'Stop at shoulder height; lower slowly (2–3 s).'],
    b: EXHALE, x: ['Shrugging', 'Swinging the body', 'Going too heavy'] },
  'cable-lateral': {
    s: ['Low pulley; stand side-on with the cable running behind your body to the far hand.'],
    d: ['Raise the arm out to the side to shoulder height.', 'Lower slowly — the cable keeps tension at the bottom.'],
    b: EXHALE, x: ['Leaning away to cheat', 'Shrugging'] },
  'cable-face-pull': {
    s: ['Rope at forehead height; thumbs toward you.', 'Step back until the arms are straight.'],
    d: ['Pull the rope toward your eyebrows, elbows high and wide.', 'Rotate so your fists end beside your ears; squeeze the upper back.'],
    b: EXHALE, x: ['Elbows dropping into a row', 'Leaning back'] },
  'cable-reverse-fly': {
    s: ['Pulleys at shoulder height; cross the cables — left hand takes the right cable.', 'Step back to the middle.'],
    d: ['Sweep both arms out wide at shoulder height, arms nearly straight.', 'Return slowly until the hands cross.'],
    b: EXHALE, x: ['Bending the elbows into a row', 'Shrugging'] },
  'db-rear-fly': {
    s: ['Incline bench at 30–45°; lie chest-down with dumbbells hanging.'],
    d: ['Sweep the arms out wide, pinkies leading.', 'Pause at shoulder height, lower slowly.'],
    b: EXHALE, x: ['Lifting the chest off the pad', 'Squeezing the shoulder blades instead of moving the arms'] },
  pullup: {
    s: ['Overhand grip a little wider than shoulders.', 'Hang with straight arms.'],
    d: ['Pull your shoulders down, then pull your chest toward the bar.', 'Chin over, then lower to a full hang.'],
    b: EXHALE, x: ['Half reps from bent arms', 'Kipping', 'Craning the chin over'] },
  chinup: {
    s: ['Underhand grip at shoulder width.', 'Full hang.'],
    d: ['Pull your chest toward the bar, elbows down to your sides.', 'Chin over, lower all the way.'],
    b: EXHALE, x: ['Not lowering to a full hang', 'Swinging'] },
  'lat-pulldown': {
    s: ['Bar on the high pulley; sit or kneel under it.', 'Grip a little wider than shoulders.'],
    d: ['Let the bar stretch your lats fully at the top.', 'Pull the bar to your upper chest, elbows down to the ribs.', 'Return slowly to the full stretch.'],
    b: EXHALE, x: ['Leaning far back', 'Pulling behind the neck', 'Not going all the way up'] },
  'cable-sa-pulldown': {
    s: ['Handle on the high pulley; kneel or sit beside it.', 'Reach up and slightly across your body.'],
    d: ['Pull the elbow down to your hip.', 'Let it go back up and across for a big stretch.'],
    b: EXHALE, x: ['Twisting the torso to cheat', 'Short stretch'] },
  'straight-arm-pd': {
    s: ['Bar or rope on the high pulley; step back and hinge slightly forward.', 'Arms long, slight elbow bend.'],
    d: ['Sweep the bar down in an arc to your thighs, arms straight.', 'Return slowly until the lats stretch.'],
    b: EXHALE, x: ['Bending the elbows (turns into a pushdown)', 'Torso bobbing'] },
  'db-row': {
    s: ['Same-side hand and knee on the bench; other foot on the floor.', 'Back flat, dumbbell hanging straight down.'],
    d: ['Let the shoulder drop forward for a stretch.', 'Row the dumbbell toward your hip, elbow close to the body.', 'Lower all the way.'],
    b: EXHALE, x: ['Twisting the torso', 'Pulling to the chest instead of the hip'] },
  'db-cs-row': {
    s: ['Incline bench at 30–45°; lie chest-down, feet on the floor.', 'Dumbbells hanging straight down.'],
    d: ['Row both dumbbells toward your hips.', 'Squeeze, then lower to a full stretch.'],
    b: EXHALE, x: ['Lifting the chest off the pad', 'Shrugging'] },
  'bb-row': {
    s: ['Overhand grip just outside the legs.', 'Hinge to about 45°, back flat, knees soft.'],
    d: ['Pull the bar to your belly button.', 'Lower to straight arms without changing your back angle.'],
    b: BRACE, x: ['Standing up as you row', 'Rounding the back', 'Jerking the weight'] },
  'cable-row': {
    s: ['Sit at the low cable with feet on the platform and knees soft.', 'Torso upright.'],
    d: ['Let your shoulders reach forward for a stretch.', 'Row the handle to your belly, chest up.', 'Return slowly.'],
    b: EXHALE, x: ['Rocking the torso back and forth', 'Shrugging'] },
  'inverted-row': {
    s: ['Bar in the rack at about hip height.', 'Hang under it with a straight body, heels on the floor.'],
    d: ['Pull your chest to the bar.', 'Lower to straight arms. Feet further forward makes it harder.'],
    b: EXHALE, x: ['Hips sagging', 'Half reps'] },
  'db-incline-curl': {
    s: ['Incline bench at about 45–60°; lie back with arms hanging straight down behind you.'],
    d: ['Curl without letting the elbows drift forward.', 'Lower all the way for the full biceps stretch.'],
    b: EXHALE, x: ['Elbows swinging forward', 'Short range at the bottom'] },
  'bayesian-curl': {
    s: ['Handle on a low pulley; face away from the stack.', 'Step forward so your arm is pulled behind your body.'],
    d: ['Curl forward with the elbow staying back.', 'Lower slowly to the stretch.'],
    b: EXHALE, x: ['Letting the elbow drift forward', 'Not stepping out far enough'] },
  'db-curl': {
    s: ['Stand tall, dumbbells at your sides, palms forward.'],
    d: ['Curl up with your elbows still at your sides.', 'Squeeze, then lower all the way.'],
    b: EXHALE, x: ['Swinging the body', 'Elbows drifting forward'] },
  'db-hammer': {
    s: ['Dumbbells at your sides, thumbs pointing forward.'],
    d: ['Curl with the thumbs up, elbows pinned.', 'Lower slowly.'],
    b: EXHALE, x: ['Swinging', 'Rotating the wrists'] },
  'bb-curl': {
    s: ['Underhand grip at shoulder width; stand tall.'],
    d: ['Curl the bar up, elbows at your sides.', 'Squeeze at the top, lower all the way.'],
    b: EXHALE, x: ['Leaning back to swing it', 'Elbows coming forward'] },
  'cable-oh-ext': {
    s: ['Rope on a low or mid pulley; face away and bring the rope overhead.', 'Staggered stance, slight forward lean, elbows by your head.'],
    d: ['Let the rope pull your hands behind your head for a deep stretch.', 'Extend the elbows fully forward and up.'],
    b: EXHALE, x: ['Elbows flaring wide', 'Moving the upper arm'] },
  'db-oh-ext': {
    s: ['Sit or stand; hold one dumbbell by the top plate with both hands overhead.'],
    d: ['Lower behind your head, elbows pointing up.', 'Extend back to straight arms.'],
    b: EXHALE, x: ['Elbows flaring', 'Arching the back'] },
  'cable-pushdown': {
    s: ['Bar or rope on the high pulley; elbows pinned at your sides.'],
    d: ['Push down to full lockout.', 'Return until the forearms pass parallel, elbows still.'],
    b: EXHALE, x: ['Elbows drifting forward', 'Leaning over the weight'] },
  'db-skull': {
    s: ['Lie on a flat bench, dumbbells over your shoulders, palms facing.', 'Tilt the arms slightly back toward your head.'],
    d: ['Bend only the elbows, lowering the dumbbells beside your head.', 'Extend back up.'],
    b: EXHALE, x: ['Elbows flaring', 'Turning it into a press'] },
  'cg-bench': {
    s: ['Like the bench press, with hands at shoulder width.'],
    d: ['Lower to the lower chest, elbows tucked close.', 'Press up to lockout.'],
    b: BRACE, x: ['Hands too close (wrist pain)', 'Elbows flaring'] },
  'ghd-situp': {
    s: ['Feet locked under the rollers, hips on the pad.', 'Start sitting upright.'],
    d: ['Lean back to parallel — further only once your abs are used to it.', 'Sit back up by curling the trunk.'],
    b: EXHALE, x: ['Going to full range on day one (very sore abs)', 'Jerking with the arms'] },
  'hanging-knee-raise': {
    s: ['Hang from the bar, shoulders pulled down.'],
    d: ['Curl your pelvis up as the knees rise toward your chest.', 'Lower slowly without swinging.'],
    b: EXHALE, x: ['Swinging', 'Lifting only the knees without curling the pelvis'] },
  'cable-crunch': {
    s: ['Rope on the high pulley; kneel facing the stack, rope beside your head.'],
    d: ['Curl your ribs down toward your pelvis.', 'Hips stay still; return slowly.'],
    b: EXHALE, x: ['Sitting back on the heels (hip flexion)', 'Pulling with the arms'] },
  pallof: {
    s: ['Handle at chest height; stand side-on to the stack.', 'Step out until there’s tension, feet shoulder-width.'],
    d: ['Press the handle straight out from your chest.', 'Hold 1–2 s without letting your torso turn, then bring it back.'],
    b: HOLD, x: ['Rotating toward the stack', 'Standing too close'] },
  woodchop: {
    s: ['Handle on the high pulley; stand side-on, arms long.'],
    d: ['Rotate through the trunk and pivot the back foot, pulling diagonally down across your body.', 'Return under control.'],
    b: EXHALE, x: ['Pulling with the arms', 'Twisting only the lower back'] },
  plank: {
    s: ['Forearms on the floor under the shoulders, feet together.'],
    d: ['Lift into a straight line from head to heels.', 'Squeeze glutes, ribs down, hold.'],
    b: HOLD, x: ['Hips sagging', 'Butt in the air'] },
  'side-plank': {
    s: ['Lie on your side, elbow under the shoulder, feet stacked.'],
    d: ['Lift the hips to a straight line and hold.'],
    b: HOLD, x: ['Hips sagging', 'Rolling forward'] },
  'farmer-carry': {
    s: ['Heavy dumbbells at your sides, standing tall.'],
    d: ['Walk with short, quick steps.', 'Shoulders down and back, no leaning.'],
    b: HOLD, x: ['Leaning to one side', 'Shrugging'] },
  'jump-squat': {
    s: ['Feet shoulder-width, arms ready.'],
    d: ['Quick dip and jump as high as you can.', 'Land softly through your feet into the next dip; reset each rep.'],
    b: EXHALE, x: ['Landing stiff-legged', 'Knees caving on landing'] },
  'box-jump': {
    s: ['Stand about a foot from the box.'],
    d: ['Swing the arms and jump onto the box, landing softly.', 'Stand tall, then step down — don’t jump down.'],
    b: EXHALE, x: ['Box too high', 'Jumping down (hard on the tendons)'] },
  'burpee-broad-jump': {
    s: ['Stand tall with room to travel forward.'],
    d: ['Drop the chest to the floor, push up, jump the feet in.', 'Broad-jump forward and land soft; go again.'],
    b: 'Keep a steady breathing rhythm.', x: ['Sprinting the first ones and dying', 'Landing stiff'] },
  'wall-ball': {
    s: ['Face the wall about an arm’s length away; ball at your chest.'],
    d: ['Squat to full depth.', 'Drive up and throw the ball to the target in one motion.', 'Catch and sink straight into the next squat.'],
    b: EXHALE, x: ['Shallow squats', 'Throwing with only the arms'] },
  'db-thruster': {
    s: ['Dumbbells on your shoulders, feet shoulder-width.'],
    d: ['Front squat down.', 'Drive up and use that momentum to press the dumbbells overhead in one motion.', 'Lower them back to your shoulders as you sink into the next rep.'],
    b: EXHALE, x: ['Pausing between squat and press', 'Pressing forward instead of up'] },
};

const GENERIC = { s: ['Set up with the weight under control and a stable stance.'], d: ['Move through the full range you can control.', 'Lower slower than you lift.'], b: EXHALE, x: ['Rushing the lowering', 'Swinging the weight'] };
export const howTo = (id) => HOWTO[id] || GENERIC;
