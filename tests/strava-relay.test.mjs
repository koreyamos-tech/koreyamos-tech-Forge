// node tests/strava-relay.test.mjs — the real relay code against a pretend Strava: a workout's file, and the wolf picture
// going up with it only when Strava's own reply gives a place for one.
import { readFileSync } from 'node:fs';
const worker = (await import('data:text/javascript;base64,' + Buffer.from(readFileSync(new URL('../relay/worker.js', import.meta.url))).toString('base64'))).default;
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const KV = new Map();
const env = { APP_KEY: 'test', STRAVA_CLIENT_ID: '1', STRAVA_CLIENT_SECRET: 'x', HEALTH: { get: async (k) => (KV.has(k) ? KV.get(k) : k === 'strava:tokens' ? JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: 4e9 }) : null), put: async (k, v) => { KV.set(k, v); }, delete: async (k) => { KV.delete(k); }, list: async () => ({ keys: [] }) } };
let sent, S; const quick = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => quick(f, Math.min(ms, 1), ...a);   // no real waiting
globalThis.fetch = async (u, o = {}) => {
  u = String(u); const j = (x, status = 200) => new Response(JSON.stringify(x), { status });
  if (u.includes('/athlete/activities')) return j(S.near || []);
  if (u.endsWith('/uploads') && S.post) return j({ message: S.say || 'x' }, S.post);
  if (u.endsWith('/activities')) { sent.plain = true; return j({ id: 78 }); }
  if (u.endsWith('/uploads')) { sent.form = Object.fromEntries([...o.body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : v.name])); return j({ id: 5, ...(S.meta ? { photo_metadata: S.meta } : {}), ...(S.first || {}) }); }
  if (u.includes('/uploads/5') && S.err) return j({ id: 5, error: S.err });
  if (u.includes('/uploads/5')) { sent.polls++; return j(sent.polls >= (S.after || 1) ? { id: 5, activity_id: 77, ...(S.meta ? { photo_metadata: S.meta } : {}) } : { id: 5 }); }
  if (u.startsWith('https://pics.test/')) { sent.put = { u, type: o.headers['Content-Type'], n: o.body.length, m: o.method }; return new Response('', { status: S.put || 200 }); }
  throw new Error('unexpected ' + u);
};
const fit = Buffer.concat([Buffer.from([14, 32, 0, 0, 0, 0, 0, 0]), Buffer.from('.FIT'), Buffer.alloc(20)]).toString('base64'), jpg = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF]), Buffer.alloc(900)]).toString('base64');
const slot = [{ uri: 'https://pics.test/a?sig=1', header: { 'Content-Type': 'image/jpeg' }, method: 'PUT' }];
const up = async (s, x = {}) => { S = s; sent = { polls: 0 }; const r = await worker.fetch(new Request('https://r.test/strava/upload', { method: 'POST', headers: { 'X-Forge-Key': 'test', 'Content-Type': 'application/json' }, body: JSON.stringify({ fit, name: 'Legs', externalId: 'forge-gym-1', sport: 'WeightTraining', start: 1.8e12, secs: 2700, tz: -360, ...x }) }), env, { waitUntil() {} }); return r.json(); };
let r = await up({}); ok(r.ok && r.activityId === 77 && r.photo === undefined && sent.form.sport_type === 'WeightTraining' && sent.form.data_type === 'fit', 'a strength file goes up as Weight Training');
r = await up({}, { photo: jpg }); ok(r.ok && r.photo === 'no' && !sent.put, 'Strava gives no place for a picture: told so, nothing tried');
r = await up({ meta: slot }, { photo: jpg }); ok(r.photo === 'sent' && sent.put.m === 'PUT' && sent.put.type === 'image/jpeg' && sent.put.n === 903, 'it does: the wolf goes up with the workout');
r = await up({ meta: slot, after: 10 }, { photo: jpg }); ok(r.ok && r.photo === 'sent' && sent.polls === 10, 'a slow Strava is waited for when there’s a picture to add');
r = await up({ meta: slot, put: 403 }, { photo: jpg }); ok(r.ok && r.activityId === 77 && r.photo === 'failed', 'the picture is refused: the workout is still on Strava');
r = await up({ meta: slot }, { photo: Buffer.from('not a picture').toString('base64') }); ok(r.ok && r.photo === 'failed' && !sent.put, 'only a JPEG is ever sent');
r = await up({ meta: [{ uri: 'http://pics.test/a', header: { 'Content-Type': 'image/jpeg' }, method: 'PUT' }] }, { photo: jpg }); ok(r.photo === 'no' && !sent.put, 'never over plain http');
r = await up({ near: [{ id: 9, sport_type: 'WeightTraining', start_date: new Date(1.8e12).toISOString(), start_date_local: new Date(1.8e12).toISOString(), elapsed_time: 2700 }] }, { photo: jpg }); ok(r.duplicate && r.activityId === 9 && !sent.form, 'already on Strava: nothing sent twice');
r = await up({}, { sport: 'Run' }); ok(r.ok && sent.form.sport_type === undefined, 'runs go as before');
const get = async (s, p, body) => { S = s; sent = { polls: 0 }; const r = await worker.fetch(new Request('https://r.test' + p, { method: body ? 'POST' : 'GET', headers: { 'X-Forge-Key': 'test' }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {} }); return { status: r.status, ...(await r.json()) }; };
r = await up({ post: 400, say: 'bad file' }); ok(!r.ok && r.error === 'bad file', 'Strava refuses the file itself: said so, the app sends it plain');
r = await up({ post: 429, say: 'Rate Limit Exceeded' }); ok(!r.ok && !r.refused && /Rate Limit/.test(r.error || ''), 'busy: an error to try again later'); { S = { post: 429 }; sent = {}; const w = await worker.fetch(new Request('https://r.test/strava/upload', { method: 'POST', headers: { 'X-Forge-Key': 'test' }, body: JSON.stringify({ fit, sport: 'WeightTraining', start: 1.8e12, secs: 2700 }) }), env, { waitUntil() {} }); ok(w.status >= 500, 'with an error status: ' + w.status); }
r = await up({ err: "forge.fit duplicate of <a href='/activities/4711'>Legs</a>" }); ok(r.ok && r.duplicate && r.activityId === 4711, 'a duplicate is linked to the one it copies');
KV.clear(); r = await up({ after: 99 }); ok(r.pending && r.uploadId === 5, 'Strava still reading it: pending, with its number');
r = await up({ after: 99 }); ok(r.pending && r.uploadId === 5 && !sent.form, 'sent again meanwhile (another device): told to wait, nothing sent twice');
const plain = { name: 'Legs', sportType: 'WeightTraining', start: 1.8e12, secs: 2700, tz: -360 };
r = await get({ after: 99 }, '/strava/manual', plain); ok(r.pending && !sent.plain, 'an older app’s plain copy waits too');
r = await get({}, '/strava/manual', plain); ok(r.duplicate && r.activityId === 77 && !sent.plain, 'read by then: that one is it');
r = await get({ err: 'malformed' }, '/strava/manual', plain); ok(r.ok && r.activityId === 78 && sent.plain, 'couldn’t be read: the plain one goes at once');
r = await get({ after: 1 }, '/strava/upload-status?id=5'); ok(r.ok && r.activityId === 77, 'asked later: it’s there'); r = await get({ err: 'The file is malformed' }, '/strava/upload-status?id=5'); ok(!r.ok && /malformed/.test(r.error), 'or it couldn’t be read'); r = await get({}, '/strava/upload-status?id=5;x'); ok(r.status >= 400, 'only a number is looked up');
KV.clear(); r = await get({}, '/strava/manual', { name: 'Legs', sportType: 'WeightTraining', start: 1.8e12, secs: 2700, tz: -360 }); ok(r.ok && r.activityId === 78 && sent.plain, 'nothing pending: the plain activity is made as before');
const near = (ext) => [{ id: 9, external_id: ext, sport_type: 'WeightTraining', start_date: new Date(1.8e12).toISOString(), start_date_local: new Date(1.8e12).toISOString(), elapsed_time: 2700 }];
KV.clear(); r = await up({ near: near('forge-gym-1.fit') }); const r2 = await up({ near: near(null) }); ok(r.own === true && r2.own === false, 'a copy already there: says whether it’s Forge’s own'); KV.clear();
r = await up({ meta: slot, after: 99 }, { photo: jpg }); ok(r.pending && r.photo === 'sent' && sent.put.n === 903, 'Strava slow, but it gave a place for the picture: it goes at once'); KV.clear();
KV.clear(); r = await up({ post: 400, say: 'bad file' }, { sport: 'Run' }); ok(!r.ok && r.error === 'bad file', 'a run’s file refused: said plainly, not as an outage');
KV.clear(); r = await up({ after: 99 }, { sport: 'Run' }); const again = await up({ after: 99 }, { sport: 'Run' }); ok(r.pending && again.pending && again.uploadId === 5 && !sent.form, 'a run Strava is still reading isn’t sent twice either'); KV.clear();
{ const big = Buffer.concat([Buffer.from([0xFF, 0xD8]), Buffer.alloc(350e3, 7)]).toString('base64'), t = process.cpuUsage(); for (let i = 0; i < 5; i++) await up({ meta: slot }, { photo: big }); const ms = (process.cpuUsage(t).user) / 5e3; ok(sent.put.n === 350002, 'a full-size picture arrives whole'); console.log(`     (${ms.toFixed(1)} ms of work per upload with one)`); }
KV.clear(); { let seen = 0; S = { after: 3 }; sent = { polls: 0 }; const of = globalThis.fetch; globalThis.fetch = async (u, o) => { if (String(u).includes('/uploads/5')) seen = seen || [...KV.keys()].filter((k) => k.startsWith('strava:pend')).length; return of(u, o); };
  await worker.fetch(new Request('https://r.test/strava/upload', { method: 'POST', headers: { 'X-Forge-Key': 'test' }, body: JSON.stringify({ fit, sport: 'WeightTraining', start: 1.8e12, secs: 2700, name: 'Legs' }) }), env, { waitUntil() {} }); globalThis.fetch = of; ok(seen === 1 && ![...KV.keys()].some((k) => k.startsWith('strava:pend')), 'noted before the wait, cleared once it’s done'); }
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0);
