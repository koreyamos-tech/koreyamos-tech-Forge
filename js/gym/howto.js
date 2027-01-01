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
    s: ['Slide the foot end so your hip bones sit just past the front of the two pads, then lock the pin.', 'Feet flat against the foot plate, ankles between the front and back rollers.', 'Face down, arms crossed or a dumbbell at your chest.'],
    d: ['Lower your torso toward the floor, letting the hips bend.', 'Squeeze the glutes and hamstrings to raise your body to a straight line.', 'Stop at straight — don’t arch past it.'],
    b: EXHALE, x: ['Hips too far back on the pads (blocks the hip hinge)', 'Swinging up with momentum', 'Over-arching the lower back at the top'] },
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
    s: ['Slide the foot end closer than for hip extensions, so your knees sit just behind the pads. Lock the pin.', 'Feet flat against the foot plate, ankles between the front and back rollers.', 'Start upright, body straight from knees to head.'],
    d: ['Lower forward as a straight plank by letting the knees extend.', 'At horizontal, curl yourself back up with your hamstrings, keeping the hips straight.'],
    b: EXHALE, x: ['Bending at the hips', 'Knees on top of the pad (kills the hamstring curl)', 'Dropping fast'] },
  nordic: {
    s: ['Bar on the floor against the rack uprights, loaded heavier than you weigh, padded in the middle, plates blocked so it can’t roll.', 'Test it: pull up hard with your heels before you lean. If it moves, don’t do it.', 'Kneel on a pad with your heels under the bar, body straight from knees to head, hands ready at your chest.'],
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
    s: ['Sit facing the foot end, backside just past the pads so your trunk can go back freely. Pin locked.', 'Feet flat against the foot plate, ankles between the front and back rollers.', 'Start sitting upright, knees slightly bent.'],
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
  'cable-lift': {
    s: ['Handle on the lowest pulley; stand side-on, both hands on it by your near hip.'],
    d: ['Turn through the trunk and lift diagonally up, past the other shoulder, arms long.', 'Return under control.'],
    b: EXHALE, x: ['Lifting with the arms', 'Leaning back at the top'] },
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
  // ---- Dec 2026 additions
  'bb-pause-squat': {
    s: ['Set up exactly like a back squat: bar on your upper traps, safety pins just below the bottom.', 'Use about three quarters of your normal squat weight.'],
    d: ['Sit down in 2 seconds.', 'Stay still at the bottom for 2 full seconds — keep the breath and the tension.', 'Drive straight up without rocking.'],
    b: BRACE, x: ['Counting too fast', 'Relaxing and rounding at the bottom', 'Bouncing out of the pause'] },
  'bb-box-squat': {
    s: ['Bench sideways behind you, inside the rack, safety pins set.', 'Stand just in front of it, feet a little wider than shoulders.'],
    d: ['Push the hips back and lower until you touch the bench.', 'Touch, don’t sit — stay braced.', 'Drive up through the whole foot.'],
    b: BRACE, x: ['Dropping onto the bench (hard on the spine)', 'Relaxing at the bottom', 'Rocking forward to get up'] },
  'db-front-squat': {
    s: ['Rest one end of each dumbbell on the front of your shoulders.', 'Elbows up, feet shoulder-width.'],
    d: ['Sit straight down between your heels.', 'Keep the elbows up and chest tall.', 'Stand all the way up.'],
    b: BRACE, x: ['Elbows dropping', 'Leaning forward', 'Heels lifting'] },
  'db-heel-squat': {
    s: ['Heels on a small plate or wedge (about 1–2 inches), feet hip-width.', 'Hold one dumbbell upright against your chest.'],
    d: ['Let the knees travel forward past the toes and sit straight down.', 'Go as deep as you can with an upright torso.', 'Push up through the middle of the foot.'],
    b: BRACE, x: ['Sitting back instead of down', 'Knees caving in', 'Stopping halfway'] },
  'bb-sumo-deadlift': {
    s: ['Feet well outside shoulder width, toes out 30–45°, shins close to the bar.', 'Grip the bar with straight arms inside your knees.'],
    d: ['Push the knees out, lift the chest and pull the slack out of the bar.', 'Push the floor apart until you stand tall.', 'Lower with the hips back, bar close to your legs.'],
    b: BRACE, x: ['Knees caving in', 'Hips shooting up first', 'Bar drifting away from your legs'] },
  'bb-good-morning': {
    s: ['Bar on your upper traps like a back squat. Start with the empty bar.', 'Feet hip-width, knees soft.', 'Safety pins at about waist height.'],
    d: ['Push the hips straight back and let the chest come down.', 'Stop when your hamstrings are tight or your back wants to round.', 'Drive the hips forward to stand.'],
    b: BRACE, x: ['Going too heavy', 'Rounding the lower back', 'Turning it into a squat'] },
  'db-bstance-rdl': {
    s: ['Dumbbells in front of your thighs.', 'One foot forward; slide the other back until its toes line up with your front heel. Back heel up.'],
    d: ['Hinge back with most of the weight on the front leg.', 'Lower the dumbbells along the front shin until the hamstring is tight.', 'Drive through the front foot to stand.'],
    b: BRACE, x: ['Sharing the weight evenly between the legs', 'Twisting the hips', 'Rounding the back'] },
  'sl-hip-thrust': {
    s: ['Upper back on the edge of the bench, one foot flat on the floor.', 'Lift the other knee and keep it bent.'],
    d: ['Drive through the heel until your body is level from knee to shoulders.', 'Squeeze for 1 second with both hips level.', 'Lower with control.'],
    b: EXHALE, x: ['One hip dropping', 'Arching the lower back', 'Pushing through the toes'] },
  'ghd-sl-hip-ext': {
    s: ['Same setting as the hip extension, hip bones just past the pads.', 'One foot against the plate and between the rollers; the other rests free above them.'],
    d: ['Hinge down with a flat back.', 'Squeeze the glute and come up to a straight line.', 'Stop there — don’t arch past it.'],
    b: EXHALE, x: ['Hips twisting open', 'Swinging up', 'Over-arching at the top'] },
  'cable-kickback': {
    s: ['Ankle strap on the low pulley, facing the stack.', 'Hold the frame, lean forward slightly, soft standing knee.'],
    d: ['Push the heel back until the glute is fully squeezed.', 'Pause for 1 second.', 'Return slowly without letting the stack rest.'],
    b: EXHALE, x: ['Arching the lower back to get higher', 'Swinging the leg', 'Rotating the hip open'] },
  'db-forward-lunge': {
    s: ['Dumbbells at your sides, feet hip-width.'],
    d: ['Take a long step forward and sink straight down until the back knee is just off the floor.', 'Push hard off the front foot back to the start.', 'Finish the side or alternate legs.'],
    b: EXHALE, x: ['Short steps that push the front heel up', 'Slamming the back knee down', 'Front knee caving in'] },
  'db-split-squat': {
    s: ['Dumbbells at your sides, one foot about two feet ahead of the other.', 'Back heel up; feet stay planted for the whole set.'],
    d: ['Drop straight down until the back knee is just off the floor.', 'Drive up through the front foot.'],
    b: EXHALE, x: ['Feet in one line, so you wobble', 'Pushing off the back foot', 'Leaning far forward'] },
  'bb-reverse-lunge': {
    s: ['Bar on your upper traps; walk clear of the rack with room behind you.', 'Safety pins or arms set if you stay inside the rack.'],
    d: ['Take a long step back and lower until the knee is just off the floor.', 'Drive through the front heel to stand.', 'Set your balance before the next rep.'],
    b: BRACE, x: ['Rushing the step', 'Pushing off the back foot', 'Torso tipping forward'] },
  'db-lateral-lunge': {
    s: ['Hold one dumbbell at your chest, feet together.'],
    d: ['Take a big step to the side, toes forward.', 'Sit back into that hip; keep the other leg straight and its foot flat.', 'Push back to the middle.'],
    b: EXHALE, x: ['Knee caving inward', 'Heel lifting', 'Bending the straight leg'] },
  'sl-box-squat': {
    s: ['Stand on one leg just in front of the bench; other foot off the floor.', 'Reach the arms forward for balance.'],
    d: ['Take 2–3 seconds to sit down to the bench.', 'Touch lightly.', 'Stand up on the same leg. Too hard? Put a plate or cushion on the bench.'],
    b: EXHALE, x: ['Falling the last few inches', 'Knee caving in', 'Rocking to get up'] },
  'db-leg-curl': {
    s: ['Lie face down with your knees just past the end of the bench.', 'Hold one light dumbbell upright between your feet — start light until the grip feels safe.'],
    d: ['Curl until your shins are vertical.', 'Take 3 seconds to lower, stopping just short of straight.'],
    b: EXHALE, x: ['Hips lifting off the bench', 'Going too heavy to hold safely', 'Dropping the weight down'] },
  'slider-leg-curl': {
    s: ['Lie on your back on a smooth floor, heels on a towel (or in socks).', 'Lift the hips so your body is straight.'],
    d: ['Pull the heels toward you while the hips stay high.', 'Slide back out over 3 seconds.', 'Too hard? Only do the sliding-out part.'],
    b: EXHALE, x: ['Hips sagging', 'Rushing the way out', 'Arching the lower back'] },
  'cable-leg-ext': {
    s: ['Ankle strap on the low pulley; face away from the stack.', 'Hold something for balance and lift the thigh in front of you.'],
    d: ['Keep the thigh still and straighten the knee.', 'Squeeze for 1 second.', 'Bend slowly all the way back.'],
    b: EXHALE, x: ['Swinging the whole leg', 'Leaning back', 'Stopping short of straight'] },
  'sissy-squat': {
    s: ['Hold a rack post with one hand, feet hip-width.', 'Rise onto the balls of your feet.'],
    d: ['Bend the knees forward and lean back, straight from knees to shoulders.', 'Go only as deep as your knees like.', 'Pull yourself up with the quads.'],
    b: EXHALE, x: ['Bending at the hips', 'Dropping fast', 'Pushing through knee pain — shorten the range or skip it'] },
  'wall-sit': {
    s: ['Back flat on a wall, feet about two feet out.', 'Slide down until your thighs are level.'],
    d: ['Hold for the whole time.', 'Push the lower back into the wall and keep the weight in your heels.'],
    b: HOLD, x: ['Hands pushing on your thighs', 'Sitting too high', 'Holding your breath'] },
  'bb-calf-raise': {
    s: ['Bar on your upper traps inside the rack.', 'Balls of your feet on a plate or step, heels hanging off.'],
    d: ['Rise as high as you can onto the big toe.', 'Hold for 1 second.', 'Lower slowly into a full stretch.'],
    b: EXHALE, x: ['Bouncing', 'Bending the knees', 'Cutting the stretch short'] },
  'db-seated-calf': {
    s: ['Sit on the bench, balls of your feet on a plate.', 'Stand a dumbbell on each thigh, just above the knee.'],
    d: ['Lift the heels as high as they go.', 'Hold for 1 second.', 'Take 2 seconds down into the stretch.'],
    b: EXHALE, x: ['Bouncing', 'Dumbbells resting on the kneecaps', 'Half reps'] },
  'bb-pause-bench': {
    s: ['Set up like a normal bench press: shoulder blades back and down, feet planted.', 'Safety pins at chest height if you’re alone.'],
    d: ['Lower the bar to your lower chest.', 'Hold it still for 2 seconds — touching, not resting.', 'Press up hard.'],
    b: BRACE, x: ['Bar sinking into the chest', 'Hips lifting', 'Losing the shoulder position in the pause'] },
  'db-floor-press': {
    s: ['Lie on the floor, knees bent, dumbbells over your chest.', 'Elbows about 45° from your body.'],
    d: ['Lower until your upper arms touch the floor softly.', 'Pause a moment.', 'Press straight up.'],
    b: EXHALE, x: ['Slamming the elbows down', 'Elbows flared straight out', 'Wrists bent back'] },
  'db-squeeze-press': {
    s: ['Lie on the bench with the dumbbells pressed together over your chest, palms facing.'],
    d: ['Squeeze the dumbbells together as hard as you can.', 'Lower to your chest without letting them separate.', 'Press up, still squeezing.'],
    b: EXHALE, x: ['Letting the squeeze go', 'Going too heavy', 'Bouncing off the chest'] },
  'cable-chest-press': {
    s: ['Pulleys at chest height, a handle in each hand, facing away.', 'Split stance, slight forward lean, ribs down.'],
    d: ['Press forward and bring the hands together.', 'Return for 2 seconds until the chest stretches.'],
    b: EXHALE, x: ['Leaning on the cables', 'Shoulders shrugging', 'Arching the lower back'] },
  'pushup-feet-up': {
    s: ['Feet on the bench, hands just outside shoulder width.', 'Body straight from heels to head.'],
    d: ['Lower until your nose is just off the floor.', 'Push the floor away.'],
    b: EXHALE, x: ['Hips sagging', 'Elbows flared straight out', 'Half reps'] },
  'db-incline-fly': {
    s: ['Bench at about 30°, dumbbells over your upper chest, palms facing.', 'Soft bend in the elbows — keep it.'],
    d: ['Open the arms wide until you feel a deep chest stretch.', 'Bring them back in the same arc, like hugging a barrel.'],
    b: EXHALE, x: ['Turning it into a press', 'Going too heavy', 'Dropping below a comfortable stretch'] },
  'cable-high-fly': {
    s: ['Pulleys set high, a handle in each hand.', 'Step forward into a split stance, slight lean.'],
    d: ['Sweep the arms down and together in front of your hips.', 'Squeeze for a second.', 'Open slowly into the stretch.'],
    b: EXHALE, x: ['Bending the elbows to press', 'Shoulders rolling forward', 'Swinging the body'] },
  'bb-push-press': {
    s: ['Bar on the front of your shoulders, hands just outside them.', 'Feet hip-width, whole foot on the floor.'],
    d: ['Dip straight down a few inches.', 'Drive up hard with the legs and press the bar to lockout.', 'Lower to the shoulders with soft knees.'],
    b: BRACE, x: ['Dipping forward onto the toes', 'Pressing before the legs finish', 'Leaning back'] },
  'db-arnold': {
    s: ['Bench upright; dumbbells in front of your shoulders, palms facing you.'],
    d: ['Turn the palms out as you press.', 'Finish overhead, palms forward.', 'Reverse it slowly on the way down.'],
    b: EXHALE, x: ['Arching off the pad', 'Rushing the turn', 'Going too heavy'] },
  'db-sa-press': {
    s: ['Stand with one dumbbell at your shoulder, other hand on your hip.', 'Squeeze the glutes and keep the ribs down.'],
    d: ['Press straight up beside your ear.', 'Stay upright — your side muscles do that work.', 'Lower for 2 seconds.'],
    b: EXHALE, x: ['Leaning away from the weight', 'Arching the back', 'Using the legs'] },
  'pike-pushup': {
    s: ['Start in a push-up, then walk the feet in and lift the hips high.', 'Head between your arms.'],
    d: ['Bend the elbows and lower the top of your head toward the floor just ahead of your hands.', 'Press back up.', 'Harder: feet on a bench.'],
    b: EXHALE, x: ['Hips dropping into a push-up', 'Elbows flaring wide', 'Landing on your head'] },
  'db-lean-lateral': {
    s: ['Hold a rack post, feet close to it, and lean away with a straight arm.', 'Light dumbbell in the free hand.'],
    d: ['Raise the arm out to shoulder height, leading with the elbow.', 'Lower for 2 seconds.'],
    b: EXHALE, x: ['Shrugging', 'Swinging', 'Going above the shoulder'] },
  'db-bent-fly': {
    s: ['Hinge until your chest nearly faces the floor, back flat.', 'Light dumbbells hanging, soft elbows.'],
    d: ['Sweep the arms out wide to shoulder height.', 'Lower slowly.'],
    b: EXHALE, x: ['Standing up as you get tired', 'Turning it into a row', 'Swinging'] },
  'db-y-raise': {
    s: ['Chest on an incline bench, very light dumbbells hanging, thumbs up.'],
    d: ['Raise the arms up and out into a Y, about level with your ears.', 'Hold a moment.', 'Lower slowly.'],
    b: EXHALE, x: ['Too much weight — 5 lb is plenty at first', 'Shrugging to the ears', 'Lifting the chest off the pad'] },
  'wide-pullup': {
    s: ['Overhand grip well outside your shoulders.', 'Start from a full hang.'],
    d: ['Pull the elbows down toward your ribs until your chin clears the bar.', 'Lower to a full hang in 2 seconds.'],
    b: EXHALE, x: ['Grip so wide the range gets tiny', 'Kicking', 'Half reps at the bottom'] },
  'pullup-negative': {
    s: ['Use a bench or box to get your chin over the bar.', 'Overhand grip, just outside the shoulders.'],
    d: ['Take your feet off and lower for 4–5 seconds, slow the whole way.', 'Reach a full hang, then step back up.'],
    b: 'Breathe out slowly all the way down.', x: ['Dropping the last half', 'Jumping off the bench', 'Doing them every day — they make you sore'] },
  'cg-pulldown': {
    s: ['Close handle on the high pulley, thighs under the pads.', 'Arms long, slight lean back.'],
    d: ['Pull the handle to your upper chest, elbows down and in.', 'Let the arms go long again in 2 seconds.'],
    b: EXHALE, x: ['Rocking back', 'Stopping short of the stretch', 'Pulling with the hands instead of the elbows'] },
  'db-pullover': {
    s: ['Lie on the bench holding one dumbbell with both hands under its top end, over your chest.', 'Check the dumbbell’s ends are tight.'],
    d: ['With slightly bent arms, lower it behind your head until your lats stretch.', 'Pull it back over your chest.'],
    b: 'Breathe in as you lower, out as you pull.', x: ['Ribs flaring up', 'Bending the elbows more and more', 'Going past a comfortable shoulder stretch'] },
  'bb-pendlay-row': {
    s: ['Bar on the floor over the middle of your feet.', 'Back flat and close to level, hands just outside shoulders.'],
    d: ['Pull the bar fast to your lower chest.', 'Lower it to the floor and let it stop dead before the next rep.'],
    b: BRACE, x: ['Standing up to move the weight', 'Rounding the back', 'Bouncing the plates'] },
  'db-bent-row': {
    s: ['Dumbbells in both hands; hinge to about 45° with a flat back.', 'Knees soft.'],
    d: ['Pull the elbows toward your back pockets.', 'Squeeze the shoulder blades.', 'Lower until the shoulders reach forward.'],
    b: BRACE, x: ['Jerking with the lower back', 'Shrugging', 'Standing up as you tire'] },
  'cable-sa-row': {
    s: ['Pulley at belly height, one handle, split stance.', 'Let the shoulder reach toward the stack.'],
    d: ['Row the elbow back past your ribs.', 'Hold a second without twisting.', 'Reach forward slowly.'],
    b: EXHALE, x: ['Turning the whole body', 'Leaning back', 'Skipping the reach'] },
  'db-spider-curl': {
    s: ['Chest on an incline bench, arms hanging straight down, palms forward.'],
    d: ['Curl without moving the upper arms.', 'Squeeze at the top.', 'Lower for 2 seconds to straight.'],
    b: EXHALE, x: ['Upper arms swinging forward', 'Stopping short at the bottom', 'Lifting the chest off the pad'] },
  'db-concentration': {
    s: ['Sit on the bench, feet wide.', 'Brace the back of your upper arm on the inside of your thigh.'],
    d: ['Curl toward your shoulder.', 'Squeeze for a second.', 'Lower all the way.'],
    b: EXHALE, x: ['Using the leg to push the arm', 'Leaning back', 'Half reps'] },
  'cable-curl': {
    s: ['Straight bar on the low pulley, palms up, elbows at your sides.'],
    d: ['Curl to chest height.', 'Lower for 2 seconds, stopping just before the stack touches.'],
    b: EXHALE, x: ['Elbows drifting forward', 'Leaning back', 'Letting the stack rest'] },
  'cable-hammer': {
    s: ['Rope on the low pulley, thumbs up, elbows at your sides.'],
    d: ['Curl up and pull the rope ends apart slightly.', 'Lower for 2 seconds.'],
    b: EXHALE, x: ['Turning the palms up', 'Elbows moving', 'Leaning back'] },
  'bb-reverse-curl': {
    s: ['Light bar, palms down, hands shoulder-width, thumbs wrapped.'],
    d: ['Curl with straight wrists until the forearms are nearly upright.', 'Lower slowly.'],
    b: EXHALE, x: ['Wrists bending back', 'Elbows flaring', 'Using your normal curl weight'] },
  'bb-skull': {
    s: ['Lie on the bench, bar over your shoulders, hands a little inside shoulder width.', 'Thumbs wrapped around the bar.'],
    d: ['Bend only the elbows and lower the bar just behind the top of your head.', 'Straighten the arms.'],
    b: EXHALE, x: ['Elbows flaring out', 'Lowering to the face', 'Turning it into a press'] },
  'db-kickback': {
    s: ['Hinge forward with a flat back, light dumbbells.', 'Lift the upper arms level with your body and keep them there.'],
    d: ['Straighten the elbows.', 'Squeeze for a second.', 'Bend slowly.'],
    b: EXHALE, x: ['Upper arms dropping', 'Swinging', 'Going too heavy'] },
  'bench-dip': {
    s: ['Hands on the bench edge beside your hips, legs out in front.', 'Slide the hips just off the bench.'],
    d: ['Lower until the elbows reach about 90°, no deeper.', 'Press up.', 'Easier: bend your knees more.'],
    b: EXHALE, x: ['Going too deep (hard on the front of the shoulder)', 'Hips drifting away from the bench', 'Shrugging'] },
  'cg-pushup': {
    s: ['Hands under your chest, just inside shoulder width.', 'Body straight.'],
    d: ['Lower with the elbows brushing your ribs.', 'Push up to straight arms.'],
    b: EXHALE, x: ['Elbows flaring', 'Hips sagging', 'Hands so close the wrists hurt'] },
  'dead-bug': {
    s: ['On your back, arms straight up, hips and knees bent 90°.', 'Press the lower back into the floor.'],
    d: ['Slowly lower the opposite arm and leg.', 'Stop before your back lifts.', 'Come back and switch sides.'],
    b: 'Breathe out as the arm and leg go out.', x: ['Lower back arching', 'Rushing', 'Moving the same-side arm and leg'] },
  'bird-dog': {
    s: ['Hands under shoulders, knees under hips, back flat.'],
    d: ['Reach one arm forward and the opposite leg back.', 'Hold for 2 seconds with level hips.', 'Return and switch.'],
    b: HOLD, x: ['Hips rolling open', 'Lifting the leg too high', 'Looking up'] },
  'hollow-hold': {
    s: ['On your back, arms overhead, legs straight.', 'Press the lower back into the floor.'],
    d: ['Lift the shoulders and legs a few inches off the floor.', 'Hold. Easier: arms at your sides or knees bent.'],
    b: HOLD, x: ['Lower back lifting off the floor — raise the legs higher', 'Holding your breath', 'Pulling the chin to the chest'] },
  'reverse-crunch': {
    s: ['On your back, hands on the floor by your hips, knees bent over your hips.'],
    d: ['Curl the hips off the floor and bring the knees toward your chest.', 'Lower slowly, one bit of the spine at a time.'],
    b: EXHALE, x: ['Swinging the legs', 'Pushing with the hands', 'Dropping the hips'] },
  'russian-twist': {
    s: ['Sit with the knees bent and lean back until your abs switch on.', 'Hold one dumbbell at your chest. Heels down is fine.'],
    d: ['Turn your ribs to one side.', 'Go through the middle to the other side.', 'Left and right is one rep.'],
    b: HOLD, x: ['Only the arms moving', 'Rounding the lower back', 'Going too fast'] },
  'bb-rollout': {
    s: ['Kneel on a pad with the bar loaded with round plates, hands shoulder-width.', 'Tuck the hips under and brace.'],
    d: ['Roll the bar forward as far as you can without your back sagging.', 'Pull back with your abs.', 'Start with short rolls.'],
    b: BRACE, x: ['Lower back sagging', 'Hips staying behind', 'Going too far too soon'] },
  'hanging-leg-raise': {
    s: ['Hang from the bar, legs straight, shoulders active.'],
    d: ['Lift straight legs to hip height.', 'Lower for 2 seconds without swinging.', 'Bend the knees when you can’t keep them straight.'],
    b: EXHALE, x: ['Swinging', 'Dropping the legs', 'Only the thighs moving, hips never curling'] },
  'copenhagen': {
    s: ['Side plank on your forearm beside the bench.', 'Top leg on the bench. Knee on the bench is the easier start; ankle is harder.'],
    d: ['Lift the hips until your body is straight.', 'Hold, then change sides.'],
    b: HOLD, x: ['Hips sagging', 'Starting with the ankle version', 'Pushing through sharp groin pain'] },
  'suitcase-carry': {
    s: ['One heavy dumbbell at your side, stand tall.'],
    d: ['March in place, lifting each knee, without leaning.', 'Walk instead if you have the room.', 'Change hands after the time.'],
    b: HOLD, x: ['Leaning toward or away from the weight', 'Shrugging', 'Weight resting on your leg'] },
  'db-rack-carry': {
    s: ['Dumbbells resting on your shoulders, elbows up.', 'Ribs down, stand tall.'],
    d: ['March in place, lifting each knee.', 'Walk with short steps instead if you have the room.'],
    b: HOLD, x: ['Leaning back', 'Elbows dropping', 'Holding your breath'] },
  'split-jump': {
    s: ['Split stance, both knees bent, chest tall.', 'Clear floor, good shoes.'],
    d: ['Jump straight up and switch legs in the air.', 'Land soft, reset, go again.', 'Stop when the jumps get lower.'],
    b: 'Short breath out on each jump.', x: ['Landing stiff', 'Front knee caving in', 'Racing for tiredness — this is for speed'] },
  'pogo-hop': {
    s: ['Stand tall, feet hip-width, knees almost straight.'],
    d: ['Hop quickly off the balls of your feet with stiff ankles.', 'Spend as little time on the floor as you can.', 'Stay low — a few inches is enough.'],
    b: 'Keep a steady breathing rhythm.', x: ['Bending the knees like a squat jump', 'Heels slamming down', 'Doing too many when your calves are sore'] },
  'skater-jump': {
    s: ['Stand on one leg, slight hip hinge.', 'Clear about 3–4 feet to each side.'],
    d: ['Push off sideways and land on the other leg.', 'Stick the landing for a second.', 'Bound back.'],
    b: 'Short breath out on each jump.', x: ['Knee caving in on landing', 'Rushing before you’re balanced', 'Jumping further than you can control'] },
  // ---- Dec 2026, second batch (research on most effective lifts)
  'bb-half-squat': {
    s: ['Set the safety pins so the bar touches them when your knees are at about 90°.', 'Bar on your upper traps, feet shoulder-width.'],
    d: ['Lower for 2 seconds until the bar touches the pins.', 'Drive up as fast as you can with control.', 'You can lift more here than in a full squat, so add weight slowly.'],
    b: BRACE, x: ['Dropping onto the pins', 'Doing only half squats — keep full squats too, they build more glute', 'Lifting without pins'] },
  'ghd-hold': {
    s: ['Same setting as the hip extension: hip bones just past the front of the pads, pin locked.', 'Feet flat against the foot plate, ankles between the front and back rollers.', 'Face down, arms crossed on your chest.'],
    d: ['Come up until your body is one straight line.', 'Hold it there, glutes tight, breathing normally.', 'Lower slowly, then climb off when the time is up.'],
    b: HOLD, x: ['Arching past straight', 'Sagging as you tire — stop there', 'Holding your breath'] },
  'ghd-back-ext': {
    s: ['Same setting as the hip extension: hip bones just past the front of the pads, pin locked.', 'Feet flat against the foot plate, ankles between the front and back rollers.', 'Arms crossed on your chest, back flat.'],
    d: ['Lower with a flat back until your hamstrings stop you.', 'Come up until your body is one straight line.', 'Add a light dumbbell only when 20 reps is easy.'],
    b: EXHALE, x: ['Arching past straight', 'Swinging up', 'Rounding the lower back'] },
  'bb-bulgarian': {
    s: ['Light bar on your upper traps, inside the rack with the pins set.', 'Rear foot on the bench, front foot about two feet ahead.'],
    d: ['Drop straight down until the back knee is just off the floor.', 'Drive up through the whole front foot.', 'Start with the empty bar to learn the balance.'],
    b: BRACE, x: ['Front foot too close to the bench', 'Pushing off the back foot', 'Skipping the safety pins'] },
  'cable-hip-abd': {
    s: ['Ankle strap on the low pulley, on the leg furthest from the stack.', 'Stand side-on and hold the frame.'],
    d: ['Lift the leg out to the side, toes pointing forward.', 'Pause with level hips.', 'Return slowly without letting the stack rest.'],
    b: EXHALE, x: ['Leaning away to lift higher', 'Toes turning up to the ceiling', 'Swinging'] },
  'cable-hip-flex': {
    s: ['Ankle strap on the low pulley, back to the stack.', 'Stand tall, hold something if you need to.'],
    d: ['Drive the knee up to hip height.', 'Pause for a moment.', 'Lower slowly and let the leg go slightly behind you.'],
    b: EXHALE, x: ['Leaning back', 'Rounding the lower back', 'Going so heavy that you swing'] },
  'side-hip-raise': {
    s: ['Lie on your side, bottom knee slightly bent.', 'Rest a light dumbbell on the outside of the top thigh.'],
    d: ['Lift the top leg, toes forward and heel slightly behind you.', 'Hold for a second.', 'Lower slowly.'],
    b: EXHALE, x: ['Rolling back', 'Turning the toes up', 'Leg drifting forward'] },
  'cable-seated-curl': {
    s: ['Sit on the end of the bench facing the low pulley, ankle strap on.', 'Lean forward a little and hold the bench or your other thigh.'],
    d: ['Pull the heel back under the bench.', 'Squeeze.', 'Straighten for 3 seconds until you feel the stretch.'],
    b: EXHALE, x: ['Leaning back — it takes the stretch away', 'Hips sliding forward', 'Letting the stack slam'] },
  'bb-calf-stretch': {
    s: ['Bar on your upper traps inside the rack.', 'Balls of your feet on a plate, heels hanging low.'],
    d: ['Rise only until your feet are level.', 'Lower for 2 seconds back into the deep stretch.', 'Stay in that bottom half for the whole set.'],
    b: EXHALE, x: ['Going all the way up', 'Bouncing at the bottom', 'Doing too much the first time — it makes calves very sore before a run'] },
  'bb-seated-calf': {
    s: ['Sit on the bench, balls of your feet on a plate.', 'Lay a towel or pad over your thighs and rest the bar just above the knees.'],
    d: ['Lift the heels as high as they go.', 'Pause for 1 second.', 'Lower for 2 seconds into the stretch.'],
    b: EXHALE, x: ['Bar on the kneecaps', 'Bouncing', 'No padding'] },
  'db-neutral-bench': {
    s: ['Lie on the bench, dumbbells over your chest, palms facing each other.', 'Shoulder blades back and down.'],
    d: ['Lower with the elbows about 45° from your body.', 'Feel the stretch, then press straight up.'],
    b: EXHALE, x: ['Elbows flaring out', 'Banging the dumbbells together', 'Losing the shoulder position'] },
  'pushup-plus': {
    s: ['Hands under your shoulders, body straight.'],
    d: ['Do a normal push-up.', 'At the top, keep the elbows straight and push the floor away once more so your upper back rounds slightly.', 'Hold a second, then relax back to straight arms.'],
    b: EXHALE, x: ['Bending the elbows in the plus', 'Hips sagging', 'Shrugging to the ears'] },
  'cable-sa-fly': {
    s: ['Pulley at chest height, one handle, side-on and one step out.', 'Split stance, other hand on your hip.'],
    d: ['Sweep the arm across in front of your chest with a soft elbow.', 'Squeeze.', 'Open slowly into the stretch.'],
    b: EXHALE, x: ['Turning the whole body', 'Bending the elbow to press', 'Letting the shoulder roll forward'] },
  'bb-seated-ohp': {
    s: ['Bench nearly upright inside the rack, bar at about chin height.', 'Hands just outside shoulders, feet flat.'],
    d: ['Press straight up to lockout.', 'Lower to the collarbones for 2 seconds.'],
    b: BRACE, x: ['Arching hard off the pad', 'Pressing forward', 'Unracking from behind your head'] },
  'db-t-raise': {
    s: ['Chest on the incline bench, very light dumbbells hanging, thumbs up.'],
    d: ['Raise straight arms out to the sides to shoulder height.', 'Squeeze the shoulder blades for a second.', 'Lower slowly.'],
    b: EXHALE, x: ['Too much weight', 'Shrugging', 'Bending the elbows'] },
  'side-er': {
    s: ['Lie on your side, a folded towel between your top elbow and ribs.', 'Elbow bent 90°, light dumbbell in front of your belly.'],
    d: ['Keep the elbow on the towel and turn the forearm up.', 'Pause for 1 second.', 'Lower for 2 seconds.'],
    b: EXHALE, x: ['Too heavy — 2–5 lb is normal', 'Elbow lifting off your side', 'Rolling backward to help'] },
  'cable-er': {
    s: ['Pulley at elbow height, side-on, working arm furthest from the stack.', 'Elbow bent 90° at your side, towel under it if you like.'],
    d: ['Swing the forearm out away from your belly.', 'Pause.', 'Return slowly.'],
    b: EXHALE, x: ['Too much weight', 'Elbow drifting away', 'Twisting the body'] },
  'cable-wide-row': {
    s: ['Long bar on the low pulley, hands wider than shoulders, palms down.', 'Sit tall, knees soft.'],
    d: ['Pull to your lower chest with the elbows out.', 'Squeeze the shoulder blades.', 'Reach forward slowly.'],
    b: EXHALE, x: ['Leaning back to move the weight', 'Shrugging', 'Cutting the reach short'] },
  'db-wide-cs-row': {
    s: ['Chest on the incline bench, dumbbells hanging, palms facing back.'],
    d: ['Row with the elbows out at about 60–70°.', 'Squeeze the shoulder blades.', 'Lower until the shoulders reach down.'],
    b: EXHALE, x: ['Chest lifting off the pad', 'Shrugging', 'Jerking the weight'] },
  'db-preacher': {
    s: ['Stand behind the incline bench and lay the back of one upper arm down the pad.', 'Armpit snug against the top.'],
    d: ['Curl up without lifting the elbow.', 'Lower for 3 seconds until almost straight.'],
    b: EXHALE, x: ['Snapping the elbow straight at the bottom', 'Elbow lifting off the pad', 'Too heavy to lower slowly'] },
  'cable-sa-oh-ext': {
    s: ['Pulley at about head height, one handle, facing away.', 'Split stance, elbow up by your ear.'],
    d: ['Straighten the arm forward and up.', 'Bend slowly until the triceps stretches behind your head.'],
    b: EXHALE, x: ['Elbow dropping or flaring', 'Arching the back', 'Short range at the stretch'] },
  'copenhagen-reps': {
    s: ['Side plank on your forearm, top leg on the bench. Knee on the bench is the easier start.'],
    d: ['Lower the hips slowly toward the floor.', 'Squeeze the top leg into the bench to lift back up.', 'Do both sides.'],
    b: EXHALE, x: ['Starting with the ankle on the bench', 'Dropping fast', 'Pushing through sharp groin pain'] },
  'db-farmer-hold': {
    s: ['Pick up two heavy dumbbells with a flat back.', 'Stand tall, shoulders down.'],
    d: ['Hold them still and squeeze the handles.', 'Put them down with a flat back before your grip gives out.'],
    b: HOLD, x: ['Leaning back', 'Weights resting on your legs', 'Rounding to put them down'] },
  'db-shrug': {
    s: ['Heavy dumbbells at your sides, arms straight.'],
    d: ['Lift the shoulders straight up toward your ears.', 'Hold for 1 second.', 'Lower slowly all the way.'],
    b: EXHALE, x: ['Rolling the shoulders', 'Bending the elbows', 'Bouncing'] },
  'db-wrist-curl': {
    s: ['Sit with your forearms on your thighs, palms up, wrists just past the knees.'],
    d: ['Let the wrists bend back.', 'Curl them up as far as they go.', 'Lower for 2 seconds.'],
    b: EXHALE, x: ['Forearms lifting', 'Going too heavy', 'Rushing'] },
  'db-wrist-ext': {
    s: ['Sit with your forearms on your thighs, palms down, light dumbbells.'],
    d: ['Lift the knuckles toward you.', 'Pause.', 'Lower for 3 seconds.'],
    b: EXHALE, x: ['Too heavy — start with the lightest pair', 'Forearms lifting', 'Dropping the weight'] },
};

const GENERIC = { s: ['Set up with the weight under control and a stable stance.'], d: ['Move through the full range you can control.', 'Lower slower than you lift.'], b: EXHALE, x: ['Rushing the lowering', 'Swinging the weight'] };
export const howTo = (id) => HOWTO[id] || GENERIC;
