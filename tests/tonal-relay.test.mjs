// node tests/tonal-relay.test.mjs — the real relay code against a pretend Tonal: a workout with rests is asked about, saved once,
// read back and counted; only Forge's own is ever changed.
import { readFileSync } from 'node:fs';
const worker = (await import('data:text/javascript;base64,' + Buffer.from(readFileSync(new URL('../relay/worker.js', import.meta.url))).toString('base64'))).default;
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const KV = new Map([['tonal:token', JSON.stringify({ id_token: 'tok', exp: Date.now() + 9e6 })]]);
const env = { APP_KEY: 'k', TONAL_EMAIL: 'a', TONAL_PASSWORD: 'b', HEALTH: { get: async (k) => KV.get(k) ?? null, put: async (k, v) => { KV.set(k, v); } } };
const MOVES = [{ id: 'sq', name: 'Barbell Front Squat', family: 'Squat', countReps: true, muscleGroups: ['Quads'], active: true }, { id: 'pl', name: 'Plank', family: 'Plank', countReps: false, active: true }, { id: 'old', name: 'Gone', active: false }, { id: 'r0', name: 'Rest', family: 'Rest', countReps: false, active: true }];
let S, calls;
globalThis.fetch = async (u, o = {}) => {
  u = String(u); const m = o.method || 'GET', p = u.replace('https://api.tonal.com/v6', ''), j = (x, status = 200) => new Response(JSON.stringify(x), { status }), body = o.body ? JSON.parse(o.body) : null;
  calls.push([m, p, body]);
  if (/auth0|oauth|login\.|tonal\.auth/.test(u)) return S.auth ? j({ error: 'x', error_description: S.auth === 429 ? 'too many' : 'wrong' }, S.auth) : j({ id_token: 'tok', refresh_token: 'r' });
  if (S.auth && !u.includes('/movements')) return j({}, 401);
  if (S.listDown > 0 && p === '/user-workouts' && m === 'GET') { S.listDown--; return j({}, 503); }
  if (S.oneDown && /^\/user-workouts\/\w+$/.test(p) && m === 'GET') return j({}, 503);
  if (p === '/movements') return j(MOVES);
  if (p === '/user-workouts/estimate') { const rs = body.filter((r) => r.movementId === 'r0'); if (S.level === 'no' && rs.some((r) => r.prescribedResistanceLevel != null)) return j({ message: 'bad set' }, S.code || 400); if (S.warmless && body.some((r, i) => r.movementId === 'r0' && body[i - 1].warmUp)) return j({ message: 'bad round' }, 400); if (S.down) return j({}, 503); if (S.refuse) return j({ message: 'no' }, 400); return j({ duration: body.reduce((t, r) => t + (r.movementId === 'r0' && S.deaf ? 0 : r.prescribedDuration || r.prescribedReps * 4), 0) }); }
  if (p === '/user-workouts' && m === 'GET') return j(S.db);
  if (p === '/user-workouts' && m === 'POST') { if (S.picky && body.sets.some((r, i) => r.movementId === 'r0' && body.sets[i - 1].warmUp)) return j({ message: 'no rest there' }, 400); const w = { id: 'w' + (S.db.length + 1), title: body.title, sets: S.drop ? body.sets.filter((r) => r.movementId !== 'r0') : body.sets, duration: 1500 }; if (!S.lost) S.db.push(w); if (S.lost === 'late') S.db.push(w); return S.lost ? j({}, 503) : j({ id: w.id }); }
  const id = p.match(/^\/user-workouts\/(\w+)$/)?.[1], w = S.db.find((x) => x.id === id) || S.deleted?.find((x) => x.id === id);
  if (id && m === 'PUT') { Object.assign(w, body); return j(w); }
  if (id) return w ? j(w) : j({}, 404);
  throw new Error('unexpected ' + m + ' ' + p);
};
const send = async (s, q, path = '/tonal/workout') => { S = { db: [], ...s }; calls = []; const r = await worker.fetch(new Request('https://r.test' + path, { method: q ? 'POST' : 'GET', headers: { 'X-Forge-Key': 'k' }, ...(q ? { body: JSON.stringify(q) } : {}) }), env, { waitUntil() {} }); return { status: r.status, ...(await r.json()) }; };
const W = { title: 'Forge Legs A, Dec 29', blocks: [{ id: 'sq', sets: 3, reps: 5, rest: 150, warm: { reps: 8, rest: 60 } }, { id: 'pl', sets: 2, secs: 45, rest: 60 }] };
let r = await send({}, null, '/tonal/moves'); ok(r.moves.length === 3 && r.moves[0].name === 'Barbell Front Squat' && r.moves.some((m) => m.name === 'Rest' && m.reps === false) && !r.moves.some((m) => m.id === 'old'), 'the list of moves, without the retired ones');
r = await send({}, W); const rows = S.db[0]?.sets || [];
ok(r.ok && r.id === 'w1' && r.kept === true && r.rests === 5 && r.sets === 6 && r.counted === true, `saved with every rest in it (${r.rests} rests, ${r.sets} sets)`);
ok(rows.map((x) => (x.movementId === 'r0' ? `rest${x.prescribedDuration}` : x.movementId + (x.prescribedReps || x.prescribedDuration + 's') + (x.warmUp ? 'w' : ''))).join(' ') === 'sq8w rest60 sq5 rest150 sq5 rest150 sq5 rest150 pl45s rest60 pl45s', 'warm-up, sets and rests in order, none after the last set');
ok(rows.every((x) => x.movementId && Number.isInteger(x.weightPercentage) && !Object.values(x).includes(null)) && rows.filter((x) => x.blockStart).length === 2 && rows[1].setGroup === 2 && rows[1].round === 1 && rows[2].round === 2 && rows[0].weightPercentage === 60, 'rows as Tonal wants them');
ok(calls.filter(([m, p]) => m === 'POST' && p === '/user-workouts').length === 1, 'one workout made, once');
ok(rows[1].prescribedResistanceLevel === 5, 'a rest looks like Tonal’s other timed moves');
r = await send({ level: 'no' }, W); ok(r.ok && r.kept && S.db.length === 1 && S.db[0].sets[1].prescribedResistanceLevel === undefined, 'Tonal wants plain seconds: found out before anything is saved');
r = await send({ level: 'no', code: 500 }, W); ok(r.ok && r.kept && S.db.length === 1, 'also when it answers a wrong row with a server error');
r = await send({ warmless: true }, W); ok(r.ok && r.kept && r.rests === 4 && !S.db[0].sets[1].warmUp && S.db[0].sets[1].movementId === 'sq' && S.db[0].sets[2].movementId === 'r0' && S.db[0].sets[2].repetition === 1, 'no rest allowed beside a warm-up: left out there, kept everywhere else');
r = await send({ picky: true }, W); ok(r.ok && r.kept && r.rests === 4 && S.db.length === 1, 'the same when only the saving refuses it: the next way, still one workout');
r = await send({ down: true }, W); ok(!r.ok && r.code === 'down' && /isn’t answering/.test(r.error) && !S.db.length, 'Tonal down: says that, not that it refused');
r = await send({ refuse: true }, W); ok(!r.ok && r.code === 'refused' && !S.db.length && r.error === 'Tonal refused this workout. Nothing was saved.' && /400/.test(r.detail), 'refused: said so, nothing saved');
r = await send({ drop: true }, W); ok(r.ok && r.kept === false, 'Tonal drops the rests: it is told, not hidden');
r = await send({ deaf: true }, W); ok(r.ok && r.counted === false && r.kept === true, 'a time without the rests is passed on too');
r = await send({ db: [{ id: 'a', title: W.title, sets: [], createdAt: new Date().toISOString() }] }, W); ok(r.id === 'a' && r.title === W.title && S.db.length === 1 && S.db[0].sets.length === 11, 'sent again after a lost answer (no number known): into the same one, never two');
r = await send({ db: [{ id: 'a', title: W.title, sets: [1], createdAt: '2025-12-29T10:00:00Z' }] }, W); ok(r.title === 'Forge Legs A, Dec 29 (2)' && S.db.length === 2 && S.db[0].sets.length === 1, 'last year’s stays as it is');
r = await send({ lost: 'late' }, W); ok(r.ok && r.id === 'w1' && S.db.length === 1, 'no clear answer, but it is there: found, not sent twice');
r = await send({ lost: true }, W); ok(!r.ok && r.code === 'unknown' && calls.filter(([m, p]) => m === 'POST' && p === '/user-workouts').length === 1, 'no answer and not there: said so, not tried again by itself');
r = await send({ db: [{ id: 'w9', title: 'Forge Legs A, Dec 29', sets: [] }] }, { ...W, id: 'w9' }); ok(r.ok && r.id === 'w9' && S.db.length === 1 && S.db[0].sets.length === 11, 'a change goes into the same workout');
r = await send({ db: [{ id: 'his', title: 'My own legs', sets: [1] }] }, { ...W, id: 'his' }); ok(r.ok && r.id !== 'his' && S.db[0].sets.length === 1, 'his own workouts are never touched');
r = await send({ deleted: [{ id: 'w9', title: 'Forge Legs A, Dec 29', sets: [] }] }, { ...W, id: 'w9' }); ok(r.ok && r.id === 'w1' && S.db.length === 1, 'one he deleted on the Tonal comes as a new one');
for (const [q, m] of [[{ ...W, title: 'Legs' }, 'only Forge’s titles'], [{ ...W, blocks: [] }, 'no empty workout'], [{ ...W, blocks: [{ id: 'old', sets: 3, reps: 5, rest: 60 }] }, 'no retired move'], [{ ...W, blocks: [{ id: 'sq', sets: 99, reps: 5, rest: 60 }] }, 'nothing out of range']]) { r = await send({}, q); ok(!r.ok && r.status === 400 && !S.db.length && r.error, m); }
r = await send({}, { ...W, dry: true }); ok(r.dry && r.counted && !S.db.length, 'a trial saves nothing');
{ S = { db: [] }; calls = []; const x = await worker.fetch(new Request('https://r.test/tonal/workout', { method: 'POST', body: '{}' }), env, {}); ok(x.status === 401 && !calls.length, 'no key, no Tonal'); }
// Sign-in refused or throttled: asked once, not once per way of writing a rest.
for (const code of [401, 403, 429]) { r = await send({ auth: code }, W); const n = calls.filter(([, p]) => !p.startsWith('/')).length; ok(!r.ok && r.code === 'auth' && n <= 2 && !S.db.length && (code === 429 ? /limiting sign-ins/ : /didn’t accept the sign-in/).test(r.error), `sign-in ${code}: ${n} tries at it, and it says so`); }
// His list can't be read for a moment: nothing new is made, so nothing is there twice.
const mineW = { id: 'w1', title: W.title, sets: [], createdAt: new Date().toISOString() };
r = await send({ db: [{ ...mineW }], listDown: 2 }, { ...W, id: 'w1' }); ok(!r.ok && r.code === 'down' && S.db.length === 1 && !S.db[0].sets.length, 'his list can’t be read: nothing made, send it again'); r = await send({ db: [{ ...mineW }], listDown: 1 }, { ...W, id: 'w1' }); ok(r.ok && r.id === 'w1' && S.db.length === 1, 'one hiccup: asked again, the same workout');
r = await send({ db: [{ ...mineW }], oneDown: true }, { ...W, id: 'w1' }); ok(!r.ok && r.code === 'down' && S.db.length === 1, 'the workout itself can’t be read: no copy “(2)”');
// Sent for a day he skipped, sent again today: the same one on his Tonal, with today's name (kept when another has it).
r = await send({ db: [{ ...mineW, title: 'Forge Legs B, Dec 28' }] }, { ...W, id: 'w1' }); ok(r.ok && r.id === 'w1' && S.db.length === 1 && S.db[0].title === W.title && r.title === W.title, 'yesterday’s, not done, becomes today’s'); r = await send({ db: [{ ...mineW, title: 'Forge Legs B, Dec 28' }, { ...mineW, id: 'w2' }] }, { ...W, id: 'w1' }); ok(r.ok && r.id === 'w1' && S.db.length === 2 && r.title === 'Forge Legs B, Dec 28', 'never two with one name');
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0);
