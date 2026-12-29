// Rows from Strava reach only an app that asks for them (an older app counted one as a ride); relative effort goes along.
import { readFileSync } from 'node:fs';
const worker = (await import('data:text/javascript;base64,' + Buffer.from(readFileSync(new URL('../relay/worker.js', import.meta.url))).toString('base64'))).default;
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const KV = new Map([['strava:tokens', JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: Date.now() / 1000 + 9e4 })]]), env = { APP_KEY: 'k', STRAVA_CLIENT_ID: '1', STRAVA_CLIENT_SECRET: 's', HEALTH: { get: async (k) => KV.get(k) ?? null, put: async (k, v) => { KV.set(k, v); } } };
const A = (id, sport_type, x = {}) => ({ id, name: sport_type, sport_type, start_date: '2027-01-05T13:00:00Z', moving_time: 1800, elapsed_time: 1800, distance: 6000, ...x });
globalThis.fetch = async (u) => { if (!String(u).includes('/athlete/activities')) throw new Error('unexpected ' + u); return new Response(JSON.stringify([A(1, 'Ride', { average_watts: 150, suffer_score: 41.4 }), A(2, 'Rowing', { suffer_score: 33 }), A(3, 'VirtualRow'), A(4, 'Run'), A(5, 'Yoga')])); };
const get = async (q) => (await (await worker.fetch(new Request('https://r.test/strava/activities?days=63' + q, { headers: { 'X-Forge-Key': 'k' } }), env, { waitUntil() {} })).json()).activities || [];
const old = await get(''), now = await get('&rows=1');
ok(old.map((a) => a.sport).sort().join() === 'bike,run', 'an app that doesn’t ask gets no rows: ' + old.map((a) => a.sport)); ok(now.map((a) => a.sport).sort().join() === 'bike,row,row,run', 'one that asks gets them: ' + now.map((a) => a.sport)); ok(now.find((a) => a.stravaId === 1).summary.effort === 41 && now.find((a) => a.stravaId === 4).summary.effort === undefined && old.find((a) => a.stravaId === 1).summary.tssFrom === 'power', 'relative effort goes along, the load from watts stays as it was');
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0);
