// node tests/sync-relay.test.mjs — two devices and the real relay code (relay/worker.js) with an in-memory store:
// what survives when they sync in every order, offline edits, and an older Forge that copies the document whole.
import { readFileSync } from 'node:fs';
let store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, key: () => null, length: 0 };
const worker = (await import('data:text/javascript;base64,' + Buffer.from(readFileSync(new URL('../relay/worker.js', import.meta.url))).toString('base64'))).default;
const S = await import('../js/sync.js');
let fails = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) fails++; };
const wait = (ms = 5) => new Promise((r) => setTimeout(r, ms));

let kv, online = true, posts = 0;
const reset = (doc) => { kv = new Map(doc ? [['forge:settings', JSON.stringify(doc)]] : []); online = true; posts = 0; };
const env = { APP_KEY: 'test', HEALTH: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); }, list: async () => ({ keys: [] }) } };
globalThis.fetch = async (u, o = {}) => {
  if (!online) throw new TypeError('offline');
  if (o.method === 'POST' && /settings/.test(u)) posts++;
  return worker.fetch(new Request(u, o), env, { waitUntil() {} });
};
const relay = () => JSON.parse(kv.get('forge:settings') || '{}');
// A device = its settings and its own storage.
const dev = (x) => ({ s: { relayUrl: 'https://r.test', relayKey: 'test', ftp: 190, cp: 210, ...structuredClone(x) }, store: {} });
const on = async (d, f) => { store = d.store; const r = await f(d.s); d.store = store; await wait(); return r; };
const open = (d) => on(d, (s) => S.pull(s, []));
const edit = (d, f) => on(d, async (s) => { f(s); s.localEditAt = Date.now(); await S.pushSettings(s); });
const RACE = { levels: { Threshold: { v: 5.5, at: 50 } }, plan: { event: '2027-01-31', raceType: '10k', volume: 'mid' } };
const EMPTY = { levels: { Threshold: { v: 2, at: 0 } }, plan: { volume: 'mid' } };
const day = 864e5, t0 = Date.now() - day;

for (const order of ['web first', 'phone first']) {
  reset({ ftp: 190, cp: 210, updatedAt: t0 });
  const web = dev({ syncedAt: t0 + 1, cyc: EMPTY }), phone = dev({ syncedAt: t0 + 1, push: 'aggressive', cyc: RACE });
  const [a, b] = order === 'web first' ? [web, phone] : [phone, web];
  await open(a); await open(b); await open(a); await open(b);
  ok(phone.s.cyc.plan.event === '2027-01-31' && web.s.cyc.plan.event === '2027-01-31', `first sync, ${order}: both have the race`);
  ok(phone.s.cyc.levels.Threshold.v === 5.5 && web.s.cyc.levels.Threshold.v === 5.5, `first sync, ${order}: both have the real level`);
  ok(web.s.push === 'aggressive', `first sync, ${order}: the Push setting arrives`);
  const n = posts;
  for (let i = 0; i < 5; i++) { await open(web); await open(phone); }
  ok(posts === n, `${order}: ten more opens send nothing`);

  // An edit offline, while the other device changes something else.
  online = false; await edit(phone, (s) => { s.cyc.plan.event = '2027-03-14'; }); online = true;
  await edit(web, (s) => { s.ftp = 201; });
  await open(phone); await open(web);
  ok(phone.s.cyc.plan.event === '2027-03-14' && web.s.cyc.plan.event === '2027-03-14', `${order}: a race moved offline survives`);
  ok(phone.s.ftp === 201 && web.s.ftp === 201, `${order}: and the other device's change does too`);

  // Taking the race off is a change like any other.
  await edit(phone, (s) => { delete s.cyc.plan.event; }); await open(web); await open(phone);
  ok(!web.s.cyc.plan.event && !phone.s.cyc.plan.event, `${order}: a removed race stays removed`);

  // Both changed the same thing: the later edit.
  online = false; await edit(phone, (s) => { s.cp = 215; }); online = true;
  await edit(web, (s) => { s.cp = 220; }); await open(phone);
  ok(phone.s.cp === 220, `${order}: both changed CP — the later edit wins`);
}
{ // An edit saved without a pull first doesn't undo what another device sent meanwhile.
  reset(); const a = dev({ cyc: RACE }), b = dev({ cyc: RACE });
  await open(a); await open(b);
  await edit(a, (s) => { s.weight = 91; }); await edit(b, (s) => { s.cp = 219; });
  ok(relay().weight === 91 && relay().cp === 219 && b.s.weight === 91, 'saving on one device keeps the other’s last change');
}
{ // The iPhone build before app-10 copies whatever `cyc` it's given, and sends its whole document.
  reset(); const web = dev({ cyc: RACE, fb: [{ key: 'a', at: 1, feel: 'good' }] }); await open(web);
  const old = async (body) => (await fetch('https://r.test/forge/settings', { method: body ? 'POST' : 'GET', headers: { 'X-Forge-Key': 'test' }, body: body && JSON.stringify(body) })).json();
  const got = await old();
  ok(got.cp === 210 && !('cyc' in got) && !('fb' in got), 'an older Forge gets CP / FTP but no race plan to copy');
  await old({ ftp: 195, cp: 210, cyc: EMPTY });
  ok(relay().ftp === 195 && relay().cyc.plan.event === '2027-01-31' && relay().fb.length === 1, 'and its save can’t wipe the race or the answers');
}
{ // A relay not updated yet (no `keeps`, seven keys): works, and nothing is sent over and over.
  const real = globalThis.fetch; let doc = { ftp: 190, cp: 210, updatedAt: t0 }, n = 0;
  globalThis.fetch = async (u, o = {}) => { if (/rides/.test(u)) return Response.json([]); if (o.method === 'POST') { n++; const b = JSON.parse(o.body); doc = { ftp: b.ftp, cp: b.cp, updatedAt: Date.now() }; } return Response.json(doc); };
  const d = dev({ cyc: RACE, push: 'aggressive', syncedAt: t0 }); await open(d); await open(d);
  ok(n === 0 && d.s.cyc.plan.event === '2027-01-31', 'old relay: nothing lost, nothing re-sent');
  await edit(d, (s) => { s.cp = 222; }); ok(doc.cp === 222, 'old relay: a CP change still goes');
  globalThis.fetch = real;
}
{ // A lagging read of the relay's storage.
  reset(); const d = dev({ cyc: RACE }); await open(d); const before = kv.get('forge:settings');
  await edit(d, (s) => { s.cp = 230; }); kv.set('forge:settings', before); await open(d);
  ok(d.s.cp === 230 && relay().cp === 230, 'an out-of-date answer never undoes an edit');
}
{
  const s = { swim: { level: 1, log: [{ at: 10, strava: { id: 7 } }] } };
  S.mergeShared(s, { swim: { level: 1, log: [{ at: 10 }, { at: 20 }] } }, true);
  ok(s.swim.log[0].strava?.id === 7 && s.swim.log.length === 2, 'a swim already on Strava keeps its mark');
}
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
