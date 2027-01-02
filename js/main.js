import { BleDevice, hasBluetooth } from './ble.js';
import { installNativeBluetooth } from './native-ble.js';
const NATIVE = installNativeBluetooth();
// The app can't be pinched back out, so a tapped text box may never zoom it in (it did on the setup page: age and weight).
if (NATIVE) document.querySelector('meta[name=viewport]').content += ', maximum-scale=1';
import { DirconDevice, nativeWifi } from './dircon.js';
const WIFI = NATIVE ? nativeWifi() : null;   // KICKR over WiFi (Wahoo Direct Connect) — native iPhone app only
import { SimDevice } from './sim.js';
import { LIBRARY, CATEGORIES, compile, plannedLoad, zoneColor, fmtDur } from './workouts.js';
import { stone, workoutStones, drawColumns } from './stones.js';
import { Session } from './engine.js';
import { strengthFIT } from './strengthfit.js';
import { summarize, toTCX, trackTCX, trackFIT, toBase64, zoneState, settling, isSprint, groupIntervals, IN_ZONE_W, RUN_BAND, RUN_PCT, bandW, finishProgress } from './metrics.js';
import * as C from './cycling.js';
import * as store from './store.js';
import * as tonal from './tonal.js';
import * as sync from './sync.js';
import * as strava from './strava.js';
import * as SX from './strain.js';
import * as ST from './stress.js';
import * as fatigueMod from './fatigue.js';
import { buildPlan, loadLibrary, pickTonal, pickTonalList } from './today.js';
import { renderHealth } from './health.js';
import { nativeHealth, lastHealthSync, syncAppleHealth, readDay } from './native-health.js';
import { watchLink, askWatch, watchStatus, watchContext, sendWatchContext, onWatchGot, WatchHrDevice, startWatchRun, watchRunControl, onWatchRun, onWatchSwim, onWatchRunDone, onWatchRunTrack, startWatchLift, onWatchGym, syncWatchLift, onWatchLift, onWatchLiftHr } from './native-watch.js';
import * as gym from './gym/ui.js';
import * as P from './plan.js';
import * as T from './tri.js';
import * as RX from './runs.js';
import * as RP from './runpush.js';
import * as MX from './mix-ui.js';
import * as GAPS from './gaps.js';
import * as FT from './fitness.js';
import * as CPS from './cpsignal.js';
import * as RCP from './runcp.js';
import * as RPC from './racepace.js';
import * as AH from './ahead.js';
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
import { renderCalendar, setupSheet, noGoWhy, undoSkip, skipDay, openAdd } from './calendar.js';
import * as EZ from './easy.js';
import { gearOf as TB_gear } from './gym/tonalbuild.js';
import { makeMix, RUN_RACES, raceOf as M_raceOf, toRace, weekFor, withRace, betterWeek } from './mix.js';
import * as RD from './readiness.js';
import * as PG from './progress-ui.js';
import * as PGM from './progress.js';
import * as H from './history.js';
import * as GD from './guard.js';
import { supportRide, supportZone } from './support.js';
import * as HW from './howwent.js';
import * as EF from './effort.js';
import { byId as EX_BY_ID } from './gym/exercises.js';
import { workingSets as gymWorkingSetsList } from './gym/engine.js';
const gymWorkingSets = (x) => gymWorkingSetsList(x).length;

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const LB = 2.20462;

let settings = store.loadSettings();
let history = store.loadHistory();
const ui = { view: 'train', sport: 'bike', cat: 'All', healthRange: 30, histView: 'list', todayRes: {} };
const devices = { trainer: null, stryd: null, hr: null, cad: null };
let session = null;
let wakeLock = null;
let audio = null;

// ---------------------------------------------------------------- devices
const ROLE_LABEL = () => ({ trainer: settings.location === 'hitch' ? 'BikeErg' : 'KICKR', stryd: 'Stryd', hr: 'HR', cad: 'Cadence' });

function makeDevice(role) {
  if (settings.simulate) {
    const flavor = role === 'trainer' ? (settings.location === 'hitch' ? 'pm5' : 'kickr') : role === 'stryd' ? 'stryd' : role === 'cad' ? 'cad' : 'hr';
    return new SimDevice(role, flavor, settings);
  }
  return new BleDevice(role === 'stryd' ? 'run' : role);
}

// via: { wifi: { name } | { host, port }, auto? } connects a KICKR over WiFi; otherwise Bluetooth.
async function connect(role, via) {
  // In the iPhone app, the home KICKR can come over WiFi: reuse the last one, or ask once (BikeErg/PM5 is Bluetooth only).
  if (role === 'trainer' && WIFI && !settings.simulate && settings.location !== 'hitch' && !via) {
    if (settings.wifiKickr) via = { wifi: settings.wifiKickr, auto: true };
    else { wifiSheet(); return; }
  }
  // In the iPhone app heart rate can come from the Apple Watch: use it if chosen before, or ask once.
  if (role === 'hr' && watchLink() && !settings.simulate && !via) {
    if (settings.hrWatch) via = { watch: true };
    else if (settings.hrWatch !== false) { hrSheet(); return; }
  }
  if (via === 'ble') via = null;
  if (!via?.wifi && !via?.watch && !settings.simulate && !hasBluetooth()) { toast('Bluetooth isn’t available in this browser. On iPhone, open Forge in Bluefy.'); return; }
  let dev = devices[role];
  if (!dev || dev.state === 'disconnected' || via?.wifi || via?.watch) {
    dev?.disconnect?.();
    dev = devices[role] = via?.watch ? new WatchHrDevice() : makeDevice(role);
    const me = dev;
    delete seen[role];
    dev.on('data', (d) => { if (devices[role] === me) stamp(role, d); });
    dev.on('status', (st, msg) => {
      renderPills();
      if (st === 'reconnecting') toast(`${ROLE_LABEL()[role]} dropped — reconnecting…`);
      if (st === 'disconnected' && msg) toast(`${ROLE_LABEL()[role]}: ${msg}`);
      if (st === 'connected' && session) session.rebind(devices);
    });
  }
  try {
    if (via?.wifi) {
      toast(`Connecting ${via.wifi.name || via.wifi.host} over WiFi…`);
      await dev.use(new DirconDevice(via.wifi, WIFI));
      settings.wifiKickr = via.wifi; store.saveSettings(settings);
    } else if (via?.watch) {
      toast('Starting Forge on your watch…');
      await dev.request();
      settings.hrWatch = true; store.saveSettings(settings);
    } else await dev.request();
  } catch (e) {
    devices[role] = null;
    if (via?.wifi) { renderPills(); wifiSheet(`Couldn’t connect over WiFi: ${e.message || e}`); return; }
    if (e && e.name !== 'NotFoundError') toast(`Couldn’t connect: ${e.message || e}`);
  }
  renderPills();
  if (ui.preRide) backToPre();
  else if ($('#sheet').hidden === false && ui.openWorkout) openWorkout(ui.openWorkout, ui.openWorkoutOpts);
}

// Heart rate in the app: Apple Watch (Forge on the watch streams it) or a Bluetooth chest strap. Asked once.
async function hrSheet() {
  const st = await watchStatus();
  if (!st.paired || !st.installed) return connect('hr', 'ble'); // no watch app: straight to Bluetooth
  sheet(`<h2>Heart rate</h2>
    <p class="desc">Use your <b>Apple Watch</b> — Forge opens on the watch and sends your heart rate here for the whole ride — or a Bluetooth chest strap. You can change this later by tapping HR.</p>
    <div class="btnrow"><button class="btn primary" data-act="watch">Apple Watch</button><button class="btn ghost" data-act="strap">Chest strap</button></div>`, (body) => {
    body.addEventListener('click', (e) => {
      const a = e.target.closest('[data-act]')?.dataset.act; if (!a) return;
      closeSheet();
      if (a === 'watch') connect('hr', { watch: true });
      else { settings.hrWatch = false; store.saveSettings(settings); connect('hr', 'ble'); }
    });
  });
}

// Pick a KICKR: last WiFi one, ones found on this WiFi network, an IP address, or Bluetooth.
function wifiSheet(err) {
  const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const saved = settings.wifiKickr;
  sheet(`<h2>Connect KICKR</h2>
    <p class="desc">WiFi (Wahoo Direct Connect) is steadier than Bluetooth when the phone is across the room. KICKR and iPhone must be on the same WiFi network — set the KICKR’s WiFi up once in the Wahoo app.</p>
    ${err ? `<div class="banner warn">${esc(err)}</div>` : ''}
    <div class="list" id="wifi-list">${saved ? `<button class="card wcard" data-wifi='${esc(JSON.stringify(saved))}'><div class="name">${esc(saved.name || saved.host)}</div><div class="meta">Last used · WiFi</div></button>` : ''}</div>
    <div class="btnrow"><button class="btn primary" data-act="wsearch">Search WiFi</button><button class="btn ghost" data-act="wble">Use Bluetooth instead</button></div>
    <details class="steps" style="margin-top:12px"><summary>Enter the KICKR’s IP address</summary>
      <p class="help-p">Only if Search finds nothing. The Wahoo app shows the address under the KICKR’s WiFi settings.</p>
      <div class="btnrow"><input id="wifi-ip" inputmode="decimal" placeholder="192.168.1.50" style="flex:1"><button class="btn" data-act="wip">Connect</button></div></details>
    ${saved ? '<div class="btnrow" style="margin-top:12px"><button class="linkbtn" data-act="wforget">Forget the saved WiFi KICKR</button></div>' : ''}`, (body) => {
    body.onclick = async (e) => {
      const b = e.target.closest('[data-wifi],[data-act]'); if (!b) return;
      if (b.dataset.wifi) { closeSheet(); connect('trainer', { wifi: JSON.parse(b.dataset.wifi) }); return; }
      const a = b.dataset.act;
      if (a === 'wble') { closeSheet(); connect('trainer', 'ble'); }
      if (a === 'wforget') { delete settings.wifiKickr; store.saveSettings(settings); wifiSheet(); }
      if (a === 'wip') {
        const ip = $('#wifi-ip', body).value.trim();
        if (!/^[\w.-]+(:\d+)?$/.test(ip)) { toast('That doesn’t look like an IP address.'); return; }
        const [host, port] = ip.split(':');
        closeSheet(); connect('trainer', { wifi: { host, port: port ? +port : undefined, name: `KICKR at ${host}` } });
      }
      if (a === 'wsearch') {
        b.disabled = true; b.textContent = 'Searching…';
        const list = $('#wifi-list', body);
        try {
          const found = await WIFI.discover(4);
          list.innerHTML = found.length ? found.map((d) => `<button class="card wcard" data-wifi='${esc(JSON.stringify({ name: d.name }))}'><div class="name">${esc(d.name)}</div><div class="meta">On this WiFi${d.txt['serial-number'] ? ` · serial ${esc(d.txt['serial-number'])}` : ''}</div></button>`).join('')
            : '<div class="empty">No KICKR found on this WiFi. Check it’s awake (pedal for a second), on the same network, and that Forge is allowed under iPhone Settings → Privacy & Security → Local Network.</div>';
        } catch (x) { list.innerHTML = `<div class="empty">${esc(x.message || x)}</div>`; }
        b.disabled = false; b.textContent = 'Search again';
      }
    };
  });
}

function disconnectAll() { Object.keys(devices).forEach((k) => { devices[k]?.disconnect(); devices[k] = null; }); renderPills(); }

// Header buttons: status dot + how the device connects (Bluetooth or WiFi) + name. Tap to connect or disconnect.
const BT_ICON = '<svg class="pi" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7.5l10 9-5 4.5V3l5 4.5-10 9"/></svg>';
const WATCH_ICON = '<svg class="pi" viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="6" width="11" height="12" rx="3"/><path d="M9 6l.6-3h4.8l.6 3M9 18l.6 3h4.8l.6-3"/></svg>';
const WIFI_ICON = '<svg class="pi" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 9.5a14 14 0 0 1 19 0M5.8 13a9.3 9.3 0 0 1 12.4 0M9 16.4a4.8 4.8 0 0 1 6 0"/><circle cx="12" cy="19.6" r="1.3"/></svg>';
function pill(role, compact) {
  const d = devices[role];
  const st = d?.state || 'disconnected';
  const label = st === 'connected' ? shortName(d) : ROLE_LABEL()[role];
  const wifi = d ? !!d.wifi : role === 'trainer' && WIFI && settings.wifiKickr && settings.location !== 'hitch' && !settings.simulate;
  const how = { connected: 'connected', connecting: 'connecting', reconnecting: 'reconnecting' }[st] || 'tap to connect';
  const watch = d ? d.kind === 'watch' : role === 'hr' && settings.hrWatch && watchLink();
  return `<button class="pill ${st}" data-role="${role}" aria-label="${ROLE_LABEL()[role]}: ${how}"><i></i>${watch ? WATCH_ICON : wifi ? WIFI_ICON : BT_ICON}${compact ? ROLE_LABEL()[role] : label}</button>`;
}
const shortName = (d) => (d.name || '').replace(' (simulated)', ' ·sim').slice(0, 16);

function renderPills() {
  const roles = ui.view === 'run' ? ['stryd', 'hr'] : ui.view === 'train' && !$('#lib').hidden && ui.sport === 'bike' ? ['trainer', 'hr'] : [];
  $('#pills').innerHTML = roles.map((r) => pill(r)).join('');
  if (session) $('#ride-dev').innerHTML = [session.sport === 'run' ? 'stryd' : 'trainer', ...(session.sport === 'bike' && devices.cad ? ['cad'] : []), 'hr'].map((r) => pill(r, true)).join('');
  renderConn();
}

document.addEventListener('click', (e) => {
  const p = e.target.closest('.pill[data-role]');
  if (p) deviceTap(p.dataset.role);
});

// Tap a device: connected → its sheet (disconnect, swap watch/strap); else connect it.
function deviceTap(role) {
  const d = devices[role];
  if (d && d.state === 'connected') {
    const swap = role === 'hr' && watchLink() ? `<button class="btn ghost" data-act="swap">${d.kind === 'watch' ? 'Use a chest strap' : 'Use Apple Watch'}</button>` : '';
    sheet(`<h2>${d.name}</h2><p class="desc">${kindText(d)}${d.wifi ? ' · over WiFi' : ''}</p>
      <div class="btnrow"><button class="btn" data-act="disc">Disconnect</button>${swap}<button class="btn ghost" data-close>Close</button></div>`,
      (body) => {
        $('[data-act=disc]', body).onclick = () => { d.disconnect(); devices[role] = null; renderPills(); closeSheet(); backToPre(); };
        const sw = $('[data-act=swap]', body);
        if (sw) sw.onclick = () => {
          const toWatch = d.kind !== 'watch';
          d.disconnect(); devices.hr = null; closeSheet();
          settings.hrWatch = toWatch; store.saveSettings(settings);
          connect('hr', toWatch ? { watch: true } : 'ble');
        };
      });
  } else connect(role);
}

// ---------------------------------------------------------------- connections (Zwift-style)
// One tile per signal — Power, Cadence, Heart rate, ERG control — each saying where it comes from, with its live value.
// Offshore the BikeErg's PM5 gives power and cadence over one Bluetooth link (cadence can come from a separate sensor
// instead); at home the KICKR Bike gives power, cadence and ERG. Heart rate: Apple Watch, a strap, or a strap paired to the PM5.
const isPm5 = (d) => !!d && (d.kind === 'pm5' || d.flavor === 'pm5');
const devBusy = (d) => d && (d.state === 'connecting' || d.state === 'reconnecting');
function connTiles() {
  const hitch = settings.location === 'hitch';
  const bike = hitch ? 'BikeErg PM5' : 'KICKR Bike';
  const t = devices.trainer, tOn = t?.state === 'connected';
  const c = devices.cad, cOn = c?.state === 'connected';
  const h = devices.hr, hOn = h?.state === 'connected';
  const st = (on, d) => (on ? 'on' : devBusy(d) ? 'busy' : 'off');
  const pm5Hr = tOn && t.data?.hr != null;
  let erg;
  if (tOn && t.canErg) erg = { st: 'on', src: `ERG on — the ${shortName(t)} holds your watts` };
  else if (tOn) erg = { st: 'na', src: isPm5(t) ? 'Not on a BikeErg — you hold the target (damper 3–5)' : 'This trainer can’t take ERG commands' };
  else if (hitch) erg = { st: 'na', src: 'None — the BikeErg has no ERG; you hold the target' };
  else erg = { st: st(false, t), src: 'KICKR Bike — tap to connect' };
  return {
    bike, hitch,
    tiles: [
      { id: 'power', k: 'Power', st: st(tOn, t), src: tOn ? shortName(t) : devBusy(t) ? 'Connecting…' : `${bike} — tap to connect` },
      { id: 'cadence', k: 'Cadence', st: cOn || tOn ? 'on' : st(false, c || t),
        src: cOn ? `${shortName(c)} · separate sensor` : tOn ? `${shortName(t)} · same connection` : `Comes with the ${bike} — or a sensor` },
      { id: 'hr', k: 'Heart rate', st: hOn || pm5Hr ? 'on' : st(false, h),
        src: hOn ? shortName(h) : pm5Hr ? `${shortName(t)} · strap paired to it` : watchLink() ? 'Apple Watch or strap — tap' : 'Strap — tap to connect' },
      { id: 'erg', k: 'ERG control', ...erg },
    ],
  };
}
function connVal(id) {
  const t = devices.trainer, c = devices.cad, h = devices.hr;
  const on = (d) => d?.state === 'connected';
  if (id === 'power') return on(t) && t.data?.power != null ? `${t.data.power} W` : '—';
  if (id === 'cadence') { const d = on(c) ? c : on(t) ? t : null; return d?.data?.cadence != null ? `${Math.round(d.data.cadence)} rpm` : '—'; }
  if (id === 'hr') { const v = on(h) ? h.data?.hr : on(t) ? t.data?.hr : null; return v != null ? `${v} bpm` : '—'; }
  if (id === 'erg') return on(t) && t.canErg ? (t.target != null ? `${t.target} W` : t.grade != null ? `${t.grade}%` : 'Ready') : on(t) ? 'Off' : '—';
  return '—';
}
function connGrid() {
  const { tiles } = connTiles();
  return `<div class="cn-grid">${tiles.map((x) => `<button class="cn ${x.st}" data-conn="${x.id}" aria-label="${x.k}: ${x.src}">
    <span class="cn-k"><i></i>${x.k}</span><b class="cn-v" data-live="${x.id}">${connVal(x.id)}</b><span class="cn-s">${x.src}</span></button>`).join('')}</div>`;
}
function renderConn() {
  const el = $('#conn-card');
  if (el) {
    if (ui.sport !== 'bike') el.hidden = true;
    else {
      const { bike, hitch } = connTiles();
      el.hidden = false;
      el.innerHTML = `<div class="cn-h"><h3>Connections</h3><span class="mute">${bike}</span></div>${connGrid()}
        <div class="fine">${hitch ? 'The PM5 sends power and cadence over one Bluetooth connection. Tap Cadence to use a separate sensor instead, Heart rate for your Apple Watch or a strap (a strap paired to the PM5 also works).'
          : 'The KICKR Bike sends power and cadence and takes ERG — it holds your watts. Heart rate from your Apple Watch or a strap.'}</div>`;
    }
  }
  const g = $('#sheet-body .cn-grid');
  if (g && !$('#sheet').hidden) g.outerHTML = connGrid();
}
let connSig = '';
setInterval(() => {
  if ($('#conn-card')?.hidden !== false && !$('#sheet-body .cn-grid')) return;
  // A source can change without a connect/disconnect (e.g. the PM5 starts sending a paired strap's heart rate).
  const sig = connTiles().tiles.map((x) => x.st + x.src).join('|');
  if (sig !== connSig) { connSig = sig; renderConn(); return; }
  document.querySelectorAll('[data-live]').forEach((b) => { const v = connVal(b.dataset.live); if (b.textContent !== v) b.textContent = v; });
}, 1000);

document.addEventListener('click', (e) => {
  const b = e.target.closest('.cn[data-conn]');
  if (!b) return;
  const id = b.dataset.conn, t = devices.trainer, tOn = t?.state === 'connected';
  if (id === 'power') deviceTap('trainer');
  else if (id === 'hr') deviceTap('hr');
  else if (id === 'cadence') cadSheet();
  else if (id === 'erg') {
    if (!tOn) { if (settings.location === 'hitch') toast('The BikeErg has no ERG — you hold the target with the damper and your legs.'); else connect('trainer'); return; }
    sheet(`<h2>ERG control</h2><p class="desc">${t.canErg ? `ERG is on: the ${esc(shortName(t))} sets the resistance so you hold each step’s watts whatever your cadence. During a ride you can switch to Slope (ride it like a hill) and back.`
      : isPm5(t) ? 'A Concept2 BikeErg can’t be controlled — its damper is manual. Forge shows the target and the ±15 W band; you hold it with your legs (damper about 3–5).' : 'This device sends power but can’t take ERG commands.'}</p>
      <div class="btnrow"><button class="btn ghost" data-close>Close</button></div>`);
  }
});

// Cadence source: the bike's own (same connection as power) or a separate Bluetooth sensor.
function cadSheet() {
  const hitch = settings.location === 'hitch', bike = hitch ? 'BikeErg PM5' : 'KICKR Bike';
  const t = devices.trainer, tOn = t?.state === 'connected', c = devices.cad, cOn = c?.state === 'connected';
  sheet(`<h2>Cadence</h2><p class="desc">Pick where cadence comes from, like Zwift’s Cadence pairing.</p>
    <div class="list cn-pick">
      <button class="card wcard ${cOn ? '' : 'sel'}" data-cs="bike"><div class="name">${tOn ? esc(shortName(t)) : bike}${cOn ? '' : ' ✓'}</div><div class="meta">Same Bluetooth connection as power${tOn ? '' : ' · not connected yet'}</div></button>
      <button class="card wcard ${cOn ? 'sel' : ''}" data-cs="sensor"><div class="name">${cOn ? `${esc(shortName(c))} ✓` : 'A separate cadence sensor'}</div><div class="meta">${cOn ? 'Connected · used instead of the bike’s cadence' : 'Bluetooth crank sensor (Wahoo RPM, Garmin…) or a power meter'}</div></button>
    </div>
    <div class="btnrow"><button class="btn ghost" data-close>Close</button></div>`, (body) => {
    body.querySelector('.cn-pick').onclick = (e) => {
      const b = e.target.closest('[data-cs]'); if (!b) return;
      closeSheet();
      if (b.dataset.cs === 'bike') {
        if (c) { c.disconnect(); devices.cad = null; }
        if (session) session.rebind(devices);
        if (!tOn) connect('trainer'); else { renderPills(); backToPre(); }
      } else if (!cOn) connect('cad');
    };
  });
}

// ---------------------------------------------------------------- pre-ride connection check
// Before every ride: each signal must be connected and sending steadily (no gap over 3 s for 5 s) — power is required,
// heart rate and cadence are checked too. Start unlocks once power is steady.
const seen = {};   // role → { first, last } of the current unbroken run of data
function stamp(role, d) {
  const now = Date.now();
  const mark = (k) => { const x = seen[k]; if (!x || now - x.last > 3000) seen[k] = { first: now, last: now }; else x.last = now; };
  mark(role);
  if (role === 'trainer') { if (d.hr != null && d.hr > 0) mark('trainerHr'); if (d.cadence != null) mark('trainerCad'); }
  if (role === 'cad' && d.cadence != null) mark('cadData');
}
function steady(k) {
  const x = seen[k], now = Date.now();
  if (!x || now - x.last > 3000) return 'none';
  return now - x.first >= 5000 ? 'steady' : 'settling';
}
function preRideRows() {
  const on = (r) => devices[r]?.state === 'connected';
  const pwr = on('trainer') ? steady('trainer') : 'off';
  const cad = on('cad') ? steady('cadData') : on('trainer') ? steady('trainerCad') : 'off';
  const hr = on('hr') ? steady('hr') : on('trainer') && seen.trainerHr ? steady('trainerHr') : 'off';
  const txt = (st, need) => ({ steady: '✓ Steady', settling: 'Settling…', none: 'Waiting for data…', off: need ? 'Not connected' : 'Not connected (optional)' })[st];
  return [
    { k: 'Power', st: pwr, t: txt(pwr, true) },
    { k: 'Cadence', st: cad, t: txt(cad, false) },
    { k: 'Heart rate', st: hr, t: txt(hr, false) },
  ];
}
let preT;
function backToPre() { if (ui.preRide && !$('#prc') && !session) preRide(ui.preRide); }
function preRide(w) {
  clearInterval(preT);
  ui.preRide = w;
  sheet(`<h2>Check connections</h2>
    <p class="desc">${esc(w.name)} — make sure everything is connected and steady before you start. Tap a tile to connect or change it.</p>
    ${connGrid()}
    <div class="prc" id="prc"></div>
    <button class="btn primary" style="width:100%;padding:15px;font-size:17px;margin-top:10px" data-act="ridego" disabled>Waiting for power…</button>
    <button class="linkbtn" data-act="anyway" style="display:block;margin:10px auto 0" hidden>Start anyway</button>`, (body) => {
    const upd = () => {
      if ($('#sheet').hidden || !$('#prc', body)) { clearInterval(preT); return; }
      const rows = preRideRows();
      $('#prc', body).innerHTML = rows.map((r) => `<div class="prc-row ${r.st}"><i></i><span>${r.k}</span><b>${r.t}</b></div>`).join('');
      const pOk = rows[0].st === 'steady', pOn = rows[0].st !== 'off';
      const go = $('[data-act=ridego]', body);
      go.disabled = !pOk;
      const missing = rows.slice(1).filter((r) => r.st !== 'steady').map((r) => r.k.toLowerCase());
      go.textContent = !pOn ? `Connect ${ROLE_LABEL().trainer} power to start` : !pOk ? 'Waiting for steady power…' : missing.length ? `Start ride (no ${missing.join(' or ')})` : 'All steady — start ride';
      $('[data-act=anyway]', body).hidden = pOk || !pOn;
    };
    upd(); preT = setInterval(upd, 500);
    const go = () => { clearInterval(preT); ui.preRide = null; closeSheet(); startRide(w); };
    $('[data-act=ridego]', body).onclick = go;
    $('[data-act=anyway]', body).onclick = go;
  });
}

function kindText(d) {
  return ({ ftms: 'Smart trainer · ERG control (FTMS)', wahoo: 'Wahoo trainer · ERG control', cps: 'Power meter · no ERG control',
    pm5: 'Concept2 PM5 · you hold the target (no ERG)', stryd: 'Stryd · run power, pace and cadence', hr: 'Heart-rate monitor',
    cad: 'Cadence sensor · used for cadence instead of the bike’s own',
    watch: 'Heart rate from Forge on your Apple Watch',
    sim: d.canErg ? 'Simulated trainer · ERG' : 'Simulated device' })[d.kind] || '';
}

// ---------------------------------------------------------------- adaptive cycling (js/cycling.js)
// settings.cyc = { levels: {zone: {v, at}}, plan: { event, eventName, volume }, ftpDismiss: {ftp, at}, ftpLog: [] }
const cyc = () => {
  settings.cyc ||= {};
  settings.cyc.levels ||= C.initLevels();
  settings.cyc.plan ||= { volume: 'mid' };
  return settings.cyc;
};
function saveCyc() { settings.localEditAt = Date.now(); store.saveSettings(settings); sync.pushSettings(settings); }
// Library workouts plus generated ones ("gen:<zone>:<level|auto>:<minutes>").
function workoutById(id) {
  if (!id) return null;
  if (id === FREE_RUN.id) return FREE_RUN;
  if (MX.isEff(id)) return MX.effWorkout(id);
  if (String(id).startsWith('tri:')) return T.resolve(id, triOpts());
  if (String(id).startsWith('rx:')) return RX.resolveRun(id);
  return LIBRARY.find((w) => w.id === id) || (String(id).startsWith('gen:') ? C.resolveGenerated(id, cyc().levels) : null);
}
// Ride history in the shape detectFtp wants.
function cycRides() {
  // Rides abandoned before halfway say little about fitness.
  return history.filter((h) => h.sport === 'bike' && h.summary && !((h.summary.cyc?.done ?? 1) < 0.5)).map((h) => ({ sport: 'bike', startedAt: h.startedAt, ref: h.ref, name: h.name,
    test: h.summary.cyc?.test || (/ramp/i.test(h.name) ? 'ramp' : null), zone: h.summary.cyc?.zone, level: h.summary.cyc?.level,
    rating: h.summary.cyc?.rating, summary: h.summary }));
}
function ftpCheck() {
  const f = C.detectFtp(cycRides(), settings.ftp);
  if (!f) return null;
  const d = cyc().ftpDismiss;
  f.dismissed = !!(f.ready && d && d.ftp === f.ftp && Date.now() - d.at < 7 * 864e5);
  return f;
}
function applyFtp(next, basis) {
  const old = settings.ftp;
  if (!next || next === old) return;
  settings.ftp = next;
  noteFitness({ ftp: old, cp: settings.cp });
  cyc().levels = C.adjustForFtp(cyc().levels, old, next);
  (cyc().ftpLog ||= []).unshift({ at: Date.now(), from: old, to: next, basis });
  cyc().ftpLog = cyc().ftpLog.slice(0, 20);
  saveCyc(); fillSettings(); renderList();
  toast(`FTP set to ${next} W — workout levels re-based to match`);
}
function ftpCard(f, id = 'ftp-ai') {
  if (!f?.ready || f.dismissed) return '';
  const up = f.change > 0;
  return `<div class="callout ftp-ai" id="${id}">
    <div class="ftp-ai-h">${up ? '▲' : '▼'} Forge thinks your FTP is now <b>${f.ftp} W</b> <span class="mute">(${up ? '+' : ''}${f.change} from ${settings.ftp})</span></div>
    <div class="sub">From ${f.basis}. ${up ? 'Your workouts will get harder to match.' : 'Workouts will ease so you can finish them.'}</div>
    ${f.evidence?.length ? `<details class="ev"><summary>Why</summary>${f.evidence.map((e) => `<div>${new Date(e.date).toLocaleDateString([], { month: 'short', day: 'numeric' })} · ${e.name} · ${e.rating.replace('-', ' ')} · held ${e.held}% → ~${e.implied} W</div>`).join('')}</details>` : ''}
    <div class="btnrow" style="margin-top:10px"><button class="btn primary" data-ftp-ok="${f.ftp}">Update FTP to ${f.ftp} W</button><button class="btn ghost" data-ftp-no="${f.ftp}">Not now</button></div></div>`;
}
function bindFtpCard(root, f, after) {
  $('[data-ftp-ok]', root)?.addEventListener('click', () => { applyFtp(f.ftp, f.basis); after?.(); });
  $('[data-ftp-no]', root)?.addEventListener('click', () => { cyc().ftpDismiss = { ftp: f.ftp, at: Date.now() }; saveCyc(); after?.(); });
}

const levelBadge = (w) => {
  if (w.sport !== 'bike' || w.test) return '';
  const d = C.difficultyFor(cyc().levels, w);
  return d ? `<span class="lvl lvl-${d.label.split(' ')[0].toLowerCase()}" title="Your ${d.zone} level is ${d.mine}">Lvl ${d.level.toFixed(1)} · ${d.label}</span>` : '';
};

// Train tab: levels, phase, FTP check and "build me a workout".
function renderCycCard() {
  renderConn();
  const el = $('#cyc-card');
  if (!el) return;
  if (ui.sport !== 'bike') { el.hidden = true; return; }
  const lv = C.currentLevels(cyc().levels);
  const ph = ridePhase(P.iso());
  const f = ftpCheck();
  const ev = cyc().plan.event;
  const phaseTxt = ph.phase === 'Race week' ? `Race week: ${esc(cyc().plan.eventName || 'event')}` :
    `${ph.race ? T.phaseLabel(ph.race, raceType()) : ph.phase}${ph.week ? ` · week ${ph.week}` : ''}${ph.recovery ? ' · recovery week' : ''}${ev && ph.weeksToGo != null ? ` · ${ph.weeksToGo} wk to ${cyc().plan.eventName || 'your event'}` : ''}`;
  el.hidden = false;
  el.innerHTML = `
    <div class="cyc-h"><h3>Your cycling</h3><button class="chip" id="cyc-plan">${fitMode() ? 'Ride length' : ev ? 'Event' : 'Set event'}</button></div>
    <div class="cyc-phase"><span class="ph ph-${ph.phase.split(' ')[0].toLowerCase()}">${phaseTxt}</span><span class="mute">FTP ${settings.ftp} W</span></div>
    <div class="cyc-levels">${C.ZONES.map((z) => `<div class="lv"><div class="lv-bar"><i style="height:${(lv[z] / 10) * 100}%;background:${zoneColor(z === 'Endurance' ? 0.65 : z === 'Tempo' ? 0.82 : z === 'Sweet Spot' ? 0.9 : z === 'Threshold' ? 1 : z === 'VO2 Max' ? 1.15 : 1.4, 'bike')}"></i></div><b>${lv[z].toFixed(1)}</b><span>${z === 'Sweet Spot' ? 'Sweet Sp.' : z === 'VO2 Max' ? 'VO2' : z === 'Anaerobic' ? 'Anaer.' : z}</span></div>`).join('')}</div>
    <div class="fine" style="margin:2px 0 8px">Levels (1–10) are your fitness in each zone. They move after every ride when you say how hard it was.</div>
    ${f?.ready && !f.dismissed ? ftpCard(f, 'cyc-ftp') : `<div class="fine">${f?.ready ? `FTP check: you dismissed ${f.ftp} W — it’ll ask again if the evidence grows.` : `FTP check: ${f?.need || 'no change — your rides match your FTP.'}`}</div>`}
    <div class="cyc-build wk-pick" id="bike-pick"></div>`;
  renderPicker('bike', $('#bike-pick'));
  $('#cyc-plan').onclick = planSheet;
  if (f?.ready && !f.dismissed) bindFtpCard(el, f, renderCycCard);
}

function planSheet() {
  const p = cyc().plan;
  sheet(`<h2>Your cycling plan</h2>
    <p class="desc">${fitMode() ? 'Forge builds fitness in 12-week blocks: 4 weeks <b>Base</b> (aerobic engine, sweet spot), 4 weeks <b>Build</b> (threshold and VO2), 4 weeks <b>Peak</b> (sharper), then the next block starts from your new numbers.</p>' : `Forge builds training in phases: <b>Base</b> (aerobic engine, sweet spot), <b>Build</b> (threshold and VO2), then <b>Specialty</b> (race-specific, sharper and shorter), with an easier week every 4th week. Give it an event and it counts back from race day; without one it repeats a 12-week cycle.</p>`}
${fitMode() ? '' : `    <label class="field"><span>Event name</span><input id="ev-name" value="${(p.eventName || '').replace(/"/g, '&quot;')}" placeholder="e.g. Duathlon"></label>
    <label class="field"><span>Event date</span><input id="ev-date" type="date" value="${p.event || ''}"></label>`}
    <label class="field"><span>Ride length on quality days</span><select id="ev-vol">
      ${[['low', 'Shorter (about 60 min)'], ['mid', 'Middle (about 75 min)'], ['high', 'Longer (about 90 min)']].map(([v, t]) => `<option value="${v}" ${p.volume === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <p class="fine">Offshore (hitch) days keep their short BikeErg length.</p>
    <div class="btnrow"><button class="btn primary" id="ev-save">Save</button>${p.event ? '<button class="btn ghost" id="ev-clear">Remove event</button>' : ''}<button class="btn ghost" data-close>Cancel</button></div>`,
  (body) => {
    $('#ev-save', body).onclick = () => {
      if ($('#ev-date', body)) { p.eventName = $('#ev-name', body).value.trim(); p.event = $('#ev-date', body).value || null; } p.volume = $('#ev-vol', body).value;
      saveCyc(); closeSheet(); renderCycCard(); renderToday(); toast('Plan updated');
    };
    $('#ev-clear', body)?.addEventListener('click', () => { p.event = null; p.eventName = ''; saveCyc(); closeSheet(); renderCycCard(); renderToday(); });
  });
}

// Quality days on the calendar: the phase picks the zone, your level picks the difficulty, the plan keeps the length.
function adaptiveRide(item, status, rd, g = null) {
  const base = workoutById(item.ref);
  const hitch = P.locationOn(gym.planState(), item.date, settings.location) === 'hitch';
  const mins = hitch ? Math.round(compile(base || LIBRARY[0], 1).total / 60) : C.VOLUME_MIN[cyc().plan.volume || 'mid'].Q;
  const wd = new Date(item.date + 'T12:00:00').getDay();
  const ph = ridePhase(item.date);
  const zone = C.qualityZone(item.date, { ...cyc().plan, tri: gym.planState().tri !== false }, wd >= 4 || wd === 0 ? 1 : 0, ph);
  if (rundown(rd)) return { id: 'b-recovery-40', reason: `${rd.ill ? 'Possible illness (several warning signs at once)' : `${rdTag(rd)}${rd.manual ? '' : ' — very low'}`}: the quality ride becomes an easy spin. Levels don’t drop for this.` };
  // Readiness sets the starting point (green → stretch, amber → productive, red → achievable); "How did that feel?"
  // moves it a notch only once the answers have been consistent (T.biasNotch), recovery/taper weeks cap it.
  const TIERS = ['achievable', 'productive', 'stretch'];
  const fb = T.feedbackBias(fbState());
  let t = status === 'red' ? 0 : status === 'amber' ? 1 : 2;
  const nudge = T.biasNotch(fb.bike || fb.all, pushSetting() === 'aggressive' ? 0.5 : 0.75);
  t = Math.max(0, Math.min(status === 'red' ? 1 : 2, t + nudge));
  if (ph.recovery || ph.taper) t = Math.min(t, 0);
  // Push setting: Conservative gives a green day the productive version, not the stretch.
  const cons = !!g && pushSetting() === 'conservative' && t === 2 && status === 'green';
  if (cons) t = 1;
  // Hard-session guard (today only): a rule that fires caps it at productive (cap — a reason readiness may already
  // reflect, so never two tiers for it), takes one tier off (ease) or makes it an endurance ride (easy).
  let gd = null;
  const was = t;
  if (g) {
    const w0 = workoutById(`gen:${zone}:${C.recommendLevel(cyc().levels, zone, TIERS[t])}:${mins}`);
    if (w0 && GD.classify(plannedShape(w0), g.ref).int) gd = GD.check({ ...g, kind: 'int', sport: 'bike' });
    if (gd?.act === 'easy') {
      const el = C.recommendLevel(cyc().levels, 'Endurance', 'achievable');
      return { id: `gen:Endurance:${el}:${mins}`, reason: `Easy endurance ride today instead of ${lowKind(zone)} — ${gd.why} The ${lowKind(zone)} work comes back once you’ve had an easy day.` };
    }
    if (gd?.act === 'ease') t = Math.max(0, t - 1);
    else if (gd?.act === 'cap') t = Math.min(t, 1);
  }
  // A make-up next to a hard session in the other sport: a notch easier (unless the guard already took it down).
  const mu = !!item.easier && (!gd || gd.act === 'ok') && t > 0;
  if (mu) t -= 1;
  const kind = TIERS[t];
  const lvl = C.recommendLevel(cyc().levels, zone, kind);
  const now = C.currentLevels(cyc().levels)[zone].toFixed(1);
  const rdTxt = status === 'green' ? 'readiness is good' : status === 'amber' ? 'readiness is middling' : status === 'red' ? 'readiness is low' : 'no readiness today';
  const fbTxt = nudge > 0 ? ' and workouts have kept feeling easy, so one notch harder' : nudge < 0 ? ' and workouts have kept feeling hard, so one notch easier' : '';
  let why = `${ph.race && fitMode() ? T.phaseLabel(ph.race, raceType()) : ph.phase}${ph.recovery ? ' recovery week' : ' phase'}: ${zone} level ${lvl.toFixed(1)} (you’re ${now}) — ${ph.recovery || ph.taper ? 'an easier week to absorb the training' : `${rdTxt}${fbTxt}: ${kind === 'stretch' ? 'a stretch past your level' : kind === 'productive' ? 'one step past your level' : 'one you can finish, still real work'}`}.`;
  if (cons && !(ph.recovery || ph.taper)) why += ' Conservative: green readiness still gets the productive version.';
  if (gd?.act === 'ease' || gd?.act === 'cap') why += was > t ? ` ${gd.act === 'cap' ? 'Capped' : 'Eased'} from ${TIERS[was]} to ${kind}: ${gd.why}` : ` Kept at ${kind}: ${gd.why}`;
  else if (gd?.why) why += ` ${gd.why}`;
  else if (g && kind === 'stretch') { const pw = GD.pushWhy(g); if (pw) why += ` ${pw}`; }
  if (mu) why += ` Made up from a missed session next to ${item.easier}, so a notch easier: ${kind} instead of ${TIERS[t + 1]}.`;
  return { id: `gen:${zone}:${lvl}:${mins}`, reason: why };
}

// Post-ride: "How it went" (the numbers in words) and "How did that feel?" — for zone rides the answer also moves
// the zone level; then check FTP.
function surveyHtml(ride) {
  const s = ride.summary, c = s.cyc, sport = ride.sport === 'run' ? 'run' : 'bike', key = 'f' + ride.id;
  const effIn = { secs: s.secs, avgHr: s.avgHr, powerTss: s.np || s.avgPower ? s.tss : null };
  const eff = effortOf(sport, effIn), how = howOfRide(ride);
  const meta = { key, sport, name: ride.name, at: ride.startedAt, ...effIn, how };
  if (sport === 'run') return runCheckHtml({ comp: s.compliance, under: s.under, over: s.over, drift: s.drift, avgHr: s.avgHr, avgPower: s.avgPower, cp: ride.ref }, true) + feelCardHtml(meta, eff);
  if (!c?.zone || c.test || ride.sport !== 'bike') return feelCardHtml(meta, eff);
  const had = fbState().find((f) => f.key === key);
  if ((c.done ?? 1) < 0.5) return howCardHtml(howAnalysis(how, { eff }), { eff, title: 'Ended early', note: 'Levels only move on rides you get at least halfway through, so this one doesn’t count against you.' });
  if (c.rating) {
    const ch = c.change;
    const lvl = `<div class="lvl-move">${c.zone} level <b>${ch ? ch.from.toFixed(1) : '–'}</b> → <b class="${ch && ch.to > ch.from ? 'up' : ch && ch.to < ch.from ? 'down' : ''}">${ch ? ch.to.toFixed(1) : '–'}</b></div>
      <div class="fine">${!c.completed ? 'Counted as not completed (held under 70% in the zone, ended early or lowered the intensity) — the next one will be a touch easier.' : ch && ch.to > ch.from ? 'Nice — the next workouts in this zone will step up.' : 'Level holds — repeat work at this level before stepping up.'}</div>`;
    const lab = c.gaveUp ? FEEL_LABEL.fail : c.rpe ? `${c.rpe} of 10` : ratingLabel(c.rating);
    return howCardHtml(had?.an ? null : howAnalysis({ ...how, levels: true, ...(!c.completed && !c.gaveUp ? { notCompleted: true } : {}) }, { eff, feel: had?.feel, label: lab }), { entry: had, eff, title: c.gaveUp ? 'Couldn’t finish' : c.rpe ? `Effort ${c.rpe} of 10` : `Felt ${(C.RATINGS.find((r) => r[0] === c.rating)?.[1] || c.rating).toLowerCase()}`, extra: lvl });
  }
  ui.feelMeta = { ...(ui.feelMeta || {}), [key]: { ...meta, id: ride.id, zoneRide: true } };
  const ask = `<h3 class="hw-q">${HOW_HARD}</h3><p class="fine" style="margin-top:0">The whole ride, not the hardest minute. This was <b>${c.zone} level ${c.level.toFixed(1)}</b>, and your answer moves your level (now ${C.currentLevels(cyc().levels)[c.zone].toFixed(1)}).</p>${feelButtons(key)}`;
  return howCardHtml(howAnalysis(how, { eff }), { eff, ask, id: 'survey' });
}
// What a zone-ride rating is called in "How it went" (its own words, not the Too easy / Good / Hard it counts as).
const ratingLabel = (rating) => (rating === 'hard' ? 'Hard (just right)' : C.RATINGS.find((r) => r[0] === rating)?.[1] || null);
// gaveUp = he answered "Couldn't finish" (Train-tab card); otherwise "not completed" comes from the ride's numbers
// (under 70% in the zone, stopped before 90% of the work, intensity turned down) and is worded from them.
async function rateRide(ride, rating, quiet, label = null, gaveUp = false, rpe = null) {
  const s = ride.summary, c = s.cyc;
  const done = howOfRide(ride).done;
  const completed = !gaveUp && (done ?? 1) >= 0.9 && (s.compliance == null || s.compliance >= 70) && (c.bias ?? 100) >= 97;
  const u = C.updateLevels(cyc().levels, { zone: c.zone, level: c.level, rating, completed });
  cyc().levels = u.levels; saveCyc();
  Object.assign(c, { rating, completed, change: u.change, ...(rpe ? { rpe } : {}), ...(gaveUp ? { gaveUp: true } : {}) });
  await store.putRide(ride); sync.pushRide(settings, ride);
  history = history.map((h) => (h.id === ride.id ? { ...h, summary: { ...h.summary, cyc: c } } : h));
  store.saveHistory(history);
  const feel = !completed ? 'fail' : { easy: 'easy', moderate: 'good', hard: 'good', 'very-hard': 'hard', 'all-out': 'hard' }[rating] || 'good';
  recordFeel({ key: 'f' + ride.id, sport: 'bike', name: ride.name, ...(rpe ? { rpe, feel: completed ? null : 'fail' } : { feel }), at: ride.startedAt, secs: s.secs, avgHr: s.avgHr, powerTss: s.np || s.avgPower ? s.tss : null,
    how: { ...howOfRide(ride), levels: true, ...(!completed && !gaveUp ? { notCompleted: true } : {}) },
    feelLabel: gaveUp ? FEEL_LABEL.fail : label || ratingLabel(rating), ...(!completed && !gaveUp ? { said: label || ratingLabel(rating) } : {}) }, true);
  if (!quiet) showSummary(ride);
  renderList();
}

// ---------------------------------------------------------------- library
function refFor(sport) { return sport === 'run' ? settings.cp : settings.ftp; }

// A workout as basalt columns: height = power, ice = sweet spot and harder.
const profileHtml = (w, h = 44) => workoutStones(compile(w, refFor(w.sport)), w.sport, { h, label: `${w.name} as columns, higher is harder` });
const CHEV = '<svg class="chev" viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 5 7 9.5 11.5 5"/></svg>';

const LENGTHS = [[0, 999, 'Any length'], [0, 30, 'Up to 30 min'], [30, 45, '31 to 45'], [45, 60, '46 to 60'], [60, 999, 'Over an hour']];
function renderList() {
  const strength = ui.sport === 'strength';
  $('#gym-panel').hidden = !strength; $('#lib-ride').hidden = strength;
  if (strength) { renderCycCard(); gym.setRaceDate(evDate()); gym.renderBuilder($('#gym-panel')); renderPills(); return; }
  // 76 rides (Dec 30 2026): by type and by length, easiest first. Everything at once is one folded line per type.
  const all = LIBRARY.filter((w) => w.sport === ui.sport), secs = new Map(all.map((w) => [w, compile(w, 1).total])), lv = new Map(all.map((w) => [w, w.test ? 99 : C.levelOf(w) || 0]));
  const fits = (w) => { const m = secs.get(w) / 60, [a, b] = LENGTHS.find((x) => x[2] === ui.len) || LENGTHS[0]; return m > a && m <= b; };
  const kinds = [['All', () => true], ...(all.some((w) => w.proof) ? [['Tested in trials', (w) => !!w.proof]] : []), ...CATEGORIES.filter((c) => all.some((w) => w.cat === c)).map((c) => [c, (w) => w.cat === c])];
  if (!kinds.some(([c]) => c === ui.cat)) ui.cat = 'All';
  const is = kinds.find(([c]) => c === ui.cat)[1], items = all.filter((w) => is(w) && fits(w)).sort((a, b) => CATEGORIES.indexOf(a.cat) - CATEGORIES.indexOf(b.cat) || lv.get(a) - lv.get(b) || secs.get(a) - secs.get(b));
  $('#chips').innerHTML = kinds.map(([c]) => `<button class="chip ${c === ui.cat ? 'on' : ''}" data-cat="${c}">${c}</button>`).join('');
  $('#lens').innerHTML = LENGTHS.map(([,, l]) => `<button class="chip ${l === (ui.len || LENGTHS[0][2]) ? 'on' : ''}" data-len="${l}">${l}</button>`).join('');
  const flat = ui.cat !== 'All' || items.length <= 12;
  const card = (w) => `<button class="card wcard" data-id="${w.id}">
      <div class="row1"><span class="name">${w.name}</span><span class="meta">${Math.round(secs.get(w) / 60)} min</span></div>
      <div class="tag">${[ui.cat !== w.cat && flat ? w.cat : '', levelBadge(w), w.proof && ui.cat !== 'Tested in trials' ? 'Tested in trials' : ''].filter(Boolean).join(' &nbsp; ')}</div>${profileHtml(w)}</button>`;
  $('#list').innerHTML = !items.length ? '<div class="empty">No ride like that. Try another length.</div>' : flat ? items.map(card).join('')
    : CATEGORIES.map((c) => [c, items.filter((w) => w.cat === c)]).filter(([, l]) => l.length).map(([c, l]) => { const m = l.map((w) => Math.round(secs.get(w) / 60)), open = ui.kindOpen?.has(c);
      return `<details class="card rkind" data-kind="${c}" ${open ? 'open' : ''}><summary><b>${c}</b><span>${l.length} ${l.length === 1 ? 'ride' : 'rides'}, ${m.length > 1 ? `${Math.min(...m)} to ${Math.max(...m)}` : m[0]} min</span>${CHEV}</summary><div class="list">${open ? l.map(card).join('') : ''}</div></details>`; }).join('');
  renderCycCard();
  renderPills();
}

function groupSteps(steps) {
  const eq = (a, b) => a.d === b.d && a.from === b.from && a.to === b.to;
  const out = [];
  let i = 0;
  while (i < steps.length) {
    let done = false;
    for (let L = 1; L <= 4 && !done; L++) {
      let k = 1;
      while (i + (k + 1) * L <= steps.length && steps.slice(i, i + L).every((s, j) => eq(s, steps[i + k * L + j]))) k++;
      if (k >= 2) { out.push({ n: k, block: steps.slice(i, i + L) }); i += k * L; done = true; }
    }
    if (!done) { out.push({ n: 1, block: [steps[i]] }); i++; }
  }
  return out;
}
const stepTxt = (s) => `${fmtDur(s.d)} @ ${s.from === s.to ? s.from : `${s.from}→${s.to}`} W`;

// A workout's steps as rows (the workout sheet and the finished-workout sheet).
function wStepsHtml(w, c = compile(w, refFor(w.sport))) {
  return groupSteps(c.steps).map((g) => {
    const color = zoneColor(Math.max(...g.block.map((s) => s.pct2)), w.sport);
    const txt = g.block.map(stepTxt).join(' / ');
    return `<div style="border-left-color:${color}"><span>${g.n > 1 ? `${g.n} × ` : ''}${g.block[0].label || ''}</span><span class="num">${g.n > 1 ? `(${txt})` : txt}</span></div>`;
  }).join('');
}
function openWorkout(w, opts = {}) {
  ui.openWorkout = w; ui.openWorkoutOpts = opts;
  const ref = refFor(w.sport);
  const c = compile(w, ref);
  const L = plannedLoad(w, ref);
  const role = w.sport === 'run' ? 'stryd' : 'trainer';
  const dev = devices[role];
  const ready = dev && dev.state === 'connected';
  const stepsHtml = wStepsHtml(w, c);
  const needLbl = w.sport === 'run' ? 'Stryd' : ROLE_LABEL().trainer;
  sheet(`
    <div class="tag">${w.cat} · ${w.sport === 'run' ? 'Run · % of CP' : 'Bike · % of FTP'}</div>
    <h2>${w.name}</h2>
    ${(() => { const d = w.sport === 'bike' && !w.test && C.difficultyFor(cyc().levels, w); return d ? `<div class="lvl-line">${levelBadge(w)} <span class="mute">your ${d.zone} level is ${d.mine.toFixed(1)}</span></div>` : ''; })()}
    <div class="stats">
      <div class="stat"><div class="k">Time</div><div class="v">${fmtDur(c.total)}</div></div>
      <div class="stat"><div class="k">TSS</div><div class="v">${L.TSS}</div></div>
      <div class="stat"><div class="k">IF</div><div class="v">${L.IF.toFixed(2)}</div></div>
      <div class="stat"><div class="k">${w.sport === 'run' ? 'CP' : 'FTP'}</div><div class="v">${ref}</div></div>
    </div>
    ${profileHtml(w, 120)}
    <p class="desc">${w.desc}</p>
    ${whyBlock(opts.why, w.why || zoneWhy(w.cat))}
    <div class="steps">${stepsHtml}</div>
    ${w.sport === 'bike' ? `<div class="k cn-sk">Connections</div>${connGrid()}` : `<div class="dev-need">
      ${ready ? `<div class="pill connected"><i></i>${dev.name}</div>` : `<button class="btn" data-act="conn">Connect ${needLbl}</button>`}
      ${devices.hr?.state === 'connected' ? '' : `<button class="btn ghost" data-act="hr">Add heart-rate strap (optional)</button>`}
    </div>`}
    ${w.sport === 'run' && !w.free && watchLink() ? '<button class="btn" style="width:100%;margin-bottom:8px" data-act="where">Start on Apple Watch or phone…</button>' : ''}
    <button class="btn primary sheet-go" style="width:100%;padding:15px;font-size:17px" data-act="go" ${ready || w.sport === 'bike' ? '' : 'disabled'}>${ready || w.sport === 'bike' ? 'Start workout' : `Connect ${needLbl} to start`}</button>
  `, (body) => {
    $('[data-act=where]', body)?.addEventListener('click', () => { closeSheet(); chooseWhere(w, null); });
    $('[data-act=conn]', body)?.addEventListener('click', () => connect(role));
    $('[data-act=hr]', body)?.addEventListener('click', () => connect('hr'));
    $('[data-act=go]', body).addEventListener('click', () => { if (w.sport === 'bike') { preRide(w); return; } closeSheet(); startRide(w); });
  });
}

// ---------------------------------------------------------------- sheet / toast
function sheet(html, bind) {
  ui.runSheet = null;   // whatever was up before; a watch run's own sheet sets it again
  ui.sheetLock = false;
  const body = $('#sheet-body');
  body.onclick = null; body.onchange = null; body.oninput = null;   // a handler left by the previous sheet must not fire here
  body.innerHTML = html;
  $('#sheet').hidden = false; body.scrollTop = 0;
  bind?.($('#sheet-body'));
}
function closeSheet() { $('#sheet').hidden = true; ui.openWorkout = null; ui.runSheet = null; }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#sheet').hidden && !e.defaultPrevented) shutSheet(); });
$('#sheet').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) shutSheet(); });
function shutSheet() {
  if (ui.sheetLock) return;      // (locked: the first setup, no way past it by a stray tap)
  // Closing the pre-ride check cancels it; closing a sheet opened from it (device, cadence, ERG) goes back to it.
  if ($('#prc')) ui.preRide = null;
  closeSheet();
  backToPre();
}

let toastT;
const toastQ = [];
// act = { label, fn }: a button in the toast (e.g. Undo), shown 8 s. While one is up, other toasts wait their turn and
// then show one after another (the same text only once).
// first: in place of the one showing (a new answer's Undo, not the last one's).
function toast(msg, act, first = false) {
  if (!first && ui.toastActUntil > Date.now()) { if (!toastQ.some((q) => q.msg === msg)) toastQ.push({ msg, act }); return; }
  showToast(msg, act);
}
function showToast(msg, act) {
  ui.toastActUntil = act ? Date.now() + 8000 : 0;
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false;
  t.style.pointerEvents = act ? '' : 'none';   // the buttons under it still work
  const done = () => { clearTimeout(toastT); t.hidden = true; ui.toastActUntil = 0; const n = toastQ.shift(); if (n) showToast(n.msg, n.act); };
  if (act) {
    const b = document.createElement('button'); b.className = 'linkbtn'; b.textContent = act.label;
    // the button's own action first (it may show its own toast, e.g. "back to 230 W"); waiting toasts follow it
    b.onclick = () => { clearTimeout(toastT); t.hidden = true; ui.toastActUntil = 0; act.fn(); if (t.hidden) done(); }; t.appendChild(b);
  }
  clearTimeout(toastT); toastT = setTimeout(done, act ? 8000 : Math.max(3500, Math.min(8000, String(msg).length * 60)));
}

// ---------------------------------------------------------------- sound / wake lock
function beep(freq = 880, dur = 0.12, vol = 0.18) {
  if (!settings.sounds) return;
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq; o.type = 'sine';
    g.gain.setValueAtTime(vol, audio.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + dur);
  } catch (e) {}
}
function say(text) {
  if (!settings.voice || !window.speechSynthesis) return;
  try { const u = new SpeechSynthesisUtterance(text); u.rate = 1.05; speechSynthesis.speak(u); } catch (e) {}
}
async function keepAwake() { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch (e) {} }
document.addEventListener('visibilitychange', () => { if (session && document.visibilityState === 'visible') keepAwake(); });

// ---------------------------------------------------------------- ride
function startRide(w, live) {
  session = new Session({ workout: w, settings, trainer: devices.trainer, stryd: devices.stryd, hr: devices.hr, cad: devices.cad });
  if (live) session.restore(live);
  session.attach();
  ui.comp = { n: 0, ok: 0, seen: 0 };
  try { ui.hrMax = hrBounds().max; } catch (e) { ui.hrMax = 0; }
  ui.lastBeep = null; ui.spoken = -1;
  $('#ride').hidden = false;
  $('#ride-name').textContent = w.name;
  $('#ride-total').textContent = fmtDur(session.compiled.total);
  $('#m-cad-u').textContent = w.sport === 'run' ? 'spm' : 'rpm';
  $('#m-x-k').textContent = w.sport === 'run' ? 'Pace' : 'Distance';
  $('#m-x-u').textContent = w.sport === 'run' ? '/mi' : 'mi';
  $('.bias').hidden = !!w.test;
  renderPills();
  keepAwake();
  beep(660, 0.05, 0.01); // unlock audio on iOS with this tap

  let raf = 0;
  session.on('tick', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; renderRide(); }); });
  session.on('step', (step) => {
    if (session.elapsed > 1) { beep(1175, 0.35); $('.interval').classList.remove('flash'); void $('.interval').offsetWidth; $('.interval').classList.add('flash'); }
  });
  session.on('remain', (r, step) => {
    const s = Math.ceil(r);
    const next = session.compiled.steps[step.i + 1];
    if (next && s <= 3 && s >= 1 && ui.lastBeep !== `${step.i}-${s}`) { ui.lastBeep = `${step.i}-${s}`; beep(880, 0.12); }
    if (next && s === 10 && ui.spoken !== step.i) {
      ui.spoken = step.i;
      const wts = Math.round(next.to * session.bias / 100);
      say(`Next, ${next.d >= 60 ? `${Math.round(next.d / 60)} minute${next.d >= 120 ? 's' : ''}` : `${next.d} seconds`} at ${wts} watts`);
    }
  });
  session.on('state', (st) => { if (st === 'done') finishRide(); renderRide(); });
  renderRide();
}

const fmtPace = (mps) => { if (!mps || mps < 0.5) return '–'; const s = Math.round(1609.34 / mps); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// The range to hold, target in the middle: the ice block is the band, the mark is the power now.
const gaugeRange = (target, ref) => Math.max(45, Math.round(Math.max(target, ref * 0.5) * 0.3 / 5) * 5);
function drawGauge(power, target, ref, tol = IN_ZONE_W) {
  const range = Math.max(gaugeRange(target, ref), Math.round(tol * 1.8)), at = (w) => 50 + (Math.max(-range, Math.min(range, w)) / range) * 50;
  const band = $('#g-band'); band.style.left = `${at(-tol)}%`; band.style.width = `${at(tol) - at(-tol)}%`;
  $('#g-needle').style.left = `${at(power - target)}%`;
}

// Every step of the workout beside the graph (Zwift-style): time and target for each, the current one lit with its
// countdown, done ones faded, the list kept scrolled so the current step sits near the top. Built once per workout.
function renderSteps(s, step, scale) {
  const el = $('#ride-steps');
  if (!el) return;
  const st = s.compiled.steps;
  if (s.workout.free || st.length < 2) { el.hidden = true; return; }
  el.hidden = false;
  const unit = s.sport === 'run' ? 'CP' : 'FTP';
  if (ui.stepsFor !== s || ui.stepsScale !== scale) {
    ui.stepsFor = s; ui.stepsScale = scale; ui.stepsAt = -1;
    const tgt = (x) => `${Math.round(x.from * scale)}${x.to !== x.from ? `→${Math.round(x.to * scale)}` : ''} W`;
    el.innerHTML = `<div class="sh"><span id="st-n"></span><span>${st.length} steps</span></div>` + st.map((x) =>
      `<div class="st" data-i="${x.i}" title="${esc(x.label || '')} · ${Math.round(((x.pct + x.pct2) / 2) * 100)}% ${unit}"><i style="background:${zoneColor((x.pct + x.pct2) / 2, s.sport)}"></i>`
      + `<div><b>${tgt(x)}</b>${x.label ? `<span class="l">${esc(x.label)}</span>` : ''}</div><span class="t" data-d="${x.d}">${fmtDur(x.d)}</span></div>`).join('');
  }
  if (ui.stepsAt !== step.i) {
    ui.stepsAt = step.i;
    el.querySelectorAll('.st').forEach((r) => {
      const i = +r.dataset.i;
      r.classList.toggle('done', i < step.i); r.classList.toggle('now', i === step.i);
      if (i !== step.i) r.querySelector('.t').textContent = fmtDur(+r.querySelector('.t').dataset.d);
    });
    $('#st-n').textContent = `Step ${step.i + 1} of ${st.length}`;
    const row = el.querySelector(`.st[data-i="${Math.max(0, step.i - 1)}"]`);
    if (row) el.scrollTop = row.offsetTop - el.querySelector('.sh').offsetHeight - 4;
  }
  const now = el.querySelector('.st.now .t');
  if (now) now.textContent = fmtDur(Math.ceil(Math.max(0, step.start + step.d - s.elapsed)));
}

function renderRide() {
  if (!session) return;
  const s = session;
  const { step, watts } = s.targetNow();
  const remain = step.start + step.d - s.elapsed;
  const next = s.compiled.steps[step.i + 1];
  const scale = s.workout.test ? 1 : s.bias / 100;
  $('#ride-elapsed').textContent = fmtDur(s.elapsed);
  $('#int-label').textContent = step.label || 'Interval';
  const iz = $('#int-zone');
  iz.textContent = s.workout.test ? '' : `${Math.round(((step.pct + step.pct2) / 2) * 100)}% ${s.sport === 'run' ? 'CP' : 'FTP'}`;
  if (s.workout.free) {
    const fp = s.power3();
    iz.textContent = fp ? runZone(fp / s.ref) : 'Zones';
  }
  $('#int-remain').textContent = fmtDur(Math.ceil(Math.max(0, remain)));
  $('#int-next').innerHTML = next
    ? `Next: ${esc(next.label || '')} <b>${fmtDur(next.d)}</b> at <b>${Math.round(next.from * scale)}${next.to !== next.from ? `→${Math.round(next.to * scale)}` : ''} W</b>`
    : 'Last interval — finish strong';
  $('#int-bar').style.width = `${Math.min(100, ((s.elapsed - step.start) / step.d) * 100)}%`;
  renderSteps(s, step, scale);
  const p = s.power3();
  $('#m-power').textContent = p;
  $('#m-target').textContent = s.workout.free ? '–' : watts;
  // Korey's rules: bike within ±15 W of the target, run within ±8% of it, is "in the zone". Warm-ups and recoveries
  // (< 60% FTP/CP) and free runs aren't judged.
  const tol = bandW(s.sport, watts);
  const judged = s.state === 'running' && !s.workout.free && !s.workout.test && watts >= s.ref * 0.6;
  let z = judged ? zoneState(p, watts, tol) : 'free';
  if (z === 'over' && s.sport === 'bike' && isSprint(step)) z = 'in';   // a sprint can't be too hard
  $('#hero').dataset.z = z;
  const diff = p - watts;
  $('#g-status').textContent = z === 'in' ? 'In the zone' : z === 'under' ? `Push +${-diff} W` : z === 'over' ? `Ease off ${diff} W`
    : s.state === 'running' ? (s.sport === 'run' ? 'Run power' : 'Easy spin') : s.state === 'paused' ? 'Paused' : 'Ready';
  drawGauge(p, watts, s.ref, tol);
  // Runs: "Target 200 W ±8% · 184–216" so the range to stay in is readable at a glance.
  const gt = $('.g-tol');
  gt.textContent = s.sport === 'run' ? (judged ? `, hold ${watts - tol}–${watts + tol}` : ` ±${RUN_PCT}%`) : ` ±${IN_ZONE_W}`;
  $('#m-hr').textContent = s.live.hr || '–';
  // Which source it is (a strap and the watch can both be on: the strap wins — see HR_FRESH_MS in engine.js).
  const hrFrom = s.live.hr ? ({ watch: ' · watch', strap: ' · strap', trainer: ' · strap' })[s.live.hrSrc] || '' : '';
  $('#m-hr-u').textContent = (s.live.hr && ui.hrMax ? `${Math.round(s.live.hr / ui.hrMax * 100)}% max` : 'bpm') + hrFrom;
  const tot = s.compiled.total;
  $('#m-el').textContent = fmtDur(Math.floor(s.elapsed));
  $('#m-el-u').textContent = `of ${fmtDur(tot)}`;
  $('#m-left').textContent = fmtDur(Math.ceil(Math.max(0, tot - s.elapsed)));
  $('#m-left-u').textContent = `${Math.min(100, Math.round(s.elapsed / tot * 100))}% done`;
  $('#m-cad').textContent = s.live.cadence ? Math.round(s.live.cadence) : '–';
  $('#m-x').textContent = s.sport === 'run' ? fmtPace(s.paceSpeed()) : (s.dist / 1609.34).toFixed(2);
  // Live "in zone" share of work seconds (3 s power; bike within ±15 W, run within ±8% of target).
  for (; ui.comp.seen < s.samples.length; ui.comp.seen++) {
    const i = ui.comp.seen, x = s.samples[i];
    if (!i || s.samples[i - 1].step !== x.step) ui.comp.at = i;
    const xs = s.sport === 'bike' ? s.compiled.steps[x.step] : null;
    if (x.target < s.ref * 0.75 || settling(xs, i - ui.comp.at)) continue;      // (as metrics.summarize)
    ui.comp.n++;
    if (s.sport === 'bike') {
      const w3 = s.samples.slice(Math.max(0, i - 2), i + 1), z3 = zoneState(w3.reduce((a, y) => a + y.power, 0) / w3.length, x.target);
      ui.comp.ok += z3 === 'in' || (z3 === 'over' && isSprint(xs)) ? 1 : 0;
    } else {
      const w3 = s.samples.slice(Math.max(0, i - 2), i + 1);
      ui.comp.ok += Math.abs(w3.reduce((a, y) => a + y.power, 0) / w3.length - x.target) <= x.target * RUN_BAND ? 1 : 0;
    }
  }
  $('#m-comp').textContent = ui.comp.n ? `${Math.round((ui.comp.ok / ui.comp.n) * 100)}%` : '–';
  $('#bias').textContent = `${s.bias}%`;
  // ERG / Slope: only trainers Forge can control (KICKR, KICKR Bike). The PM5 has no resistance control.
  $('#mode-seg').hidden = !s.canGrade;
  $$('#mode-seg button').forEach((b) => b.classList.toggle('on', b.dataset.m === s.mode));
  $('#grade-ctl').hidden = !s.canGrade || s.mode !== 'slope';
  $('#grade').textContent = `${s.grade > 0 ? '+' : ''}${s.grade.toFixed(1)}%`;
  const ang = Math.atan((s.grade / 100) * 2.5), hx = 17 * Math.cos(ang), hy = 17 * Math.sin(ang);
  $('#hill').setAttribute('d', `M${(20 - hx).toFixed(1)},${(10 + hy).toFixed(1)} L${(20 + hx).toFixed(1)},${(10 - hy).toFixed(1)}`);
  const tip = $('#mode-tip');
  const tipTxt = s.sport !== 'bike' ? ''
    : s.trainer?.kind === 'pm5' || s.trainer?.flavor === 'pm5' ? 'BikeErg: set your damper, then hold the target with cadence and effort.'
    : s.mode === 'slope' ? `Slope: ${/bike/i.test(s.trainer?.name || '') ? 'the KICKR Bike tilts and ' : ''}it rides like a ${s.grade.toFixed(1)}% hill — shift gears to hold the target.` : '';
  tip.hidden = !tipTxt; tip.textContent = tipTxt;
  const pb = $('#pause-btn');
  pb.textContent = s.state === 'ready' ? 'Start' : s.state === 'running' ? 'Pause' : 'Resume';
  const msg = $('#ride-msg');
  if (ui.confirmEnd) { /* "End workout?" is up: "Paused" must not wipe its buttons (stopping before you tap End is normal) */ }
  else if (s.state === 'ready') { msg.hidden = false; msg.innerHTML = `${s.sport === 'run' ? 'Start running' : 'Start pedaling'} to begin<div class="sub">or tap Start</div>`; }
  else if (s.state === 'paused') { msg.hidden = false; msg.innerHTML = s.pauseReason === 'auto' ? `Paused<div class="sub">${s.sport === 'run' ? 'Start moving' : 'Pedal'} to resume</div>` : 'Paused'; }
  else msg.hidden = true;
  const now = performance.now();
  if (!ui.lastDraw || now - ui.lastDraw > 900) { ui.lastDraw = now; drawGraph($('#graph'), s.compiled, s.samples, s.elapsed, s.sport, s.ref, !s.workout.test && !s.workout.free ? scale : 0); }
}

$('#pause-btn').onclick = () => {
  if (!session) return;
  if (session.state === 'ready') session.start();
  else if (session.state === 'running') session.pause('manual');
  else if (session.state === 'paused') session.resume();
  renderRide();
};
$('#skip-btn').onclick = () => session?.skip();
$('#bias-up').onclick = () => session?.setBias(+1);
$('#bias-down').onclick = () => session?.setBias(-1);
$('#mode-seg').onclick = (e) => { const m = e.target.closest('[data-m]')?.dataset.m; if (m) session?.setMode(m); };
$('#grade-up').onclick = () => session && session.setGrade(session.grade + 0.5);
$('#grade-down').onclick = () => session && session.setGrade(session.grade - 0.5);
$('#ride-end').onclick = () => {
  if (!session) return;
  if (session.state === 'done') return;
  ui.confirmEnd = true;
  const msg = $('#ride-msg');
  msg.hidden = false;
  msg.innerHTML = `End workout?<div class="sub">${fmtDur(session.elapsed)} ridden</div>
    <div class="btnrow" style="justify-content:center;margin-top:12px">
      <button class="btn primary" data-a="save">Finish</button><button class="btn" data-a="keep">Keep going</button></div>
    <div class="sub" style="margin-top:8px">Next you save it or discard it</div>`;
  msg.onclick = (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    ui.confirmEnd = false; msg.onclick = null; msg.hidden = true;
    if (a === 'save') session.finish();
  };
};

function closeRide() {
  ui.confirmEnd = false; $('#ride-msg').onclick = null;
  $('#ride').hidden = true;
  session = null;
  try { wakeLock?.release(); } catch (e) {}
  wakeLock = null;
  renderPills();
}

async function finishRide() {
  const s = session;
  const summary = summarize(s.samples, s.ref, s.compiled.steps, s.sport === 'bike' ? IN_ZONE_W : undefined);
  if (s.sport === 'bike') {
    const zone = C.zoneOf(s.workout);
    summary.cyc = { zone, level: zone ? (s.workout.level ?? C.levelOf(s.workout, zone)) : null, test: s.workout.test || null,
      done: +Math.min(1, s.elapsed / s.compiled.total).toFixed(2), bias: s.bias, mode: s.mode };
  }
  closeRide();
  if (s.samples.length < 60) { store.clearLive(); toast('Less than a minute recorded — not saved.'); return; }
  const ride = { id: s.id, name: s.workout.name, workoutId: s.workout.id, sport: s.sport, test: s.workout.test || null,
    startedAt: s.startedAt, ref: s.ref, device: s.primary?.kind || null, summary, samples: s.samples, steps: s.compiled.steps, wk: snapOf(s.workout) };
  // Korey: "an overview screen of distance, average power, heart rate and mile pace with a check to upload and trash
  // can to discard" (runs and rides). Nothing is saved until ✓; the live copy stays until then, so a closed app still
  // offers it on the resume banner.
  finishOverview(ride);
}

function finishOverview(ride) {
  const el = $('#finish'), s = ride.summary, isRun = ride.sport === 'run';
  const up = ui.stravaConnected && settings.stravaAuto !== false;
  const mph = s.secs && s.distance ? (s.distance / s.secs * 2.23694).toFixed(1) : '–';
  // Calories ≈ kJ of work (cycling and Stryd running: ~24% efficiency cancels the kJ→kcal factor). Progress vs this
  // sport's earlier sessions (history doesn't hold this one yet).
  const prog = finishProgress(s, ride.sport, history.filter((h) => h.id !== ride.id), Date.now());
  el.innerHTML = `<h2>${isRun ? 'Run' : 'Ride'} done</h2><img class="wolf" src="img/face.webp" alt="">
    <div class="sub">${esc(ride.name)} · ${fmtDur(s.secs)}</div>
    <div class="ft">
      <div><b>${s.distance ? (s.distance / 1609.34).toFixed(2) : '0.00'}</b><span>${isRun ? 'miles' : 'miles (virtual)'}</span></div>
      <div><b>${s.avgPower ?? '–'}</b><span>avg watts</span></div>
      <div><b>${s.avgHr ?? '–'}</b><span>avg heart rate</span></div>
      <div><b>${isRun ? (s.secs && s.distance ? fmtPace(s.distance / s.secs) : '–') : mph}</b><span>${isRun ? 'avg pace /mi' : 'avg mph'}</span></div>
      <div><b class="kc">${s.kj || '–'}</b><span>calories</span></div>
      <div><b>${s.tss || '–'}</b><span>training load (TSS)</span></div>
    </div>
    ${prog.length ? `<div class="fp"><h3>Progress</h3>${prog.map((p) => `<p class="${p.up === true ? 'up' : p.up === false ? 'dn' : ''}">${esc(p.text)}</p>`).join('')}</div>` : ''}
    <div class="fb"><button class="trash" data-f="drop" aria-label="Discard"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg></button><button class="keep" data-f="keep" aria-label="${up ? 'Save and upload to Strava' : 'Save'}">✓</button></div>
    <div class="fl"><span data-fl="drop">Discard</span><span>${up ? 'Save &amp; upload' : 'Save'}</span></div>
    <div class="fine" id="fin-auto" style="margin-top:14px"></div>`;
  el.hidden = false;
  // Korey: "auto save the run if I forget to tap check" — saved after FINISH_AUTO, or as soon as the app is left.
  const until = Date.now() + FINISH_AUTO;
  const done = () => { clearInterval(tick); document.removeEventListener('visibilitychange', away); el.hidden = true; el.onclick = null; };
  const save = (auto) => { done(); keepRide(ride); if (auto) toast(`${isRun ? 'Run' : 'Ride'} saved automatically`); };
  const away = () => { if (document.hidden) save(true); };
  const show = () => { const left = Math.max(0, until - Date.now()); $('#fin-auto').textContent = `Saves by itself in ${fmtDur(Math.ceil(left / 1000))}`; if (!left) save(true); };
  const tick = setInterval(show, 1000); show();
  document.addEventListener('visibilitychange', away);
  el.onclick = (e) => {
    const b = e.target.closest('[data-f]');
    if (!b) return;
    if (b.dataset.f === 'drop') {
      if (!b.classList.contains('armed')) { b.classList.add('armed'); el.querySelector('[data-fl="drop"]').textContent = 'Tap again'; return; }
      done(); store.clearLive(); renderResume();
      toast(`${isRun ? 'Run' : 'Ride'} discarded — nothing saved`);
      return;
    }
    save(false);
  };
}
const FINISH_AUTO = 180e3;

async function keepRide(ride) {
  const summary = ride.summary;
  store.clearLive(); renderResume();
  await store.putRide(ride);
  sync.pushRide(settings, ride);
  history = [{ id: ride.id, name: ride.name, sport: ride.sport, startedAt: ride.startedAt, ref: ride.ref, workoutId: ride.workoutId || null, wk: ride.wk || null, summary: { ...summary, intervals: undefined } },
    ...history.filter((h) => h.id !== ride.id)];
  store.saveHistory(history); triCache.at = 0;
  renderHistory(); renderToday(); renderRateCard();   // done on Today at once
  showSummary(ride);
  if (ui.stravaConnected && settings.stravaAuto !== false) uploadToStrava(ride, true);
}

// ---- a ride's own place on Strava (ride.strava, with a copy in its history line):
// { activityId, duplicate? } there · { up, upAt } Strava is still reading it · { refused } it wouldn't take the file.
const rideOn = (x) => !!x?.strava && (x.strava.activityId != null || !!x.strava.duplicate);
async function setRideStrava(ride, info) {
  ride.strava = { ...info, at: Date.now() };
  history = history.map((h) => (h.id === ride.id ? { ...h, strava: ride.strava } : h)); store.saveHistory(history);
  await store.putRide(ride); if (rideOn(ride)) sync.pushRide(settings, ride);
  if (!$('#summary').hidden && ui.sumRide === ride.id) { const el = $('#strava-state'); if (el) { el.innerHTML = rideStravaHtml(ride); bindRideStrava(ride); } }
}
// Rides finished here that aren't on Strava: a failed upload is tried again like a run or a strength session.
const rideStravaCand = (now, days) => history.filter((h) => !h.source && (h.summary?.secs || 0) >= 300 && now - h.startedAt < days && !rideOn(h) && !ui.rideAway?.has(h.id));
// Which of them are really unsent: a ride kept on another device can't go from here, and one sent before history kept the mark has it on the ride.
async function checkRideMarks() {
  for (const h of rideStravaCand(Date.now(), MANUAL_DAYS)) {
    const x = await store.getRide(h.id).catch(() => null);
    if (!x) (ui.rideAway ||= new Set()).add(h.id);
    else if (rideOn(x)) { history = history.map((y) => (y.id === h.id ? { ...y, strava: x.strava } : y)); store.saveHistory(history); }
  }
  ui.ridesChecked = true; renderStravaSend();
}
const rideStravaHtml = (ride) => (ride.strava?.activityId ? `On Strava ✓ <a class="chip" href="https://www.strava.com/activities/${ride.strava.activityId}" target="_blank" rel="noopener">View on Strava</a>`
  : ride.strava?.duplicate ? 'Already on Strava ✓'
  : ride.strava?.up ? 'Sent. Strava is still reading it; Forge looks again in 2 minutes.'
  : ride.strava?.refused ? `Strava wouldn’t take it: ${esc(ride.strava.refused)} <button class="chip" id="strava-ride-up">Try again</button>`
  : ui.stravaConnected ? '<button class="btn primary" id="strava-ride-up">Upload to Strava</button>'
  : `Connect Strava ${EZ.on() ? 'under Menu' : 'in Settings'} to upload rides automatically.`);
const bindRideStrava = (ride) => $('#strava-ride-up')?.addEventListener('click', () => uploadToStrava(ride));
async function uploadToStrava(ride, auto) {
  const el = $('#strava-state'); if (el) el.innerHTML = 'Uploading to Strava…';
  await pushToStrava({ ...(auto ? {} : { manual: true }), only: { ride: ride.id } }).catch((e) => console.warn('ride to Strava', e));
  if (!stravaBusy) await drawRideBox();   // (busy: its turn comes, and draws it then)
}
// The open ride summary's Strava line, as things stand now.
async function drawRideBox() {
  if ($('#summary').hidden || !ui.sumRide) return;
  const ride = await store.getRide(ui.sumRide).catch(() => null), now = ride, box = $('#strava-state');
  if (box && ride && ui.sumRide === ride.id) { box.innerHTML = rideOn(now) || now.strava?.up || now.strava?.refused ? rideStravaHtml(now) : `Not on Strava yet. ${settings.stravaAuto === false ? '' : 'Forge tries again by itself. '}<button class="chip" id="strava-ride-up">Try now</button>`; bindRideStrava(ride); }
}

// ---------------------------------------------------------------- graph
// band > 0: draw the ±15 W "in zone" band around the (intensity-scaled) target on work steps.
function drawGraph(cv, compiled, samples, cursor, sport, ref, band = 0) {
  const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  if (cv.width !== W * dpr || cv.height !== H * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const total = compiled.total;
  const maxW = Math.max(ref * 1.4, ...compiled.steps.map((s) => Math.max(s.from, s.to)), ...samples.map((s) => s.power || 0)) * 1.05;
  const x = (t) => (t / total) * W;
  const y = (w) => H - (w / maxW) * H;
  drawColumns(g, compiled, sport, { W, H, y, now: cursor });
  if (band) {
    g.fillStyle = 'rgba(5,6,6,.34)';
    for (const s of compiled.steps) {
      if (s.from < ref * 0.6 && s.to < ref * 0.6) continue;
      const a = s.from * band, b = s.to * band;
      const ta = bandW(sport, a), tb = bandW(sport, b);
      g.beginPath(); g.moveTo(x(s.start), y(a + ta)); g.lineTo(x(s.start + s.d), y(b + tb)); g.lineTo(x(s.start + s.d), y(b - tb)); g.lineTo(x(s.start), y(a - ta)); g.closePath(); g.fill();
    }
  }
  if (samples.length) {
    // Lines get a dark edge: they cross both stone and ice.
    const line = (color, w) => { g.lineJoin = 'round'; g.strokeStyle = '#050606'; g.lineWidth = w + 3; g.stroke(); g.strokeStyle = color; g.lineWidth = w; g.stroke(); };
    g.beginPath();
    const stride = Math.max(1, Math.floor(samples.length / (W * 1.5)));
    for (let i = 0; i < samples.length; i += stride) {
      // light 5 s smoothing for readability
      let a = 0, n = 0; for (let k = Math.max(0, i - 2); k <= Math.min(samples.length - 1, i + 2); k++) { a += samples[k].power; n++; }
      const px = x(samples[i].t), py = y(a / n);
      i === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
    }
    line('#ffffff', 1.8);
    // Heart rate against the workout: red line on its own scale (60–200 bpm), live bpm at its end.
    const hrs = samples.filter((s) => s.hr);
    if (hrs.length > 2) {
      const hy = (b) => H - ((Math.max(60, Math.min(200, b)) - 60) / 140) * (H - 4) - 2;
      g.beginPath();
      const hstride = Math.max(1, Math.floor(hrs.length / (W * 1.5)));
      for (let i = 0; i < hrs.length; i += hstride) { const px = x(hrs[i].t), py = hy(hrs[i].hr); i ? g.lineTo(px, py) : g.moveTo(px, py); }
      line('#ff7060', 1.8);
      const last = hrs.at(-1), lx = x(last.t), ly = hy(last.hr);
      g.fillStyle = '#ff7060'; g.beginPath(); g.arc(lx, ly, 3.5, 0, Math.PI * 2); g.fill();
      if (cursor != null) {
        g.font = '600 13px "Sofia Sans", system-ui, sans-serif'; g.textBaseline = 'middle';
        const label = `♥\uFE0E ${last.hr}`, tw = g.measureText(label).width;
        const tx = Math.min(W - tw - 4, lx + 7), ty = Math.max(9, Math.min(H - 9, ly));
        g.fillStyle = 'rgba(5,6,6,.82)'; g.fillRect(tx - 3, ty - 9, tw + 6, 18);
        g.fillStyle = '#ff7060'; g.fillText(label, tx, ty);
      }
    }
  }
  if (cursor != null) { g.fillStyle = '#eef3f4'; g.fillRect(x(cursor) - 1, 0, 2, H); }
}

// ---------------------------------------------------------------- summary
function showSummary(ride) {
  const s = ride.summary;
  const isRun = ride.sport === 'run';
  $('#summary').hidden = false; ui.sumRide = ride.id;
  $('#sum-name').textContent = ride.name;
  $('#sum-date').textContent = new Date(ride.startedAt).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const miles = (s.distance / 1609.34).toFixed(2);
  const stat = (k, v) => `<div class="stat"><div class="k">${k}</div><div class="v">${v ?? '–'}</div></div>`;
  let ramp = '';
  if (ride.test === 'ramp' && s.best1) {
    const nf = Math.round(s.best1 * 0.75);
    ramp = `<div class="callout">Best 1-minute power: <b>${s.best1} W</b><br>New FTP estimate: <b>${nf} W</b> <span style="color:var(--mute)">(was ${ride.ref})</span>
      <div class="btnrow" style="margin-top:10px"><button class="btn primary" id="set-ftp">Set FTP to ${nf} W</button></div></div>`;
  }
  const work = groupIntervals((s.intervals || []).filter((i) => i.secs >= 20));
  const fc = ride.sport === 'bike' && !ride.test && s.cyc?.rating ? ftpCheck() : null;
  $('#sum-body').innerHTML = `
    ${ramp}
    ${surveyHtml(ride)}
    ${ftpCard(fc, 'sum-ftp')}
    <div class="stats">
      ${stat('Time', fmtDur(s.secs))}${stat('Avg W', s.avgPower)}${stat(isRun ? 'Norm. W' : 'NP', s.np)}${stat('IF', s.IF.toFixed(2))}
      ${stat(isRun ? 'RSS*' : 'TSS', s.tss)}${stat('Avg HR', s.avgHr)}${stat(isRun ? 'Miles' : 'Virtual mi', miles)}${stat(isRun ? `On target ±${RUN_PCT}%` : 'In zone ±15', s.compliance != null ? s.compliance + '%' : '–')}
      ${isRun ? stat('Avg pace', s.secs && s.distance ? fmtPace(s.distance / s.secs) : '–') : stat('kJ', s.kj)}${stat('Best 5 min', s.best5)}
    </div>
    <div class="graph card"><canvas id="sum-graph"></canvas></div>
    ${work.length ? `<table class="tbl"><thead><tr><th>Interval</th><th>Time</th><th>Target</th><th>Avg</th><th>HR</th></tr></thead><tbody>
      ${work.map((i) => `<tr><td>${i.n ? `${i.n} × ` : ''}${i.label || '–'}</td><td>${fmtDur(i.secs)}</td><td>${i.target}</td><td style="color:${isRun ? (Math.abs(i.avg - i.target) / i.target <= RUN_BAND ? 'var(--good)' : Math.abs(i.avg - i.target) / i.target <= 0.25 ? 'var(--warn)' : 'var(--bad)') : (Math.abs(i.avg - i.target) <= IN_ZONE_W ? 'var(--good)' : Math.abs(i.avg - i.target) <= 2 * IN_ZONE_W ? 'var(--warn)' : 'var(--bad)')}">${i.avg}</td><td>${i.hr ?? '–'}</td></tr>`).join('')}
    </tbody></table>` : ''}
    <div class="card" style="margin-top:14px">
      <h3>Strava</h3>
      <div id="strava-state" style="color:var(--soft);margin:0 0 10px;font-size:14px">${rideStravaHtml(ride)}</div>
      <div class="btnrow"><button class="btn ghost" id="tcx">Save ride file (.tcx)</button><button class="btn ghost" data-wolf="${esc(JSON.stringify({ ride: ride.id }))}">Wolf picture</button></div>
    </div>
    <div class="btnrow" style="margin-top:14px"><button class="btn" id="sum-done">Done</button><button class="btn ghost" id="sum-del" style="color:var(--bad)">Delete ride</button></div>
    ${isRun ? '<p class="fine">*Run stress uses your Critical Power as the threshold.</p>' : ''}
  `;
  requestAnimationFrame(() => drawGraph($('#sum-graph'), { steps: ride.steps, total: Math.max(ride.steps.at(-1).start + ride.steps.at(-1).d, ride.samples.length) }, ride.samples, null, ride.sport, ride.ref));
  $('#tcx').onclick = () => shareFile(ride);
  bindRideStrava(ride);
  $('#sum-done').onclick = () => { $('#summary').hidden = true; };
  $('#sum-del').onclick = async () => {
    if ($('#sum-del').dataset.armed !== '1') { $('#sum-del').dataset.armed = '1'; $('#sum-del').textContent = 'Tap again to delete'; return; }
    await store.deleteRide(ride.id); sync.deleteRide(settings, ride.id);
    history = history.filter((h) => h.id !== ride.id); store.saveHistory(history); renderHistory();
    $('#summary').hidden = true;
  };
  $('#set-ftp')?.addEventListener('click', () => applyFtp(Math.round(s.best1 * 0.75), 'ramp test'));
  // The stored copy is the one that gets the rating: show that.
  bindFeel($('#sum-body'), async () => showSummary((await store.getRide(ride.id)) || ride));
  if (fc) bindFtpCard($('#sum-body'), fc, () => showSummary(ride));
}
$('#sum-close').onclick = () => { $('#summary').hidden = true; };

async function shareFile(ride) {
  const xml = toTCX(ride);
  const d = new Date(ride.startedAt);
  const fname = `${d.toISOString().slice(0, 10)} ${ride.name.replace(/[^\w\s-]/g, '')}.tcx`;
  const file = new File([xml], fname, { type: 'application/vnd.garmin.tcx+xml' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: ride.name }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = fname; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

// ---------------------------------------------------------------- history
// Everything you did: rides recorded in Forge plus Strava rides/runs (Stryd runs, outdoor rides).
// Done by hand from the workout's page, until its Strava copy is there.
// (A tap is the workout of its kind that ended last before it, up to 18 hours: tapped in the evening for the morning's too. One copy for
// one tap, and never one that has its own answer already.)
const tapTwins = () => {
  const sv = (strava.cached()?.activities || []), said = new Set(fbState().filter((f) => f.feel !== 'skip').map((f) => f.key)), used = new Set(), out = new Map(), H1 = 36e5;
  for (const h of MX.didActs().sort((x, y) => x.startedAt - y.startedAt)) {
    const tap = h.startedAt + h.summary.secs * 1000, end = (x) => x.startedAt + (x.summary?.elapsed || x.summary?.secs || 0) * 1000;
    const a = sv.filter((x) => !used.has(x.id) && !said.has(actKey(x)) && x.sport === h.sport && end(x) <= tap + H1 / 6 && end(x) >= tap - 18 * H1).sort((x, y) => end(y) - end(x))[0]; if (a) { used.add(a.id); out.set(h.id, a); } }
  return out;
};
const didEff = () => { const l = MX.didActs(); if (!l.length) return l; const t = tapTwins(); return l.filter((h) => !t.has(h.id)); };
// The copy is here: it takes over the answer, so the question isn't asked again, and the tap goes.
function settleTaps() {
  const t = tapTwins(); if (!t.size) return;
  for (const [id, a] of t) { const f = (settings.fb || []).find((x) => x.key === id && !x.undone), key = actKey(a), at = Date.now(); if (!f) continue;
    if (!settings.fb.some((x) => x.key === key && !x.undone)) settings.fb.push({ ...f, key, at: a.startedAt, ts: at, name: a.name }); Object.assign(f, { undone: true, ts: at }); }
  cyc().did = (cyc().did || []).filter((d) => !t.has('d' + d.at)); saveCyc();
}
const allActivities = () => {
  const mine = [...history, ...gym.historyEntries(), ...swimLogActs(), ...watchRunActs(), ...didEff()];
  return [...mine, ...strava.extras(mine)].sort((a, b) => b.startedAt - a.startedAt);
};
// History tab (Korey: "a history tab that shows completed workouts and how it helped training"): every finished
// workout by day, what it was in the plan (or an extra), what it trained for the race (js/history.js), its load and the
// fitness it added, the feel answer and gym records; a week card on top. Strength from Tonal shows too.
// Which workout a finished activity was (Korey: "just a description of watch run doesn't cut it. It needs to list the
// name and description of the workouts"): its real name, what it was for (`desc`) and its steps / sets / exercises in
// one line (`steps`). a = an actsByDate entry, item = the calendar item it matched (or null).
// A finished workout is shown from a **snapshot** taken when it was done (`wk` = { id, name, desc, steps, cat } on the
// history entry, runLog entry or swim log): ":auto" ids resolve against today's phase / level / analysis, so looking
// one up later gives the *next* version, not the one that was done. Without a snapshot (older entries) a workout is
// only looked up, and only used when its name still matches the stored one.
const wLine = (w) => (!w || w.eff ? '' : w.sport === 'swim' ? (w.sets || []).join(' · ') : w.free ? '' : H.stepsLine(w.steps));
const snapOf = (w) => (w && !w.free ? { id: w.id, name: w.name, desc: w.desc || '', steps: wLine(w), cat: w.cat || null } : null);
const wInfo = (w) => (w ? { ...snapOf(w), w } : null);
const byIdSafe = (id) => { try { return workoutById(id); } catch (e) { return null; } };
const sameW = (snap, w) => (w && snap && w.name === snap.name ? w : null);
const snapInfo = (sn) => (sn ? { ...sn, w: sameW(sn, byIdSafe(sn.id)) } : null);
// What the calendar had for an item. Today: as Today resolves it. A past day: the snapshot taken that day
// (`settings.planSnap`), else only a workout whose id always means the same thing (not tri: / :auto / an adaptive
// quality ride — those would be re-made for today's readiness and phase, a workout that was never offered).
function plannedInfo(item) {
  if (!item || !CARDS.includes(item.kind)) return null;
  if (item.date === P.iso()) {
    const r = ui.todayRes?.[item.id] || {};
    const done = settings.planSnap?.[item.date]?.[item.id];
    const w = byIdSafe(item.kind === 'swim' ? item.ref : r.ref || item.ref);
    return done && w && done.name !== w.name ? snapInfo(done) : wInfo(w);
  }
  const sn = settings.planSnap?.[item.date]?.[item.id];
  if (sn) return snapInfo(sn);
  const ref = String(item.ref || '');
  const stable = ref && !ref.startsWith('tri:') && !/:auto(:|$)/.test(ref) && !(item.auto && item.quality && item.kind === 'bike');
  return stable ? wInfo(byIdSafe(ref)) : null;
}
// Keeps what today's plan resolved to, so the day can be shown later as it was (60 days). A done item keeps the
// snapshot it had (a swapped workout goes back to the plan's once it's done).
function notePlanSnap(today, planned) {
  const all = settings.planSnap || {}, was = all[today] || {}, now = {};
  for (const { item, act } of planned) {
    if (!CARDS.includes(item.kind)) continue;
    const sn = act && was[item.id] ? was[item.id] : snapOf(byIdSafe(item.kind === 'swim' ? item.ref : ui.todayRes[item.id]?.ref));
    if (sn) now[item.id] = sn;
  }
  if (JSON.stringify(was) === JSON.stringify(now)) return;
  const keep = P.addDays(today, -60);
  settings.planSnap = Object.fromEntries([...Object.entries(all).filter(([d]) => d >= keep && d !== today), [today, now]]);
  store.saveSettings(settings);
}
const capFirst = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
// A run done in a ride's slot (or the reverse) stands in for it — it isn't the planned workout.
const CARDS = ['bike', 'run', 'swim', 'row'];
const standIn = (a, item) => !!item && a.kind !== item.kind && CARDS.includes(a.kind) && CARDS.includes(item.kind);
// A key run planned, an easy one done (Today had cut it down, or he took it easy): its power says so, and it keeps its own
// name instead of the plan's. Intervals average above 80% of CP with the jogs in.
const doneEasy = (h, item) => { const s = h?.summary || {}, p = s.np || s.avgPower; return ['runI', 'runQ'].includes(item?.role) && settings.cp > 0 && p > 0 && p / settings.cp < (s.np ? 0.8 : 0.77); };
function actInfo(a, item) {
  const h = a.h, same = !!item && item.kind === a.kind, pi = same ? plannedInfo(item) : null;
  const of = (name, src, more = {}) => ({ name: name || src?.name || 'Workout', desc: src?.desc || '', steps: src?.steps || '', cat: src?.cat || null, w: src?.w || null, fromPlan: false, ...more });
  // Named from the plan: the workout the calendar had that day, or — when that isn't known any more — just its role.
  const fromPlan = (more = {}) => (pi ? of(pi.name, pi, { fromPlan: true, ...more }) : same ? of(capFirst(P.sessionName(item)), null, { fromPlan: true, ...more }) : null);
  const named = (w, name) => (w && w.name === name ? wInfo(w) : null);
  if (a.kind === 'tonal') {
    const t = a.tonal, cls = Object.values(ui.lib || {}).flat().find((c) => c.title === t.name);
    const own = gym.tonalPrefs().built.find((x) => x.title === t.name);      // one Forge built
    return of(t.name, null, { desc: cls?.desc || (own ? own.list : ''), steps: [t.targetArea, t.type && !/^custom$/i.test(t.type) ? t.type : '', (t.muscles || []).slice(0, 4).map((m) => m.group).join(', ')].filter(Boolean).join(' · ') });
  }
  if (h.source === 'gym') {
    const s = gym.sessionById(h.id);
    return of(h.name, null, { steps: s ? H.liftLine(s, (id) => EX_BY_ID[id]?.name) : '', session: s });
  }
  if (h.source === 'forge-swim') {
    if (h.wk) return of(h.wk.name, snapInfo(h.wk));
    const src = named(byIdSafe(h.ref), h.name);
    return src ? of(h.name, src) : (h.name === 'Swim' && fromPlan()) || of(h.name, null);
  }
  if (a.kind === 'run') {
    // A watch run — or the Strava copy that stands for it — is named by what the watch said was run.
    const r = h.source === 'watch-run' ? (settings.runLog || []).find((x) => 'wr' + x.at === h.id)
      : h.source === 'strava' ? (settings.runLog || []).find((x) => Math.abs(x.start - h.startedAt) < 30 * 60e3) : null;
    if (r?.wk) return of(r.wk.name, snapInfo(r.wk), { run: r });
    if (r) {
      const id = runIdOf(r, pi);
      if (id.free) return of('Free run', null, { desc: 'No set workout — run by feel with live power zones, heart rate and pace.', free: true, run: r });
      if (id.fromPlan) return fromPlan({ run: r });
      if (id.w) return of(id.name, id.w === pi ? pi : wInfo(id.w), { run: r });
      if (!/^watch run$/i.test(id.name)) return of(id.name, null, { run: r });
      return fromPlan({ run: r }) || of('Watch run', null, { run: r, desc: 'Your watch didn’t say which workout this was (sent by an older watch app, or recovered from its run record), and no run was planned in this slot.' });
    }
  }
  // A class has its own name; a bare "Morning Run" is called what the plan had.
  if (h.source === 'strava' && MX.isEff(item?.ref) && !/^(morning|lunch|afternoon|evening|night) /i.test(h.name)) return of(h.name, null);
  if (h.source === 'strava') return (doneEasy(h, item) ? null : fromPlan({ aka: h.name })) || of(h.name, null);
  if (h.wk) return of(h.wk.name || h.name, snapInfo(h.wk));
  return of(h.name, named(byIdSafe(h.workoutId), h.name) || named(LIBRARY.find((x) => x.name === h.name && x.sport === h.sport), h.name) || (pi && pi.name === h.name ? pi : null));
}
const infoHtml = (I) => `${I.desc ? `<div class="h-desc">${esc(I.desc)}</div>` : ''}${I.steps ? `<div class="h-steps">${esc(I.steps)}</div>` : ''}`;
// A finished workout's details: what it was (description, every step / set) and its numbers.
function doneSheet(a, I, stats) {
  const w = I.w, r = I.run;
  const hw = a?.h ? howForAct(a.h, I) : '';
  sheet(`<div class="tag">Done${I.fromPlan ? ' · the workout planned for this day' : ''}</div>
    <h2>${esc(I.name)}</h2><div class="meta">${stats}</div>
    ${I.desc ? `<p class="desc">${esc(I.desc)}</p>` : ''}
    ${w?.sport === 'swim' ? `${swimSVG(w, 'profile lg')}<ol class="swim-sets">${(w.sets || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`
      : w && !w.free ? `${profileHtml(w, 120)}<div class="steps">${wStepsHtml(w)}</div>`
      : I.steps ? `<p class="fine">${esc(I.steps)}</p>` : ''}
    ${r ? runCheckHtml({ comp: r.comp, under: r.under, over: r.over, drift: r.drift, avgHr: r.avgHr, avgPower: r.avgPower, cp: settings.cp }, !!hw) : ''}
    ${hw}
    ${!I.desc && !I.steps && !w ? '<p class="fine">Forge has no more detail for this one.</p>' : ''}
    ${a?.h?.source === 'watch-run' ? stravaRowHtml({ run: +a.h.id.slice(2) }) : a?.h?.source === 'forge-swim' ? stravaRowHtml({ swim: +a.h.id.slice(2) }) : ''}`);
}
function histStats(h) {
  const s = h.summary || {};
  if (h.source === 'gym') return `<span class="gym-tag">Gym</span> ${fmtDur(s.secs)} · ${s.sets} sets · ${s.volume >= 1000 ? (s.volume / 1000).toFixed(1) + 'k' : s.volume} lb lifted${s.avgHr ? ` · ${s.avgHr} bpm` : ''}`;
  if (h.source === 'forge-swim') return `Swim · ${fmtDur(s.secs)}${s.distance ? ` · ${s.distance.toLocaleString()} m` : ''}`;
  if (h.source === 'watch-run') return `Watch run · ${fmtDur(s.secs)}${s.distance ? ` · ${(s.distance / 1609.34).toFixed(2)} mi` : ''}${s.avgPower ? ` · ${s.avgPower} W` : ''}${s.avgHr ? ` · ${s.avgHr} bpm` : ''}`;
  if (h.source === 'strava') {
    const mi = s.distance ? ` · ${(s.distance / 1609.34).toFixed(2)} mi` : '', pw = s.np || s.avgPower;
    return `<span class="strava-tag">Strava</span>${h.alsoOn ? ` <span class="dup-tag" title="Duplicate copies merged">+${h.alsoOn.length} merged</span>` : ''} ${h.sport === 'run' ? 'Run' : h.sport === 'swim' ? 'Swim' : h.sport === 'row' ? 'Row' : 'Ride'} · ${fmtDur(s.secs)}${h.sport === 'swim' && s.distance ? ` · ${s.distance.toLocaleString()} m` : mi}${pw ? ` · ${pw} W` : ''}${s.avgHr ? ` · ${s.avgHr} bpm` : ''}`;
  }
  return `${h.sport === 'run' ? 'Run' : h.sport === 'row' ? 'Row' : 'Bike'} · ${fmtDur(s.secs)}${s.np ? ` · NP ${s.np} W` : ''}${s.compliance != null ? ` · ${s.compliance}% on target` : ''}${s.avgHr ? ` · ${s.avgHr} bpm` : ''}`;
}
function historyData(weeks) {
  const today = P.iso(), from = P.addDays(H.weekStart(today), -7 * (weeks - 1));
  const pl = gym.planState(), hb = hrBounds();
  const byDay = actsByDate(from, today);
  const strain = strainByDay(Date.parse(from + 'T00:00:00'));
  const wl = {};
  for (const list of Object.values(strain)) for (const w of list) wl[w.key] = { ...SX.workoutLoad(w, hb), feel: w.feel, rpe: w.rpe };
  const prs = {};
  try { for (const x of PGM.liftStats(gym.allSessions(), gym.bodyWeightLb()).recentPRs) (prs[x.t] ||= []).push(`${x.name}: ${x.text}`); } catch (e) {}
  const RT = T.RACES[raceType()], race = { short: RT.short, sports: RT.sports, dist: RT.dist, fit: !!RT.fit, ...(RT.own ? { own: true } : {}) };
  const days = [];
  for (let d = today; d >= from; d = P.addDays(d, -1)) {
    const acts = byDay[d] || [];
    const items = d >= (pl.since || '0000') ? P.itemsOn(pl, d, settings.location) : [];
    const { planned } = matchDone(items, acts);
    const planOf = new Map(planned.filter((x) => x.act).map((x) => [x.act, x.item]));
    const rows = acts.map((a) => {
      const key = a.h ? actKey(a.h) : 't' + (a.tonal.id || a.tonal.start);
      const L = wl[key] || { load: 0 };
      const sport = a.kind === 'gym' || a.kind === 'tonal' ? 'strength' : a.kind;
      const forEff = a.h || { sport: 'strength', muscleSets: /leg|lower|glute|squat/i.test(`${a.tonal.targetArea || ''} ${a.tonal.name || ''}`) ? { Quads: 1 } : /upper|arm|chest|back|shoulder/i.test(`${a.tonal.targetArea || ''} ${a.tonal.name || ''}`) ? { Back: 1 } : {} };
      const info = actInfo(a, planOf.get(a) || null);
      return { a, key, sport, info, at: a.h?.startedAt || Date.parse(a.tonal.start), item: planOf.get(a) || null, load: L.load, feel: L.feel, rpe: L.rpe,
        secs: a.h?.summary?.secs || a.tonal?.durationSec || 0, effect: H.effectOf(info.cat && !info.fromPlan ? { ...forEff, planCat: info.cat } : forEff, { ftp: settings.ftp, cp: settings.cp, ...hb, race }),
        gain: H.gainOf(L.load), prs: a.h?.source === 'gym' ? prs[a.h.startedAt] || [] : [] };
    }).sort((x, y) => y.at - x.at);
    const due = items.filter((it) => d < today || planned.find((x) => x.item === it)?.act).length;
    days.push({ date: d, rows, due, done: planned.filter((x) => x.act).length });
  }
  // Fitness now vs 7 days ago (same model as Progress).
  const now = Date.now();
  const pm = PGM.shownDays(PGM.pmc(fitLoads(), { days: 9, now })).slice(-8);
  return { days, race, ctl: pm[pm.length - 1]?.ctl || 0, ctl7: pm[0]?.ctl || 0, tsb: pm[pm.length - 1]?.tsb || 0 };
}
function renderHistory() {
  const el = $('#history'); if (!el) return;
  const weeks = ui.histWeeks || (ui.histWeeks = 4);
  let D;
  try { D = historyData(weeks); } catch (e) { console.warn(e); el.innerHTML = '<div class="card fine">History could not be drawn.</div>'; return; }
  const any = D.days.some((d) => d.rows.length);
  if (!any) { el.innerHTML = '<div class="empty">Finished workouts show up here.</div>'; return; }
  const thisWk = H.weekStart(P.iso());
  const wkDays = D.days.filter((d) => d.date >= thisWk);
  const wk = H.weekSummary(wkDays.flatMap((d) => d.rows.map((r) => ({ sport: r.sport, secs: r.secs, load: r.load, planned: !!r.item }))), wkDays.reduce((t, d) => t + d.due, 0));
  const dC = Math.round((D.ctl - D.ctl7) * 10) / 10;
  const form = PGM.formWord(D.tsb);
  const own = EZ.on(), weekCard = `<div class="card hist-week"><div class="hw-top"><b>This week</b><span class="meta">${own ? '' : `${D.race.short} training`}</span></div>
    <div class="hw-stats"><div><b>${wk.done}/${wk.planned}</b><span>planned done${wk.sessions > wk.done ? ` · +${wk.sessions - wk.done} extra` : ''}</span></div>
    <div><b>${(wk.secs / 3600).toFixed(1)} h</b><span>${wk.sessions} workout${wk.sessions === 1 ? '' : 's'}</span></div>
    ${own ? '' : `<div><b>${wk.load}</b><span>training load</span></div>`}</div>
    ${own ? '' : `<p class="fine">Fitness ${Math.round(D.ctl)} — ${dC >= 0 ? `up ${dC}` : `down ${-dC}`} in 7 days. ${esc(form.text)}.</p>`}</div>`;
  const dayHead = (d) => { const t = P.iso(); const y = P.addDays(t, -1); return d === t ? 'Today' : d === y ? 'Yesterday' : new Date(d + 'T12:00:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }); };
  const card = (r) => {
    const hx = ui.histRows.push(r) - 1;
    const h = r.a.h, attr = h ? (h.source === 'gym' ? ` data-gid="${h.id}"` : h.source === 'strava' ? ` data-sid="${h.stravaId}"` : h.source === 'forge-swim' || h.source === 'watch-run' ? ` data-hx="${hx}"` : ` data-rid="${h.id}"`) : ` data-hx="${hx}"`;
    const tag = 'button', I = r.info;
    const time = new Date(r.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const stats = (r.stats = (h ? histStats(h) : `Tonal · ${esc(r.a.meta)}`) + (I.aka && I.aka !== I.name ? ` · “${esc(I.aka)}”` : ''));
    const plan = r.item && standIn(r.a, r.item) ? `<div class="h-plan extra">Instead of: ${esc(P.sessionName(r.item))}</div>`
      : r.item ? `<div class="h-plan ok">✓ Planned: ${esc(P.sessionName(r.item))}${I.fromPlan ? ' <span class="h-from">· name and description from your plan</span>' : ''}</div>` : '<div class="h-plan extra">Extra session</div>';
    const gain = own ? (r.rpe ? `<div class="h-gain">Effort ${r.rpe} of 10</div>` : '') : r.load ? `<div class="h-gain">Load ${Math.round(r.load)} · fitness +${r.gain.fitness}${r.feel ? ` · ${r.rpe ? `effort ${r.rpe}` : `felt ${esc((FEEL_LABEL[r.feel] || r.feel).toLowerCase())}`}` : ''}</div>` : '';
    const prs = r.prs.length ? `<div class="h-pr">★ ${r.prs.slice(0, 3).map(esc).join(' · ')}</div>` : '';
    return `<${tag} class="card hcard"${attr}><div class="row1"><b>${esc(I.name)}</b><span class="meta">${time}</span></div>
      <div class="meta">${stats}</div>${infoHtml(I)}${plan}<div class="h-eff"><b>${esc(r.effect.label)}</b> — ${esc(r.effect.why)}</div>${gain}${prs}</${tag}>`;
  };
  ui.histRows = [];
  el.innerHTML = weekCard + D.days.filter((d) => d.rows.length).map((d) => `<div class="hist-day">${dayHead(d.date)}${d.due ? ` · ${d.done}/${d.due} planned` : ''}</div>${d.rows.map(card).join('')}`).join('')
    + `<button class="btn ghost" id="hist-more">Show ${weeks < 12 ? 'more' : 'older'} weeks</button>`;
}
$('#history').addEventListener('click', async (e) => {
  if (e.target.closest('#hist-more')) { ui.histWeeks = (ui.histWeeks || 4) + 4; renderHistory(); return; }
  const gv = e.target.closest('[data-gid]');
  if (gv) { gym.openSessionById(gv.dataset.gid); return; }
  const hx = e.target.closest('[data-hx]');
  if (hx) { const r = ui.histRows?.[+hx.dataset.hx]; if (r) doneSheet(r.a, r.info, r.stats); return; }
  const sv = e.target.closest('[data-sid]');
  if (sv) { window.open(`https://www.strava.com/activities/${sv.dataset.sid}`, '_blank', 'noopener'); return; }
  const b = e.target.closest('[data-rid]'); if (!b) return;
  const ride = (await store.getRide(b.dataset.rid)) || (await sync.getRemoteRide(settings, b.dataset.rid));
  if (ride) showSummary(ride); else toast('Ride details not found on this device.');
});

// ---------------------------------------------------------------- settings
function fillSettings() {
  const f = $('#settings');
  f.ftp.value = settings.ftp; f.cp.value = settings.cp; f.weightLb.value = Math.round(settings.weight * LB);
  const rf = $('#relay-form'); rf.relayUrl.value = settings.relayUrl || ''; rf.relayKey.value = settings.relayKey || '';
  f.autoPause.checked = settings.autoPause; f.sounds.checked = settings.sounds; f.voice.checked = settings.voice; f.simulate.checked = settings.simulate;
}
function saveSettingsForm() {
  const f = $('#settings');
  const wasSim = settings.simulate;
  const before = { ftp: settings.ftp, cp: settings.cp };
  settings.ftp = clamp(+f.ftp.value, 50, 600, settings.ftp);
  settings.cp = clamp(+f.cp.value, 50, 700, settings.cp);
  if (before.cp !== settings.cp) { runCpSetByYou(before.cp); setTimeout(updateRunCp); }
  noteFitness(before);
  settings.weight = clamp(+f.weightLb.value / LB, 36, 180, settings.weight);
  Object.assign(settings, { autoPause: f.autoPause.checked, sounds: f.sounds.checked, voice: f.voice.checked, simulate: f.simulate.checked });
  settings.localEditAt = Date.now();
  store.saveSettings(settings);
  sync.pushSettings(settings);
  if (wasSim !== settings.simulate) disconnectAll();
  renderList(); renderBanner();
}
$('#settings').addEventListener('change', saveSettingsForm);
$('#save-settings').onclick = () => {
  saveSettingsForm();
  const b = $('#save-settings'); b.textContent = 'Saved ✓';
  toast(`Saved · FTP ${settings.ftp} W · CP ${settings.cp} W · ${Math.round(settings.weight * LB)} lb`);
  setTimeout(() => (b.textContent = 'Save settings'), 2000);
};

// ---------------------------------------------------------------- Tonal
$('#relay-save').onclick = async () => {
  const f = $('#relay-form');
  let u = f.relayUrl.value.replace(/[\s\u200B-\u200D\u2060\uFEFF\uFFFC]+/g, '');
  if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
  settings.relayUrl = u.replace(/\/+$/, ''); f.relayUrl.value = settings.relayUrl;
  // Pasted keys can carry invisible characters (zero-width spaces, BOM) that make the relay reject them.
  settings.relayKey = f.relayKey.value.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').trim(); f.relayKey.value = settings.relayKey;
  store.saveSettings(settings);
  const st = $('#relay-status');
  st.textContent = 'Testing…';
  // The plan and the settings come first, whether or not Tonal answers.
  delete settings.setup; await Promise.all([pullPlan(), pullSync()]).catch(() => {}); ownLook(); renderRaceTab(); renderFocus();
  try {
    const d = await tonal.testRelay(settings);
    st.textContent = `Connected ✓ ${d.workouts.length} Tonal workouts in the last 45 days.`;
    renderTonal(); loadReadiness(); pullSync(); ui.stravaConnected = undefined; renderStrava().then(() => loadStrava());
  } catch (e) {
    const wrongKey = /relay key/i.test(e.message) ? ` (${settings.relayKey.length} characters saved — tap Show key to check them)` : '';
    st.textContent = `Not connected: ${/Failed to fetch|Load failed|NetworkError/i.test(e.message) ? 'can’t reach that address — check the relay address' : e.message}${wrongKey}`;
  }
};
$('#relay-show').onclick = () => {
  const k = $('#relay-form').relayKey, show = k.type === 'password';
  k.type = show ? 'text' : 'password';
  $('#relay-show').textContent = show ? 'Hide key' : 'Show key';
};

// All strength, whatever it was done on. (Korey, offshore: "it's only getting tonal data when I'm doing strength offshore …
// why is it saying tonal": the card was Tonal's alone — "0 sessions, legs 100% fresh" the morning after a leg day.)
function renderTonal(err) {
  redrawMenu();
  if (ui.view === 'body') try { renderBodyTop(); } catch (e) { console.warn(e); }
  try { renderToday(); } catch (e) { console.warn(e); }      // a Tonal session that just arrived ticks off today's
  try { strengthCard(err); } catch (e) { console.warn('strength card', e); }      // (never in the way of the daily plan check)
}
function strengthCard(err = ui.tonalErr) {
  const card = $('#tonal-card'), relay = !!settings.relayUrl;
  const ins = relay ? tonal.insights(tonal.cached()) : null, wk = Date.now() - 7 * 864e5;
  const all = [...gym.historyEntries().filter((h) => h.source === 'gym').map((h) => ({ at: h.startedAt, name: h.name, secs: h.summary.secs, lb: h.summary.volume, legs: legDay(h) })),
    ...(ins ? tonal.cached()?.workouts || [] : []).map((w) => ({ at: Date.parse(w.start), name: w.name, secs: w.durationSec, lb: w.volumeLb, legs: LEG_NAME.test(`${w.targetArea || ''} ${w.name || ''}`), tonal: true }))].filter((x) => x.at > 0).sort((a, b) => b.at - a.at);
  if (!relay && !all.length) { card.hidden = true; return; }
  card.hidden = false;
  if (!ins && !all.length) { card.innerHTML = `<div class="t-head"><span class="t-title">Strength</span></div><div class="${err ? 'err' : 't-last'}">${err ? `Couldn’t reach Tonal: ${esc(err)}` : 'Loading your strength work…'}</div>`; return; }
  const week = all.filter((x) => x.at >= wk), lb = week.reduce((t, x) => t + (x.lb || 0), 0), last = all[0], leg = all.find((x) => x.legs);
  // The legs as on the body map: every ride, run, gym and Tonal session.
  const f = fatigueMod.fatigueNow(tonal.cached(), fatigueActs()).f, ready = Math.round(100 - ['Quads', 'Glutes', 'Hamstrings'].reduce((t, m) => t + (f[m] || 0), 0) / 3);
  const rdy = tonal.cachedReadiness()?.readiness, rs = rdy?.status, ago = (t) => tonal.ago(new Date(t).toISOString()), legTxt = leg && Date.now() - leg.at < 3 * 864e5 ? ` (last leg session ${ago(leg.at)})` : '';
  const adv = ready < 60 ? ['easy', `Legs are ${ready}% recovered${legTxt} — upper body or easy cardio suits them best.`]
    : rs === 'red' ? ['easy', `Legs are ${ready}% recovered, but ${rdy.manual ? 'you picked an easy day' : 'your body is run down today'} — keep it easy.`]
      : ready < 85 ? ['easy', `Legs are ${ready}% recovered${legTxt} — train as planned, nothing extra for the legs.`]
        : leg && Date.now() - leg.at < 36 * 3600e3 ? ['easy', `Legs feel ${ready}% recovered${legTxt} — train as planned, no second leg day yet.`]
        : rs === 'amber' ? ['easy', `Legs are fresh (${ready}%). Readiness is normal — train as planned.`] : ['go', `Legs are fresh (${ready}%) — ready for a hard run or a leg day.`];
  const home = whereNow() === 'home', c = tonal.cached(), age = c?.readinessAt ? (Date.now() - Date.parse(c.readinessAt)) / 3600e3 : 0;
  card.innerHTML = `
    <div class="t-head"><span class="t-title">Strength, last 7 days</span>${relay ? `<button class="t-refresh" id="tonal-refresh">${err ? 'Try again' : ins?.fetchedAt ? `updated ${tonal.ago(ins.fetchedAt)} ↻` : '↻'}</button>` : ''}</div>
    <div class="t-row">
      <div class="t-stat"><div class="k">Sessions</div><div class="v">${week.length}</div></div>
      <div class="t-stat"><div class="k">Volume lb</div><div class="v">${lb >= 1000 ? `${(lb / 1000).toFixed(1)}k` : Math.round(lb)}</div></div>
      <div class="t-stat"><div class="k">Leg readiness</div><div class="v">${ready}%</div></div>
    </div>
    ${last ? `<div class="t-last">Last: <b>${esc(last.name)}</b>${last.tonal ? ' · Tonal' : ''} · ${ago(last.at)}${last.secs ? ` · ${Math.round(last.secs / 60)} min` : ''}${last.lb ? ` · ${Math.round(last.lb).toLocaleString()} lb` : ''}</div>` : '<div class="t-last">No strength sessions yet.</div>'}
    <div class="advice ${adv[0]}">${adv[1]}</div>
    ${home && age > 6 ? `<div class="t-last" style="color:var(--warn)">Tonal’s muscle readiness is from ${tonal.ago(c.readinessAt)} — it didn’t send a new reading. Forge goes on from there: it fades as you recover, and workouts since then are added.</div>` : ''}
    ${err && home ? `<div class="err">Showing saved Tonal data — ${esc(err)}</div>` : ''}`;
  if (relay) $('#tonal-refresh').onclick = () => { loadTonal(true); loadReadiness(); };
}

// Readiness comes from the sleep that ends at the shift's wake time (js/readiness.js): offshore nights 4:30 pm,
// offshore days 4:30 am (settings.wake), home as soon as the night's sleep is in Apple Health.
function wakeMode(date = P.iso()) {
  const pl = gym.planState();
  if (P.locationOn(pl, date, settings.location) !== 'hitch') return 'home';
  return P.shiftOn(pl, date) || (settings.shift === 'nights' ? 'nights' : 'days');
}
// Korey: "if no data is collected … have a suggestion for easy, normal, hard as optional" — with no Apple Health data for
// today the Today card offers Easy / Normal / Hard (settings.feelToday); the pick stands in for readiness until data arrives.
const FEEL_PICK = {
  easy: { score: 30, status: 'red', label: 'Easy day — your pick', tag: 'You picked an easy day' },
  normal: { score: 65, status: 'amber', label: 'Normal day — your pick', tag: 'You picked a normal day' },
  hard: { score: 82, status: 'green', label: 'Hard day — your pick', tag: 'You picked a hard day' },
};
tonal.setReadinessPicker((b) => {
  const r = RD.pickReadiness(b, { now: new Date(), mode: wakeMode(), wake: settings.wake || {} });
  const f = settings.feelToday;
  if (r?.none && f?.date === r.target && FEEL_PICK[f.pick]) return { ...r, ...FEEL_PICK[f.pick], none: false, manual: f.pick, reasons: ['No Apple Health data today — you picked how hard to go'] };
  return r;
});
// Today's wake time as a timestamp (null at home).
function wakeGateAt() {
  const g = RD.gateFor(wakeMode(), settings.wake || {}); if (!g) return null;
  const [h, m] = g.split(':').map(Number), d = new Date(); d.setHours(h, m, 0, 0); return d.getTime();
}
let gateTimer;
function scheduleGate() {
  clearTimeout(gateTimer);
  const t = wakeGateAt();
  if (t && t > Date.now() && t - Date.now() < 20 * 3600e3) gateTimer = setTimeout(() => { renderReady(); autoSyncHealth(); }, t - Date.now() + 60e3);
}

function renderReady(err) {
  try { renderToday(); } catch (e) { console.warn(e); }
  const card = $('#ready-card');
  if (!card) return;
  const d = tonal.cachedReadiness();
  const r = d && d.readiness; card.classList.remove('old');
  if (EZ.on() && d && !d.days?.length && !err && settings.relayUrl) { card.hidden = false; card.innerHTML = readyHtml(null, 'No score yet', 'Tap to connect Apple Health'); return; }
  if (!settings.relayUrl || (!r && !err)) { card.hidden = true; return; }
  card.hidden = false;
  scheduleGate();
  if (!r) { card.innerHTML = readyHtml(null, 'Not loaded', /failed to fetch|load failed|networkerror/i.test(String(err)) ? 'No connection right now. It loads by itself once you’re online.' : String(err)); return; }
  if (EZ.on() && r.none && !err) { const l = EZ.lastScore(d.days), late = l && P.dayNum(P.iso()) - P.dayNum(l.date) <= 4, was = l && P.parse(l.date).toLocaleDateString([], { weekday: 'long' }); card.innerHTML = readyHtml(late ? l.score : null, late ? `${was}’s score` : 'No score yet', 'Last night isn’t in yet. Tap to fix'); card.classList.add('old'); return; }
  // A manual Easy / Normal / Hard pick stands in for readiness with a made-up score — never show that as a number.
  const num = r.manual ? null : r.score;
  // A short night that holds the score down comes first; then whose sleep it is.
  const short = /sleep/i.test(r.reasons?.[0] || '') && /^(Only|Averaging)/.test(r.reasons[0]) ? r.reasons[0].replace(/<[^>]+>/g, '').split(' — ')[0].replace(/^Averaging (.*?) h of sleep this week.*/, '$1 h of sleep a night this week') : '';
  const ended = (r.note || '').match(/^From the sleep that ended today (.+?)(?: ·|$)/)?.[1];
  const sub = err ? 'Saved data' : r.none ? (r.pending ? 'Waiting for this morning’s sleep' : 'Sync Apple Health') : r.noSleep ? 'No sleep recorded last night'
    : r.stale ? 'Not updated today' : r.pending ? 'Today’s sleep isn’t in yet' : short || (/ · next after /.test(r.note || '') ? `Next ${r.note.split(' · next ')[1]}` : ended ? `Sleep until ${ended}` : '');
  card.innerHTML = readyHtml(num, readySay(r), sub);
}
const readyHtml = (num, say, sub) => `<b>${num ?? '–'}</b><span>${esc(say)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}`;
// What readiness means for today, in a few words.
function readySay(r) {
  if (r.manual) return `You picked ${r.manual}`;
  if (r.ill) return 'Possible illness, go easy';
  if (r.none) return 'No data yet';
  if (r.status === 'building') return 'Learning your normal';
  return r.status === 'green' ? 'Go hard today' : r.status === 'amber' ? 'Normal day, train as planned' : rundown(r) ? 'Easy day' : 'Still train, low end of the range';
}
$('#ready-card').addEventListener('click', () => openTab('health'));
$('#ready-card').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTab('health'); } });

// ---------------------------------------------------------------- Health tab
function renderHealthTab(err) {
  const root = $('#health'); if (!root) return;
  if (err !== undefined) ui.healthErr = err;
  renderHealth(root, {
    data: tonal.cachedReadiness(), activities: allActivities(), range: ui.healthRange, error: ui.healthErr,
    relay: !!(settings.relayUrl && settings.relayKey), native: nativeHealth(),
    stress: { x: dayExtras(), native: nativeHealth(), connected: !!lastHealthSync(), at: dayH?.at || null, err: ui.dayHErr || null }, strain: strainTrend(120),
    own: EZ.on() ? { all: !!ui.healthAll, late: lateNight(), onAll: () => { ui.healthAll = !ui.healthAll; renderHealthTab(); } } : null,
    onSync: () => syncHealth(),
    onRange: (n) => { ui.healthRange = n; renderHealthTab(); },
    onSetup: () => { openTab('settings', settings.relayKey ? 'apple' : 'tonal'); const d = $('#health-setup details'); if (d) d.open = true; $('#health-setup').scrollIntoView({ behavior: 'smooth' }); },
  });
}
function renderHealthSettings() {
  redrawMenu();
  const box = $('#health-status'); if (!box) return;
  if (settings.relayUrl) $('#health-url').textContent = `${settings.relayUrl.replace(/\/+$/, '')}/ingest?reply=text`;
  const li = tonal.cachedReadiness()?.lastIngest;
  const syncErr = ui.healthSyncErr ? `<p class="help-p" style="color:var(--warn)">Last Apple Health sync failed: ${ui.healthSyncErr}</p>` : '';
  if (!li?.at) { if (nativeHealth()) box.innerHTML = syncErr; return; }
  const names = { hrv: 'HRV', rhr: 'resting HR', sleep: 'sleep', resp: 'breathing', spo2: 'blood oxygen', temp: 'wrist temp', vo2: 'VO₂ max' };
  const got = Object.entries(li.fields || {}).map(([k, f]) => `${names[k] || k} ${f.used}`);
  const bad = Object.entries(li.fields || {}).filter(([, f]) => (f.values || f.dates) && !f.used).map(([k, f]) => `${names[k] || k} (got “${f.eg?.[1] || f.eg?.[0] || '?'}”)`);
  box.innerHTML = `<p class="help-p">Last sync <b>${new Date(li.at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</b> · ${li.saved || 0} days${li.range ? ` (${li.range[0]} → ${li.range[1]})` : ''}.</p>
    ${got.length ? `<p class="help-p">Readings: ${got.join(' · ')}</p>` : ''}
    ${bad.length ? `<p class="help-p" style="color:var(--warn)">Couldn’t read: ${bad.join('; ')}. Screenshot this for Claude.</p>` : ''}${syncErr}`;
}
// In the Forge app Apple Health is read directly (js/native-health.js); the website runs the Forge Health Shortcut.
let healthSyncing = null;
function syncHealth({ quiet = false } = {}) {
  if (!nativeHealth()) {
    // Coming back to Forge from Shortcuts refreshes the data (see visibilitychange).
    location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent('Forge Health');
    return Promise.resolve();
  }
  if (healthSyncing) return healthSyncing;
  const btn = $('#health-sync');
  if (!quiet) btn.textContent = 'Syncing…';
  healthSyncing = syncAppleHealth(settings)
    .then((b) => { ui.healthSyncErr = null; if (!quiet && !EZ.on()) toast(b.message || 'Apple Health synced'); refreshDay(); return loadReadiness().then(() => { if (!quiet && EZ.on()) { const l = lateNight(); toast(l ? `${l.what}. ${l.how}` : nightIn() ? 'Synced. Last night is in' : 'Synced'); } }); })
    .catch((e) => { ui.healthSyncErr = e.message; if (!quiet) toast(`Apple Health: ${e.message}`); renderHealthSettings(); })
    .finally(() => { healthSyncing = null; setupNativeHealthCard(); });
  return healthSyncing;
}
if (NATIVE) $('#bluefy-tip').hidden = true; // the app talks Bluetooth itself
function setupNativeHealthCard() {
  if (!nativeHealth()) return;
  $('#health-native').hidden = false;
  const st = $('#health-status'); if (/Shortcut/.test(st.textContent)) st.innerHTML = '';
  $('#health-copykey').hidden = true;
  $('#health-setup details').hidden = true;
  $('#health-sync').textContent = lastHealthSync() ? 'Sync now' : 'Connect Apple Health';
}
// Opening the app syncs Apple Health quietly, at most every 2 hours, once it has been connected.
// Also right after the wake time (the sleep that counts has just ended), and every 15 min while that sleep hasn't arrived.
function autoSyncHealth() {
  if (!nativeHealth() || !settings.relayUrl || !settings.relayKey || !lastHealthSync()) return;
  const last = lastHealthSync(), now = Date.now(), gate = wakeGateAt();
  const rdy = tonal.cachedReadiness()?.readiness;
  const due = now - last > 2 * 3600e3 || (gate && now >= gate && last < gate) || ((rdy?.none || rdy?.manual || rdy?.noSleep || rdy?.pending) && now - last > 15 * 60e3);
  if (due) syncHealth({ quiet: true });
}
setupNativeHealthCard();
$('#health-sync').onclick = () => syncHealth();
for (const k of ['nights', 'days']) {
  const inp = $(`#wake-${k}`);
  inp.value = settings.wake?.[k] || RD.DEFAULT_WAKE[k];
  inp.onchange = () => { if (!/^\d{2}:\d{2}$/.test(inp.value)) return; settings.wake = { ...(settings.wake || {}), [k]: inp.value }; store.saveSettings(settings); renderReady(); toast(`Offshore ${k}: readiness from the sleep ending ${RD.fmtClock(inp.value)}`); };
}
$('#health-copykey').onclick = async () => {
  if (!settings.relayKey) { toast('Save your relay key in Tonal connection first'); return; }
  try { await navigator.clipboard.writeText(settings.relayKey); toast('Relay key copied — paste it into the Shortcut header'); }
  catch (e) { toast('Couldn’t copy — type it from the Relay key box'); }
};
let healthResizeT;
window.addEventListener('resize', () => { clearTimeout(healthResizeT); healthResizeT = setTimeout(() => { if ($('#view-health').classList.contains('active')) renderHealthTab(); }, 200); });

async function loadReadiness() {
  if (!settings.relayUrl || !settings.relayKey) { renderReady(); return; }
  renderReady();
  try { await tonal.fetchReadiness(settings); renderReady(); renderHealthTab(null); } catch (e) { renderReady(e.message); renderHealthTab(e.message); }
  renderHealthSettings();
  if (tonal.cached()) renderTonal();
}

async function loadTonal(fresh = false) {
  if (!settings.relayUrl || !settings.relayKey) { renderTonal(); noteLoaded('tonal'); return; }
  const c = tonal.cached();
  if (!fresh && c && Date.now() - Date.parse(c.fetchedAt) < 15 * 60e3) { renderTonal(); noteLoaded('tonal'); return; }
  renderTonal();
  try { await tonal.fetchTonal(settings, { fresh }); ui.tonalErr = null; noteScore(); renderTonal(); renderFocus(); noteLoaded('tonal', !tonal.cached()?.stale); }
  catch (e) { ui.tonalErr = e.message; renderTonal(); noteLoaded('tonal', !homeLately()); }
}

const clamp = (v, a, b, d) => (Number.isFinite(v) && v >= a && v <= b ? v : d);

$('#export-data').onclick = async () => {
  const rides = [];
  for (const h of history) { const r = await store.getRide(h.id); if (r) rides.push(r); }
  const blob = new Blob([JSON.stringify({ version: 1, settings, history, rides })], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `forge-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
};
$('#import-data').onchange = async (e) => {
  try {
    const data = JSON.parse(await e.target.files[0].text());
    if (data.settings) { settings = { ...settings, ...data.settings }; store.saveSettings(settings); }
    for (const r of data.rides || []) await store.putRide(r);
    const ids = new Set(history.map((h) => h.id));
    history = [...history, ...(data.history || []).filter((h) => !ids.has(h.id))].sort((a, b) => b.startedAt - a.startedAt);
    store.saveHistory(history);
    fillSettings(); renderList(); renderHistory(); toast('Backup imported');
  } catch (err) { toast('That file isn’t a Forge backup.'); }
};

// ---------------------------------------------------------------- offline (Settings → Ready for offshore)
// The service worker saves every app file on each update; this also saves the 3D anatomy model and asks iOS to keep it.
function swAsk(msg, onMsg) {
  return new Promise((resolve, reject) => {
    const sw = navigator.serviceWorker?.controller;
    if (!sw) { reject(new Error('no-sw')); return; }
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => { if (onMsg?.(e.data) === false) return; if (!e.data.progress) resolve(e.data); };
    sw.postMessage(msg, [ch.port2]);
  });
}
async function renderOffline(st) {
  const box = $('#offline-box'); if (!box) return;
  const btn = $('#offline-save');
  if (NATIVE) { $('#offline-card').hidden = true; return; }
  if (!('serviceWorker' in navigator) || !('caches' in window)) {
    box.innerHTML = '<p class="help-p">This browser can’t save Forge for offline use. Open Forge in <b>Safari</b> (Share → <b>Add to Home Screen</b>) for gym days with no internet.</p>';
    btn.hidden = true; return;
  }
  try { st ||= await swAsk({ type: 'offline-status' }); } catch (e) {
    box.innerHTML = '<p class="help-p">Forge’s offline helper isn’t running yet. Close Forge completely, open it again, then come back here.</p>'; return;
  }
  const persisted = await navigator.storage?.persisted?.().catch(() => false);
  const appOk = st.shell === st.shellTotal;
  box.innerHTML = `<p class="help-p">${appOk ? '✓' : '○'} App: ${appOk ? 'saved for offline' : `${st.shell} of ${st.shellTotal} files saved`}<br>
    ${st.model ? '✓' : '○'} 3D anatomy (exercise demos and the body map, 4 MB): ${st.model ? 'saved' : 'not downloaded yet'}<br>
    ${appOk && st.model ? '<b>Ready for offshore.</b> Workouts, the gym planner and the 3D demos work with no internet. Tonal, Strava and Apple Health catch up when you’re back online.' : 'Tap the button on good Wi-Fi before you leave.'}
    ${persisted ? '' : '<br><span style="color:var(--mute)">Tip: add Forge to your Home Screen from Safari so iPhone doesn’t clear the saved copy when storage runs low.</span>'}</p>`;
  btn.hidden = false; btn.disabled = false; btn.className = `btn ${appOk && st.model ? 'ghost' : 'primary'}`; btn.textContent = appOk && st.model ? 'Download again (check for updates)' : 'Download everything for offshore';
}
$('#offline-save').onclick = async () => {
  const btn = $('#offline-save'), box = $('#offline-box');
  btn.disabled = true; btn.textContent = 'Downloading…';
  navigator.storage?.persist?.().catch(() => {});
  try {
    const r = await swAsk({ type: 'offline-save' }, (m) => { if (m.progress) { btn.textContent = `Downloading ${m.progress.done} of ${m.progress.total}…`; } });
    await renderOffline(r.status);
    toast(r.result.failed ? `${r.result.failed} file(s) didn’t download — check the connection and tap again.` : 'Forge is ready for offshore ✓');
  } catch (e) {
    btn.disabled = false; btn.textContent = 'Download everything for offshore';
    box.innerHTML = '<p class="help-p">Couldn’t start the download. Close Forge completely, open it again, then try once more.</p>';
  }
};

// Gym sessions and watch runs go to Strava too (Korey: "still not showing the workouts i did this morning in strava").
// Gym = Weight Training with the sets in the description; a watch run = a Run with its distance, time, workout and
// numbers (Strava's own Apple Health import had stopped, so Forge no longer counts on it). Both wait 20 min after the end
// so a Health/Stryd copy that does arrive lands first — the relay then finds it and makes no second one.
// Retried on open / when the app comes back / after a Strava sync, at most one run at a time.
let stravaBusy = false, stravaT = null;
const STRAVA_WAIT = 20 * 60e3, RUN_DAYS = 7 * 864e5;   // runs: a week, so they wait out a relay update
const STRAVA_UP = 'forge.stravaUp.v1';
const pushStravaSoon = () => { clearTimeout(stravaT); stravaT = setTimeout(pushToStrava, 2500); };
// Watch runs of the last 7 days not on Strava yet (≥ 5 min).
function runStravaCand(now = Date.now(), days = RUN_DAYS) {
  return (settings.runLog || []).filter((r) => r.start && r.secs >= 300 && !r.strava && now - r.at < days);
}
const MANUAL_DAYS = 30 * 864e5;   // a manual push reaches back this far (what History shows by default)
// What Forge calls a finished workout — the same name, description and steps line History shows (Korey: "It needs to
// be named after the workout" — a run from an older watch build went up as "Watch run"). A workout that didn't say
// what it was is named from the plan for that day. h = the activity as allActivities has it. → { info, item } | null.
function planInfoFor(h) {
  try {
    const d = P.iso(new Date(h.startedAt)), pl = gym.planState(), k = actKey(h);
    const acts = actsByDate(d, d)[d] || [];
    let a = acts.find((x) => x.h && actKey(x.h) === k);
    if (!a) { a = { kind: h.source === 'gym' ? 'gym' : h.sport, name: h.name, h }; acts.push(a); }
    const items = d >= (pl.since || '0000') ? P.itemsOn(pl, d, settings.location) : [];
    const item = P.matchDay(items, acts).planned.find((x) => x.act === a)?.item || null;
    return { info: actInfo(a, item), item };
  } catch (e) { console.warn('planInfoFor', e); return null; }
}
const UNNAMED = /^(watch run|workout|run|swim|strength( · apple watch)?)$/i;
const stravaText = (I, nums, tail) => [I?.desc || '', I?.steps || '', I?.fromPlan ? 'Name and description from your plan for that day.' : '',
  nums, tail].filter(Boolean).join('\n');
// Last line of everything Forge sends (Korey: "Send the wolf to Strava too"; pictures only Strava's partners can send).
const WOLF = '🐺 Recorded with Forge on Apple Watch';
function runStravaActivity(r) {
  const I = r.wk ? { name: r.wk.name, desc: r.wk.desc, steps: r.wk.steps } : planInfoFor({ id: 'wr' + r.at, source: 'watch-run', sport: 'run', startedAt: r.start, summary: { secs: r.secs } })?.info;
  const base = runIdOf(r).name, reps = r.start ? repsAt(r.start) : null;
  const name = (I?.name && !UNNAMED.test(I.name) && I.name) || (!UNNAMED.test(base) && base) || (r.outdoor === true ? 'Outdoor run' : r.outdoor === false ? 'Treadmill run' : 'Run');
  const nums = [r.avgPower ? `avg ${r.avgPower} W` : '', r.avgHr ? `avg heart rate ${r.avgHr}` : '', reps ? `work intervals ${reps.p} W at ${reps.hr} bpm` : '', r.comp != null ? `${r.comp}% on target (±${RUN_PCT}%)` : '',
    r.drift != null ? `HR drift ${r.drift > 0 ? '+' : ''}${r.drift}%` : '', r.kcal ? `${Math.round(r.kcal)} kcal` : ''].filter(Boolean).join(' · ');
  const description = stravaText(I && I.name === name ? I : null, nums, WOLF);
  return { name, sportType: 'Run', start: r.start, secs: Math.round(r.secs), distance: (+r.miles || 0) * 1609.34,
    ...(r.outdoor === true ? { trainer: false } : {}), tz: -new Date(r.start).getTimezoneOffset(), description };
}
// A gym session's Strava name: the workout ("Legs"), or — a watch session that didn't say — the plan's.
function gymStravaName(x) {
  const own = gym.stravaName(x);
  if (own && !UNNAMED.test(own)) return own;
  const it = planInfoFor({ id: x.id, source: 'gym', sport: 'strength', name: x.name, startedAt: x.startedAt, summary: {} })?.item;
  return it && it.kind === 'gym' ? gym.splitLabel(it.focus) || capFirst(P.sessionName(it).replace(/^gym /, '')) : 'Strength';
}
// Swims the watch recorded go to Strava too (`watch: true`; a hand-logged one has no real time, so it doesn't).
function swimStravaCand(now = Date.now(), days = RUN_DAYS) {
  return (settings.swim?.log || []).filter((l) => l.watch && !l.strava && l.secs >= 300 && now - l.at < days);
}
// How a strength session goes up: a file with every set (Strava's workout log + muscle map), or — an older relay, or
// a file Strava wouldn't take — the plain activity with the sets in its description, as before.
function gymFile(x, name) {
  const act = () => ({ ...gym.stravaActivity(x), name });
  let fit = null;
  if (ui.stravaSets && !x.fitBad) try { fit = strengthFIT(x, { tz: -new Date(x.startedAt).getTimezoneOffset() }); } catch (e) { console.warn('strength fit', e); }
  if (!fit) return { gym: x.id, up: () => gym.sessionById(x.id), act };
  return { gym: x.id, file: true, up: () => gym.sessionById(x.id), act: () => { const a = act(); return { fit: toBase64(fit), name, externalId: `forge-gym-${x.id}`, description: a.description, start: a.start, secs: a.secs, tz: a.tz }; }, send: (f) => strava.uploadSets(settings, f) };
}
function swimStravaActivity(l) {
  const start = l.at - (l.secs || 0) * 1000;
  const I = planInfoFor({ id: 'sw' + l.at, source: 'forge-swim', sport: 'swim', name: l.name || 'Swim', ref: swimRef(l), wk: l.wk || null, startedAt: start, summary: { secs: l.secs, distance: l.meters } })?.info;
  const name = (I?.name && !UNNAMED.test(I.name) && I.name) || l.wk?.name || l.name || 'Pool swim';
  const nums = [l.meters ? `${l.meters.toLocaleString()} m` : '', l.level ? `swim level ${l.level}` : ''].filter(Boolean).join(' · ');
  return { name, sportType: 'Swim', start, secs: Math.round(l.secs), distance: l.meters || 0, trainer: false,
    tz: -new Date(start).getTimezoneOffset(), description: stravaText(I && I.name === name ? I : null, nums, WOLF) };
}
function markSwimStrava(at, info) {
  const l = (settings.swim?.log || []).find((x) => x.at === at); if (!l) return;
  l.strava = { id: info?.activityId || null, at: Date.now(), ...(info?.duplicate ? { dup: true } : {}) };
  if (!info?.duplicate) strava.markOwn(info?.activityId);
  saveCyc();
}
// A watch run second by second (map, splits, graphs on Strava; Korey: "I want Forge to do it all"): the watch sends it
// as a file after the run (`runTrack`, same `at` as its runDone, which carries `track: true`). Kept in localStorage only
// until it is on Strava (8 days at most, newest 5, 1.5 MB in all — the rest of Forge's saves share that storage);
// if storage is still full, it's held in memory.
const TRACK_PRE = 'forge.track.v1.', TRACK_WAIT = 2 * 3600e3, TRACK_MAX = 5, TRACK_BYTES = 1.5e6;
const trackKey = (at) => TRACK_PRE + Math.round(+at);
const trackKeys = () => Object.keys(localStorage).filter((k) => k.startsWith(TRACK_PRE)).sort();
function saveTrack(x) {
  if (!x || x.at == null || !Array.isArray(x.rows)) return;
  const k = trackKey(x.at), v = JSON.stringify(x);
  pruneTracks();
  // Room for it under the caps: the oldest others go first.
  const others = trackKeys().filter((y) => y !== k);
  let bytes = v.length + others.reduce((t, y) => t + (localStorage.getItem(y)?.length || 0), 0);
  while (others.length && (others.length + 1 > TRACK_MAX || bytes > TRACK_BYTES)) { const y = others.shift(); bytes -= localStorage.getItem(y)?.length || 0; localStorage.removeItem(y); }
  for (;;) {
    try { localStorage.setItem(k, v); break; } catch {
      const old = trackKeys().find((y) => y !== k);
      if (!old) { (ui.trackMem ||= {})[k] = x; pushStravaSoon(); throw new Error('no room for the run record'); }   // not received: asked for again
      localStorage.removeItem(old);
    }
  }
  pushStravaSoon();
}
// How long a run waits for its record before it goes to Strava without one: 2 h from its end, and 15 min from when the
// result got here (a run delivered hours late comes before its record too).
const trackUntil = (r) => Math.max(r.at + TRACK_WAIT, (r.gotAt || 0) + 15 * 60e3);
// A record the phone app still has on its disk: 'done' = not needed any more, 'here', or 'missing' (read it again).
function trackState(at) {
  const r = (settings.runLog || []).find((x) => Math.abs(x.at - at) < 5000);
  if ((r && (r.strava || r.trackBad || !(r.secs >= 300))) || Date.now() - at > 8 * 864e5) return 'done';
  // (This page holds 5: with more runs waiting for Strava, the older ones stay on the phone's disk until there's room.)
  if ((settings.runLog || []).filter((x) => x.track && !x.strava && !x.trackBad && x.at > at + 5000 && Date.now() - x.at < 8 * 864e5).length >= 5) return 'here';
  return loadTrack(at) ? 'here' : 'missing';
}
function loadTrack(at) {
  const k = trackKeys().find((y) => Math.abs(+y.slice(TRACK_PRE.length) - at) < 5000) || trackKey(at);      // (a recovered copy of a run is a few ms off)
  if (ui.trackMem?.[k]) return ui.trackMem[k];
  try { return JSON.parse(localStorage.getItem(k)) || null; } catch { return null; }
}
function dropTrack(at) { const k = trackKey(at); try { localStorage.removeItem(k); } catch {} if (ui.trackMem) delete ui.trackMem[k]; }
// Old ones, and ones whose run is settled (on Strava, sent as a plain run, too short to send).
function pruneTracks(now = Date.now()) {
  const done = new Set((settings.runLog || []).filter((r) => r.strava || r.trackBad || !(r.secs >= 300)).map((r) => trackKey(r.at)));
  for (const k of trackKeys()) if (now - +k.slice(TRACK_PRE.length) > 8 * 864e5 || done.has(k)) localStorage.removeItem(k);
}
// How each due run goes: its file (relay app-7), wait for the file (≤ 2 h after the end), the plain run (relay app-6),
// or held for the relay update.
function runRoute(r, now = Date.now(), manual = false) {
  const tr = !r.trackBad && loadTrack(r.at);
  if (tr) return ui.stravaTrack ? { r, tr } : { r, hold: 'relay' };
  if (!manual && r.track && !r.trackBad && now < trackUntil(r)) return { r, hold: 'track', wait: trackUntil(r) - now };
  return ui.stravaRuns ? { r } : { r, hold: 'relay' };
}
// Strava won't take this run's file: FIT → TCX (same map, splits and graphs) → a plain run (time, distance, calories).
function fileRefused(run) {
  const next = run.sentFit && !run.fitBad ? 'another kind of file' : 'a plain run';
  if (next === 'a plain run') run.trackBad = true; else run.fitBad = true;
  delete run.fileFails; delete run.fileFailAt; delete run.pendN; delete run.stravaUp; delete run.stravaUpAt; store.saveSettings(settings);
  return next;
}
function markRunStrava(at, info) {
  const r = (settings.runLog || []).find((x) => x.at === at); if (!r) return;
  r.strava = { id: info?.activityId || null, at: Date.now(), ...(info?.duplicate ? { dup: true } : {}), ...(info?.file ? { file: true } : {}) };
  delete r.stravaUp; delete r.stravaUpAt;
  if (!info?.duplicate) strava.markOwn(info?.activityId);
  store.saveSettings(settings);
}
function noteStravaUp(x) { try { localStorage.setItem(STRAVA_UP, JSON.stringify({ ...x, at: Date.now() })); } catch {} }
const stravaUpNote = () => { try { return JSON.parse(localStorage.getItem(STRAVA_UP)) || null; } catch { return null; } };
// opts.manual (Korey: "Forge needs true ability to send to Strava when I want it to … a manual push"): now, whatever
// the auto-upload switch says, without the 20-min wait or the run record's wait, reaching back 30 days; opts.only =
// {gym: id} | {run: at} | {swim: at} sends just that one. → { sent, dup, failed, held, none } for a manual push.
async function pushToStrava(opts = {}) {
  const manual = !!opts.manual;
  if (!ui.stravaConnected || !navigator.onLine) {
    if (manual) toast(!navigator.onLine ? 'No internet connection — Strava will get it when you send again online.'
      : ui.stravaConnected === undefined ? 'Couldn’t reach Strava to check the connection — try again in a moment.' : `Connect Strava ${EZ.on() ? 'under Menu' : 'in Settings'} first.`);
    renderStravaSend(); return null;
  }
  if (stravaBusy) {
    if (manual) {
      // Taps while a push runs add up: their keys go together; a "Send all" (no `only`) covers everything.
      const q = ui.stravaManualQ;
      ui.stravaManualQ = !q ? opts : !q.only || !opts.only ? { manual: true, ...(q.follow && opts.follow ? { follow: true } : {}) }
        : { manual: true, only: [...[].concat(q.only), ...[].concat(opts.only)], ...(q.follow && opts.follow ? { follow: true } : {}) };
      if (!opts.follow) toast('Sending to Strava…');
    } else if (opts.only) ui.stravaAutoQ = [...(ui.stravaAutoQ || []), ...[].concat(opts.only)];   // a ride just finished: right after this push
    return null;
  }
  // Not sending now, but the Settings button and the rows still follow what's waiting (auto-upload off = the button is the way).
  if (!manual && settings.stravaAuto === false) {
    const sent = [...gym.stravaUnsent(Date.now(), MANUAL_DAYS / 864e5).filter((x) => x.stravaUp).map((x) => ({ gym: x.id })), ...runStravaCand(Date.now(), MANUAL_DAYS).filter((x) => x.stravaUp).map((x) => ({ run: x.at })), ...rideStravaCand(Date.now(), MANUAL_DAYS).filter((h) => h.strava?.up).map((h) => ({ ride: h.id }))];   // he sent these himself; Strava was still reading them
    if (sent.length) return pushToStrava({ manual: true, only: sent, follow: true });
    refreshStravaRows(); return null;
  }
  // An old relay (no /strava/manual) answered "Not found": wait 15 min (or until the app comes back) before asking again.
  if (!manual && ui.stravaOldAt && Date.now() - ui.stravaOldAt < 15 * 60e3) { refreshStravaRows(); return null; }
  stravaBusy = true;
  // only: one key, or (a manual push's follow-up) a list of them.
  const now = Date.now(), only = opts.only || null, onlyList = only ? [].concat(only) : null;
  const res = { sent: 0, dup: 0, failed: 0, held: 0 };
  let changed = false, waits = [], again = false;
  const retry = [];   // a manual push's follow-up: just these (file still being read / to go as a plain run)
  try {
    // Watch runs go only through a relay that takes them (app-6: distance, treadmill flag); an older one would make
    // bare copies with no distance, marked as sent for good — so they wait (a week) for the relay update.
    pruneTracks(now);
    const due = (t) => manual || now - t >= STRAVA_WAIT;
    const want = (k, v) => !onlyList || onlyList.some((o) => o[k] === v);
    const runList = runStravaCand(now, manual ? MANUAL_DAYS : RUN_DAYS).filter((r) => want('run', r.at));
    const routes = runList.filter((r) => due(r.at)).map((r) => runRoute(r, now, manual));
    const runsDue = routes.filter((x) => !x.hold);
    res.held = routes.length - runsDue.length + (ui.stravaRuns ? 0 : swimStravaCand(now, manual ? MANUAL_DAYS : RUN_DAYS).filter((l) => want('swim', l.at)).length);
    const swimList = (ui.stravaRuns ? swimStravaCand(now, manual ? MANUAL_DAYS : RUN_DAYS) : []).filter((l) => want('swim', l.at) && due(l.at));
    // Check against a fresh Strava list first, so a run Strava already has (Stryd / Apple Health) isn't sent again.
    const rides = [];
    // One he asks for (or has just finished) goes whatever its length or age, as it always did.
    const asked = (onlyList || []).map((o) => o.ride).filter(Boolean);
    for (const h of asked.length ? history.filter((x) => !x.source && asked.includes(x.id) && !rideOn(x)) : rideStravaCand(now, manual ? MANUAL_DAYS : RUN_DAYS)) {
      if (!want('ride', h.id) || (h.strava?.refused && !manual)) continue;
      const x = await store.getRide(h.id).catch(() => null); if (!x) continue;
      if (rideOn(x)) await setRideStrava(x, x.strava); else rides.push(x);
    }
    if (runsDue.length || swimList.length || rides.length) await strava.refresh(settings, { force: rides.length > 0 }).catch(() => null);
    const sv = (strava.cached()?.activities || []).filter((a) => !strava.isOwn(a));
    const jobs = [
      ...(manual ? gym.stravaUnsent(now, MANUAL_DAYS / 864e5) : gym.stravaPending(now)).filter((x) => want('gym', x.id)).map((x) => { const name = gymStravaName(x); return { name, at: x.startedAt, ...gymFile(x, name), done: (r) => gym.markStrava(x.id, r) }; }),
      ...rides.map((x) => ({ ride: x, file: true, up: () => x.strava || {}, name: x.wk?.name || x.name, at: x.startedAt, act: () => ({}), send: (f) => strava.upload(settings, x, toTCX(x), f.photo || null),
        done: (res) => setRideStrava(x, { activityId: res.activityId ?? null, ...(res.duplicate || res.activityId == null ? { duplicate: true } : {}) }) })),
      ...swimList.map((l) => { const a = swimStravaActivity(l); return { swim: l, name: a.name, at: a.start, act: () => a, done: (res) => markSwimStrava(l.at, res) }; }),
      ...runsDue.map(({ r, tr }) => {
        const a = runStravaActivity(r);
        if (!tr) return { run: r, name: a.name, at: r.start, act: () => a, done: (res) => markRunStrava(r.at, res) };
        // The file: map (outdoor), splits, pace / heart-rate / cadence / power graphs, a lap per workout step.
        return { run: r, file: true, up: () => r, name: a.name, at: r.start,
          // FIT through relay app-9 (local time + the watch's calories); TCX before that.
          act: () => { const kcal = r.kcal > 0 ? r.kcal : null;
            let fit = null;
            if (ui.stravaFit && !r.fitBad) try { fit = trackFIT(tr, { kcal, tz: a.tz }); } catch (e) { console.warn('fit', e); }
            const tcx = fit ? null : trackTCX(tr, { name: a.name, kcal });
            r.sentFit = !!fit;   // which kind Strava is judging (kept with the run: it may still be reading it after a restart)
            if (!fit && !tcx) throw Object.assign(new Error('The run’s record was empty'), { bad: true });
            return { ...(fit ? { fit: toBase64(fit) } : { tcx }), name: a.name, externalId: `forge-wr${Math.round(r.at)}`, description: a.description, trainer: !tr.outdoor, start: r.start, secs: r.secs, tz: a.tz }; },
          send: (x) => strava.uploadRun(settings, x),
          done: (res) => { markRunStrava(r.at, { ...res, file: true }); dropTrack(r.at); } };
      }),
    ].sort((a, b) => a.at - b.at);
    for (const j of jobs) {
      // Strava already has this run (Stryd / Apple Health copy): nothing to send.
      const twin = j.run && sv.find((a) => a.sport === 'run' && strava.sameWorkout(a, { sport: 'run', startedAt: j.run.start, summary: { secs: j.run.secs } }));
      const swimTwin = j.swim && sv.find((a) => a.sport === 'swim' && strava.sameWorkout(a, { sport: 'swim', startedAt: j.at, summary: { secs: j.swim.secs } }));
      const rideTwin = j.ride && strava.alreadyOnStrava(j.ride);
      if (rideTwin) { await j.done({ ok: true, duplicate: true, activityId: rideTwin.stravaId || null }); changed = true; res.dup++; continue; }
      if (twin || swimTwin) { j.done({ ok: true, duplicate: true, activityId: (twin || swimTwin).stravaId || null }); if (j.run) dropTrack(j.run.at); changed = true; res.dup++; continue; }
      try {
        // Strava is still reading it: ask how far it is, don't send it again. (A day of that: it's stuck.)
        const u = j.up?.() || {}, upId = u.stravaUp || u.up, upAt = u.stravaUpAt || u.upAt || now;
        let r = upId && now - upAt < 864e5 ? await strava.uploadStatus(settings, upId).catch((e) => { if (e.status === 404) return { gone: true }; throw e; }) : null;
        const stuck = !!upId && !r; if (stuck) { r = { ok: false, error: 'Strava never finished reading it' }; }
        if (!r || r.gone) {
          const act = j.act(), pic = j.send ? await wolfFor(j.gym ? { gym: j.gym } : j.ride ? { ride: j.ride.id } : { run: j.run.at }) : null;
          r = await (j.send ? j.send({ ...act, ...(pic ? { photo: pic } : {}) }) : strava.uploadGym(settings, act)) || {};
          wolfTold(r);
        }
        if ((j.file || j.gym) && r.pending) {
          // Strava is still reading the file: keep the record and look again in 2 min (a re-send finds the
          // finished activity — the relay's twin check or Strava's duplicate check — or a refusal → plain run).
          // At most 10 looks (20 min) from here: past that, the next open / sync tries again.
          const up = r.uploadId || upId ? { stravaUp: r.uploadId || upId, stravaUpAt: upId && (!r.uploadId || r.uploadId === upId) ? upAt : now } : {};
          let looks = 1;
          if (j.gym) looks = gym.noteStravaFile(j.gym, { stravaN: (gym.sessionById(j.gym)?.stravaN || 0) + 1, ...up })?.stravaN || 1;
          else if (j.ride) { looks = (j.ride.strava?.n || 0) + 1; await setRideStrava(j.ride, { up: up.stravaUp || null, upAt: up.stravaUpAt || now, n: looks }); }
          else { looks = j.run.pendN = (j.run.pendN || 0) + 1; Object.assign(j.run, up); store.saveSettings(settings); }
          // Every 2 minutes at first, then every 15: asking costs nothing, and nothing else is sent while Strava has it.
          waits.push((looks <= 10 ? 2 : 15) * 60e3); retry.push(j.gym ? { gym: j.gym } : j.ride ? { ride: j.ride.id } : { run: j.run.at });
          res.sent++; res.pending = true; if (manual && !opts.follow) toast(`${j.name} sent — Strava is still reading the file; Forge checks again in 2 min`); continue;
        }
        if (r?.ok) {
          // Strava's own reading of the file Forge sent, found on a later look, isn't somebody else's copy.
          if (j.gym && r.duplicate && gym.sessionById(j.gym)?.stravaN > 0) r.duplicate = false; else if (j.gym && j.file && r.duplicate && r.own === false) r.had = true;
          if (r.duplicate) res.dup++; else res.sent++;
          await j.done(r); changed = true; noteStravaUp({ ok: true, name: j.name, dup: !!r.duplicate, file: !!j.file, sets: !!(j.gym && j.file) });
          if (!r.duplicate) toast(`${j.name} sent to Strava ✓`);
        } else if (j.ride && r?.error) {
          await setRideStrava(j.ride, stuck ? {} : { refused: r.error }); changed = true; res.failed++;
          noteStravaUp({ ok: false, name: j.name, err: stuck ? 'Strava never finished reading the ride. Forge sends it again.' : `Strava wouldn’t take the ride: ${r.error}` });
          if (stuck) waits.push(10 * 60e3); else toast(`Strava wouldn’t take ${j.name}: ${r.error}`);
        } else if (j.gym && r?.error) {
          // Strava couldn't read the sets: the plain activity instead, with them in its description.
          gym.noteStravaFile(j.gym, { fitBad: true, stravaUp: null, stravaN: 0 }); changed = true; again = true; retry.push({ gym: j.gym });
          if (manual) toast(`Strava couldn’t read ${j.name}’s sets — sending it as plain text…`);
          noteStravaUp({ ok: false, name: j.name, err: `Strava couldn’t read the workout’s sets (${r.error}) — sending it as plain text instead.` });
        } else if (j.file && r?.error) {
          // Strava couldn't read the file: the other kind next (still with graphs), then a plain run.
          const next = fileRefused(j.run); changed = true; again = true; retry.push({ run: j.run.at });
          if (manual) toast(`Strava couldn’t read ${j.name}’s file — sending it as ${next}…`);
          noteStravaUp({ ok: false, name: j.name, err: `Strava couldn’t read the run’s file (${r.error}) — sending it as ${next} instead.` });
        } else {
          // An answer that says nothing (a relay page, half a reply): not sent as far as Forge knows, so say so and try again later.
          res.failed++; waits.push(10 * 60e3); noteStravaUp({ ok: false, name: j.name, err: 'The relay’s answer made no sense. Forge tries again in 10 minutes.' });
          if (manual) toast(`Couldn’t tell if ${j.name} went to Strava. Forge tries again in 10 minutes`);
        }
      } catch (e) {
        if (e.bad && j.run) { j.run.trackBad = true; store.saveSettings(settings); again = true; retry.push({ run: j.run.at }); if (manual) toast(`${j.name}’s record was empty — sending it as a plain run…`); continue; }
        // Strava refused the file outright three times: the other kind of file, then a plain run.
        if (j.gym && j.file && e.status && e.status !== 404) {
          // Strava busy or down isn't a no: one count an hour at most, and only six of them send it without its sets.
          waits.push(10 * 60e3); if (manual) retry.push({ gym: j.gym });
          const g = gym.sessionById(j.gym) || {}; if (now - (g.stravaFailAt || 0) > 3600e3) { const f = (g.stravaFails || 0) + 1; gym.noteStravaFile(j.gym, { stravaFails: f, stravaFailAt: now, ...(f >= 6 ? { fitBad: true } : {}) }); if (f >= 6) { again = true; retry.push({ gym: j.gym }); } }
        }
        else if (j.file && j.run && e.status) {
          // The same for a run's file: an outage mustn't cost it its map, splits and graphs.
          waits.push(10 * 60e3); if (manual) retry.push({ run: j.run.at });
          if (now - (j.run.fileFailAt || 0) > 3600e3) { j.run.fileFails = (j.run.fileFails || 0) + 1; j.run.fileFailAt = now; if (j.run.fileFails >= 6) { fileRefused(j.run); again = true; retry.push({ run: j.run.at }); } }
          store.saveSettings(settings);
        } else if (e.status && e.status !== 404) { waits.push(10 * 60e3); if (manual && j.ride) retry.push({ ride: j.ride.id }); }
        res.failed++;
        if (e.status === 404) { ui.stravaOldAt = Date.now(); noteStravaUp({ ok: false, name: j.name, err: 'The relay needs updating (no /strava/manual).' }); if (manual) toast('Couldn’t send: the relay needs its update.'); break; }
        console.warn('Strava upload', e);
        if (!e.status) { if (manual) toast(`Couldn’t reach Strava for ${j.name} — check the connection and send again.`); break; }      // offline / relay unreachable: try again later
        // A Strava error on this one: say so (once per workout per app start), go on with the others; retried next time (gym 3 days, runs 7).
        noteStravaUp({ ok: false, name: j.name, err: e.message || `Strava said ${e.status}` });
        const k = `${j.name}@${j.at}`;
        if (manual || !(ui.stravaErrShown ||= new Set()).has(k)) { (ui.stravaErrShown ||= new Set()).add(k); toast(`Couldn’t send ${j.name} to Strava: ${e.message || e.status}`); }
      }
    }
    waits = [...waits, again ? 3000 : null, gym.stravaWait(now), ...[...runStravaCand(now), ...swimStravaCand(now)].filter((r) => now - r.at < STRAVA_WAIT).map((r) => r.at + STRAVA_WAIT - now),
      ...routes.filter((x) => x.hold === 'track').map((x) => x.wait)].filter((w) => w != null);
    res.none = !jobs.length;
  } finally {
    stravaBusy = false;
    // A tap that came in while this push ran goes next (also if this one threw).
    if (ui.stravaManualQ) { const q = ui.stravaManualQ; ui.stravaManualQ = null; setTimeout(() => pushToStrava(q).finally(drawRideBox), 0); }
    else if (ui.stravaAutoQ) { const q = ui.stravaAutoQ; ui.stravaAutoQ = null; setTimeout(() => pushToStrava({ only: q }).finally(drawRideBox), 0); }
  }
  renderStravaNote(); refreshStravaRows();
  // Something still waiting out its 20 min: come back for it then (also on open / when the app comes back). A manual
  // push's own follow-up (file still being read, or to go as a plain run) stays manual, so auto-upload being off
  // doesn't strand it.
  // Only the workouts that need it, so a "Send all" follow-up can't send one that finished since without its waits.
  const follow = manual && retry.length ? { manual: true, only: retry, follow: true } : {};
  // The follow-up has its own timer: pushStravaSoon (app back in front, a new record, the switch) replaces stravaT with a
  // plain push, which does nothing while auto-upload is off.
  if (waits.length) {
    if (follow.manual) { clearTimeout(ui.stravaFollowT); ui.stravaFollowT = setTimeout(() => pushToStrava(follow), Math.min(...waits) + 2000); }
    else { clearTimeout(stravaT); stravaT = setTimeout(() => pushToStrava(follow), Math.min(...waits) + 2000); }
  }
  if (manual && !opts.follow) {
    if (res.none && res.held) toast('Not sent: watch runs and swims need the relay update first (Cloudflare → forge-relay).');
    else if (res.none) toast(only ? (stravaMark(only) ? 'Already on Strava ✓' : stravaWhyNot(only) || 'Nothing to send for this one.') : 'Nothing to send — everything is on Strava ✓');
    else if (!res.sent && res.dup && !res.failed) toast('Already on Strava ✓');
  }
  return res;
}
// ---- Manual push from a workout's detail sheet (gym session, watch run, swim) and from Settings.
// key: {gym: id} | {run: at} | {swim: at}. Shows where it stands: on Strava (link), sending, or a Send button.
function stravaMark(key) {
  if (key.gym) return gym.sessionById(key.gym)?.strava || null;
  if (key.ride) { const h = history.find((x) => x.id === key.ride); return rideOn(h) ? h.strava : null; }
  if (key.run != null) return (settings.runLog || []).find((r) => r.at === key.run)?.strava || null;
  if (key.swim != null) return (settings.swim?.log || []).find((l) => l.at === key.swim)?.strava || null;
  return null;
}
// Why Forge can't send this one (null = it can).
function stravaWhyNot(key, now = Date.now()) {
  const old = (t) => now - t >= MANUAL_DAYS;
  if (key.gym) {
    const x = gym.sessionById(key.gym);
    if (!x || !x.endedAt) return 'This session isn’t finished.';
    if (!(x.endedAt - x.startedAt >= 5 * 60e3)) return 'Sessions under 5 minutes aren’t sent to Strava.';
    if (!gymWorkingSets(x)) return 'No working sets were logged, so there’s nothing to send.';
    if (old(x.startedAt)) return 'Older than 30 days — Forge only sends recent workouts.';
  } else if (key.run != null) {
    const r = (settings.runLog || []).find((y) => y.at === key.run);
    if (!r || !r.start) return 'Forge doesn’t have this run’s details on this phone.';
    if (!(r.secs >= 300)) return 'Runs under 5 minutes aren’t sent to Strava.';
    if (old(r.at)) return 'Older than 30 days — Forge only sends recent workouts.';
  } else if (key.swim != null) {
    const l = (settings.swim?.log || []).find((y) => y.at === key.swim);
    if (!l || !l.watch) return 'Only swims recorded on the watch can go to Strava (a logged swim has no real time).';
    if (!(l.secs >= 300)) return 'Swims under 5 minutes aren’t sent to Strava.';
    if (old(l.at)) return 'Older than 30 days — Forge only sends recent workouts.';
  }
  return null;
}
function stravaRowInner(key) {
  const m = stravaMark(key), id = m?.id || m?.activityId;
  if (id) return `On Strava ✓ <a class="chip" href="https://www.strava.com/activities/${id}" target="_blank" rel="noopener">View on Strava</a>${m.had ? '<p class="fine">It was there already. If it shows no sets, Strava copied it from Apple Health: turn that off in Strava (Settings → Applications, Services, and Devices → Health) and Forge’s own goes up instead.</p>' : ''}`;
  if (m) return 'Already on Strava ✓';
  if (key.gym && gym.sessionById(key.gym)?.stravaUp) return 'Sent. Strava is still reading it; Forge looks again in 2 minutes.';
  const why = stravaWhyNot(key); if (why) return esc(why);
  if (ui.stravaConnected === undefined) return 'Checking the Strava connection…';
  if (!ui.stravaConnected) return `Connect Strava ${EZ.on() ? 'under Menu' : 'in Settings'} to send it.`;
  if (key.run != null && !ui.stravaRuns) return 'Watch runs go to Strava once the relay has its update (Cloudflare → forge-relay).';
  if (key.swim != null && !ui.stravaRuns) return 'Swims go to Strava once the relay has its update (Cloudflare → forge-relay).';
  const k = JSON.stringify(key).replace(/"/g, '&quot;'), now = Date.now();
  // What sending early gives up: a run's map file still on its way from the watch; for a watch-tracked gym session, the
  // 20-min wait that lets Strava's own Apple Health copy land first (the relay can't see a copy that isn't there yet).
  // Only inside the auto push's own reach (gym 3 days, runs / swims 7): older ones go only when sent.
  const autoReach = key.gym ? gym.stravaPending(now).some((x) => x.id === key.gym)
    : key.run != null ? runStravaCand(now).some((x) => x.at === key.run) : key.swim != null ? swimStravaCand(now).some((x) => x.at === key.swim) : false;
  let note = settings.stravaAuto === false || !autoReach ? '' : 'or it goes by itself shortly';
  const r = key.run != null && (settings.runLog || []).find((y) => y.at === key.run);
  if (r && r.track && !r.trackBad && !loadTrack(r.at) && now < trackUntil(r)) note = 'The map and splits file hasn’t come from the watch yet — sending now sends the run without them. Wait and it goes with them by itself.';
  const g = key.gym && gym.sessionById(key.gym);
  if (g && (g.fromWatch || g.mirrored) && now - g.endedAt < STRAVA_WAIT) note = `If Strava also copies workouts from Apple Health, sending before ${new Date(g.endedAt + STRAVA_WAIT).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} can make two.`;
  return `<button class="btn primary" data-strava-send="${k}">Send to Strava now</button>${note ? ` <span class="fine">${note}</span>` : ''}`;
}
function stravaRowHtml(key) {
  const k = JSON.stringify(key).replace(/"/g, '&quot;');
  return `<div class="card" style="margin-top:12px"><h3>Strava</h3><div class="strava-row" data-strava-key="${k}" style="font-size:14px">${stravaRowInner(key)}</div><button class="linkbtn" data-wolf="${k}">Wolf picture for Strava</button></div>`;
}
// ---- the wolf picture (js/card.js): what the workout was and its numbers, for Strava or anyone.
function cardData(key) {
  const day = (t) => new Date(t).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }), eff = (k, sport, at) => { const f = fbState().find((x) => x.key === k) || fbState().find((x) => x.sport === sport && Math.abs(x.at - at) < 30 * 60e3); return EF.valid(f?.rpe) ? [`${f.rpe}/10`, 'effort'] : null; };
  const shape = (wk, sport) => { const w = wk?.id && byIdSafe(wk.id); return w && w.steps && w.name === wk.name ? { c: compile(w, refFor(sport)), sport } : {}; };
  if (key.run != null) {
    const r = (settings.runLog || []).find((x) => x.at === key.run); if (!r) return null;
    const v = r.miles && r.secs ? r.miles * 1609.34 / r.secs : 0;
    return { title: runStravaActivity(r).name, when: day(r.start), stats: [r.miles && [(+r.miles).toFixed(2), 'miles'], [fmtDur(r.secs), 'time'], v && [fmtPace(v), 'per mile'], r.avgPower && [`${r.avgPower}`, 'watts'], r.avgHr && [`${r.avgHr}`, 'heart rate'], eff('wr' + r.at, 'run', r.start)].filter(Boolean), ...shape(r.wk, 'run') };
  }
  if (key.swim != null) {
    const l = (settings.swim?.log || []).find((x) => x.at === key.swim); if (!l) return null;
    return { title: swimStravaActivity(l).name, when: day(l.at), stats: [l.meters && [l.meters.toLocaleString(), 'meters'], [fmtDur(l.secs), 'time'], l.meters && [fmtDur(Math.round(l.secs / l.meters * 100)), 'per 100 m'], eff('sw' + l.at, 'swim', l.at)].filter(Boolean) };
  }
  if (key.gym) {
    const x = gym.sessionById(key.gym); if (!x) return null;
    const sets = (x.blocks || []).flatMap((b) => b.items || []).flatMap((it) => (it.done || []).filter(Boolean)).map((d) => +d.w || 0), top = Math.max(0, ...sets), sm = x.summary || {};
    return { title: gymStravaName(x), when: day(x.startedAt), stats: [[sm.sets ?? sets.length, 'sets'], sm.volume && [Math.round(sm.volume).toLocaleString(), 'lb lifted'], [fmtDur(Math.round((x.endedAt - x.startedAt) / 1000)), 'time'], x.avgHr && [`${x.avgHr}`, 'heart rate'], eff('f' + x.id, 'strength', x.startedAt)].filter(Boolean), heights: sets.slice(0, 30).map((w) => (top ? 0.25 + 0.75 * w / top : 0.6)) };
  }
  const h = key.ride && history.find((x) => x.id === key.ride); if (!h) return null;
  const s = h.summary || {};
  return { title: h.wk?.name || h.name, when: day(h.startedAt), stats: [[fmtDur(s.secs), 'time'], s.avgPower && [`${s.avgPower}`, 'watts'], s.avgHr && [`${s.avgHr}`, 'heart rate'], s.tss && [`${s.tss}`, h.sport === 'run' ? 'RSS' : 'TSS'], s.kj && [`${s.kj}`, 'calories'], eff('f' + h.id, h.sport === 'run' ? 'run' : 'bike', h.startedAt)].filter(Boolean), ...shape(h.wk, h.sport === 'run' ? 'run' : 'bike') };
}
// The picture goes up with the workout by itself (Korey: "I don't want to have to manually add the picture in Strava") as
// soon as Strava lets Forge: its reply to an upload says so (relay app-12 → `photo`). While it says no, one workout a
// week asks again; the others don't carry it.
const WOLF_KEY = 'forge.wolfPic.v1';
const wolfSays = () => { try { return JSON.parse(localStorage.getItem(WOLF_KEY)) || {}; } catch { return {}; } };
async function wolfFor(key) {
  if (!ui.stravaSets) return null;
  const w = wolfSays(); if (w.photo === 'no' && Date.now() - w.at < 7 * 864e5) return null;
  try { const d = cardData(key); if (!d) return null; const C = await import('./card.js'), b = await C.toBlob(await C.workoutCard(d)); return b ? toBase64(new Uint8Array(await b.arrayBuffer())) : null; } catch (e) { console.warn('wolf picture', e); return null; }
}
function wolfTold(r) { if (r?.photo) try { localStorage.setItem(WOLF_KEY, JSON.stringify({ photo: r.photo, at: Date.now() })); } catch {} }
let wolfUrl = null, wolfBusy = false;
async function wolfPicture(key) {
  if (wolfBusy) return; wolfBusy = true; try { await wolfSheet(key); } finally { wolfBusy = false; }
}
async function wolfSheet(key) {
  const d = cardData(key); if (!d) { toast('That workout isn’t on this phone any more'); return; }
  let blob = null; try { const C = await import('./card.js'); blob = await C.toBlob(await C.workoutCard(d)); } catch (e) { console.warn('wolf picture', e); }
  if (!blob) { toast('The picture couldn’t be made'); return; }
  const file = new File([blob], `Forge ${d.title.replace(/[^\w\s-]/g, '')}.jpg`.replace(/\s+/g, ' '), { type: 'image/jpeg' }), url = (wolfUrl && URL.revokeObjectURL(wolfUrl), wolfUrl = URL.createObjectURL(blob)), can = !!navigator.canShare?.({ files: [file] }), m = stravaMark(key), id = m?.id || m?.activityId;
  const auto = wolfSays().photo === 'sent';
  sheet(`<h2>Your picture</h2><p class="desc">${auto ? 'Forge adds this to Strava with every new workout. To put it anywhere else: ' : 'Strava hasn’t given Forge permission to add pictures, so for now this one goes by hand: '}${can ? 'tap <b>Save or share</b>, then <b>Save Image</b>' : 'press and hold it, then <b>Save to Photos</b>'}${auto ? '' : '. In Strava open the workout, tap <b>Edit</b> and add it'}.</p>
    <img class="wolf-pic" src="${url}" alt="${esc(d.title)}: ${esc(d.stats.map((x) => x.join(' ')).join(', '))}">
    <div class="btnrow">${can ? '<button class="btn primary" data-share>Save or share</button>' : ''}${id ? `<a class="btn" href="https://www.strava.com/activities/${id}" target="_blank" rel="noopener">Open in Strava</a>` : ''}<button class="btn ghost" data-close>Done</button></div>`, (b) => {
    $('[data-share]', b)?.addEventListener('click', () => navigator.share({ files: [file] }).catch((e) => { if (e.name !== 'AbortError') toast('Press and hold the picture, then Save to Photos'); }));
  });
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-wolf]'); if (b) { try { wolfPicture(JSON.parse(b.dataset.wolf)); } catch (x) { console.warn(x); } } });
function refreshStravaRows() {
  for (const el of document.querySelectorAll('[data-strava-key]')) { try { el.innerHTML = stravaRowInner(JSON.parse(el.getAttribute('data-strava-key'))); } catch {} }
  renderStravaSend();
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-strava-send]'); if (!b) return;
  let key; try { key = JSON.parse(b.getAttribute('data-strava-send')); } catch { return; }
  b.disabled = true; b.textContent = 'Sending…';
  await pushToStrava({ manual: true, only: key }).catch((err) => toast(`Couldn’t send to Strava: ${err.message}`));
  refreshStravaRows();
});
// Settings: everything not on Strava yet (30 days), sent now.
function stravaUnsentCount(now = Date.now()) {
  return gym.stravaUnsent(now, MANUAL_DAYS / 864e5).length + (ui.ridesChecked ? rideStravaCand(now, MANUAL_DAYS).filter((h) => !h.strava?.refused).length : 0) + (ui.stravaRuns ? runStravaCand(now, MANUAL_DAYS).length + swimStravaCand(now, MANUAL_DAYS).length : 0);
}
function renderStravaSend() {
  const b = $('#strava-send'); if (!b) return;
  const n = stravaUnsentCount();
  b.hidden = !n; b.disabled = stravaBusy;
  b.textContent = `Send ${n} workout${n === 1 ? '' : 's'} to Strava now`;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { ui.stravaOldAt = 0; pushStravaSoon(); } });
// The last upload, under the Strava switch — so a failure isn't silent.
function renderStravaNote() {
  const el = $('#strava-up'); if (!el) return;
  const n = stravaUpNote(), held = ui.stravaConnected ? runStravaCand().filter((r) => runRoute(r).hold === 'relay').length : 0;
  const hold = held ? `<span style="color:var(--warn, #d9a400)">${held} watch run${held > 1 ? 's' : ''} waiting: the relay needs its update (Cloudflare → forge-relay) before runs can go to Strava.</span>` : '';
  const when = n ? new Date(n.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  const last = !n ? '' : n.ok ? `Last upload: <b>${esc(n.name)}</b>${n.dup ? ' (already on Strava)' : n.sets ? ' with every set' : n.file ? ' with map, splits and graphs' : ''} · ${when} ✓`
    : `<span style="color:var(--bad)">Last upload failed</span> · ${esc(n.name)} · ${when}: ${esc(n.err)} Forge tries again when you open the app.`;
  // Workouts done on the watch wait 20 min before they go (so Strava's own Apple Health copy can land first): say so.
  const now = Date.now(), at = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const waiting = !ui.stravaConnected || settings.stravaAuto === false ? [] : [
    ...gym.stravaWaiting(now).map(({ x, due }) => ({ name: gymStravaName(x), due })),
    // A run goes 20 min after the end, or once its map file is here (it waits up to 2 h for it); one held for the
    // relay update is already said above.
    ...runStravaCand(now).map((r) => ({ r, h: runRoute(r, now) })).filter(({ r, h }) => h.hold !== 'relay' && (now - r.at < STRAVA_WAIT || h.hold === 'track'))
      .map(({ r, h }) => ({ name: runStravaActivity(r).name, due: h.hold === 'track' ? Math.max(r.at + STRAVA_WAIT, now + 60e3) : r.at + STRAVA_WAIT, track: h.hold === 'track', end: trackUntil(r) })),
    ...(ui.stravaRuns ? swimStravaCand(now) : []).filter((l) => now - l.at < STRAVA_WAIT).map((l) => ({ name: swimStravaActivity(l).name, due: l.at + STRAVA_WAIT })),
  ].sort((a, b) => a.due - b.due);
  const wait = waiting.map((w) => w.track ? `Next: <b>${esc(w.name)}</b> goes to Strava when its map and splits file arrives from the watch (by ${at(w.end)} at the latest, then without it).`
    : `Next: <b>${esc(w.name)}</b> goes to Strava at ${at(w.due)} (it waits 20 min after a watch workout so Strava’s own Apple Health copy isn’t doubled; open Forge then if it’s closed).`);
  el.innerHTML = [last, hold, ...wait].filter(Boolean).join('<br>');
  if (waiting.length) { clearTimeout(ui.stravaNoteT); ui.stravaNoteT = setTimeout(renderStravaNote, Math.max(5e3, waiting[0].due - now + 3e3)); }
}

// ---------------------------------------------------------------- Strava settings
async function renderStrava() {
  const box = $('#strava-box'); if (!box) return;
  if (!settings.relayUrl || !settings.relayKey) { box.innerHTML = EZ.on() ? '<p class="help-p">Connect Tonal first. Strava uses the same link.</p>' : '<p class="help-p">Set up the Tonal connection (relay) first — Strava uses the same relay.</p>'; return; }
  let st;
  try { st = await strava.status(settings); ui.stravaErr = ''; } catch (e) { ui.stravaErr = /keys not set/.test(e.message) ? 'Not set up on your server yet' : 'Didn’t answer just now'; box.innerHTML = `<p class="help-p">${/keys not set/.test(e.message) ? EZ.on() ? 'Strava isn’t set up on your server yet.' : 'The Strava app keys aren’t in the relay yet (Cloudflare → forge-relay → Variables and Secrets).' : `Couldn’t check Strava: ${e.message}`}</p>`; redrawMenu(); return; }
  ui.stravaConnected = !!st.connected; ui.stravaRuns = st.manual >= 6; ui.stravaTrack = st.manual >= 7; ui.stravaFit = st.manual >= 8; ui.stravaSets = st.manual >= 9; ui.stravaStreams = !!st.streams; redrawMenu();
  box.innerHTML = st.connected
    ? `<p class="help-p">Connected${st.athlete?.name ? ` as <b>${st.athlete.name}</b>` : ''} ${EZ.on() ? ' ✓ Your classes and outside workouts come in by themselves.' : ' ✓ — your Strava rides and runs show in History and count toward muscle fatigue and Today’s plan.'}</p>
       <label class="row inline"><input type="checkbox" id="strava-auto" ${settings.stravaAuto !== false ? 'checked' : ''}> Upload Forge rides, watch runs and gym sessions to Strava automatically</label>
       <p class="fine" id="strava-up" style="margin:4px 0 8px"></p>
       <div class="btnrow"><button class="btn primary" id="strava-send" hidden></button><button class="btn ghost" id="strava-sync">Sync now</button><button class="btn ghost" id="strava-off" style="color:var(--bad)">Disconnect</button></div>`
    : `<p class="help-p">${EZ.on() ? 'Brings in your classes and outside workouts by themselves.' : 'Pull in your Stryd runs and outdoor rides, and send Forge rides to Strava without saving files.'}</p>
       <div class="btnrow"><button class="btn primary" id="strava-on">Connect Strava</button></div>`;
  $('#strava-on')?.addEventListener('click', () => strava.connect(settings).catch((e) => toast(e.message)));
  $('#strava-off')?.addEventListener('click', async (e) => {
    if (e.target.dataset.armed !== '1') { e.target.dataset.armed = '1'; e.target.textContent = 'Tap again to disconnect'; return; }
    await strava.disconnect(settings).catch(() => {}); ui.stravaConnected = false; renderStrava(); renderHistory(); renderToday();
  });
  $('#strava-auto')?.addEventListener('change', (e) => { settings.stravaAuto = e.target.checked; store.saveSettings(settings); if (e.target.checked) pushStravaSoon(); });
  $('#strava-sync')?.addEventListener('click', () => { ui.stravaOldAt = 0; loadStrava(true).then(() => toast('Strava synced')); });
  $('#strava-send')?.addEventListener('click', async (e) => { const b = e.currentTarget; b.disabled = true; b.textContent = 'Sending…'; await pushToStrava({ manual: true }).catch((err) => toast(`Couldn’t send to Strava: ${err.message}`)); renderStravaSend(); });
  renderStravaNote(); renderStravaSend();
}

async function loadStrava(force) {
  if (!settings.relayUrl || !settings.relayKey) { noteLoaded('strava'); return; }
  try {
    if (ui.stravaConnected === undefined) { ui.stravaStatusFailed = true; const st = await strava.status(settings); ui.stravaStatusFailed = false; ui.stravaConnected = !!st.connected; ui.stravaRuns = st.manual >= 6; ui.stravaTrack = st.manual >= 7; ui.stravaFit = st.manual >= 8; ui.stravaSets = st.manual >= 9; ui.stravaStreams = !!st.streams; refreshStravaRows(); }
    if (!ui.stravaConnected) { noteLoaded('strava'); return; }
    await strava.refresh(settings, { force });
    await strava.history(settings).catch((e) => console.warn('strava history', e));      // (once a month: where the fitness number starts)
    settleTaps();
    noteLoaded('strava');
    pushStravaSoon();   // after a fresh list, so a run Strava already has isn't sent again
    fetchRunPower();    // run CP: power + heart rate of new Stryd runs, then the estimate
    renderHistory(); renderToday(); if (bodyMod) renderBody();
    if ($('#view-health').classList.contains('active')) renderHealthTab();
    if ($('#view-race').classList.contains('active')) renderRaceTab();
  } catch (e) { console.warn('strava', e); }
}

// ---------------------------------------------------------------- Today's plan
// Today follows the calendar (what's planned, where you are, which strength options are switched on);
// the details — which ride, which Tonal class, which gym focus — still adapt to readiness and muscle recovery.
const rdTag = (rd) => rd.tag || `Readiness ${rd.score}`;
function rundown(rd) { return !!rd && (rd.ill || (rd.score != null && rd.score < 35)); }

// ---------------------------------------------------------------- hard-session guard (js/guard.js)
// Korey: "consider workout recommendations if too many vo2 or endurance in a row could be harmful … Pushing is ok but
// explain it". Only today's not-yet-done quality rides / runs (and the long run's cap) are touched; the calendar's other
// days show the plan as it is. Push setting (Race tab): settings.push = conservative | standard | aggressive.
// Aggressive unless he picks another (Korey, Dec 2026: "I do need to be pushed more").
const pushSetting = () => GD.pushMode(settings.push || 'aggressive');
// What the guard sees of a finished workout: the zone it was built for and its steps when Forge knows them.
// Forge's own run names → what they are.
const RUN_TITLE = [[/run power \d+×\d+/i, 'Threshold'], [/^VO2\b.*\d+×\d+/i, 'VO2 Max'], [/^threshold\b.*\d+×\d+|^CP test/i, 'Threshold'], [/^sweet ?spot\b.*\d+×\d+/i, 'Sweet Spot'], [/\blong run \d|^easy run \d+ min|strides \d+×\d+/i, 'Endurance']];
function guardShape(a, now) {
  const recent = now - a.startedAt < 8 * 864e5;
  // A watch run — or the Strava copy that stands in for it (watchRunActs drops the watch run then) — is the workout the
  // watch said it ran; a Strava run with no watch record is the run the plan had in that slot.
  const r = a.source === 'watch-run' ? (settings.runLog || []).find((x) => 'wr' + x.at === a.id)
    : a.source === 'strava' && a.sport === 'run' ? (settings.runLog || []).find((x) => x.start && Math.abs(x.start - a.startedAt) < 30 * 60e3) : null;
  if (partRun(r)) return { ...a, wk: null, cat: null, w: null };
  if (r) {
    const w = recent && r.workoutId ? sameW({ name: runNameOf(r) }, byIdSafe(r.workoutId)) : null;
    return { ...a, wk: r.wk || null, cat: r.wk?.cat || r.cat || w?.cat || null, w, ...(r.race && !r.race.rehearsal ? { race: true } : {}), brick: a.brick || /brick-run/.test(r.workoutId || '') };
  }
  if (a.source === 'watch-run') return { ...a, wk: null, cat: null, w: null };
  if (a.source === 'strava' && a.sport === 'run' && recent) {
    // What it was comes from the run itself first: its title is the workout's name (Forge's own uploads), else its work
    // intervals; only then from the plan's slot (a race-pace run on a day that held the long run counted as the long run).
    const named = RUN_TITLE.find(([re]) => re.test(a.name || ''))?.[1];
    if (named) return { ...a, cat: named };
    const hard = (runPwStore()['s' + a.stravaId]?.reps || []).filter((x) => x.p >= 0.9 * settings.cp).reduce((t, x) => t + x.secs, 0);
    if (hard >= 12 * 60 && (a.summary?.secs || 0) < 75 * 60) return { ...a, cat: 'Threshold' };      // (longer: a long run with a fast finish)
    const I = planInfoFor(a)?.info;
    return I?.fromPlan && I.cat ? { ...a, cat: I.cat, w: I.w || null, brick: a.brick || I.w?.brick === 'run' } : a;
  }
  if (a.source === 'gym' || a.sport === 'swim' || a.source === 'strava') return a;
  const w = recent && a.workoutId ? sameW(a.wk || { name: a.name }, byIdSafe(a.workoutId)) : null;
  return { ...a, cat: a.wk?.cat || a.summary?.cyc?.zone || LIBRARY.find((x) => x.name === a.name)?.cat || null, w, brick: /brick-run/.test(a.workoutId || '') };
}
function guardActs(now = Date.now()) {
  const from = now - 61 * 864e5;   // the long-run cap looks back 60 days; the spacing rules a week
  const acts = allActivities().filter((a) => a.startedAt >= from && a.startedAt < now).map((a) => guardShape(a, now));
  for (const w of tonal.cached()?.workouts || []) {
    const t = Date.parse(w.start);
    if (t >= from && t < now) acts.push({ source: 'tonal', sport: 'strength', name: w.name, targetArea: w.targetArea, startedAt: t, summary: { secs: w.durationSec || 0 } });
  }
  return acts;
}
// Everything the guard needs for today: what's been done, readiness, the race, the Push setting, the hitch day.
function guardCtx(rd) {
  const now = Date.now(), rc = raceCtx(), pl = gym.planState(), today = P.iso();
  const wk = rc.weeksToGo != null && rc.weeksToGo >= -1 / 7 ? rc.weeksToGo : null;
  const off = (d) => P.locationOn(pl, d, settings.location) === 'hitch';
  const hitch = off(today) ? GD.hitchDay(today, { hitchOn: (d) => (off(d) ? P.hitchOn(pl, d) : null), shiftOn: (d) => P.shiftOn(pl, d) }) : null;
  return { now, acts: guardActs(now), status: rd?.status || null, weeksToGo: wk, phase: wk == null ? null : rc.phase, block: rc.block ? rc.phase : null, push: pushSetting(), hitch, runWeek: runWeek(pl),
    ref: { ftp: settings.ftp, cp: settings.cp, ...hrBounds(), raceDate: cyc().plan.event || null, raceType: raceType() } };
}
// A planned workout in the shape classify() reads.
const plannedShape = (w) => ({ sport: w.sport, name: w.name, cat: w.cat, w, startedAt: 0, summary: { secs: compile(w, 1).total } });
// A heads-up for a workout you picked yourself (calendar or "Use for today"): never changed, just explained.
function guardNote(w, g) {
  if (!g || !w || (w.sport !== 'bike' && w.sport !== 'run')) return '';
  const k = GD.classify(plannedShape(w), g.ref);
  if (!k.int && !k.vol) return '';
  const c = GD.check({ ...g, kind: k.int ? 'int' : 'vol', sport: w.sport });
  return c.act === 'ok' ? '' : ` Heads-up: ${c.why} An easier version may serve you better today.`;
}
// Strength on a day with a key ride / run still to do: do the cardio first (Doma 2013).
function liftFirstNote(why, focus, key) {
  if (!key || !/lower|Legs/.test(focus || '')) return why;
  const what = key.kind === 'run' ? 'run' : 'ride', q = key.quality || key.role === 'runQ' || key.role === 'runI';
  return `${String(why || '').replace(/ ?Lift after today’s endurance session\./, '')} Do the ${what} first and lift after — 6 h later if you can; heavy legs right before ${q ? 'intervals' : 'a long session'} cost you the session.`.trim();
}
// Race-power minutes in a long session.
const rpMin = (w) => (w?.steps || []).filter((x) => /race power|^tempo/i.test(x.label || '')).reduce((t, x) => t + x.d / 60, 0);
// Race-power time in a long session: "2×20" (equal blocks) or "25 min".
function rpTxt(w) {
  const b = (w?.steps || []).filter((x) => /race power|^tempo/i.test(x.label || '')).map((x) => Math.round(x.d / 60));
  if (!b.length) return '';
  return b.length > 1 && b.every((x) => x === b[0]) ? `${b.length}×${b[0]}` : `${b.reduce((a, c) => a + c, 0)} min`;
}
// A missed quality session folded into this long session (plan make-up, ':rpN').
const madeUpTxt = (w) => (/made up from a missed/.test(w?.desc || '') ? ` ${w.desc.match(/(Includes [^.]*|\d+ of those minutes[^.]*)\./)?.[0] || ''}` : '');
// Aggressive's offer: on a green day 12 to 3 weeks out, the race-power blocks in today's long ride / brick / long run
// go one step longer (':up'). For a 70.3 the push that pays is more race-pace time inside the long sessions, not a third
// interval day. → { id, why } or null.
function upLong(item, id, status, g) {
  if (!g || g.push !== 'aggressive' || status !== 'green' || !['L', 'brickB', 'runL'].includes(item.role)) return null;
  // 12 to 3 weeks before a race; without one, the build and peak weeks of the block.
  if (g.block ? g.block === 'base' : g.weeksToGo == null || g.weeksToGo < 3 || g.weeksToGo > 12 || ['taper', 'race'].includes(g.phase)) return null;
  if (!String(id).startsWith('tri:') || String(id).split(':').length < 3 || /:up(:|$)/.test(id)) return null;
  const up = `${id}:up`, w0 = workoutById(id), w1 = workoutById(up), a = rpTxt(w0), b = rpTxt(w1);
  // Only a real step up: more race-power minutes, not the same time in shorter blocks (3×20 → 4×15).
  if (!a || !b || rpMin(w1) <= rpMin(w0)) return null;
  if (g.block) return { id: up, why: `Aggressive: tempo ${b} instead of ${a} today. Readiness is green, and more of the hard minutes inside the long sessions is what moves you on.` };
  return { id: up, why: `Aggressive: race power ${b} instead of ${a} today — readiness is green and with ${Math.round(g.weeksToGo)} weeks to go, more race-pace time inside the long sessions is the push that pays off most for your race.` };
}
// S4 for today's long ride / brick ride / long run (kind 'vol'): null when it doesn't fire; else easy = the session is
// itself a hard day (ride ≥ 150 min, run ≥ 90, or hard intensity) and must become an easy one, with the reason; a
// shorter one stays as planned but without ':up' (note).
function longS4(item, g, sport) {
  if (!g || !['L', 'brickB', 'runL'].includes(item.role)) return null;
  const c = GD.check({ ...g, kind: 'vol', sport });
  if (c.act !== 'easy') return null;
  const w = workoutById(item.ref), k = w ? GD.classify(plannedShape(w), g.ref) : null;
  return { easy: !!(k && (k.vol || k.int)), w, why: c.why, note: `Kept as planned — not long enough to be a third hard day, but no extra race-power time today: ${c.why}` };
}
// Run-race weeks: the ride on a day without a run (js/support.js) — easy next to a hard run, a harder one on a green day
// with room for it, a spin when recovery is low. Also what Today offers on a day that has no cardio left.
const HARD_RUN = (i) => i.role === 'runI' || i.role === 'runQ';
// The easy days after a race, in words: { k, n, legs, name: '10K', back: 'Wednesday' } or null.
function raceRest(date) {
  const r = P.restAfter(gym.planState(), date);
  return r && { ...r, name: T.raceOf(r.race.type).short, back: P.parse(r.back).toLocaleDateString([], P.dayNum(r.back) - P.dayNum(P.iso()) > 6 ? { weekday: 'long', month: 'short', day: 'numeric' } : { weekday: 'long' }) };
}
// assume = 'green': what that day would hold on a good day (the calendar's "if recovery is good").
function supportFor(date, rd, g, extend = null, assume = null) {
  const pl = gym.planState(), fb = settings.location, tm = P.itemsOn(pl, P.addDays(date, 1), fb), today = P.iso();
  const next = tm.find(HARD_RUN), long = tm.find((i) => i.role === 'runL'), lw = long && workoutById(long.ref);
  const back = (a) => P.dayNum(date) - P.dayNum(P.iso(new Date(a.startedAt + (a.summary?.secs || 0) * 1000)));
  // A key run still to do the same day (moved there by hand) keeps the ride easy too.
  const own = P.itemsOn(pl, date, fb).find((i) => HARD_RUN(i) || i.role === 'runL');
  const rodeHard = (g?.acts || []).some((a) => a.sport === 'bike' && back(a) >= 0 && back(a) <= 6 && GD.classify(a, g.ref).int);
  let ranHard = null;
  for (const a of g?.acts || []) { if (a.sport !== 'run' || back(a) > 1 || back(a) < 0) continue; if (GD.classify(a, g.ref).int) { ranHard = back(a) === 0 ? 'today' : 'yesterday'; if (ranHard === 'today') break; } }
  const ev = cyc().plan.event;
  const st = assume || (date === today && ['green', 'amber', 'red'].includes(rd?.status) ? rd.status : null);
  const s = supportRide({ status: st, picked: !!rd?.manual, raceType: raceType(), phase: ridePhase(date).race || 'base', hardToday: own ? P.sessionName(own) : null, rodeHard, hitch: P.locationOn(pl, date, fb) === 'hitch', ranHard, hardNext: next ? P.sessionName(next) : null,
    longNext: lw ? Math.round(compile(lw, 1).total / 60) : 0, guard: assume ? { act: 'ok' } : g ? GD.check({ ...g, kind: 'int', sport: 'bike' }) : null, push: pushSetting(), daysToRace: ev ? P.dayNum(ev) - P.dayNum(date) : null, afterRace: raceRest(date), extend });
  const lv = (z, k) => C.recommendLevel(cyc().levels, z, k);
  const id = s.kind === 'spin' ? 'b-recovery-40' : s.kind === 'hard' ? `gen:${s.zone}:${lv(s.zone, 'productive')}:${s.mins}` : s.mins === 60 ? 'b-end-60' : `gen:Endurance:${lv('Endurance', 'achievable')}:${s.mins}`;
  return { ...s, id, reason: s.why };
}
const runWeek = (pl = gym.planState()) => pl.tri !== false && P.weekKind(pl) === 'run';
function rideFor(item, plan, status, rd, g = null) {
  // Added from Today on a day without cardio: it follows recovery like the plan's own rides.
  if (item.added && item.support && runWeek() && !rundown(rd)) return supportFor(item.date, rd, g);
  if (!item.auto) return { id: item.ref, reason: `You picked this in the calendar.${rundown(rd) ? ' Readiness is very low — an easy spin may serve you better today.' : guardNote(workoutById(item.ref), g)}` };
  if (item.quality) return adaptiveRide(item, status, rd, g);
  if (item.rest && !rundown(rd)) { const s = supportFor(item.date, rd, g); return { id: s.id, reason: s.why }; }
  if (rundown(rd) && item.ref !== 'b-recovery-40') return { id: 'b-recovery-40', reason: `${rd.ill ? 'Possible illness' : rdTag(rd)} — the planned ride becomes an easy spin.` };
  if (item.tri) {
    // Two hard days behind you (S4, a floor): a long ride that is itself a hard day becomes an easy ride, and none
    // gets Aggressive's extra race-power time.
    const s4 = longS4(item, g, 'bike');
    if (s4?.easy) {
      const el = C.recommendLevel(cyc().levels, 'Endurance', 'achievable');
      return { id: `gen:Endurance:${el}:60`, reason: `Easy 60-min endurance ride today instead of ${s4.w.name} — ${s4.why} The long ride comes back once you’ve had an easy day.` };
    }
    const u = s4 ? null : upLong(item, item.ref, status, g), id = u ? u.id : item.ref, w = workoutById(id);
    return { id, reason: (item.role === 'brickB' ? 'Brick part 1 — finish at race power, then change and run.' : `Long ride — ${w ? T.fmtMin(Math.round(compile(w, 1).total / 60)) : ''}: 20 min past your longest recent ride${((b) => b > 0 ? ` plus ${Math.round(15 * b)} because rides have kept feeling easy` : b < 0 ? ` minus ${Math.round(-15 * b)} because rides have kept feeling hard` : '')(T.feedbackBias(settings.fb).bike)}, capped at the phase target.${status === 'red' ? ' Readiness is low — ride it, but keep the race-power blocks at the low end.' : ''}`) + madeUpTxt(w) + (u ? ` ${u.why}` : '') + (s4 ? ` ${s4.note}` : '') };
  }
  if (item.role === 'E' && runWeek()) return supportFor(item.date, rd, g, item.extend || null);
  return { id: item.ref, reason: item.role === 'R' ? 'Easy spin — loosens the legs and adds aerobic time without stress.' : item.role === 'L' ? 'Long steady ride — the bread and butter of endurance.' : 'Steady aerobic ride for distance.' };
}

function todayContext() {
  gym.setRaceDate(evDate());   // strength deloads only in the week before the race
  const tc = tonal.cached();
  const rd = tonal.cachedReadiness()?.readiness || null;
  const today = P.iso();
  const pl = gym.planState();
  const loc = P.locationOn(pl, today, settings.location);
  const hist = allActivities().map((h) => ({ ...h, cat: LIBRARY.find((w) => w.name === h.name)?.cat || h.summary?.cyc?.zone }));
  const { f } = fatigueMod.fatigueNow(tc, fatigueActs());
  const strengthDone = [...(tc?.workouts || []), ...gym.asTonalLike()];
  const plan = buildPlan({ fatigue: f, readiness: rd, tonalWorkouts: strengthDone, history: hist, location: loc, library: ui.lib, musclesOf: fatigueMod.musclesOf });
  // The shift he picked at the top (it follows the hitch by itself once a day) says which gym today's strength is in.
  const here = (it) => (it.kind === 'gym' && !it.added && loc === 'hitch' && ['days', 'nights'].includes(it.profile) && ['days', 'nights'].includes(settings.shift) ? { ...it, profile: settings.shift } : it);
  const items = evDate() === today ? [] : P.itemsOn(pl, today, settings.location).map(here);   // race day: the race is all there is
  const { planned, extra } = matchDone(items, actsByDate(today, today)[today] || []);
  // What each of today's items resolves to (shared with the calendar).
  ui.todayRes = {};
  ui.todaySlot = {};
  const swap = settings.todaySwap?.date === today ? settings.todaySwap : {};
  // Race build: strength is trimmed toward 30 min on key cardio days late in the build — never shorter, never dropped.
  const rc = pl.tri !== false ? raceCtx() : null;
  const sMin = (base, item) => strengthMins(base, item, rc);
  const shortNote = (base, m) => (m < base && MX.mixNow() ? ` ${m} min, since there’s cardio today too.` : m < base ? ` Kept to ${m} min (${T.PHASE_LABEL[rc.phase].toLowerCase()} for your ${rc.R.short}) so the cardio work gets your best legs — strength is never dropped.` : '');
  // Hard-session guard: today's not-yet-done rides and runs are checked against what you've done lately.
  let g = null;
  const gNeed = () => (g ||= guardCtx(rd));
  ui.guard = null;
  // A key ride / run still to do today (strength that day gets "do it first, lift after").
  const keyToday = planned.find(({ item, act }) => !act && (item.kind === 'bike' || item.kind === 'run') && (P.KEY_ROLES.includes(item.role) || item.quality))?.item || null;
  for (const { item, act } of planned) {
    if (MX.isEff(item.ref)) ui.todayRes[item.id] = act ? { ref: item.ref } : MX.todayRef(item, rundown(rd));
    else if (item.kind === 'bike' || item.kind === 'run') {
      const gi = act || rundown(rd) ? null : gNeed();
      const r = item.kind === 'bike' ? rideFor(item, plan, rd?.status, rd, gi) : runFor(item, rd, gi);
      const planRef = workoutById(r.id) ? r.id : item.ref;
      // The first not-yet-done ride / run of the day can be changed from the Bike or Run tab ("Use for today").
      const slot = !act && !ui.todaySlot[item.kind];
      if (slot) ui.todaySlot[item.kind] = { itemId: item.id, planRef };
      const sw = slot && swap[item.kind] && workoutById(swap[item.kind]);
      ui.todayRes[item.id] = sw ? { ref: sw.id, swapped: true, planRef, why: `You changed today’s ${item.kind === 'bike' ? 'ride' : 'run'} to ${/^[aeiou]/i.test(sw.cat) ? 'an' : 'a'} ${lowKind(sw.cat)} workout. The plan had “${workoutById(planRef)?.name || 'another workout'}”.${gi ? guardNote(sw, gi) : ''}` }
        : { ref: planRef, why: r.reason, eased: act ? null : r.eased || null };
    } else if (item.kind === 'gym') {
      const sg = gym.suggestion(item.profile);
      const m = item.minutes ? Math.max(30, item.minutes) : sMin(sg.minutes, item), extra = rc && !item.minutes ? shortNote(sg.minutes, m) : '';
      ui.todayRes[item.id] = item.auto && !item.fixedFocus ? { focus: sg.split, why: sg.reason + extra, minutes: m, profileName: sg.profile.name }
        : { focus: item.focus, why: didLegsTxt(item) + (item.fixedFocus ? strengthWhy(item.focus, item.date) || 'Race week: strength 4× a week.' : (item.minutes ? `You added this ${m}-min session.` : 'You picked this focus in the calendar.')) + extra, minutes: m, profileName: sg.profile.name };
      if (!act) ui.todayRes[item.id].why = liftFirstNote(ui.todayRes[item.id].why, ui.todayRes[item.id].focus, keyToday);
    } else if (item.kind === 'tonal') {
      const auto = item.auto && !item.fixedFocus;
      const group = auto ? plan.strength.group : item.focus;
      const offered = Object.values(ui.todayRes).map((x) => x.pick?.id).filter(Boolean);
      const want = !act && planned.find((x) => x.item.kind === 'tonal' && !x.act)?.item === item ? gym.tonalLen() : null, tMax = want || (item.minutes ? Math.max(30, item.minutes) : rc ? sMin(45, item) : null);      // (want: how long he picked for today, on the workout: the one that's open there, not a second one)
      const alts = pickTonalList(classesFor(group), strengthDone, auto && plan.strength.light,
        { heavy: !!item.fixedFocus && group === 'Legs', skip: offered, seen: settings.tonalSeen || {}, day: today,
          ...(want ? { minMin: Math.max(12, tMax - 8), maxMin: tMax + 8 } : item.minutes ? { minMin: Math.max(28, tMax - 12), maxMin: tMax + 5 } : rc ? { minMin: 28, maxMin: tMax < 45 ? tMax + 5 : 45 } : {}) });
      const chosen = settings.tonalChoice?.[item.id] && alts.find((w) => w.id === settings.tonalChoice[item.id]);
      const pick = chosen || alts[0] || null;
      // Built by Forge with the rests in it (Korey, Dec 29 2026), or a coach's class: his choice under Lift, Home.
      const mine = gym.tonalMine(group), mins = item.minutes ? Math.max(30, item.minutes) : rc ? sMin(gym.tonalPrefs().minutes, item) : Math.max(30, gym.tonalPrefs().minutes);
      if (pick && !mine) noteTonalSeen(pick.id, today);
      const planMin = mine && auto && plan.strength.light ? Math.max(30, 5 * Math.round(mins * 0.7 / 5)) : mins;
      ui.todayRes[item.id] = { focus: group, pick, alts, mine, minutes: want || planMin, planMin, split: mine ? gym.tonalSplit(group, item) : null, light: auto && plan.strength.light, why: didLegsTxt(item) + (auto ? plan.strength.reason : item.fixedFocus ? strengthWhy(mine && group === 'Legs' ? `tn-${gym.tonalSplit(group, item)}` : group, item.date) || 'Race week: strength 4× a week.' : (item.minutes ? `You added this ${want ? item.minutes : tMax}-min ${mine ? 'session' : 'class'}.` : 'You picked this focus in the calendar.')) + (rc && !want && tMax < 45 && !item.minutes ? ` A shorter ${mine ? 'session' : 'class'} (about ${tMax} min) while the ${rc.R.short} build is in its ${T.PHASE_LABEL[rc.phase].toLowerCase()} phase — never under 30.` : '') };
      if (!act && !(auto && plan.strength.light)) ui.todayRes[item.id].why = liftFirstNote(ui.todayRes[item.id].why, group, keyToday);
    }
  }
  ui.guard = g;
  try { notePlanSnap(today, planned); } catch (e) { console.warn(e); }
  return { tc, rd, today, pl, loc, plan, planned, extra, legsDue: plan.strength.group === 'Legs' && !plan.strength.light };
}

// Remember which Tonal class Forge suggested on which day (synced), so the next days pick other classes.
function noteTonalSeen(id, day) {
  const seen = settings.tonalSeen || {};
  if (seen[id] === day) return;
  const cut = P.iso(new Date(Date.now() - 70 * 864e5));
  const kept = Object.fromEntries(Object.entries(seen).filter(([, d]) => d >= cut));
  kept[id] = day;
  settings.tonalSeen = kept; store.saveSettings(settings);
}

// Keep Forge on the Apple Watch current: CP/FTP, the run workouts, and today's calendar run first.
function syncWatch(planned) {
  const todayRun = planned.find(({ item, act }) => item.kind === 'run' && !act);
  const todayId = todayRun ? ui.todayRes[todayRun.item.id]?.ref : null;
  ui.todayRunId = todayId;
  if (ui.view === 'run') renderRunTab();
  if (!watchLink()) return;
  const runs = LIBRARY.filter((w) => w.sport === 'run');
  runs.push(RX.resolveRun(RX.CP_TEST.id));
  const tw = todayId && workoutById(todayId);
  if (tw && tw.sport === 'run' && !runs.includes(tw)) runs.unshift(tw);
  // Swims: today's from the calendar first, then the three kinds at your level (only offered at home on the phone, but
  // the watch always has them).
  const swimItem = planned.find(({ item, act }) => item.kind === 'swim' && !act);
  const swims = T.SWIM_IDS.map((id) => workoutById(id)).filter(Boolean);
  const todaySwim = swimItem ? workoutById(swimItem.item.ref) : null;
  if (todaySwim && !swims.some((w) => w.id === todaySwim.id)) swims.unshift(todaySwim);
  // Strength: today's gym workout (not done yet) with its default weights and reps.
  const gymItem = planned.find(({ item, act }) => item.kind === 'gym' && !act);
  let lift = null;
  if (gymItem) {
    const r = ui.todayRes[gymItem.item.id] || {};
    try { lift = gym.watchLiftFor({ profileId: gymItem.item.profile, split: r.focus, minutes: r.minutes }); } catch (e) { console.warn(e); }
  }
  // The next 7 days of runs and swims by date, so the watch can start today's run by itself when the phone app
  // hasn't been opened (Korey: "the watch needs to start a run without having the phone app working").
  const days = {}, swimDays = {};
  const today = P.iso();
  if (todayId && tw?.sport === 'run') days[today] = todayId;
  if (todaySwim) swimDays[today] = todaySwim.id;
  try {
    const pl = gym.planState();
    for (let i = 1; i < 7; i++) {
      const d = P.addDays(today, i);
      if (d === evDate()) continue;      // race day: the race is all there is
      for (const item of P.itemsOn(pl, d, settings.location)) {
        if (item.kind === 'run' && !days[d]) {
          const w = workoutById(item.tri ? runFor(item, null).id : item.ref);
          if (w?.sport === 'run') { days[d] = w.id; if (!runs.some((x) => x.id === w.id)) runs.push(w); }
        } else if (item.kind === 'swim' && !swimDays[d]) {
          const w = workoutById(item.ref);
          if (w) { swimDays[d] = w.id; if (!swims.some((x) => x.id === w.id)) swims.push(w); }
        }
      }
    }
  } catch (e) { console.warn(e); }
  const race = raceSpec();
  sendWatchContext(watchContext({ settings, runs, race: race?.goal && (!race.date || race.date >= today) ? raceForWatch(race) : null, todayId, swims, todaySwim: todaySwim?.id || null, lift, todayDate: today, days, swimDays }));
}


// ---------------------------------------------------------------- Run tab
// Treadmill (on the watch or this phone), Outdoor run (on the watch: GPS + Stryd, phone can stay home) and Free run.
// Treadmill/Outdoor list today's run first, then "just run" (zones only), then every run workout.
const FREE_RUN = { id: 'r-free', sport: 'run', free: true, name: 'Free run', cat: 'Endurance', desc: 'No plan — live power zones, heart rate and pace.',
  steps: [{ d: 3 * 3600, p: 0.7, label: 'Free run' }] };
const RUN_ZONES = [['Easy', 0, 0.8], ['Moderate', 0.8, 0.9], ['Threshold', 0.9, 1], ['Interval', 1, 1.15], ['Repetition', 1.15, 1.3]];
const runZone = (pct) => RUN_ZONES.find(([, lo, hi], i) => pct < hi || i === RUN_ZONES.length - 1)[0];
const onWatch = () => watchLink();

// ---------------------------------------------------------------- run CP, kept current from training (js/runcp.js)
// Korey's Stryd CP only moves after near-maximal efforts, so Forge keeps track itself: a CP test / hard efforts measure
// it, a long steady effort proves a floor, and between those his hard runs do when watts, heart rate and effort (1–10)
// agree (js/cpsignal.js: +2%, at most every 4 weeks). Heart rate alone only asks for a test. Forge only SUGGESTS: the Run tab card says "Forge thinks your CP is now X W" with Use it / Not now (like FTP),
// and a one-time toast points there. Accepted changes can be undone and go to Progress.
// Data: each Stryd run on Strava (relay app-8 `/strava/streams`, read once, kept per run) and each watch run's own record.
const RUNPW = 'forge.runpw.v2', RUNCP = 'forge.runcp.v2';
// An earlier test build kept these elsewhere (and could change CP by itself): start clean.
try { localStorage.removeItem('forge.runpw.v1'); if (settings.cyc?.runCp) delete settings.cyc.runCp; } catch {}
const runPwStore = () => { try { return JSON.parse(localStorage.getItem(RUNPW)) || {}; } catch { return {}; } };
function saveRunPw(m) {
  const cut = Date.now() - 130 * 864e5;
  const keep = Object.fromEntries(Object.entries(m).filter(([, x]) => x.at >= cut));
  try { localStorage.setItem(RUNPW, JSON.stringify(keep)); } catch {}
}
// This device's run-CP bookkeeping (not synced: CP itself syncs, and a CP that arrives from elsewhere counts as yours).
// Cached in memory, dropped when another tab of Forge saves it, so one tab can't write a stale copy over the other's.
let runCpMem = null;
const runCpState = () => (runCpMem ||= (() => { try { return JSON.parse(localStorage.getItem(RUNCP)) || { log: [] }; } catch { return { log: [] }; } })());
const setRunCp = (st) => { runCpMem = st; try { localStorage.setItem(RUNCP, JSON.stringify(st)); } catch {} };
window.addEventListener('storage', (e) => { if (e.key === RUNCP) runCpMem = null; });
// Stryd recorded it (true), something else did (false: a watch's own power is on another scale), or unknown (null).
const strydOf = (a) => (/stryd/i.test(a.summary?.device || '') ? true : a.summary?.device ? false : null);
// Is this Strava run still to be read? New ones; one that failed (up to 3 tries); a "no power" answer once more after a day.
function runPwWanted(h, now) {
  if (!h) return true;
  if (h.mmp) return settings.cp > 0 && (!h.reps || (h.reps.length > 0 && h.reps[0].v === undefined)) && now - h.at < 42 * 864e5;   // read before Forge looked at its work intervals (or their speed)
  if (h.none) return (h.tries || 1) < 2 && now - (h.noneAt || 0) > 864e5;
  return (h.fails || 0) < 3;
}
// A watch run's own record under its Strava copy ("forge-wr<at>", Strava may add the file type), and its intervals marked
// as read for speed (null = none known), so they aren't asked for again.
const wrOf = (a) => (/^forge-(wr\d+)/.exec(a.external || '') || [])[1] || null;
const speedRead = (reps) => (reps || []).map((x) => ({ ...x, v: x.v ?? null }));
async function fetchRunPower() {
  clearTimeout(ui.runPwT); ui.runPwT = null;
  if (!ui.stravaStreams || ui.runPwBusy || !navigator.onLine) { updateRunCp(); return; }
  ui.runPwBusy = true;
  let more = false;
  try {
    const have = runPwStore(), now = Date.now(), cut = now - 120 * 864e5;
    // Newest first, 8 per go (Strava allows 100 reads per 15 min; the rest come a minute later).
    const all = (strava.cached()?.activities || []).filter((a) => a.sport === 'run' && a.summary?.avgPower && (a.summary.secs || 0) >= 600
      && a.startedAt >= cut && !strava.isOwn(a) && strydOf(a) !== false && runPwWanted(have['s' + a.stravaId], now)).sort((a, b) => b.startedAt - a.startedAt);
    // The watch's own runs are known from its record; one from before the interval speeds were kept is read back from the
    // file Forge sent to Strava.
    const mine = (strava.cached()?.activities || []).filter((a) => have[wrOf(a)]?.mmp && runPwWanted(have[wrOf(a)], now));
    const want = [...mine, ...all].slice(0, 8);
    let failed = false;
    for (const a of want) {
      const own = wrOf(a), k = own || 's' + a.stravaId, h = have[k];
      try {
        const j = await strava.streams(settings, a.stravaId);
        if (own) { const f = j.watts?.length ? RCP.runFacts(j, settings.cp) : null; have[k] = { ...h, reps: speedRead(f?.reps?.length ? f.reps : h.reps) }; continue; }
        have[k] = j.watts?.length ? { at: a.startedAt, name: a.name || '', secs: a.summary.secs, stryd: strydOf(a), ...RCP.runFacts(j, settings.cp) }
          : h?.mmp ? { ...h, reps: speedRead(h.reps) } : { at: a.startedAt, none: true, noneAt: now, tries: (h?.tries || 0) + 1 };
        if (have[k].reps) have[k].reps = speedRead(have[k].reps);
      } catch (e) {
        // Stop for now. Only Strava refusing this one activity counts against it (3 strikes, then retried once a day
        // later) — no connection, a rate limit or a server hiccup says nothing about the run (offshore Wi-Fi drops).
        console.warn('run power', e);
        const m = /streams failed \((\d{3})\)/.exec(e.message || ''), code = m && +m[1];
        if (e.status === 502 && code >= 400 && code < 500 && code !== 401 && code !== 429) {
          // that run only: struck (a day-later retry that fails again is final), and the others still get read
          if (h?.mmp) { h.reps = speedRead(h.reps); continue; }   // keep what it already gave
          have[k] = h?.none ? { at: a.startedAt, none: true, noneAt: now, tries: 2 }
            : (h?.fails || 0) + 1 >= 3 ? { at: a.startedAt, none: true, noneAt: now, tries: 1 } : { at: a.startedAt, fails: (h?.fails || 0) + 1 };
          continue;
        }
        failed = true; break;
      }
    }
    saveRunPw(have);
    more = !failed && mine.length + all.length > want.length;
  } finally { ui.runPwBusy = false; }
  if (more) ui.runPwT = setTimeout(fetchRunPower, 60e3);
  updateRunCp();
}
// A watch run's own record (second by second from the watch, power from the Stryd) counts too — it's there even when
// Strava's copy isn't.
function noteTrackFacts(x) {
  if (!x?.rows?.length || x.at == null) return;
  const f = RCP.trackFacts(x.rows, settings.cp);
  if (!Object.keys(f.mmp).length) return;
  const have = runPwStore();
  have['wr' + Math.round(x.at)] = { at: x.start || x.at, runAt: x.at, name: '', secs: x.rows[x.rows.length - 1][0], stryd: true, ...f };
  saveRunPw(have); triCache.at = 0; updateRunCp();
}
// ---------------------------------------------------------------- runs that move on (js/runpush.js)
// What a run's work intervals cost (settled heart rate, not the whole-run average), by its start time. null = no
// intervals of 4 min+ with heart rate.
function repsAt(at, store = runPwStore()) {
  const x = Object.values(store).filter((r) => r.reps?.length && Math.abs(r.at - at) < 30 * 60e3).sort((a, b) => b.reps.length - a.reps.length)[0];
  return x ? RP.roomOf(x.reps, { cp: settings.cp, hrMax: hrBounds().max, own: CPS.ownUsual(Object.values(store), { before: x.at - 36e5, cp: settings.cp }) }) : null;
}
// CP's own history, synced with the settings so every device keeps the same limits: newest first,
// { at, from, to, method: 'runs' | 'test' | 'floor' | 'you', carry?, undone? }.
const cpLog = () => (Array.isArray(cyc().cpLog) ? cyc().cpLog : []);
function noteCp(from, to, method, more = {}) { cyc().cpLog = [{ at: Date.now(), from, to, method, ...more }, ...cpLog()].slice(0, 20); }
// When it last changed, when it last went up, when runs alone raised it, and the steps carried over that change.
function cpChanges() {
  const c = CPS.changesOf(cpLog(), settings.cp); if (c) return c;
  // From before that log was kept: the fitness record, up to the log's first line when that one was undone.
  const L = cpLog(), first = L[L.length - 1], log = (settings.fitLog || []).filter((x) => !(first?.undone && first.from === settings.cp) || x.at < first.at); let since = 0, up = 0, start = 0;
  for (let i = 1; i < log.length; i++) if (log[i].cp !== log[i - 1].cp) { since = log[i].at; start = log[i].carry || 0; if (log[i].cp > log[i - 1].cp) up = log[i].at; }
  return { since, up, raised: 0, start };
}
// The steps his last quality runs have earned. They start again when CP changes: that already moves every target.
function runStepNow() {
  const { since, start } = cpChanges(), store = runPwStore();
  // The room is worked out again from the run itself when it's here: a kept one may be from before his own usual was used.
  return RP.runStep(fbState(), { since, start, mode: pushSetting(), numbers: HW.numbersOf, room: (e) => { const r = repsAt(e.at, store); return r ? r.room : e.room ?? null; } });
}
// What his hard runs say about CP: watts, heart rate and effort together (js/cpsignal.js).
function runSigNow(trend = null) {
  const rc = raceCtx(), { since, up, raised } = cpChanges(), store = runPwStore(), st = runCpState(), proven = Math.max(st.provenAt || 0, cyc().cpProven || 0), raced = (settings.runLog || []).filter((r) => r.race && !r.race.rehearsal);
  const fb = fbState().filter((e) => e.sport === 'run').slice(-40).map((e) => { // Fell short = stopped early, turned down, or mostly under the watts. Heart-rate drift isn't that.
    return { ...e, how: HW.numbersOf({ ...e, room: null, reVs: null, drift: null }).how, race: raced.some((x) => Math.abs(x.start - e.at) < 30 * 60e3) }; });
  return CPS.runSignal({ runs: Object.values(store).filter((r) => r.reps?.length && r.stryd !== false), fb, cp: settings.cp, since, proven, lastUp: up, raised, summed: CPS.summedUp(cpLog().length ? cpLog() : st.log, proven), trend, hold: rc.weeksToGo != null && rc.weeksToGo >= -1 / 7 && /^(taper|race)$/.test(rc.phase || '') });
}
function runTestDue() {
  const st = runCpState(), runs = runCpRuns(), store = runPwStore();
  const tests = [...runs.filter((r) => RP.isCpTest(r.name)).map((r) => r.at), ...(st.log || []).filter((l) => l.method === 'test' && !l.undone).map((l) => l.at)];
  const seen = [], rooms = [];
  for (const x of Object.values(store).filter((r) => r.reps?.length).sort((a, b) => b.at - a.at)) {
    if (seen.some((t) => Math.abs(t - x.at) < 30 * 60e3)) continue;
    seen.push(x.at);
    const r = repsAt(x.at, store); if (r) rooms.push({ at: x.at, ...r });
  }
  const rc = raceCtx();
  return RP.testDue({ tests, rooms, phase: rc.weeksToGo != null && rc.weeksToGo >= -1 / 7 ? rc.phase : null, signal: ui.runSig || null, trend: ui.runCpRes?.trend || null });
}
// The runs as the estimate wants them; a watch run's name is looked up now (its record can arrive before the result).
function runCpRuns() {
  const log = settings.runLog || [];
  return Object.entries(runPwStore()).filter(([, x]) => !x.none && x.mmp).map(([id, x]) => {
    if (id.startsWith('wr') && !x.name) { const r = log.find((y) => Math.round(y.at) === Math.round(x.runAt ?? +id.slice(2))); if (r) return { id, ...x, name: r.wk?.name || r.name || '', ...(r.cut ? { cut: true } : {}) }; }
    return { id, ...x };
  });
}
// Works out the estimate and keeps the bookkeeping (running effectiveness, W′, where it started) on this device only —
// CP itself changes only when you tap "Use it".
function updateRunCp() {
  // CP changed some other way (another device's settings sync, an old link): that's a CP you set — the new base.
  const st0 = runCpState();
  if (st0.cpSeen != null && st0.cpSeen !== settings.cp) runCpSetByYou(st0.cpSeen, true);
  const st = runCpState(); st.cpSeen = settings.cp;
  const est = RCP.estimateCp(runCpRuns(), { ...st, cp: settings.cp }, { kg: settings.weight || 80 });
  // A test that says CP is right is proof too: what came before it is settled.
  if (est.method === 'test' && est.confidence >= 0.9 && !est.ready && !est.waitUntil && est.evidenceAt > (cyc().cpProven || 0)) { cyc().cpProven = est.evidenceAt; saveCyc(); }
  const sig = ui.runSig = runSigNow(est.trend);
  const res = CPS.withSignal(est, sig, settings.cp);
  ui.runCpRes = res;
  if (res.anchor) st.anchor = res.anchor;
  if (res.re) st.re = res.re;
  if (res.tau && res.method === 'test') st.tau = res.tau;
  st.checkedAt = Date.now();
  const show = RCP.shouldSuggest(st, res, settings.cp), now = Date.now();
  // A nudge for a new suggestion (the card on the Run tab has the details) — not again for a number within 2% of the
  // last one told, unless 2 weeks have passed.
  const told = st.toldCp != null && Math.abs(res.cp - st.toldCp) < Math.max(2, settings.cp * 0.02) && now - (st.toldAt || 0) < 14 * 864e5;
  if (show && !told) st.toldCp = res.cp, st.toldAt = now;
  setRunCp(st);                                   // this device only: nothing pushed, so it can't overwrite newer settings
  if (show && !told) {
    toast(`Run CP check: Forge thinks ${res.cp} W (now ${settings.cp})`, { label: 'Review', fn: () => { openTab('run'); setTimeout(() => $('#run-cp')?.scrollIntoView({ block: 'center' }), 50); } });
  }
  if ($('#view-run')?.classList.contains('active')) renderRunTab();
}
function acceptRunCp() {
  const res = ui.runCpRes, st = runCpState();
  if (!RCP.shouldSuggest(st, res, settings.cp)) return;
  const next = RCP.acceptEstimate(st, res, settings.cp);
  if (!next) return;
  const step = runStepNow();
  // Raised by the runs themselves: the steps they had earned carry on from the new number.
  // (After a test or an all-out effort too: without them a higher CP gave a shorter run at fewer watts than the last one.)
  noteCp(settings.cp, res.cp, res.method, res.change > 0 ? { carry: CPS.carryStep(step.v, res.change / settings.cp, pushSetting(), res.method === 'runs' ? 1 : 0), ...(res.goal && res.evidenceAt ? { rest: (res.evidenceFrom || res.evidenceAt) - 1 } : {}) } : {});   // rest: only part of what a test showed, the efforts since then still count
  const before = { ftp: settings.ftp, cp: settings.cp };
  setRunCp({ ...next, cpSeen: res.cp }); settings.cp = res.cp;
  noteFitness(before); triCache.at = 0; saveCyc(); fillSettings();
  const at = next.log[0].at;
  toast(`Run CP ${before.cp} → ${settings.cp} W`, { label: 'Undo', fn: () => undoRunCp(at) });
  updateRunCp(); renderToday();
  if ($('#view-run')?.classList.contains('active')) renderRunTab();
}
function dismissRunCp() {
  const res = ui.runCpRes; if (!res) return;
  setRunCp({ ...runCpState(), dismiss: { cp: res.cp, at: Date.now() } }); renderRunTab();
}
// Undo one accepted change (the toast's Undo is tied to that change, so a second tap can't undo an older one too).
function undoRunCp(at) {
  const st = runCpState(), last = at ?? (st.log || []).find((l) => !l.undone && l.method !== 'you')?.at;
  const u = last != null && RCP.undoChange(st, last, settings.cp);
  if (!u) return;
  const before = { ftp: settings.ftp, cp: settings.cp };
  setRunCp({ ...u.state, cpSeen: u.cp }); settings.cp = u.cp;
  // Its line in the log is struck out: the runs, the steps and the limits are what they were before it.
  cyc().cpLog = cpLog().map((l, i, a) => (i === a.findIndex((y) => !y.undone && y.to === before.cp && y.from === u.cp) ? { ...l, undone: Date.now() } : l));
  noteFitness(before); triCache.at = 0; saveCyc(); fillSettings();
  toast(`Run CP back to ${settings.cp} W`);
  updateRunCp(); renderToday(); renderRunTab();
}
// Set by hand (Settings, ?cp=): that's the new base; the next estimate measures from today's runs.
// synced: it came with another device's settings, which say what changed it (cyc.cpLog); otherwise it goes into that log.
function runCpSetByYou(from, synced = false) {
  const c = synced ? cpLog().find((l) => !l.undone && l.to === settings.cp) : null, next = RCP.setByYou(runCpState(), from, settings.cp, ui.runCpRes);
  if (c) { Object.assign(next.log[0], { method: c.method, at: c.at, from: c.from }); next.since = c.rest || c.at; if (c.rest) next.capAt = c.at; }
  else if (synced && cpLog().some((l) => l.undone && l.from === settings.cp)) { next.log.shift(); next.since = cpChanges().since; }   // taken back on the other device: nothing new to note
  else noteCp(from, settings.cp, 'you');
  setRunCp({ ...next, cpSeen: settings.cp });
}
const fmtRace = (t) => (t >= 3600 ? `${Math.floor(t / 3600)}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`);
const runCpHow = (m, conf) => (m === 'test' ? (conf >= 0.9 ? 'from your CP test' : 'from your hard efforts') : m === 'runs' ? 'from your hard runs' : m === 'hr' ? 'from heart rate vs power on your runs'
  : m === 'floor' ? 'from a long steady effort' : m === 'you' ? 'set by you' : '');
// Where his hard runs stand on moving CP: the three readings, side by side.
function runSigBox(s) {
  if (!s) return '';
  const day = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }), ok = s.list.filter((x) => !x.miss), av = (k) => ok.reduce((t, x) => t + x[k], 0) / ok.length;
  const rows = ok.length ? [['Watts', `${Math.round(av('pct') * 100)}% of CP`, s.miss ? `${s.miss} fell short` : 'all on target', !s.miss],
    ['Effort', s.rpe == null ? '–' : `${s.rpe} of 10`, s.rpe == null ? 'rate runs 1 to 10' : `${Math.round((av('rpe') - s.effort) * 10) / 10} is right for that`, s.rpe != null && s.effort <= CPS.RULE.effort],
    ['Heart rate', s.hr == null ? '–' : Math.abs(s.hr) < 0.5 ? 'At' : `${Math.round(Math.abs(s.hr))} beat${Math.round(Math.abs(s.hr)) === 1 ? '' : 's'} ${s.hr < 0 ? 'under' : 'over'}`, s.hr == null ? (s.usual ? 'not enough of it' : 'learning your usual') : 'your usual', s.hr != null && s.hr <= CPS.RULE.hr]] : [];
  const left = Math.max(0, s.need - s.n), foot = s.dir === 'tired' ? esc(s.why) : s.wait ? `They say it’s higher. Your CP went up less than 4 weeks ago, so Forge looks again on ${day(s.wait)}.`
    : !s.list.length ? 'No runs with 15 minutes or more right around CP in the last 4 weeks (since it was last set or tested). Until there are, a CP test is what moves it.'
    : left ? `${s.n} hard run${s.n === 1 ? '' : 's'} near CP in the last 4 weeks; ${left} more to go. When watts, effort and heart rate all agree, Forge suggests 2% more.` : `From ${s.n} hard runs near CP in the last 4 weeks. When all three agree, Forge suggests 2% more.`;
  return `<div class="cp-sig" id="cp-sig"><h3 class="lib-h">Is it time to go up?</h3>${rows.length ? `<dl>${rows.map(([k, v, w, good]) => `<div class="${good ? 'on' : ''}"><dt>${k}</dt><dd>${v}</dd><dd class="fine">${w}</dd></div>`).join('')}</dl>` : ''}<p class="fine">${foot}</p></div>`;
}
function runCpCard() {
  const res = ui.runCpRes, st = runCpState(), cp = settings.cp;
  const log = (st.log || []).slice(0, 4);
  const last = log.find((l) => l.method !== 'you' && !l.undone && l.to === cp && Date.now() - l.at < 14 * 864e5);
  const dt = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
  const sugg = RCP.shouldSuggest(st, res, cp);
  const have = res?.runs > 0;
  let due = have && !sugg ? runTestDue() : null;
  if (due && !due.strong && ui.runSig?.wait) due = null;   // it just went up: no routine reminder beside that
  const status = sugg ? ''
    : !have && !navigator.onLine ? 'Offline — Forge checks your runs when you’re back online.'
    : ui.stravaConnected === false && !have ? 'Connect Strava (Settings) so Forge can check your CP from your Stryd runs.'
    : !settings.relayUrl && !have ? 'Connect Strava (Settings) so Forge can check your CP from your Stryd runs.'
    : ui.stravaConnected === undefined && !have ? (ui.stravaStatusFailed ? 'Couldn’t reach Strava just now — Forge checks your runs again next time.' : 'Checking your runs…') 
    : ui.stravaConnected && !ui.stravaStreams && !have ? 'Your relay needs its update (Cloudflare → forge-relay, version app-8) before Forge can read your runs’ power.'
    : !res ? 'Checking your runs…'
    : res.waitUntil ? `Your test showed about ${res.goal || res.cp} W. CP goes up 5% at a time; the next step comes on ${dt(res.waitUntil)}.`
    : res.near ? `Your CP looks right: your test showed ${res.near} W, and one test is only good to 2 or 3%.`
    : res.need ? res.need
    : res.ready && st.dismiss ? `You turned down ${st.dismiss.cp} W on ${dt(st.dismiss.at)} — Forge asks again if the estimate moves or after 2 weeks.`
    : res.method === 'hr' && res.trend?.real ? (res.trend.pct > 0 ? `Your easy runs make ${Math.round(res.trend.pct * 100)}% more power at the same heart rate than when this CP was set. Heart rate alone doesn’t move it: your hard runs have to agree, or a test.` : `Your easy runs make ${Math.round(-res.trend.pct * 100)}% less power at the same heart rate than when this CP was set. Heat, tiredness or time off do that too, so your CP stays unless your hard runs fall short.`)
    : res.method === 'hr' ? 'Your CP looks right.'
    : res.method ? `Your CP looks right — ${res.basis}.`
    : 'Your CP looks right.';
  const up = sugg && res.change > 0;
  const kg = settings.weight || 80, re = res?.re || st.re;
  const preds = re ? RCP.RACES.map(([k, n, m]) => { const p = RCP.predict(m, { cp, tau: st.tau || 60, re, kg }); return p ? `<div><b style="display:block;font-size:20px">${fmtRace(p.secs)}</b><span class="fine">${n} · ${p.watts} W</span></div>` : ''; }).join('') : '';
  return `<div class="card" id="run-cp" style="text-align:left"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b style="font-size:18px">Run CP · ${cp} W</b>${last ? `<button class="chip" id="cp-undo" data-at="${last.at}">Undo change</button>` : ''}</div>
    ${sugg ? `<div class="callout ftp-ai" style="margin-top:8px"><div class="ftp-ai-h">${up ? '▲' : '▼'} Forge thinks your CP is now <b>${res.cp} W</b> <span class="mute">(${up ? '+' : ''}${res.change} from ${cp})</span></div>
      <div class="sub">Why: ${esc(res.basis)}. ${res.goal ? `That shows about ${res.goal} W; it goes up 5% at a time, the rest in two weeks. ` : ''}${up ? 'Run targets will rise to match.' : 'Run targets will ease to match.'}</div>
      <div class="btnrow" style="margin-top:10px"><button class="btn primary" id="cp-ok">Use ${res.cp} W</button><button class="btn ghost" id="cp-no">Not now</button></div></div>` : ''}
    ${due ? `<div class="callout ftp-ai" id="cp-due" style="margin-top:8px"><div class="ftp-ai-h">${due.strong ? 'Your runs may be too easy — test your CP' : 'Time for a CP test'}</div>
      <div class="sub">${esc(due.why)} Do it in place of your next intervals or race-pace run, on a day your legs are fresh (about 50 min). Skip it if anything hurts or you’re ill.</div>
      <div class="btnrow" style="margin-top:10px"><button class="btn primary" id="cp-test">Set up the CP test</button></div></div>` : ''}
    ${have && !sugg ? runSigBox(ui.runSig) : ''}
    ${status && !((due?.strong || ui.runSig?.dir === 'tired') && /^Your CP looks right/.test(status)) && !(res?.need && ui.runSig?.list.length) ? `<p class="fine" style="text-align:left">${esc(status)}${have ? ` From ${res.withPower} run${res.withPower === 1 ? '' : 's'} with Stryd power in the last 4 months${res.stale ? ' — none in 3 weeks' : ''}.` : ''}</p>` : ''}
    ${log.length ? `<div class="fine" style="margin-top:6px;text-align:left">${log.map((l) => `${dt(l.at)}: ${l.from} → ${l.to} W · ${runCpHow(l.method, l.method === 'test' ? 0.8 : 0)}${l.undone ? ' (undone)' : ''}`).join('<br>')}</div>` : ''}
    ${preds ? `<h3 class="lib-h" style="margin-top:12px">Race times at this CP</h3><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px 16px">${preds}</div><p class="fine" style="text-align:left">From your CP, weight (${Math.round(kg * LB)} lb) and how far each watt takes you on your runs. Flat course, a good day.</p>` : ''}</div>`;
}
function renderRunTab() {
  const el = $('#run-info');
  if (!el) return;
  const cp = settings.cp;
  $('#rm-tread').textContent = onWatch() ? 'On your Apple Watch or this phone' : 'On this phone with your Stryd';
  $('#rm-out').textContent = onWatch() ? 'On your Apple Watch · GPS + Stryd' : 'Needs Forge on Apple Watch — or use this phone with your Stryd';
  const tw = ui.todayRunId && workoutById(ui.todayRunId);
  el.innerHTML = `
    ${tw ? `<h3 class="lib-h">Today</h3><button class="card wcard" data-run-today><div class="row1"><span class="tag">${tw.cat} · ${ui.todaySlot?.run && ui.todayRes[ui.todaySlot.run.itemId]?.swapped ? 'changed by you' : 'from your calendar'}</span><span class="meta">${fmtDur(compile(tw, 1).total)}</span></div><div class="name">${tw.name}</div>${profileHtml(tw)}</button>` : ''}
    <div class="card wk-pick" id="run-pick"></div>
    <div class="run-zones">${RUN_ZONES.map(([n, lo, hi]) => `<div style="border-top-color:${zoneColor(lo + 0.001, 'run')}"><b>${n}</b>${!lo ? `<${Math.round(hi * cp)}` : hi >= 1.3 ? `${Math.round(lo * cp)}+` : `${Math.round(lo * cp)}–${Math.round(hi * cp)}`} W</div>`).join('')}</div>
    <p class="fine">Zones from your CP of <b>${cp} W</b>. Runs on the watch save to Apple Health.</p>
    ${runCpCard()}`;
  $('[data-run-today]', el)?.addEventListener('click', () => chooseWhere(tw, null));
  $('#cp-undo', el)?.addEventListener('click', (e) => undoRunCp(+e.currentTarget.dataset.at));
  $('#cp-test', el)?.addEventListener('click', () => chooseWhere(RX.resolveRun(RX.CP_TEST.id), null));
  $('#cp-ok', el)?.addEventListener('click', acceptRunCp);
  $('#cp-no', el)?.addEventListener('click', dismissRunCp);
  renderPicker('run', $('#run-pick', el));
}

// ---------------------------------------------------------------- change / suggest a workout (Bike + Run tabs)
// Pick a type — Endurance, Tempo, Sweet Spot, Threshold, VO2 — and a length; three options
// (Productive first, then Easier and Harder; recent feedback can lead with the easier or harder one). Tap one to open
// it, or "Use for today" to swap it in for today's planned ride / run (settings.todaySwap, today only; undo anytime).
const PICK_LEN = { bike: [45, 60, 75, 90, 120], run: RX.LENGTHS };
const BIKE_ZONE = { endurance: 'Endurance', tempo: 'Tempo', sweetspot: 'Sweet Spot', threshold: 'Threshold', vo2: 'VO2 Max' };
function pickOptions(sport, type, min) {
  const bias = T.feedbackBias(fbState())[sport] || 0;
  if (sport === 'run') return RX.runOptions(type, min, bias).map((w) => ({ label: w.variant, w }));
  const z = BIKE_ZONE[type];
  const kinds = bias <= -0.75 ? ['achievable', 'productive', 'stretch'] : bias >= 0.75 ? ['stretch', 'productive', 'achievable'] : ['productive', 'achievable', 'stretch'];
  const name = { achievable: 'Easier', productive: 'Productive', stretch: 'Harder' };
  // Below level 2 the generator makes token workouts (e.g. VO2 1×1 min), so the picker starts at level 2.
  const sig = (w) => JSON.stringify(w.steps.map((x) => [x.d, x.p, x.p2]));
  return kinds.map((k) => ({ label: name[k], w: C.generate(z, Math.max(2, C.recommendLevel(cyc().levels, z, k)), min) }))
    .filter((o, i, all) => all.findIndex((x) => sig(x.w) === sig(o.w)) === i);
}
function pickTypeOf(w) {
  const c = `${w?.cat || ''} ${w?.name || ''}`.toLowerCase();
  return /vo2|interval/.test(c) ? 'vo2' : /threshold/.test(c) ? 'threshold' : /sweet/.test(c) ? 'sweetspot' : /tempo|race power|run power|brick/.test(c) ? 'tempo' : 'endurance';
}
function renderPicker(sport, el) {
  if (!el) return;
  const slot = ui.todaySlot?.[sport];
  const res = slot && ui.todayRes[slot.itemId];
  const cur = res && workoutById(res.ref);
  const what = sport === 'bike' ? 'ride' : 'run';
  ui.pick ||= {};
  // Starts on today's workout's type and length; remembered once today's plan is known or a chip is tapped.
  const st = ui.pick[sport] || (() => {
    const lens = PICK_LEN[sport], mins = cur ? compile(cur, 1).total / 60 : sport === 'bike' ? 60 : 45;
    return { type: cur ? pickTypeOf(cur) : 'endurance', min: lens.reduce((a, b) => (Math.abs(b - mins) < Math.abs(a - mins) ? b : a)) };
  })();
  if (ui.todaySlot) ui.pick[sport] = st;
  const opts = pickOptions(sport, st.type, st.min);
  const ref = sport === 'bike' ? settings.ftp : settings.cp;
  // A hard option on a day the guard wouldn't clear one: say so on the card (the choice stays yours) — also when
  // nothing of this sport is left to do today.
  let g = ui.guard;
  if (!g) { try { g = guardCtx(tonal.cachedReadiness()?.readiness || null); } catch (e) { console.warn(e); } }
  const gchk = g && GD.check({ ...g, kind: 'int', sport });
  const heads = (w) => (gchk && gchk.act !== 'ok' && GD.classify(plannedShape(w), g.ref).int ? `<div class="fine wp-guard">Heads-up for today: ${esc(gchk.why)}</div>` : '');
  el.innerHTML = `
    <div class="k">${slot ? `Change today’s ${what}` : `Suggest a ${what}`}</div>
    ${cur ? `<div class="wp-now">${res.swapped ? `Today: <b>${esc(cur.name)}</b> — you changed it. <button class="linkbtn" data-wp-undo>Back to the plan</button>` : `Today’s plan: <b>${esc(cur.name)}</b>`}</div>` : ''}
    <div class="chips" data-wp-type>${RX.TYPES.map(([k, n]) => `<button class="chip ${k === st.type ? 'on' : ''}" data-t="${k}">${n}</button>`).join('')}</div>
    <div class="chips" data-wp-min>${PICK_LEN[sport].map((m) => `<button class="chip ${m === st.min ? 'on' : ''}" data-m="${m}">${m} min</button>`).join('')}</div>
    ${st.type === 'sweetspot' ? `<div class="fine">Sweet Spot = ${sport === 'bike' ? '88–94% FTP' : '88–92% CP'}: hard enough to lift threshold, easy enough to do a lot of it.</div>` : ''}
    <div class="wp-out">${opts.map(({ label, w }) => `<div class="card wcard gen" role="button" tabindex="0" data-wp-open="${w.id}">
      <div class="row1"><span class="tag">${label}</span><span class="meta">${w.level ? `Lvl ${w.level.toFixed(1)} · ` : ''}${fmtDur(compile(w, 1).total)} · ${plannedLoad(w, ref).TSS} ${sport === 'run' ? 'RSS' : 'TSS'}</span></div>
      <div class="name">${esc(w.name)}</div>${profileHtml(w)}${heads(w)}
      ${slot ? `<button class="btn small" data-wp-use="${w.id}">${res?.ref === w.id ? '✓ Today’s ' + what : 'Use for today'}</button>` : ''}</div>`).join('')}</div>`;
  el.onclick = (e) => {
    const t = e.target.closest('[data-t]'), m = e.target.closest('[data-m]');
    if (t) { st.type = t.dataset.t; ui.pick[sport] = st; renderPicker(sport, el); return; }
    if (m) { st.min = +m.dataset.m; ui.pick[sport] = st; renderPicker(sport, el); return; }
    if (e.target.closest('[data-wp-undo]')) { setSwap(sport, null); return; }
    const u = e.target.closest('[data-wp-use]');
    if (u) { setSwap(sport, u.dataset.wpUse); return; }
    const o = e.target.closest('[data-wp-open]');
    if (o) { const w = workoutById(o.dataset.wpOpen); if (sport === 'run') chooseWhere(w, null); else openWorkout(w); }
  };
}
function setSwap(sport, id) {
  const today = P.iso();
  const sw = settings.todaySwap?.date === today ? { ...settings.todaySwap } : { date: today };
  if (id) sw[sport] = id; else delete sw[sport];
  if (sw.fill?.[sport]) sw.fill = { ...sw.fill, [sport]: false };
  sw.at = Date.now();   // newest change wins when another device's swap is synced in (sync.mergeShared)
  settings.todaySwap = sw; saveCyc();
  renderToday(); renderCycCard(); renderRunTab();
  toast(id ? `Today’s ${sport === 'bike' ? 'ride' : 'run'} is now “${workoutById(id)?.name}”.` : 'Back to the planned workout.');
}

$('#view-run').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mode]'); if (!b) return;
  if (b.dataset.mode === 'free') chooseWhere(null, null);
  else runPicker(b.dataset.mode);
});

function runPicker(mode) {
  const tw = ui.todayRunId && workoutById(ui.todayRunId);
  const runs = LIBRARY.filter((w) => w.sport === 'run' && w.id !== tw?.id);
  const card = (w, tag) => `<button class="card wcard" data-run="${w.id}"><div class="row1"><span class="tag">${tag || w.cat}</span><span class="meta">${fmtDur(compile(w, 1).total)} · ${plannedLoad(w, settings.cp).TSS} RSS</span></div><div class="name">${w.name}</div>${profileHtml(w)}</button>`;
  sheet(`<h2>${mode === 'outdoor' ? 'Outdoor run' : 'Treadmill'}</h2>
    <div class="run-pick">
      ${tw ? card(tw, `Today · ${tw.cat}`) : ''}
      <button class="card wcard" data-run="${FREE_RUN.id}"><div class="row1"><span class="tag">No plan</span></div><div class="name">Just run</div><div class="meta">Live power zones, heart rate and pace</div></button>
      <h3 class="lib-h">Workouts</h3>
      ${runs.map((w) => card(w)).join('')}
    </div>
    <button class="btn ghost" data-close style="width:100%">Cancel</button>`, (body) => {
    body.onclick = (e) => { const c = e.target.closest('[data-run]'); if (c) chooseWhere(workoutById(c.dataset.run), mode); };
  });
}

// Where the run happens. Outdoor → the watch. Treadmill → watch or phone. From Today / Free run → all three.
function chooseWhere(w, mode) {
  const free = !w || w.free;
  const name = free ? 'Free run' : w.name;
  if (!onWatch()) { closeSheet(); openWorkout(free ? FREE_RUN : w); return; }
  if (mode === 'outdoor') { goWatch(w, true); return; }
  const opts = [
    mode ? null : ['watch-out', 'Outdoor · Apple Watch', 'GPS + Stryd. Leave the phone at home if you like.'],
    ['watch-in', mode ? 'On my Apple Watch' : 'Treadmill · Apple Watch', 'Stryd pace and power on your wrist.'],
    ['phone', mode ? 'On this phone' : 'Treadmill · this phone', 'Big numbers on the phone; Stryd connects to the phone.'],
  ].filter(Boolean);
  sheet(`<h2>${name}</h2><p class="desc">${free ? 'Live power zones, heart rate and pace.' : `${fmtDur(compile(w, 1).total)} · ${w.cat}`}</p>
    <div class="run-where">${opts.map(([k, t, sub]) => `<button class="btn ${k === settings.runOn ? 'primary' : ''}" data-where="${k}">${t}<span>${sub}</span></button>`).join('')}</div>
    <button class="btn ghost" data-close style="width:100%">Cancel</button>`, (body) => {
    body.querySelectorAll('[data-where]').forEach((b) => (b.onclick = () => {
      const k = b.dataset.where;
      if (k !== 'watch-out') { settings.runOn = k; store.saveSettings(settings); }
      if (k === 'phone') { closeSheet(); openWorkout(free ? FREE_RUN : w); }
      else goWatch(free ? null : w, k === 'watch-out');
    }));
  });
}

async function goWatch(w, outdoor) {
  closeSheet();
  try {
    await startWatchRun({ workout: w && !w.free ? w : null, outdoor, cp: settings.cp });
    ui.watchRunW = w && !w.free ? w : null;
    toast(`Starting on your watch — ${w && !w.free ? w.name : 'free run'}${outdoor ? ' (outdoor)' : ' (treadmill)'}`);
    openTab('run'); ui.liveShown = true;
    showRunLive({ name: w && !w.free ? w.name : 'Free run', waiting: true });
  } catch (e) {
    const msg = e.message || '';
    // Apple won't launch a watch app while the watch is locked (or waiting for its passcode after a restart/update).
    if (/locked|passcode/i.test(msg)) {
      sheet(`<h2>Unlock your Apple Watch</h2>
        <p class="desc">Your watch is locked, so iPhone can't open Forge on it. Put it on your wrist, enter the watch passcode (or unlock it from this iPhone), then tap Try again.</p>
        <p class="fine">If it still fails: on the watch, open Forge once by hand, then come back and tap Try again.</p>
        <button class="btn primary" style="width:100%;margin-bottom:8px" data-retry>Try again</button>
        <button class="btn" style="width:100%;margin-bottom:8px" data-phone>Run on this phone instead</button>
        <button class="btn ghost" data-close style="width:100%">Cancel</button>`, (body) => {
        $('[data-retry]', body).onclick = () => goWatch(w, outdoor);
        $('[data-phone]', body).onclick = () => { closeSheet(); openWorkout(w && !w.free ? w : FREE_RUN); };
      });
      return;
    }
    toast(msg || 'Couldn’t start the watch');
  }
}

// Live numbers from a run on the watch, on the Run tab (and a toast when it ends).
let runLiveT;
// The run's steps under the live numbers — the one the watch is on lit with its time left (m.si / m.left), done ones
// faded. Uses the workout the phone sent; a run started from the watch itself is found by name.
function runLiveSteps(el, m) {
  const box = el.querySelector('.rl-steps'), pic = el.querySelector('.rl-stones');
  const w = [ui.watchRunW, ...LIBRARY.filter((x) => x.sport === 'run')].find((x) => x && x.name === m.name);
  if (!w || m.waiting || m.si == null) { if (!m.waiting) { box.hidden = true; pic.innerHTML = ''; ui.rlAt = -1; } if (m.waiting && w) ui.rlSteps = null; return; }
  const c = compile(w, settings.cp);
  if (c.steps.length < 2) { box.hidden = true; return; }
  box.hidden = false;
  if (ui.rlSteps !== w.id) {
    ui.rlSteps = w.id; ui.rlAt = -1;
    box.innerHTML = `<div class="sh"><span class="rl-sn"></span><span>${c.steps.length} steps</span></div>` + c.steps.map((x) =>
      `<div class="st" data-i="${x.i}"><i style="background:${zoneColor((x.pct + x.pct2) / 2, 'run')}"></i><div><b>${x.from}${x.to !== x.from ? `→${x.to}` : ''} W</b>${x.label ? `<span class="l">${esc(x.label)}</span>` : ''}</div><span class="t" data-d="${x.d}">${fmtDur(x.d)}</span></div>`).join('');
  }
  if (ui.rlAt !== m.si) {
    ui.rlAt = m.si;
    pic.innerHTML = workoutStones(c, 'run', { h: 112, now: m.si, cls: '' });
    box.querySelectorAll('.st').forEach((r) => { const i = +r.dataset.i; r.classList.toggle('done', i < m.si); r.classList.toggle('now', i === m.si); if (i !== m.si) r.querySelector('.t').textContent = fmtDur(+r.querySelector('.t').dataset.d); });
    box.querySelector('.rl-sn').textContent = `Step ${m.si + 1} of ${c.steps.length} · ${c.steps.length - m.si - 1} to go`;
    const row = box.querySelector(`.st[data-i="${Math.max(0, m.si - 1)}"]`);
    if (row) box.scrollTop = row.offsetTop - box.querySelector('.sh').offsetHeight - 4;
  }
  const t = box.querySelector('.st.now .t');
  if (t && m.left != null) t.textContent = fmtDur(Math.max(0, m.left));
}
const RL_BOX = '<div class="rl-main"></div><div class="rl-stones"></div><div class="wsteps rl-steps" hidden></div><div class="rl-act"></div>';
const STRYD_SAY = { ok: 'Stryd connected ✓', connected: 'Stryd connected — take a few steps', connecting: 'Connecting to Stryd…',
  searching: 'Looking for your Stryd — tap the pod', bluetoothOff: 'Bluetooth is off on the watch', off: 'Stryd not found yet' };
// Pause / Resume / Start on the live card go to the watch (only while it's in reach).
async function runCtl(cmd) {
  const ok = await watchRunControl(cmd);
  if (!ok) toast(watchLink() ? 'Watch not in reach — use the watch' : 'Use the watch');
}
function showRunLive(m) {
  const el = $('#run-live');
  if (!el) return;
  clearTimeout(runLiveT);
  if (m.ended) {
    el.hidden = true; ui.liveShown = false; ui.liveT = 0;
    toast(m.cancelled ? 'Run cancelled on the watch' : 'Run finished — ✓ on the watch saves it (it saves by itself in 3 min)');
    return;
  }
  // The live numbers are on the Run page: a run that starts on the watch while Today is up opens it, once.
  if ((m.t || 0) < (ui.liveT || 0) - 5) ui.liveShown = false;   // another run (the last one's end never arrived)
  ui.liveT = m.t || 0;
  if (!ui.liveShown && !m.waiting) { ui.liveShown = true; if (ui.view === 'train' && !$('#home').hidden && ['#sheet', '#ride', '#lift', '#finish'].every((x) => !$(x) || $(x).hidden)) openTab('run'); }
  if (!el.onclick) el.onclick = (e) => { const c = e.target.closest('[data-rl]')?.dataset.rl; if (c) runCtl(c); };
  if (m.hold || m.paused) {
    // Stryd check before the run, or paused: the watch says so once a second.
    el.hidden = false;
    if (!el.querySelector('.rl-main')) el.innerHTML = RL_BOX;
    if (m.hold) { el.querySelector('.rl-steps').hidden = true; el.querySelector('.rl-stones').innerHTML = ''; ui.rlAt = -1; }
    el.querySelector('.rl-act').innerHTML = '';
    el.querySelector('.rl-main').innerHTML = m.hold
      ? `<div class="rl-top"><span>${esc(m.name || 'Run')}</span><span>ready on your watch</span></div>
        <h3>${STRYD_SAY[m.stryd] || 'Checking Stryd…'}${m.stryd === 'ok' && m.power != null ? `, ${m.power} W` : ''}</h3>
        <div class="btnrow"><button class="btn primary" data-rl="start">Start run</button></div>
        <div class="fine" style="margin:6px 0 0">Or tap Start on the watch.</div>`
      : `<div class="rl-top"><span>${esc(m.name || 'Run')}</span><span>${fmtDur(m.t || 0)}</span></div>
        <div class="rl-p rl-word">Paused</div>
        <div class="rl-z">${m.dist ? (m.dist / 1609.34).toFixed(2) : '0.00'} mi so far</div>
        <div class="btnrow"><button class="btn primary" data-rl="resume">Resume</button></div>`;
    runLiveT = setTimeout(() => { el.hidden = true; }, 20e3);
    return;
  }
  ui.lastWatchRun = { t: m.t, name: m.name };
  const cp = settings.cp, p = m.power;
  const tgt = m.target ? [Math.round(m.target * (1 - RUN_BAND)), Math.round(m.target * (1 + RUN_BAND))] : null;
  const off = tgt && p ? (p < tgt[0] ? 'Push' : p > tgt[1] ? 'Ease off' : 'Right on it') : '';
  el.hidden = false;
  if (!el.querySelector('.rl-main')) el.innerHTML = RL_BOX;
  runLiveSteps(el, m);
  // The bar spans the target ±20%; the ice block is the ±8% to stay in.
  const at = (w) => Math.max(0, Math.min(100, 50 + ((w - m.target) / m.target) * 250));
  el.querySelector('.rl-main').innerHTML = m.waiting ? `<div class="rl-top"><span>On your watch</span><span>starting…</span></div><h3>${esc(m.name)}</h3><p class="fine">Open Forge on the watch if it doesn’t start in a few seconds.</p>`
    : `<div class="rl-top"><span>${esc(m.name || 'Run')}${m.si != null && m.sn ? `, step ${m.si + 1} of ${m.sn}` : ''}${m.step ? ` ${esc(m.step)}` : ''}</span><span>${fmtDur(m.t || 0)}</span></div>
      <div class="rl-p">${p ?? '–'}<small>W</small></div>
      ${tgt ? `<div class="g-bar"><i style="left:${at(tgt[0])}%;width:${at(tgt[1]) - at(tgt[0])}%"></i>${p ? `<b style="left:${at(p)}%"></b>` : ''}</div>` : ''}
      <div class="rl-z"><span>${m.proj ? `Finish ${fmtRace(m.proj)}${m.target ? `, hold ${m.target} W` : ''}` : tgt ? `Hold ${tgt[0]}–${tgt[1]}` : p ? 'Free run' : ''}</span><b>${m.proj ? `${Math.abs(m.gap) >= 60 ? fmtRace(Math.abs(m.gap)) : `${Math.abs(m.gap)} s`} ${m.gap >= 0 ? 'ahead' : 'behind'}` : off || (p ? runZone(p / cp) : 'Waiting for Stryd')}</b></div>
      <div class="rl-m"><div><b>${m.hr ?? '–'}</b><span>heart rate</span></div><div><b>${fmtPace(m.speed)}</b><span>per mile</span></div><div><b>${m.dist ? (m.dist / 1609.34).toFixed(2) : '0.00'}</b><span>miles</span></div></div>
      ${m.left != null ? `<div class="rl-top"><b>${esc(m.step || 'Step')}</b><span>${fmtDur(m.left)} left</span></div>` : ''}`;
  el.querySelector('.rl-act').innerHTML = m.waiting ? '' : '<div class="btnrow"><button class="btn" data-rl="pause">Pause</button></div>';
  // No word from the watch for 20 s (phone locked, out of range): hide until it talks again.
  runLiveT = setTimeout(() => { el.hidden = true; }, m.waiting ? 45e3 : 20e3);
}
if (watchLink()) onWatchRun(showRunLive).catch(() => {});
// A result from the watch counts as received only once it's saved here for good: with the storage full it was shown until
// the next start and the watch had already been told to drop its copy. Not saved → thrown → kept and tried again.
const kept = (fn, strength = false) => (x) => {
  fn(x);
  if (store.saveSettings(settings) && (!strength || gym.persist())) return;
  toast('This phone’s storage for Forge is full, so your workout couldn’t be saved yet. It’s kept safe and tried again.');
  throw new Error('not saved: storage full');
};
if (watchLink()) onWatchSwim(kept((x) => logSwim({ ...x, watch: true }))).catch(() => {});
if (watchLink()) onWatchRunDone(kept((x) => watchRunDone(x))).catch(() => {});
if (watchLink()) onWatchRunTrack((x) => { saveTrack(x); noteTrackFacts(x); }, trackState).catch(() => {});
try { pruneTracks(); } catch (e) { console.warn('tracks', e); }
setTimeout(() => checkRideMarks().catch((e) => console.warn('ride marks', e)));      // which finished rides still need Strava
setTimeout(() => { try { updateRunCp(); } catch (e) { console.warn('run cp', e); } });      // from what's stored, before Strava answers (once everything here is loaded: it reads the effort answers)
if (watchLink()) onWatchGot(() => { try { syncWatch(todayContext().planned); } catch (e) { console.warn(e); } });
if (watchLink()) onWatchGym(kept((x) => watchGymDone(x), true)).catch(() => {});
if (watchLink()) onWatchLift((m) => gym.watchLiftEvent(m)).catch(() => {});
if (watchLink()) onWatchLiftHr((x) => gym.patchSessionHr(x)).catch(() => {});
// A strength workout done on the watch: logged as a gym session (sets, weights, heart rate) → strain, fatigue and the
// next weights; its "How did that feel?" (asked on the watch) is recorded, or asked here if it was skipped there.
function watchGymDone(x) {
  // The watch sends the session as soon as it ends; "How did that feel?" answered there follows on its own.
  if (x.feelOnly) {
    // Its session: the phone's (mirrored), the watch's own (gw<at>), or the phone session it was folded into.
    const s = (x.mirror && gym.sessionById(x.id)) || gym.sessionById('gw' + Math.round(x.at)) || gym.sessionById(x.id)
      || gym.overlapsMirrored({ at: x.at, start: x.start }) || gym.sessionAround(x.start || x.at);
    if (!s && Date.now() - x.at < 3 * 864e5) throw new Error('its session isn’t here yet');      // tried again
    if (s && answerOf(x)) { recordFeel({ key: 'f' + s.id, sport: 'strength', ...answerOf(x), at: s.startedAt, name: s.name }, true); renderRateCard(); }
    return;
  }
  // A session started on the phone and mirrored on the watch, finished on the watch: one session, the phone's.
  const m = x.mirror || x.sets?.some((st) => st.ref) ? gym.finishFromWatch(x) : null;
  if (m?.skipped) return;
  if (m?.cut) { if (gym.persist()) toast(`Forge stopped on your watch. Every set you did there is in ${m.name}, carry on here.`); return; }
  // A separate watch session (the phone's start reached the watch late) while the phone's session runs or just ran:
  // its sets and heart rate join the phone's session instead of logging the workout twice.
  if (!m && gym.dropWanted(x)) { /* the phone's copy the watch had asked for, too late: the workout itself is logged below */ }
  if (!m && gym.hasLive()) { const g = gym.mergeWatchSets(x); if (g) { toast(`Watch sets added to your session on the phone (${g.merged})`); return; } }
  if (!m) { const p = gym.overlapsMirrored(x); if (p) { gym.patchSessionHr({ id: p.id, avgHr: x.avgHr, maxHr: x.maxHr }); toast('Your watch workout matched the session you finished on the phone — heart rate added, not logged twice'); return; } }
  if (m) {
    // The watch asks how it felt and sends the answer on its own (feelOnly); until then the Train-tab card asks.
    if (answerOf(x)) recordFeel({ key: 'f' + m.id, sport: 'strength', ...answerOf(x), at: m.startedAt, name: m.name }, true);
    toast(`${m.name} finished on your watch — saved`);
    renderRateCard(); return;
  }
  const s = gym.addWatchSession(x);
  if (!s) return;
  setTimeout(checkPlan, 1500);
  const key = 'f' + s.id;
  if (answerOf(x)) recordFeel({ key, sport: 'strength', ...answerOf(x), at: s.startedAt, name: s.name }, true);
  toast(`${s.name} saved from your watch${P.iso(new Date(s.startedAt)) === P.iso() ? ' — added to today’s strain' : ''}`);
  renderRateCard();
}
// A run finished on the watch: its numbers (on target ±8%, under/over, HR, drift) and "How did that feel?".
// "Finished in 1:08:39, 21 s under your goal of 1:09:00."
function raceResult(r) {
  const goal = fmtRace(Math.round(r.goal)), what = r.rehearsal ? 'Practice at race pace' : 'Race';
  if (!r.finish) return `${what}, goal ${goal}. Stopped before the finish.`;
  const d = Math.round(r.finish - r.goal), by = Math.abs(d) >= 60 ? fmtRace(Math.abs(d)) : `${Math.abs(d)} s`;
  return `${what}: finished in ${fmtRace(Math.round(r.finish))}, ${d === 0 ? `right on your goal of ${goal}` : `${by} ${d < 0 ? 'under' : 'over'} your goal of ${goal}`}.`;
}
function watchRunDone(x) {
  // His effort, picked on the watch after saving the run: for the run already here (or tried again once it is).
  if (x.feelOnly) {
    const r = (settings.runLog || []).find((y) => Math.abs(y.at - x.at) < 2000), ans = answerOf(x);
    if (!r) { if (Date.now() - x.at < 3 * 864e5) throw new Error('its run isn’t here yet'); return; }
    if (!ans) return;
    // Already answered here? This run's own answer, or its Strava copy's (the one closest to it, never another watch run's).
    const key = 'wr' + r.at, far = (y, f) => Math.abs(y.start - f.at);
    const near = fbState().find((f) => f.key === key) || fbState().filter((f) => f.sport === 'run' && !/^wr/.test(f.key) && far(r, f) < 30 * 60e3 && !(settings.runLog || []).some((y) => y !== r && far(y, f) < far(r, f))).sort((a, b) => far(r, a) - far(r, b))[0];
    if (near && near.feel !== 'skip') return;
    const m = { key: near?.key || key, sport: 'run', name: (r.wk && r.wk.name) || runIdOf(r).name, at: r.start, comp: r.comp, under: r.under, over: r.over, drift: r.drift, secs: r.secs, avgHr: r.avgHr, powerTss: watchRunTss(r), how: howOfRun(r) };
    recordFeel({ ...m, ...ans }, true); renderRateCard(); renderHistory();
    if (ui.runSheet?.key === key && !$('#sheet').hidden) ui.runSheet.show();      // the question is up here: show the answer
    return;
  }
  // Once by its id — and a run the watch sends again (from its own run record, `recovered`) is skipped when one
  // starting within 10 min is already logged, from the watch or Strava.
  // A recovered copy's start comes from moving time (pauses left out), so it's matched by its end (same moment as the
  // original's `at`) or by overlapping time.
  const overlaps = (s, e) => s < x.at && (x.start || x.at) < e;
  if ((settings.runLog || []).some((r) => r.at === x.at || (x.recovered && (Math.abs(r.at - x.at) < 5 * 60e3 || overlaps(r.start || r.at, r.at))))) return;
  if (x.recovered && (strava.cached()?.activities || []).some((a) => a.sport === 'run' && overlaps(a.startedAt, a.startedAt + ((a.summary?.elapsed || a.summary?.secs || 0) * 1000)))) return;
  // The run itself after its short "recovered" copy: it takes that one's place.
  const copy = x.recovered ? null : (settings.runLog || []).find((r) => r.recovered && overlaps(r.start || r.at, r.at));
  if (copy) { settings.runLog = settings.runLog.filter((r) => r !== copy); if (copy.strava) x = { ...x, strava: copy.strava }; }
  // What was run, kept as it was (the watch sends the workout's description, zone and steps; an older watch build only
  // a name, then the workout is looked up now and kept if its name matches).
  const { steps: wSteps, desc: wDesc, cat: wCat, ...row } = x;
  const idNow = runIdOf(row);
  if (row.race) {
    // Paced by the race pacer: its ±3% isn't the ±8% runs are judged by, and its target follows the race, so the
    // on-target numbers say nothing about how hard it was. The result is the finish time.
    delete row.comp; delete row.under; delete row.over;
    row.wk = { id: null, name: row.name, desc: raceResult(row.race), steps: '', cat: row.race.rehearsal ? 'Tempo' : 'Threshold' };
  } else  if (!idNow.free && row.name && (wDesc || wSteps)) row.wk = { id: row.workoutId || null, name: row.name, desc: wDesc || '', steps: H.stepsLine(wSteps), cat: wCat || null };
  else if (idNow.w) row.wk = snapOf(idNow.w);
  // Cut short by a stop of Forge on the watch: how long the workout should have been, so a small part of it isn't taken for it.
  if (row.cut && wSteps?.length) row.of = Math.round(wSteps.reduce((t, st) => t + (+st.d || 0), 0));
  x = { ...row, gotAt: Date.now() };
  settings.runLog = [...(settings.runLog || []), x].slice(-60); store.saveSettings(settings);
  // It counts at once: Today ✓, Body fatigue, history, strain.
  renderHistory(); renderToday(); renderRateCard(); if (bodyMod) renderBody();
  const xi = x.wk ? { name: x.wk.name, wk: x.wk } : runIdOf(x);   // its workout ("Free run" when there was none)
  setTimeout(checkPlan, 1500);      // the day's run is in: the plan is looked at again (a make-up for it comes off)
  if (x.recovered) { toast(`${xi.name} from ${new Date(x.start).toLocaleDateString([], { weekday: 'short' })} recovered from your watch`); return; }
  if (feelNear('wr' + x.at, 'run', x.start)) return;
  // One that comes in a day late, or during a ride: no question popping up now (the Train tab asks).
  if (session || Date.now() - x.at > 864e5) { toast(`${xi.name} is in from your watch`); return; }
  const key = 'wr' + x.at;
  const effIn = { secs: x.secs, avgHr: x.avgHr, powerTss: watchRunTss(x) }, eff = effortOf('run', effIn);
  const meta = { key, sport: 'run', name: xi.name, at: x.start, comp: x.comp, under: x.under, over: x.over, drift: x.drift, ...effIn, how: howOfRun(x) };
  const show = () => sheet(`<h2>${esc(xi.name)}</h2><div class="desc">${fmtDur(x.secs || 0)}${x.miles ? ` · ${(+x.miles).toFixed(2)} mi` : ''}${x.avgPower ? ` · ${x.avgPower} W` : ''} — recorded on your watch.${x.cut ? ` Forge stopped on the watch there, so this is your run up to then.${partRun(x) && P.iso(new Date(x.at)) === P.iso() ? ' It doesn’t count as today’s workout: that’s still on your watch if you want to run it.' : ''}` : ''}</div>
    ${xi.wk ? infoHtml(xi.wk) : ''}
    ${runCheckHtml({ comp: x.comp, under: x.under, over: x.over, drift: x.drift, avgHr: x.avgHr, avgPower: x.avgPower, cp: settings.cp }, true)}
    ${feelCardHtml(meta, eff)}
    ${fbState().some((f) => f.key === key) ? '<div class="btnrow"><button class="btn" data-close>Done</button></div>' : ''}`, (b) => { bindFeel(b, show); ui.runSheet = { key, show }; });
  show();
}

// ---------------------------------------------------------------- Where you are: Home / Offshore · days / Offshore · nights
// Home has the KICKR, Tonal and a pool; offshore has the BikeErg, a treadmill and the gym (days and nights are separate gyms).
const whereNow = () => (settings.location === 'hitch' ? (settings.shift === 'nights' ? 'nights' : 'days') : 'home');
const WHERE_LABEL = { home: 'Home', days: 'Offshore days', nights: 'Offshore nights' };
function markWhere() { $$('#where-seg button').forEach((x) => x.classList.toggle('on', x.dataset.v === whereNow())); $('#where-b span').textContent = WHERE_LABEL[whereNow()]; }
function openWhere(on) { $('#where-seg').hidden = !on; $('#where-b').setAttribute('aria-expanded', on); headerClear(); }
let planPull = null;   // the plan pull on its way (pullPlan)
function setWhere(v) {
  settings.location = v === 'home' ? 'home' : 'hitch';
  // Overrides the hitch dates for today, so Today and the calendar follow what you picked. While the other device's plan is
  // on its way it waits for that: stamped now, this older copy would replace it.
  const put = () => {
    const pl = gym.planState(), today = P.iso(), at = settings.location;
    if (P.locationOn(pl, today, at) !== at || pl.locOverride?.[today]) gym.setPlan({ ...pl, locOverride: { ...(pl.locOverride || {}), [today]: at } });
  };
  if (planPull) planPull.finally(() => { put(); checkPlan(); renderToday(); renderCalendarTab(); showLift(); }); else put();
  if (v !== 'home') { settings.shift = v; if (gym.profiles().some((p) => p.id === v)) gym.prepare({ profile: v }); }
  store.saveSettings(settings);
  markWhere(); ui.gymFor = null;
  if (devices.trainer && devices.trainer.state !== 'connected') devices.trainer = null;
  if (settings.simulate && devices.trainer) { devices.trainer.disconnect(); devices.trainer = null; }
  checkPlan(); renderList(); renderToday(); renderCalendarTab(); showLift();
  if ($('#view-race').classList.contains('active')) renderRaceTab();
}

// ---------------------------------------------------------------- "How did that feel?" after every workout
// Every workout — Forge rides/runs, gym, Tonal, swims, and Zwift/TrainerRoad/Stryd ones from Strava (never Peloton) — gets a
// feel: Too easy / Good / Hard / Couldn't finish. Answers are kept in settings.fb (synced) and Forge learns from them:
// rides move cycling levels (≤ ±0.5 per ride), swims move the swim level (points, one level at a time), and the last
// 6 per sport (T.feedbackBias, gradual quarter steps once 3 agree) push the next long ride/run longer or shorter,
// race-run power up or down, and quality rides a notch (only when nearly full — T.biasNotch). No big jumps (Korey).
const FEEL_LABEL = Object.fromEntries(T.FEELS);
// An answer taken back stays in the list as { key, at, ts, undone }, so another copy of it (the relay's, a second device's)
// can't bring it back; everything that reads answers sees the list without it.
const fbState = () => (settings.fb ||= []).filter((f) => !f.undone);
// The answer for a workout: its own, else one within half an hour of its start (the same run's Strava copy) — but never
// another watch run's (run again after a stop: the second got no question and the first one's answer).
const feelNear = (key, sport, at, fb = fbState()) => fb.find((f) => f.key === key)
  || fb.filter((f) => f.sport === sport && Math.abs(f.at - at) < 30 * 60e3 && !(/^wr/.test(f.key) && /^wr/.test(key))).sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0] || null;
const swimState = () => settings.swim || (settings.swim = { level: 1, credit: 0, log: [] });
// The ':auto' 70.3 workouts depend on the analysis; it's re-run whenever activities, feedback, swim level or place change.
let triCache = { at: 0, key: '', opts: null };
function triOpts() {
  const acts = allActivities(), fb = fbState();
  const key = [acts.length, acts[0]?.startedAt, fb.length, fb.at?.(-1)?.at, swimState().level, whereNow(), cyc().plan.event, raceType(), cyc().plan.fitFrom, P.iso(), pushSetting(), settings.cp].join('|');
  if (triCache.opts && triCache.key === key && Date.now() - triCache.at < 60e3) return triCache.opts;
  triCache = { at: Date.now(), key, opts: { swimLevel: swimState().level, raceType: raceType() } };   // guards against re-entry while analysing
  const tr = triAnalysis().r;
  triCache.opts = { swimLevel: swimState().level, raceType: raceType(), bias: T.feedbackBias(fb), back: T.backOff(fb, { since: cpChanges().since }), next: tr.next, ramp: tr.ramp, notchUp: pushSetting() === 'aggressive' ? 0.5 : 0.75, runStep: runStepNow().step };
  return triCache.opts;
}
// Swims recorded with Forge on the watch (or logged by hand) count like any other workout.
// Runs recorded on the Apple Watch, as activities (Today ✓, Body, history, strain) — unless Strava already has the
// same run (Stryd/Health copy with more data), which then stands for it.
// Which workout a watch run was: the payload's `workoutId` / `name` (older watch versions sent only a name — "Run" for
// a free run, "Watch run" for one recovered from the watch's record), else the run planned for that slot.
const runByName = (n) => [ui.watchRunW, ...LIBRARY].find((w) => w && w.sport === 'run' && w.name === n) || null;
const runIdOf = (r, planned = null) => H.runIdentity(r, { byId: (id) => { const w = workoutById(id); return w?.sport === 'run' ? w : null; }, byName: runByName, planned, freeId: FREE_RUN.id });
// Its name alone, with no workout lookup: allActivities is used by the analysis that tri: ids resolve against, so a
// lookup from here would call itself.
const runNameOf = (r) => r.wk?.name || H.runIdentity(r).name;
// Activities for the Body tab's muscle fatigue. Rides/runs count by their training load (summary.tss); one without it
// (a watch run with no Stryd power, a Strava run with no effort score) used to add nothing — it now gets the strain
// meter's load from heart rate, else time.
function fatigueActs() {
  const hb = hrBounds();
  return allActivities().map((h) => {
    if ((h.sport !== 'bike' && h.sport !== 'run') || h.source === 'gym' || h.summary?.tss > 0) return h;
    const x = h.summary || {}, load = SX.workoutLoad({ sport: h.sport, secs: x.secs || 0, avgHr: x.avgHr || null }, hb).load;
    return { ...h, summary: { ...x, tss: Math.round(load) } };
  });
}
// A run Forge had to cut short with less than 70% of its workout done: a run, but not that workout.
const partRun = (r) => !!r?.cut && r.of > 0 && (r.secs || 0) < 0.7 * r.of;
function watchRunActs() {
  const sv = strava.cached()?.activities || [];
  return (settings.runLog || []).filter((r) => r.start && r.secs).map((r) => ({ id: 'wr' + r.at, source: 'watch-run', sport: 'run', name: runNameOf(r), startedAt: r.start, ref: r.workoutId || null, ...(r.cut ? { cut: true } : {}), ...(partRun(r) ? { part: true } : {}),
    summary: { secs: r.secs, distance: (+r.miles || 0) * 1609.34, avgPower: r.avgPower || null, avgHr: r.avgHr || null, tss: watchRunTss(r) || 0, compliance: r.comp ?? null } }))
    .filter((h) => !sv.some((a) => !strava.isOwn(a) && strava.sameWorkout(a, h)));   // Forge's own upload never stands in for it
}
// A logged swim's workout id at the level it was swum (":auto" would resolve at today's level).
const swimRef = (l) => (l?.id && l.level ? String(l.id).replace(/:auto$/, `:${l.level}`) : l?.id || null);
function swimLogActs() {
  return (settings.swim?.log || []).map((l) => ({ id: 'sw' + l.at, source: 'forge-swim', sport: 'swim', name: l.name || 'Swim', ref: swimRef(l), wk: l.wk || null, startedAt: l.at - (l.secs || 0) * 1000, feel: l.feel,
    summary: { secs: l.secs || 0, distance: l.meters || 0 } }));
}
const actKey = (h) => (h.source === 'strava' ? 's' + h.stravaId : h.source === 'forge-swim' || h.source === 'forge-did' || h.source === 'watch-run' ? h.id : 'f' + h.id);
const actSport = (h) => (h.source === 'gym' ? 'strength' : h.sport === 'run' ? 'run' : h.sport === 'swim' ? 'swim' : h.sport === 'row' ? 'row' : 'bike');
function recordFeel(f, quiet) {
  // A ride or run also gets "How it went": what it was for (int), its numbers, and how the answer lines up (an).
  if (!f.how && f.feel !== 'skip' && (f.sport === 'bike' || f.sport === 'run')) f = { ...actFeelMeta(f.key, f.sport), ...f };
  const hw = f.how || {};
  const comp = f.comp ?? hw.comp ?? null, drift = f.drift ?? hw.drift ?? null;
  const list = (settings.fb || []).filter((x) => x.key !== f.key);
  const entry = { key: f.key, sport: f.sport, feel: f.feel, at: f.at || Date.now(), ts: Date.now(), name: f.name || '', ...(f.said ? { said: f.said } : {}),
    ...(comp != null ? { comp, under: f.under ?? hw.under ?? null, over: f.over ?? hw.over ?? null } : {}), ...(drift != null ? { drift } : {}), ...effortFields(f),
    ...(hw.done != null && hw.done < 1 ? { done: hw.done } : {}), ...(hw.lowered != null ? { lowered: hw.lowered } : {}), ...(hw.rep ? { room: hw.rep.room } : {}), ...(hw.cut ? { cut: true } : {}) };
  if (hw.rep?.misread) for (const k of ['room', 're', 'reRatio', 'reIf', 'reVs', 'drift']) delete entry[k];   // heart rate the watch misread
  const an = f.how && f.feel !== 'skip' ? howAnalysis(f.how, { reVs: entry.reVs }) : null;
  if (an?.intended) entry.int = an.intended;
  if (EF.valid(f.rpe)) {
    // The number, what the session should have felt like, and the answer the learning works with.
    const x = { sport: f.sport, int: an?.intended || null, cat: hw.cat || hw.zone || null, secs: f.secs || hw.secs || 0, test: !!hw.test || !!hw.race };
    entry.rpe = Math.round(f.rpe); entry.exp = EF.expected(x); if (x.test || x.cat === 'Test') entry.test = true;
    if (!f.feel) f = { ...f, feel: EF.feelOf(entry.rpe, x) };
    entry.feel = f.feel; f.feelLabel ||= `${entry.rpe} of 10`;
  }
  list.push(entry);
  settings.fb = list.sort((a, b) => a.at - b.at).slice(-120);
  if (an) {
    const a = howAnalysis(f.how, { reVs: entry.reVs, feel: f.feel, label: f.feelLabel, rpe: entry.rpe, state: T.feedbackState(fbState(), f.sport) });
    entry.an = { match: a.match, intended: a.intended, text: a.text, matchText: hw.cut ? 'Forge stopped on your watch during this one, so it changes nothing about your next runs.' : a.matchText, v: hw.cut ? 0 : a.vote };
  }
  let msg = '';
  // A swim also moves the swim level.
  if (f.sport === 'swim' && f.feel !== 'skip') {
    const st = swimState();
    const u = T.swimAdapt(st, { feel: f.feel, done: f.done ?? 1 });
    Object.assign(st, u.state); msg = u.msg;
    const l = st.log.find((x) => 'sw' + x.at === f.key); if (l) { l.feel = f.feel; if (entry.rpe) l.rpe = entry.rpe; }
    ui.swimMsg = u.msg || '';
  }
  triCache.at = 0;
  saveCyc();
  if (f.sport === 'run') setTimeout(updateRunCp);   // its effort may be the one that moves CP
  if (!quiet) toast(msg || (f.feel === 'skip' ? 'Skipped' : entry.rpe ? `Effort ${entry.rpe} noted` : `Thanks — ${FEEL_LABEL[f.feel].toLowerCase()} noted`));
  renderFocus(); if (ui.view === 'race') renderRaceTab();
}
function effortFields(f) {
  if (f.feel === 'skip' || !f.avgHr || !f.secs) return {};
  const e = effortOf(f.sport, f);
  return e ? { re: e.re, ...(e.ratio != null ? { reRatio: e.ratio, reIf: e.intensity } : {}), ...(e.vs != null ? { reVs: e.vs } : {}) } : {};
}
// After a run: how well it matched the power target (±8%), heart-rate drift, and what Forge makes of it.
function runCheckHtml(x, merged = false) {
  const v = T.runVerdict(x);
  if (!v.lines.length) return '';
  // "How it went" says the compliance and drift in its own words (and its advice); keep only the CP hint here.
  if (merged) v.lines = v.keyed.filter((l) => l.k === 'cpLow').map((l) => l.t);
  return `<div class="card run-check"><h3>Run check</h3>
    <div class="rc-grid">${x.comp != null ? `<div><b>${x.comp}%</b><span>on target ±${RUN_PCT}%</span></div><div><b>${x.under ?? 0}% / ${x.over ?? 0}%</b><span>under / over</span></div>` : ''}${x.avgHr ? `<div><b>${x.avgHr}</b><span>avg bpm</span></div>` : ''}${x.drift != null ? `<div><b>${x.drift > 0 ? '+' : ''}${x.drift}%</b><span>HR drift</span></div>` : ''}</div>
    ${v.lines.map((l) => `<p class="fine" style="margin:6px 0 0">${esc(l)}</p>`).join('')}</div>`;
}
// "How hard was it?" 1 to 10, one tap, after every run, ride, swim and strength session (js/effort.js).
const effortWord = (f) => (EF.valid(f?.rpe) ? `${f.rpe} of 10` : FEEL_LABEL[f?.feel] || '');
function feelButtons(key, cut = false) {
  const k = esc(key);
  return `<div class="rpe" role="group" aria-label="How hard was it, 1 to 10">${Array.from({ length: 10 }, (_, i) => `<button class="rpe-b" data-rpe="${i + 1}" data-key="${k}" aria-label="${i + 1}, ${EF.WORD[i + 1].toLowerCase()}"><b>${i + 1}</b>${stone(8 + i * 4, false)}</button>`).join('')}</div>
    <div class="rpe-w"><span>1 barely moving</span><span>5 some work</span><span>10 everything</span></div>
    ${cut ? '' : `<button class="linkbtn rpe-no" data-feel="fail" data-key="${k}">I couldn’t finish it</button>`}`;      // (cut: it was Forge that stopped)
}
const HOW_HARD = 'How hard was it?';
function feelCardHtml(w, eff = null) {
  const had = fbState().find((f) => f.key === w.key);
  ui.feelMeta = { ...(ui.feelMeta || {}), [w.key]: w };
  if (w.how) return howCardHtml(had?.an ? null : howAnalysis(w.how, { eff, feel: had?.feel }), { entry: had, eff, ask: `<h3 class="hw-q">${HOW_HARD}</h3>${feelButtons(w.key, w.how.cut)}` });
  if (had) return `<div class="card survey done"><h3>${EF.valid(had.rpe) ? `Effort ${had.rpe} of 10` : `Felt ${FEEL_LABEL[had.feel]?.toLowerCase() || 'noted'}`}</h3><div class="fine">Forge uses this to set your next ${w.sport === 'run' ? 'runs' : w.sport === 'swim' ? 'swims' : 'rides'}.</div></div>`;
  return `<div class="card survey"><h3>${HOW_HARD}</h3><p class="fine" style="margin-top:0">The whole session, not the hardest minute. It shapes what Forge gives you next.</p>${feelButtons(w.key)}</div>`;
}
function bindFeel(root, after) {
  root.querySelectorAll('[data-feel], [data-rpe]').forEach((b) => (b.onclick = async (e) => {
    e.stopPropagation();
    const key = b.dataset.key, rpe = b.dataset.rpe ? +b.dataset.rpe : null, feel = b.dataset.feel || null, meta = ui.feelMeta?.[key];
    if (!meta) return;
    if (feel !== 'skip' && b.closest('#rate-card')) (ui.rateShown ||= new Set()).add(key);
    // A Forge ride with a zone level goes through the cycling levels too.
    const ride = meta.zoneRide && feel !== 'skip' ? (await store.getRide(meta.id)) || (await sync.getRemoteRide(settings, meta.id).catch(() => null)) : null;
    const undo = undoAnswer(key, meta, ride, () => { ui.rateShown?.delete(key); after?.(); });
    if (ride?.summary?.cyc?.zone && !ride.summary.cyc.rating) await rateRide(ride, rpe ? EF.ratingOf(rpe, howAnalysis(howOfRide(ride))?.intended) : 'all-out', true, rpe ? `${rpe} of 10` : FEEL_LABEL.fail, !rpe, rpe);
    else recordFeel({ ...meta, ...(rpe ? { rpe, feel: null } : { feel }) }, true);
    undo.done(); if (feel !== 'skip') sayAnswer(key, undo); else toast('Skipped');
    renderRateCard(); after?.();
  }));
}
// "Effort 7: hard", with Undo: ten small numbers and a sweaty thumb.
function sayAnswer(key, undo) {
  const f = fbState().find((x) => x.key === key); if (!f) return;
  toast(`${EF.valid(f.rpe) ? `Effort ${f.rpe}: ${EF.WORD[f.rpe][0].toLowerCase()}${EF.WORD[f.rpe].slice(1)}` : 'Noted: you couldn’t finish it'}${ui.swimMsg ? `. ${ui.swimMsg}` : ''}`, { label: 'Undo', fn: undo }, true); ui.swimMsg = '';
}
// Everything an answer changes (the answers, the swim level, the cycling levels, the ride's own rating), as it was.
// Only this answer's own changes: one given after it stays.
function undoAnswer(key, meta, ride, after) {
  const now = () => ({ swim: JSON.stringify(settings.swim || null), levels: JSON.parse(JSON.stringify(cyc().levels || {})) });
  const old = fbState().find((f) => f.key === key) || null, was = now(), rc = ride?.summary?.cyc ? JSON.stringify(ride.summary.cyc) : null;
  let did = was;
  const undo = async () => {
    const t = Date.now(), L = cyc().levels || {};
    settings.fb = [...(settings.fb || []).filter((f) => f.key !== key), old ? { ...old, ts: t } : { key, at: meta.at || t, ts: t, undone: true }].sort((a, b) => a.at - b.at);
    if (meta.sport === 'swim' && did.swim !== was.swim && JSON.stringify(settings.swim || null) === did.swim) settings.swim = JSON.parse(was.swim) || undefined;
    for (const z of Object.keys(did.levels)) if (JSON.stringify(did.levels[z]) !== JSON.stringify(was.levels[z]) && JSON.stringify(L[z]) === JSON.stringify(did.levels[z])) L[z] = { v: C.currentLevels(was.levels, t)[z], at: t };   // as it read before (`at` now, or a synced copy wins)
    if (rc) { ride.summary.cyc = JSON.parse(rc); await store.putRide(ride); sync.pushRide(settings, ride); history = history.map((h) => (h.id === ride.id ? { ...h, summary: { ...h.summary, cyc: ride.summary.cyc } } : h)); store.saveHistory(history); }
    triCache.at = 0; saveCyc(); renderFocus(); renderRateCard(); renderList(); if (ui.view === 'race') renderRaceTab(); after?.();
  };
  undo.done = () => { did = now(); };   // right after the answer: what it changed
  return undo;
}
// The watch's answer ({ rpe } or feel 'fail'; an older watch app sends the old feel words): what recordFeel takes.
const answerOf = (x) => (EF.valid(x.rpe) ? { rpe: Math.round(x.rpe), feel: null } : T.FEELS.some(([k]) => k === x.feel) ? { feel: x.feel } : null);
const watchRunNear = (h) => {
  if (h.sport !== 'run') return {};
  const r = (settings.runLog || []).find((x) => Math.abs(x.start - h.startedAt) < 30 * 60e3);
  return r ? { comp: r.comp, under: r.under, over: r.over, drift: r.drift } : {};
};
// Workouts from the last 3 days that haven't been rated yet (newest first, up to 3).
function unrated() {
  const since = Date.now() - 3 * 864e5;
  const rated = new Set(fbState().map((f) => f.key));
  const acts = allActivities().filter((h) => h.startedAt >= since && (h.summary?.secs || 0) >= 300).map((h) => ({
    key: actKey(h), sport: actSport(h), name: h.name, at: h.startedAt, secs: h.summary?.secs, id: h.id, h,
    zoneRide: h.source !== 'strava' && h.source !== 'gym' && h.source !== 'forge-swim' && !!h.summary?.cyc?.zone && !h.summary?.cyc?.test,
    rated: !!h.summary?.cyc?.rating, ...watchRunNear(h), ...effortInput(h) }));
  const tw = (tonal.cached()?.workouts || []).filter((w) => Date.parse(w.start) >= since)
    .map((w) => ({ key: 't' + (w.id || w.start), sport: 'strength', name: `Tonal · ${w.name || 'workout'}`, at: Date.parse(w.start), secs: w.duration }));
  const near = (x) => !!feelNear(x.key, x.sport, x.at);
  return [...acts, ...tw].filter((x) => !rated.has(x.key) && !x.rated && !near(x)).sort((a, b) => b.at - a.at).slice(0, 3)
    .map((x) => (x.h && (x.sport === 'bike' || x.sport === 'run') ? { ...x, how: howOfAct(x.h, true) } : x));
}
function renderRateCard() {
  try { renderStrain(); } catch (e) { console.warn(e); }
  const el = $('#rate-card'); if (!el) return;
  const list = unrated();
  // Answered here this visit: the card turns into "How it went" for that workout until it's closed (✕).
  const done = [...(ui.rateShown || [])].map((k) => fbState().find((f) => f.key === k)).filter((f) => f?.an?.matchText);
  el.hidden = !list.length && !done.length;
  if (!list.length && !done.length) { el.innerHTML = ''; return; }
  ui.feelMeta = { ...(ui.feelMeta || {}), ...Object.fromEntries(list.map((x) => [x.key, x])) };
  const when = (t) => { const d = Math.round((P.dayNum(P.iso()) - P.dayNum(P.iso(new Date(t))))); return d === 0 ? 'today' : d === 1 ? 'yesterday' : new Date(t).toLocaleDateString([], { weekday: 'long' }); };
  const reTxt = (e) => (e && !EZ.on() ? ` · relative effort ${e.re}${e.k === 'high' ? ' (high for the watts)' : e.k === 'low' ? ' (low for the watts)' : ''}` : '');
  el.innerHTML = `<div class="fc-head"><span class="fc-title">${list.length ? HOW_HARD : 'How it went'}</span><span class="meta">Forge learns from it</span></div>
    ${done.map((f) => `<div class="rate-it hw-done"><div class="ri-n">${esc(f.name || 'Workout')}<span class="meta"> · ${when(f.at)} · you said ${esc(effortWord(f).toLowerCase())}</span><button class="linkbtn ri-skip" data-hw-close="${esc(f.key)}" aria-label="Close">✕</button></div>${howBody(f.an, f.an)}</div>`).join('')}
    ${list.slice(0, 1).map((x) => { const a = x.how ? howAnalysis(x.how, { eff: effortOf(x.sport, x) }) : null; return `<div class="rate-it"><div class="ri-n">${esc(x.name)}<span class="meta"> · ${when(x.at)}${x.secs ? ` · ${fmtDur(x.secs)}` : ''}${reTxt(effortOf(x.sport, x))}</span><button class="linkbtn ri-skip" data-feel="skip" data-key="${esc(x.key)}" aria-label="Skip">✕</button></div>${a?.text ? `<p class="fine hw-text">${esc(a.text)}</p>` : ''}${feelButtons(x.key, x.how?.cut)}</div>`; }).join('')}${list.length > 1 ? `<p class="fine">Then ${list.slice(1).map((x) => esc(x.name)).join(' and ')}.</p>` : ''}`;
  bindFeel(el);
  el.querySelectorAll('[data-hw-close]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); ui.rateShown?.delete(b.dataset.hwClose); renderRateCard(); }));
}

// ---------------------------------------------------------------- Strain: today's training vs a target from readiness
// The meter on the Train tab (js/strain.js does the maths). Every workout today adds to it from power, heart rate,
// sets × pounds lifted and how it felt; the target comes from today's plan and readiness. Unrated workouts ask
// "How did that feel?" right on the card, and the meter updates after each answer and each workout.
function hrBounds() {
  const days = [...(tonal.cachedReadiness()?.days || [])].filter((d) => d.rhr).sort((a, b) => (a.date < b.date ? -1 : 1));
  const rest = days.length ? days[days.length - 1].rhr : 55;
  const seen = Math.max(0, ...history.map((h) => h.summary?.maxHr || 0));
  return { rest, max: settings.maxHr || Math.max(180, seen) };
}
// The same for adding up weeks and months: his usual resting heart rate, the middle of the last three weeks. With last night's alone one bad night scored every
// workout of the last months again, and the fitness number (and the alpha's scars) moved by 3 without any training.
function hrUsual() {
  const l = [...(tonal.cachedReadiness()?.days || [])].filter((d) => d.rhr).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-21).map((d) => d.rhr).sort((a, b) => a - b);
  return { rest: l.length ? l[l.length >> 1] : 55, max: hrBounds().max };
}
// Relative effort for a ride or run, against his usual heart-rate-for-watts in that sport at a similar intensity
// (heart-rate load rises faster than power load as sessions get harder): median of the last 10 within ±0.1 IF.
function effortOf(sport, x) {
  if (sport !== 'bike' && sport !== 'run') return null;
  const ifOf = (f) => (f.powerTss && f.secs ? Math.sqrt(f.powerTss / (f.secs / 3600) / 100) : f.reIf || null);
  const cur = ifOf(x);
  const past = fbState().filter((f) => f.sport === sport && f.reRatio && f.reIf && cur && Math.abs(f.reIf - cur) <= 0.1)
    .slice(-10).map((f) => f.reRatio).sort((a, b) => a - b);
  const usual = past.length >= 4 ? past[Math.floor(past.length / 2)] : null;
  return SX.relativeEffort(x, { ...hrBounds(), usual });
}
// What effortOf needs from an activity: time, average heart rate and the power load.
function effortInput(h) {
  const x = h.summary || {}, w = (settings.runLog || []).find((r) => h.sport === 'run' && Math.abs(r.start - h.startedAt) < 30 * 60e3);
  const powerTss = h.source === 'strava' ? (x.tssFrom === 'power' ? x.tss : null) : x.tss && (x.np || x.avgPower) ? x.tss : null;
  return { secs: x.secs || w?.secs || 0, avgHr: x.avgHr || w?.avgHr || null, powerTss: powerTss || (w ? watchRunTss(w) : null) };
}
const watchRunTss = (r) => (r.avgPower && settings.cp ? Math.round(((r.secs || 0) / 36) * (r.avgPower / settings.cp) ** 2) : null);
// ---------------------------------------------------------------- "How it went" after a ride or run (js/howwent.js)
// Korey: "a description after run and cycle of analysis and how it matches my rating of them if hard is hard then
// that's ok". The inputs come from the ride/run itself (phone summary, history entry, watch run, Strava activity);
// the workout's zone says what it was for (else the plan's role, else the numbers).
function workRange(ride) {
  const s = ride.summary || {}, ref = ride.ref;
  const t = (s.intervals || []).filter((i) => ref && i.target >= ref * 0.75 && i.secs >= 60).map((i) => i.target);
  if (!t.length) return null;
  const lo = Math.min(...t), hi = Math.max(...t);
  if (hi - lo > ref * 0.15) return null;   // different targets (over-unders, ramps): no single range to name
  return [lo - bandW(ride.sport, lo), hi + bandW(ride.sport, hi)];
}
// A Forge ride or phone run (the full ride, or its history entry).
function howOfRide(ride) {
  const s = ride.summary || {}, c = s.cyc || {}, sport = ride.sport === 'run' ? 'run' : 'bike';
  const last = ride.steps?.at?.(-1), total = last ? last.start + last.d : 0;
  let done = c.done ?? (ride.wk && total && s.secs ? Math.min(1, Math.round((s.secs / total) * 100) / 100) : null);
  // Skipping only the cool-down isn't stopping early: done counts as whole once every work step is through.
  if (done != null && done < 0.9 && total && Array.isArray(ride.steps)) {
    const work = ride.steps.filter((st) => !/cool/i.test(st.label || ''));
    const end = work.length ? Math.max(...work.map((st) => st.start + st.d)) : total;
    if (end < total && done * total >= end - Math.max(5, total * 0.01)) done = 1;
  }
  return { sport, cat: ride.wk?.cat || c.zone || null, test: !!(ride.test || c.test), secs: s.secs || 0,
    comp: s.compliance ?? null, under: s.under ?? null, over: s.over ?? null, drift: s.drift ?? null, avgHr: s.avgHr || null,
    power: sport === 'run' ? s.avgPower || null : s.np || s.avgPower || null, ref: typeof ride.ref === 'number' ? ride.ref : refFor(sport),
    done, lowered: c.bias != null && c.bias < 97 ? c.bias : null, range: workRange(ride) };
}
// A run recorded on the watch (its runLog entry). A free run has no zone: it goes by the numbers.
function howOfRun(r) {
  const id = r.wk ? null : runIdOf(r);
  return { sport: 'run', cat: r.wk?.cat || (id && !id.free ? id.w?.cat : null) || null, secs: r.secs || 0, comp: r.comp ?? null, under: r.under ?? null, over: r.over ?? null,
    drift: r.drift ?? null, avgHr: r.avgHr || null, power: r.avgPower || null, ref: settings.cp, rep: r.start ? repsAt(r.start) : null, ...(r.race && !r.race.rehearsal ? { race: true } : {}), ...(r.cut ? { cut: true } : {}) };
}
// Any ride or run as allActivities has it; plan = also look up the plan's workout / role for that day when the
// activity itself doesn't say what it was (Strava, a nameless watch run).
function howOfAct(h, plan = false, info = null) {
  if (!h || h.source === 'gym' || (h.sport !== 'bike' && h.sport !== 'run')) return null;
  let how;
  if (h.source !== 'strava' && h.source !== 'watch-run') how = howOfRide(h);
  else {
    const s = h.summary || {}, sport = h.sport;
    const r = sport === 'run' ? (settings.runLog || []).find((x) => (h.source === 'watch-run' ? 'wr' + x.at === h.id : Math.abs(x.start - h.startedAt) < 30 * 60e3)) : null;
    how = r ? { ...howOfRun(r), secs: s.secs || r.secs || 0, avgHr: s.avgHr || r.avgHr || null, power: r.avgPower || s.avgPower || null }
      : { sport, cat: h.wk?.cat || null, secs: s.secs || 0, avgHr: s.avgHr || null, power: sport === 'run' ? s.avgPower || null : s.np || s.avgPower || null, ref: refFor(sport), rep: sport === 'run' ? repsAt(h.startedAt) : null };
  }
  if (!how.cat && (info || plan)) {
    const p = info ? { info, item: null } : planInfoFor(h);
    how.cat = p?.info?.cat && !p.info.free ? p.info.cat : null;
    // A run done in a ride's slot (or the reverse) wasn't that workout: only the same sport takes the plan's role.
    how.role = p?.item?.kind === h.sport ? p.item.role || null : null;
  }
  return how;
}
// What recordFeel needs for an activity known only by its feedback key (Train card, strain sheet).
function actFeelMeta(key, sport) {
  const h = allActivities().find((x) => actKey(x) === key && actSport(x) === sport);
  return h ? { how: howOfAct(h, true), ...effortInput(h) } : {};
}
function howAnalysis(how, { eff = null, reVs = undefined, feel = null, label = null, state = null, rpe = null } = {}) {
  if (!how) return null;
  return HW.analyse({ ...how, hrMax: hrBounds().max, re: eff?.re ?? null, reVs: reVs !== undefined ? reVs : eff?.vs ?? null,
    feel: feel && feel !== 'skip' ? feel : null, feelLabel: label, state, rpe });
}
// The answer part: a short verdict and the sentence on what Forge does with it.
const howBody = (text, ans) => `${text?.text ? `<p class="hw-text">${esc(text.text)}</p>` : ''}${ans?.matchText ? `<p class="hw-match m-${ans.match}"><b>${esc(HW.MATCH_WORD[ans.match] || '')}.</b> ${esc(ans.matchText)}</p>` : ''}`;
// The "How it went" card. a = a fresh analysis (when the entry has none stored); entry = the feedback entry once
// answered (its stored analysis wins, so a later FTP/CP change doesn't rewrite it); ask = the question and buttons.
function howCardHtml(a, { entry = null, eff = null, ask = '', title = 'How it went', note = '', extra = '', id = '' } = {}) {
  const t = entry?.an?.text ? entry.an : a;
  const ans = entry?.an?.matchText ? entry.an : entry && a?.matchText ? a : null;
  // Relative effort: its number in the corner; its words only where the description doesn't already say them.
  const reNote = !eff ? '' : eff.k === 'new' ? 'Relative effort: Forge is still learning your usual heart rate for these watts.'
    : eff.k === 'hr' ? 'Relative effort is from heart rate only — no power to compare it with.' : eff.k === 'ok' && !/than usual for these watts/.test(t?.text || '') ? 'Heart rate matched the watts like usual.' : '';
  return `<div class="card survey how${ans ? ' done' : ''}"${id ? ` id="${id}"` : ''}>
    <div class="fc-head"><h3>${esc(title)}</h3>${eff ? `<span class="meta">relative effort <b class="re-v sm">${eff.re}</b></span>` : ''}</div>
    ${howBody(t, null)}${extra}
    ${reNote ? `<p class="fine">${reNote}</p>` : ''}
    ${note ? `<p class="fine">${esc(note)}</p>` : ''}
    ${ans ? howBody(null, ans) : ask}</div>`;
}
// History / Today: a finished ride or run that has a feel answer → its "How it went" card.
function howForAct(h, I = null) {
  if (h.source === 'gym' || (h.sport !== 'bike' && h.sport !== 'run')) return '';
  const k = actKey(h), sport = actSport(h);
  const f = feelNear(k, sport, h.startedAt);
  if (!f || f.feel === 'skip' || !FEEL_LABEL[f.feel]) return '';
  const title = `How it went · you said ${(f.said || effortWord(f)).toLowerCase()}`;
  if (f.an?.matchText) return howCardHtml(null, { entry: f, title });
  const how = howOfAct(h, !I, I);
  const a = how && howAnalysis(f.said ? { ...how, notCompleted: true } : how, { reVs: f.reVs ?? null, feel: f.feel, label: f.said || (EF.valid(f.rpe) ? effortWord(f) : null), rpe: f.rpe ?? null });
  return a ? howCardHtml(a, { entry: f, title }) : '';
}
function strainWorkouts(dayIso = P.iso()) {
  return strainByDay(Date.parse(dayIso + 'T00:00:00') - 864e5, dayIso)[dayIso] || [];
}
// Every workout from `from` on, as strain inputs, by local day (one pass — Progress asks for a year of days).
function strainByDay(from, only = null) {
  const fb = fbState();
  const feelFor = (key, sport, at) => feelNear(key, sport, at, fb);
  const said = (f) => ({ feel: f?.feel, rpe: f?.rpe, exp: f?.exp });   // his answer, as strain takes it
  const out = {};
  const dayOf = (t) => { if (!t || t < from) return null; const d = P.iso(new Date(t)); return only && d !== only ? null : d; };
  const push = (d, w) => (out[d] ||= []).push(w);
  for (const h of allActivities()) {
    const d = dayOf(h.startedAt); if (!d) continue;
    const sport = actSport(h), key = actKey(h), x = h.summary || {};
    const w = { key, sport, name: h.name, at: h.startedAt, secs: x.secs || 0, elapsed: x.elapsed || 0, avgHr: x.avgHr || null };
    if (h.source === 'gym') Object.assign(w, { sets: x.sets, volume: x.volume });
    else if (h.source === 'strava') { if (x.tssFrom === 'power') w.powerTss = x.tss; else if (x.tssFrom === 'relative effort') w.effort = x.tss; }
    else if (h.source !== 'forge-swim' && x.tss && (x.np || x.avgPower)) w.powerTss = x.tss;
    push(d, Object.assign(w, said(feelFor(key, sport, h.startedAt))));
  }
  for (const t of tonal.cached()?.workouts || []) {
    const at = Date.parse(t.start), d = dayOf(at); if (!d) continue;
    const key = 't' + (t.id || t.start);
    push(d, { key, sport: 'strength', name: `Tonal · ${t.name || 'workout'}`, at, secs: t.durationSec || t.duration || 0, volume: t.volumeLb || 0, ...said(feelFor(key, 'strength', at)) });
  }
  // Runs recorded on the watch that haven't reached Strava (yet).
  for (const r of settings.runLog || []) {
    const d = dayOf(r.start); if (!d || (out[d] || []).some((w) => w.sport === 'run' && Math.abs(w.at - r.start) < 30 * 60e3)) continue;
    const key = 'wr' + r.at;
    push(d, { key, sport: 'run', name: runNameOf(r), at: r.start, secs: r.secs || 0, avgHr: r.avgHr || null,
      powerTss: watchRunTss(r), ...said(feelFor(key, 'run', r.start)) });
  }
  return out;
}
// A strength session still to do, as load: his own sessions there say how much a minute brings (the middle of the last 8 in four weeks; before there are
// three, a guess). The target and what's still to come use the same number, or the plan could never reach its own target.
function liftLoad(item, r = {}) {
  const today = P.iso(), key = `${today}|${allActivities().length}|${(tonal.cached()?.workouts || []).length}|${fbState().length}`;
  if (ui.liftKey !== key) {
    ui.liftKey = key; const b = hrBounds(), l = Object.entries(strainByDay(Date.now() - 28 * 864e5)).filter(([d]) => d < today).sort().flatMap(([, w]) => w).filter((w) => w.sport === 'strength').map((w) => ({ tonal: String(w.key || '').startsWith('t'), secs: w.secs, load: SX.workoutLoad(w, b).load }));
    ui.liftRates = { tonal: SX.liftRate(l.filter((w) => w.tonal)), gym: SX.liftRate(l.filter((w) => !w.tonal)) };
  }
  return ((item.kind === 'gym' || r.mine ? r.minutes : r.pick?.min) || item.minutes || (item.kind === 'gym' ? 45 : 40)) * (ui.liftRates[item.kind] || (item.kind === 'gym' ? 1.15 : 1.2));
}
// What today's calendar asks for, as load (done items included — the target is for the whole day).
function plannedStrainLoad(planned) {
  let L = 0;
  for (const { item } of planned || []) {
    if (item.fill) continue;      // added to reach the target: it must not move the target
    const r = { ...ui.todayRes?.[item.id] }; if (r.swapped && settings.todaySwap?.fill?.[item.kind]) r.ref = settings.todaySwap.fill[item.kind];      // … nor may one made longer: the one it was
    if (MX.isEff(r.ref || item.ref)) L += MX.loadOf(workoutById(r.ref || item.ref));
    else if (item.kind === 'bike' || item.kind === 'run') { const w = workoutById(r.ref || item.ref); if (w) L += plannedLoad(w, refFor(w.sport)).TSS; }
    else if (item.kind === 'swim') L += (workoutById(item.ref)?.minutes || 30) * 0.9;
    else if (item.kind === 'gym' || item.kind === 'tonal') L += liftLoad(item, r);
  }
  return Math.round(L);
}
// Strain on the same straight band as the live ride: the target range, and where today stands.
function strainGauge(d) {
  const at = (v) => `${Math.min(100, Math.max(0, v / SX.MAX * 100)).toFixed(1)}%`, in_ = d.standing.state;
  return `<div class="sx-now"><b>${d.strain.toFixed(1)}</b><span>target ${d.target.lo.toFixed(1)}–${d.target.hi.toFixed(1)}</span></div>
    <div class="g-bar sx-bar s-${in_}" role="img" aria-label="Strain ${d.strain.toFixed(1)} of target ${d.target.lo.toFixed(1)} to ${d.target.hi.toFixed(1)}"><i style="left:${at(d.target.lo)};width:${((d.target.hi - d.target.lo) / SX.MAX * 100).toFixed(1)}%"></i><b style="left:${at(d.strain)}"></b></div>
    <div class="sx-ends"><span>0</span><span>${SX.MAX}</span></div>`;
}
function renderStrain() {
  const el = $('#strain-card'); if (!el) return;
  const rd = tonal.cachedReadiness()?.readiness || null;
  const x = dayExtras(), d0 = Date.parse(P.iso() + 'T00:00:00');
  const extra = x ? [
    { key: 'move', name: 'Everyday movement', at: d0, load: x.move.load, how: `${x.move.kcal.toLocaleString()} active kcal outside workouts` },
    { key: 'stress', name: 'Stress', at: d0 + 1, load: x.stress.load, how: x.stress.highMins ? `${ST.fmtMins(x.stress.highMins)} at medium or high stress` : 'little stress so far' },
  ] : [];
  const day = SX.day({ workouts: strainWorkouts(), planned: ui.strainPlanned || 0, readiness: rd, ...hrBounds(), extra, base: x?.usual || 0 });
  ui.strainDay = day;
  el.hidden = false;
  const unrated = day.rows.filter((r) => !r.feel && (r.secs || 0) >= 300);
  ui.feelMeta = { ...(ui.feelMeta || {}), ...Object.fromEntries(unrated.map((r) => [r.key, { key: r.key, sport: r.sport, name: r.name, at: r.at }])) };
  ui.strainX = x;
  const t = day.target, rec = noteStrain(day), today = P.iso(), me = rec[today], state = SX.dayState(me),
    // A day off he trained on anyway, or a run-down day (its target is already a low one): reached is reached, and he howls (Korey, Jan 1 2027, "My wolf isn't howling").
    low = rundown(rd), anyway = me.rest && !me.race && day.strain >= t.lo - 0.05 && day.rows.some((r) => !r.extra && (r.secs || 0) >= 600), hit = anyway || ((state === 'hit' || state === 'over') && !me.rest);      // (Dec 30 2026: he had gone quiet again at 2 past the target)
  try { renderFill(); } catch (e) { console.warn(e); }
  // Korey, Dec 30 2026: "some kind of way that emphasizes hitting strain target. Think of your way to do it". The day is a climb up the basalt to
  // where the wolf waits: ice = done, lighter stone = what today's workouts still bring, dark = the gap. On target he howls, once a day with a flash.
  const ends = ui.strainEnd ?? day.strain, week = Array.from({ length: 7 }, (_, k) => P.addDays(P.mondayOf(today), k)), n = SX.tally(rec, week, today, hit);
  const now = hit && me.seen !== today && ui.climbSeen !== today ? ' now' : '', say = me.race ? 'Race day' : hit && low ? (state === 'over' ? 'Target hit, and more. Rest up now' : 'Target hit. That’s enough today') : anyway ? (state === 'over' ? 'Day off, and well past target. Rest now' : 'Day off, and you hit it anyway') : me.rest ? (low && ui.strainPlanned > 0 ? (state === 'over' ? 'Enough for today. Rest up now' : 'Easy day. Doing less is fine') : state === 'over' ? 'More than a rest day needs' : 'Rest day. Take it') : day.standing.state === 'under' && !hit ? `${(t.lo - day.strain).toFixed(1)} to target` : state === 'over' ? 'Well past target. Rest now' : day.strain > t.hi ? 'Target hit, and a little more' : 'Target hit';
  el.className = `climb${hit ? ' hit' : ''}${now}`;
  const plainly = EZ.on() && !me.race ? (me.rest ? say : hit ? (state === 'over' ? 'You reached today’s target, and more. Rest now' : 'You reached today’s target') : `Reach ${Math.ceil(t.lo)} and you’ve done enough today`) : '';
  el.innerHTML = `<div class="cl-t"><b>Strain</b><div class="ln-n">${day.strain.toFixed(1)}</div><span class="cl-s">${plainly || say}</span><span>${plainly ? 'What today takes out of you, 0 to 21' : me.race ? 'No target today' : `${t.lo.toFixed(1)}–${t.hi.toFixed(1)} today`}${unrated.length ? `, ${unrated.length} to rate` : ''}</span></div>
    <div class="cl-g" aria-hidden="true"><img class="cl-w" src="img/${hit ? 'howl' : 'wait'}.webp" alt=""><div class="cl-c">${SX.climb(day.strain, ends, t.lo).map((c, k) => stone(5 + 34 * c.at ** 1.25, c.lit).replace('style="', `style="--k:${k};`)).join('')}</div></div>
    ${n.of ? `<div class="cl-d"><span>Target reached ${n.hit} of ${n.of} ${n.of === 1 ? 'day' : 'days'} this week</span><span class="cl-7" aria-hidden="true">${week.map((d) => { const k = d === today && !hit ? null : SX.dayState(rec[d]); return `<i class="${d > today || !k ? 'to' : k}"></i>`; }).join('')}</span></div>` : ''}`;
  if (now) climbSeen(el);
  if (!$('#sheet').hidden && $('#sheet-body .strain-detail')) strainSheet();   // keep an open detail sheet live
}

// Every day's strain with the target it had (this device, 120 days): today as it stands, the last week again, since a workout can arrive late.
const STRAIN_DAYS = 'forge.strainDays.v1';
const strainDays = () => { try { return JSON.parse(localStorage.getItem(STRAIN_DAYS) || '{}') || {}; } catch (e) { return {}; } };
function strainOn(d, x, list) {
  const extra = x ? [{ key: 'move', at: 0, load: x.move.load }, { key: 'stress', at: 1, load: x.stress.load }] : [];
  return SX.day({ workouts: list || [], ...hrBounds(), extra }).strain;
}
function noteStrain(day) {
  const rec = strainDays(), was = JSON.stringify(rec), today = P.iso(), t = day.target, rd = tonal.cachedReadiness()?.readiness || null, me = rec[today] || {}, x = !!ui.strainX;
  const race = evDate() === today, rest = !race && (!(ui.strainPlanned > 0) || rundown(rd));
  // Before Today has worked out its plan the target isn't today's yet: nothing is written down.
  if (ui.todayCtx?.today !== today) { rec[today] = { ...me, s: day.strain, lo: t.lo, hi: t.hi, rest, race }; return rec; }
  rec[today] = { ...me, s: day.strain, lo: t.lo, hi: t.hi, rest, race, ...(x ? { x: 1 } : {}) };
  const key = `${today}|${allActivities().length}|${(tonal.cached()?.workouts || []).length}|${dayH?.fullAt || 0}|${fbState().length}`;
  if (ui.strainKey !== key) {
    ui.strainKey = key; const by = strainByDay(Date.parse(P.addDays(today, -7) + 'T00:00:00'));
    for (let k = 1; k <= 7; k++) { const d = P.addDays(today, -k), r = rec[d]; if (!r) continue; const dx = dayExtras(d), s = strainOn(d, dx, by[d]); r.s = dx || !r.x ? s : Math.max(r.s, s); }      // (its movement can't be read now: never less than it was)
  }
  for (const d of Object.keys(rec)) if (d < P.addDays(today, -120)) delete rec[d];
  // Told once, wherever he is in the app: usually on a workout's summary.
  if (!rest && ['hit', 'over'].includes(SX.dayState(rec[today])) && !me.told && ui.strainTold !== today) { ui.strainTold = today; rec[today].told = Date.now(); setTimeout(() => toast(`Target hit: strain ${day.strain.toFixed(1)}`), 400); }      // (after a message with Undo that comes with it)
  if (JSON.stringify(rec) !== was) try { localStorage.setItem(STRAIN_DAYS, JSON.stringify(rec)); } catch (e) {}
  return rec;
}
// The flash plays when he actually sees it.
function climbSeen(el) {
  const go = () => { el.classList.add('play'); ui.climbSeen = P.iso(); const rec = strainDays(), d = P.iso(); if (rec[d]) { rec[d].seen = d; try { localStorage.setItem(STRAIN_DAYS, JSON.stringify(rec)); } catch (e) {} } };
  if (typeof IntersectionObserver === 'undefined') { go(); return; }
  ui.climbIo?.disconnect(); ui.climbIo = new IntersectionObserver((l) => { if (l.some((x) => x.isIntersecting)) { ui.climbIo.disconnect(); go(); } }, { threshold: 0.6 }); ui.climbIo.observe(el);
}
// For Health: every day's strain (what a day with no record had is its workouts, and its movement where it's known).
function strainTrend(days) {
  const rec = strainDays(), today = P.iso(), from = P.addDays(today, -days + 1), keep = settings.pgKeep?.loads || {}, by = strainByDay(Date.parse(from + 'T00:00:00')), out = {};
  for (let d = from; d <= today; d = P.addDays(d, 1)) {
    const r = rec[d]; if (r?.race) { out[d] = { s: r.s, race: true }; continue; } if (r) { out[d] = { s: r.s, lo: r.lo, hi: r.hi, rest: !!r.rest, state: d === today && SX.dayState(r) === 'under' ? null : SX.dayState(r) }; continue; }
    const x = dayExtras(d); out[d] = { s: by[d] || x ? strainOn(d, x, by[d]) : keep[d] ? SX.strainOf(keep[d]) : 0 };
  }
  return out;
}

// ---------------------------------------------------------------- what would fill the strain target
// Korey, Dec 30 2026: "Also a suggestion tab under strain on how to fill up my strain target if today's workouts don't get me there". Under the
// strain line on Today (and in its sheet), only when today, with everything still planned done, ends below the target. Mostly easy minutes: a
// longer easy ride or run, a second easy ride, core, a walk (only where Apple Health counts it), one harder and shorter ride when the hard-session
// rules allow it. What he adds is `fill`: it counts toward the strain, never into the target, and is never "missed".
const EASY_CATS = ['Endurance', 'Recovery'];
function strainFill() {
  ui.strainEnd = null; const c = ui.todayCtx, day = ui.strainDay; if (!c || !day || day.standing.state !== 'under') return null;
  const { planned, rd, pl, loc } = c, today = P.iso(), x = ui.strainX, now = new Date(), hr = now.getHours() + now.getMinutes() / 60, nights = loc === 'hitch' && P.shiftOn(pl, today) === 'nights';
  // Only when there are workouts that could fall short: not on a day off, a skipped or an empty day, or race day.
  if (c.today !== today || evDate() === today || P.skipped(pl, today) || P.isNoGo(pl, today, settings.location) || !planned.some(({ item }) => !item.fill)) return null;
  const loadW = (w) => (MX.isEff(w.id) ? MX.loadOf(w) : plannedLoad(w, refFor(w.sport)).TSS), res = (item) => ui.todayRes?.[item.id] || {}, wOf = (item) => workoutById(res(item).ref || item.ref);
  const left = planned.filter(({ act }) => !act).reduce((t, { item }) => t + (item.kind === 'gym' || item.kind === 'tonal' ? liftLoad(item, res(item)) : item.kind === 'swim' ? (wOf(item)?.minutes || 30) * 0.9 : wOf(item) ? loadW(wOf(item)) : 0), 0);
  // The rest of a usual day's moving about, where Apple Health counts it.
  const move = x ? (x.usual || 0) * Math.max(0, Math.min(1, nights ? (24 - hr) / 24 : (22 - hr) / 15)) : 0;
  const r = SX.reach({ load: day.load, left, move, target: day.target }); ui.strainEnd = r.strain; if (!r.short) return null;
  const undone = planned.some(({ act }) => !act), ev = evDate(), toRace = ev ? P.dayNum(ev) - P.dayNum(today) : null, rest = raceRest(today);
  const out = { r, undone, opts: [], why: '' }, stop = (why) => ({ ...out, why });
  if (rundown(rd)) return stop('Your body is run down today. Coming in under the target is the right call.');
  if (toRace > 0 && toRace <= 3) return stop(`${toRace === 1 ? 'The race is tomorrow' : `${toRace} days to the race`}. Fresh legs are worth more than the target.`);
  if (rest) return stop(`Still recovering from the ${rest.name}. Leave it short.`);
  if (!nights && hr >= 21) return stop('It’s late. Sleep does more for you now than the rest of the target.');
  // One extra workout a day is enough: with one on the list (or done) only a walk is left to say.
  const had = planned.find(({ item }) => item.fill), swapped = ['bike', 'run'].find((k) => settings.todaySwap?.date === today && settings.todaySwap.fill?.[k]), once = !!had || !!swapped;
  const own = MX.mixNow(), off = once, t2 = P.itemsOn(pl, P.addDays(today, 1), settings.location), big = t2.find((i) => P.KEY_ROLES.includes(i.role) || i.quality || HARD_RUN(i)), min = (w) => Math.round(compile(w, 1).total / 60);
  const add = (name, load, how, apply) => { const f = SX.withFill(r, load); if (f.adds >= 0.3) out.opts.push({ name, how, ...f, apply }); };
  const addItem = (item) => () => { const p = P.addItem(gym.planState(), { date: today, fill: true, at: Date.now(), ...item }), id = p.added[p.added.length - 1].id; gym.setPlan(p); return () => gym.setPlan({ ...gym.planState(), added: gym.planState().added.filter((a) => a.id !== id) }); };
  const swapTo = (kind, id) => () => { const sw = settings.todaySwap?.date === today ? structuredClone(settings.todaySwap) : { date: today }; const it = planned.find(({ item, act }) => !act && item.kind === kind && ui.todaySlot?.[kind]?.itemId === item.id)?.item, was = sw[kind]; Object.assign(sw, { [kind]: id, at: Date.now(), fill: { ...(sw.fill || {}), [kind]: res(it).ref || it.ref } }); settings.todaySwap = sw; saveCyc();
    return () => { const now = { ...(settings.todaySwap?.date === today ? settings.todaySwap : { date: today }), at: Date.now() }; if (was) now[kind] = was; else delete now[kind]; now.fill = { ...(now.fill || {}), [kind]: false }; settings.todaySwap = now; saveCyc(); }; };
  const best = (l) => SX.pickFill(l, r), more = 'Easy minutes cost you the least tomorrow.';
  if (!off && !own) {
    const easyRides = LIBRARY.filter((w) => w.sport === 'bike' && EASY_CATS.includes(w.cat) && !/sprint|kick/i.test(w.name + w.id)).map((w) => ({ w, m: min(w), load: loadW(w) }));
    // An easy ride or run still to do: longer, before anything is added on top.
    const slotOf = (kind) => { const it = planned.find(({ item, act }) => !act && item.kind === kind && !item.fill && ui.todaySlot?.[kind]?.itemId === item.id)?.item, w = it && wOf(it); return w && EASY_CATS.includes(w.cat) && !['L', 'runL', 'brickB', 'brickR'].includes(it.role) ? { w, m: min(w), load: loadW(w) } : null; };
    const br = slotOf('bike'), rn = slotOf('run'), top = big ? 60 : 90;
    if (br) { const o = best(easyRides.filter((y) => y.m >= br.m + 10 && y.m <= Math.min(br.m + 45, Math.max(top, br.m + 15)) && y.w.cat === 'Endurance').map((y) => ({ ...y, load: y.load - br.load }))); if (o) add(`Ride ${o.m} minutes instead of ${br.m}`, o.load, `${o.w.name}, in place of today’s easy ride`, swapTo('bike', o.w.id)); }
    if (rn) { const cap = GD.longRunCap(guardActs(Date.now()), Date.now(), { push: 'conservative' })?.min || rn.m + 10; const l = (big ? [5, 10] : [5, 10, 15]).map((k) => 5 * Math.round((rn.m + k) / 5)).filter((m) => m > rn.m && m <= cap).map((m) => ({ m, w: workoutById(`tri:run-easy:${m}`) })).filter((y) => y.w).map((y) => ({ ...y, load: loadW(y.w) - rn.load })), o = best(l); if (o) add(`Run ${o.m} minutes instead of ${rn.m}`, o.load, 'The same easy run, a little longer', swapTo('run', `tri:run-easy:${o.m}`)); }
    const cardioIn = planned.some(({ item }) => ['bike', 'run', 'swim'].includes(item.kind)) || (c.extra || []).some((a) => ['bike', 'run', 'swim'].includes(a.kind));
    const longest = big ? 45 : cardioIn ? 60 : 90, on = loc === 'hitch' ? 'BikeErg' : 'KICKR';
    if (!br) { const o = best(easyRides.filter((y) => y.m <= longest)); if (o) add(`${o.w.name}, ${o.m} min`, o.load, `Easy, on the ${on}${undone && planned.some(({ item, act }) => !act && HARD_RUN(item)) ? ', after the hard run' : ''}${big ? `. Kept easy for tomorrow’s ${P.sessionName(big)}` : ''}`, addItem({ kind: 'bike', role: 'E', ref: o.w.id })); }
    // Less time, harder: only where a hard ride would be fine anyway.
    if (rd?.status === 'green' && !big && r.need >= 25 && hr < 20 && pushSetting() !== 'conservative' && !planned.some(({ item, act }) => !act && (P.KEY_ROLES.includes(item.role) || item.quality)) && (toRace == null || toRace > 10)) {
      const g = guardCtx(rd), ok = !['taper', 'race'].includes(raceCtx().phase) && GD.check({ ...g, kind: 'int', sport: 'bike' }).act === 'ok';
      const l = ok ? LIBRARY.filter((w) => w.sport === 'bike' && ['Tempo', 'Sweet Spot', 'Threshold'].includes(w.cat) && min(w) <= 60 && ['Achievable', 'Productive'].includes(C.difficultyFor(cyc().levels, w)?.label)).map((w) => ({ w, m: min(w), load: loadW(w) })).filter((y) => y.load >= r.need).sort((a, z) => a.m - z.m || a.load - z.load)[0] : null;
      if (l) add(`${l.w.name}, ${l.m} min`, l.load, `Harder but shorter, on the ${on}. You’re fresh enough for it`, addItem({ kind: 'bike', role: 'E', ref: l.w.id }));
    }
  } else if (!off && own) {
    for (const k of own.cardio.filter((q) => q !== 'swim' || loc === 'home')) { const l = [20, 30, 40, 45, 60].map((m) => ({ m, w: workoutById(`eff:${k}:easy:${m}`) })).filter((y) => y.w).map((y) => ({ ...y, load: loadW(y.w) })), o = best(l); if (o && out.opts.length < 2) add(`${o.w.name}, ${o.m} min`, o.load, 'Easy enough to talk the whole way', addItem({ kind: k, role: { run: 'runE', bike: 'E', row: 'rowE', swim: 'swim' }[k], ref: `eff:${k}:easy:${o.m}` })); }
  }
  // (Every strength session has core in it now: only on a day without one.)
  if (!off && loc === 'home' && P.strengthOptions(pl, loc).includes('tonal') && !planned.some(({ item }) => item.kind === 'gym' || item.kind === 'tonal') && !(c.extra || []).some((a) => a.kind === 'gym' || a.kind === 'tonal')) add('Core on the Tonal, 30 min', liftLoad({ kind: 'tonal', minutes: 30 }) * 0.8, 'Leaves your legs alone', addItem({ kind: 'tonal', focus: 'Core', minutes: 30 }));
  if (x && !nights) { const kpm = 3.3 * 3.5 * (settings.weight || 80) / 200, per = kpm * ST.kcalLoadPer(kpm), m = 5 * Math.ceil(Math.min(60, Math.max(15, r.need / per)) / 5); add(`Walk for ${m} minutes`, m * per, 'Brisk. Counts by itself from Apple Health, nothing to add', null); }
  out.opts = out.opts.sort((a, z) => z.there - a.there).slice(0, 4);
  if (once) { out.why = `${(had && !had.act) || (swapped && undone) ? 'With what you added' : 'With the extra you did'} that’s enough training for one day. A little under costs you nothing.`; return out; }
  out.why = !out.opts.length ? 'Nothing sensible fills it today. One day under the target costs you nothing.' : out.opts.some((o) => o.there) ? more : 'None of these gets all the way, and that’s fine. One day under the target costs you nothing.';
  return out;
}
const fillBody = (f) => `<p class="fine">${esc(f.why)}</p>${f.opts.map((o, i) => { const t = `<span class="name">${esc(o.name)}</span><span class="kind">${esc(o.how)}.</span><span class="kind">About ${o.adds.toFixed(1)} more, ${o.there ? `which gets you to ${o.to.toFixed(1)}` : `still ${Math.max(0.1, ui.strainDay.target.lo - o.to).toFixed(1)} short`}</span>`; return o.apply ? `<button class="sug" data-fill="${i}">${t}</button>` : `<div class="sug plain">${t}</div>`; }).join('')}`;
const fillLine = (f) => `${f.undone ? 'Today’s workouts get you to about' : 'You’re heading for about'} ${f.r.strain.toFixed(1)}. Your target starts at ${ui.strainDay.target.lo.toFixed(1)}.`;
function renderFill() {
  const el = $('#strain-fill'); if (!el) return;
  const f = ui.fill = strainFill(); el.hidden = !f; if (!f) { el.innerHTML = ''; return; }
  el.innerHTML = `<details ${ui.fillOpen ? 'open' : ''}><summary><div><b>${f.opts.length ? 'Fill the rest of your target' : 'Under target today'}</b><span>${fillLine(f)}</span></div>${CHEV}</summary><div class="fill-b">${fillBody(f)}</div></details>`;
  el.firstElementChild.addEventListener('toggle', (e) => { ui.fillOpen = e.target.open; });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-fill]'), o = b && ui.fill?.opts[+b.dataset.fill]; if (!o?.apply) return;
  const undo = o.apply(); if (!$('#sheet').hidden) closeSheet();
  const again = () => { renderToday(); renderStrain(); renderCalendarTab(); };
  again(); toast(`On today’s list: ${o.name}`, { label: 'Undo', fn: () => { undo(); again(); } });
});
// The full strain picture (was the big Train-tab card): gauge, target and why, every workout's share, feel buttons.
function strainSheet() {
  const day = ui.strainDay, x = ui.strainX; if (!day) return;
  const cur = x?.stress.cur;
  const stressLine = x ? `<button class="sx-stress linkbtn" data-go-health><i class="st-dot st-${cur?.kind || 'none'}"></i>Stress: ${cur?.s != null ? `${ST.LEVEL_NAME[cur.kind]} ${cur.s} now` : cur?.kind === 'active' ? 'not counted while you’re moving' : x.stress.avg != null ? `${x.stress.avg} today` : 'no readings yet'}${x.stress.avg != null && cur?.s != null ? ` · ${x.stress.avg} today` : ''} ›</button>` : '';
  sheet(`<div class="strain strain-detail"><div class="fc-head"><h2 style="margin:0">Strain today</h2><span class="meta">${x ? `0–21 · live from Apple Health · ${new Date(dayH.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : '0–21 · updates after each workout'}</span></div>
    <div class="sx-top">${strainGauge(day)}
      <div class="sx-side"><div class="sx-state s-${day.standing.state}">${day.standing.text}</div>
        <div class="fine">${esc(day.target.why)}${ui.strainPlanned ? '' : ' Nothing on the calendar today.'}${x?.usual ? ' The target includes a usual day’s moving about.' : ''}</div>${stressLine}</div></div>
    ${(() => { const f = ui.fill = strainFill(); return f ? `<div class="today sx-fill"><h3>${f.opts.length ? 'Fill the rest of your target' : 'Under target today'}</h3><p class="fine">${fillLine(f)}</p>${fillBody(f)}</div>` : ''; })()}
    ${day.rows.length ? `<div class="sx-rows">${day.rows.map((r) => `<div class="sx-row${r.extra ? ' sx-extra' : ''}"><div class="sx-n"><b>${esc(r.name)}</b><span class="meta">${r.extra ? '' : `${fmtDur(r.secs || 0)} · `}${esc(r.how)}</span></div><span class="sx-add">+${r.adds.toFixed(1)}</span>
      ${!r.feel && (r.secs || 0) >= 300 ? `<div class="sx-ask"><span class="fine">How hard was it? It changes the strain.</span>${feelButtons(r.key)}</div>` : ''}</div>`).join('')}</div>`
      : '<p class="fine">No workouts yet today. Each one adds strain from its ' + (EZ.on() ? '' : 'power, ') + 'heart rate, weights × reps and how it felt.</p>'}
    <p class="fine">Strain runs 0–21: ${EZ.on() ? 'what today’s workouts took out of you, from heart rate, weights and how they felt' : 'today’s training load from power, heart rate, sets × weight and how it felt'}${x ? ', plus everyday movement and stress from Apple Health' : ''}. The target comes from today’s plan and your readiness.${x ? '' : nativeHealth() && lastHealthSync() ? '' : ' In the Forge iPhone app it also builds through the day from your active calories and stress.'}</p>
    <div class="btnrow"><button class="btn ghost" data-close>Done</button></div></div>`, (b) => {
    bindFeel(b);
    b.querySelector('[data-go-health]')?.addEventListener('click', () => { closeSheet(); openTab('health'); });
  });
}
$('#strain-card')?.addEventListener('click', () => strainSheet());
$('#strain-card')?.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); strainSheet(); } });

// ---------------------------------------------------------------- the live day from Apple Health (native app)
// Korey: "Strain should build using calories built during the day and update real time … a stress meter … build that
// into strain also". Every minute while the app is open the ForgeHealth plugin returns today's heart rate and active
// calories in 15-minute buckets (14 days on open / every 30 min, then just today) plus 14 days of HRV readings;
// js/stress.js turns them into everyday-movement load, the stress score and stress load. Kept in localStorage.
// `var`: renderStrain can run during start-up before this line (then there's simply no live data yet).
var dayH = (() => { try { return JSON.parse(localStorage.getItem('forge.dayhealth.v1') || 'null'); } catch (e) { return null; } })();
var dayHBusy = null, dayXCache = null;
function mergeDay(full, part) {
  if (!full || part.start < full.start || part.step !== full.step) return null;
  const off = Math.round((part.start - full.start) / full.step), pad = (a) => [...a.slice(0, off), ...Array(Math.max(0, off - a.length)).fill(null)];
  return { ...full, hr: [...pad(full.hr), ...part.hr], hrMin: [...pad(full.hrMin || []), ...part.hrMin], kcal: [...pad(full.kcal), ...part.kcal], hrv: part.hrv, rhr: part.rhr || full.rhr, at: part.at, errors: part.errors };
}
function refreshDay() {
  if (!nativeHealth() || !lastHealthSync() || document.visibilityState !== 'visible') return Promise.resolve();
  if (dayHBusy) return dayHBusy;
  const today0 = Date.parse(P.iso() + 'T00:00:00');
  const full = !dayH || Date.now() - (dayH.fullAt || 0) > 30 * 60e3 || today0 - dayH.start > 15 * 864e5;
  dayHBusy = readDay(full ? 14 : 1).then((d) => {
    if (!d) return;
    // A read that failed (e.g. Health locked with the phone) comes back as all gaps + errors: keep what we had.
    if (d.errors?.length && ![...d.hr, ...d.kcal].some((x) => x != null)) { ui.dayHErr = d.errors[0]; return; }
    ui.dayHErr = null;
    const next = full ? { ...d, fullAt: Date.now() } : mergeDay(dayH, d);
    if (!next) { dayH = null; return; }
    dayH = next; dayXCache = null;
    try { localStorage.setItem('forge.dayhealth.v1', JSON.stringify(dayH)); } catch (e) {}
    try { renderStrain(); } catch (e) { console.warn(e); }
    if ($('#view-health')?.classList.contains('active')) renderHealthTab();
  }).catch((e) => { ui.dayHErr = e.message; }).finally(() => { dayHBusy = null; });
  return dayHBusy;
}
setInterval(refreshDay, 60e3);
// Strain/stress inputs for one local day (today by default), from the live data. Cached until new data arrives.
function dayExtras(dayIso = P.iso()) {
  if (!nativeHealth() || !dayH || !dayH.hr?.length) return null;
  const d0 = Date.parse(dayIso + 'T00:00:00'), now = Date.now();
  if (d0 < dayH.start || d0 > now) return null;
  const k = `${dayIso}|${dayH.at}|${Math.floor(now / 60e3)}|${allActivities().length}`;
  if (dayXCache?.k === k) return dayXCache.v;
  const b = hrBounds(), rest = (tonal.cachedReadiness()?.days || []).some((x) => x.rhr) ? b.rest : dayH.rhr || b.rest;
  const byDay = strainByDay(dayH.start - 864e5);
  const wk = (t) => byDay[P.iso(new Date(t))] || [];
  const hrAt = (t) => dayH.hr[Math.floor((t - dayH.start) / dayH.step)] ?? null;
  const base = ST.hrvBaseline(dayH.hrv, { now: d0, hrAt, rest });
  const v = {
    stress: ST.stressDay(dayH, { dayStart: d0, rest, max: b.max, workouts: wk(d0), now, base }),
    move: ST.movementDay(dayH, { dayStart: d0, workouts: wk(d0), now }),
    usual: ST.usualMovement(dayH, { today: d0, workoutsByDay: wk, now }),
    base, rest, max: b.max,
  };
  // The last 7 days' average stress, for the Health card.
  v.week = [];
  for (let i = 6; i >= 0; i--) {
    const dd = P.addDays(dayIso, -i), t0 = Date.parse(dd + 'T00:00:00');
    if (t0 < dayH.start) continue;
    const sd = i === 0 ? v.stress : ST.stressDay(dayH, { dayStart: t0, rest, max: b.max, workouts: wk(t0), now, base });
    v.week.push({ date: dd, avg: sd.avg, high: Math.round(sd.mins.high) });
  }
  dayXCache = { k, v };
  return v;
}

// ---------------------------------------------------------------- runs: readiness and feedback
// The race-pace run's power as it really is today (race power, eased early in the plan, nudged by feedback).
function runQPct(item) {
  const w = workoutById(item.ref), ps = (w?.steps || []).filter((s) => !s.p2 && !/warm|cool|easy/i.test(s.label || '')).map((s) => s.p);   // "Race power", or "Tempo" with no race
  return ps.length ? +(Math.max(...ps) * 100).toFixed(1) : 85;
}
// What easing a run changed: "83% CP instead of 85%", or the new workout's name.
function easeTxt(w, e) {
  if (e.name !== w.name) return `${e.name} instead of ${w.name}`;
  const top = (x) => Math.max(0, ...(x.steps || []).filter((s) => !/warm|cool|easy/i.test(s.label || '')).map((s) => s.p || 0));
  const a = top(w), b = top(e);
  return a && b && a !== b ? `${+(b * 100).toFixed(1)}% CP instead of ${+(a * 100).toFixed(1)}%` : 'a little less power';
}
function runFor(item, rd, g = null) {
  // Picked in the calendar ("Change to", added): never changed, only a heads-up (as rides).
  if (!item.auto) return { id: item.ref, reason: `${item.tri ? 'You picked this in the calendar.' : 'From your calendar.'}${rundown(rd) ? ' Readiness is very low — an easy run may serve you better today.' : guardNote(workoutById(item.ref), g)}` };
  const r = runForPlan(item, rd);
  if (!g || !item.tri || rundown(rd)) return r;
  // Long run: no more than about 110% of the recent longest run (Frandsen 2025; Aggressive: a warning only).
  if (item.role === 'runL') {
    // Two hard days behind you (S4): a long run that is itself a hard day (≥ 90 min) becomes an easy run.
    const s4 = longS4({ ...item, ref: r.id }, g, 'run');
    if (s4?.easy) return { id: 'tri:run-easy:45', eased: 'easy', reason: `Easy 45-min run today instead of ${s4.w.name} — ${s4.why} The long run comes back once you’ve had an easy day.` };
    const u = s4 ? null : upLong(item, r.id, rd?.status || g.status, g);
    const r0 = s4 ? { ...r, reason: `${r.reason} ${s4.note}` } : r;
    const r1 = u ? { id: u.id, reason: `${r.reason} ${u.why}` } : r0;
    const w = workoutById(r1.id), cap = GD.longRunCap(g.acts, g.now, { push: g.push });
    const m = w ? Math.round(compile(w, 1).total / 60) : 0;
    const mu = madeUpTxt(w);
    if (!cap || m <= cap.min) return { ...r1, reason: r1.reason + mu };
    if (cap.warn) return { ...r1, reason: `${r1.reason}${mu} Heads-up: ${cap.why}` };
    const p = r1.id.split(':'); p[2] = String(cap.min);
    const capped = p.join(':'), wc = workoutById(capped);
    return { id: capped, reason: `Long run: ${T.fmtMin(cap.min)} today instead of ${T.fmtMin(m)}. ${cap.why}${u ? ` ${u.why}` : ''}${s4 ? ` ${s4.note}` : ''}${madeUpTxt(wc)}` };
  }
  if (item.role !== 'runQ' && item.role !== 'runI') return r;
  const w = workoutById(r.id);
  if (!w || !GD.classify(plannedShape(w), g.ref).int) return r;
  const gd0 = GD.check({ ...g, kind: 'int', sport: 'run' });
  // A make-up next to a hard session in the other sport: a notch easier (unless the guard already took it down).
  const gd = gd0.act === 'ok' && item.easier ? { act: 'ease', rule: 'make-up', why: `Made up from a missed session next to ${item.easier}, so a notch easier.` } : gd0;
  if (gd.act === 'easy') {
    const m = Math.max(30, Math.min(45, Math.round(compile(w, 1).total / 300) * 5));
    return { id: `tri:run-easy:${m}`, eased: 'easy', reason: `Easy ${m}-min run today instead of ${w.name} — ${gd.why} The quality comes back once you’ve had a day.` };
  }
  if (gd.act === 'ease' || (gd.act === 'cap' && (rd?.status || g.status) !== 'red')) {
    // cap = no harder than productive: runs have no readiness tiers, so that's the eased version — unless readiness is
    // red, which already takes the run to the bottom of each range.
    const id = `${r.id}:ease`, e = workoutById(id);
    const same = !e || JSON.stringify(e.steps) === JSON.stringify(w.steps);
    if (same) return { ...r, reason: `${r.reason} Already the shortest version, so it stays as planned: ${gd.why}` };
    return { id, eased: 'notch', reason: `${r.reason.replace(/ Step \d of \d:[^.]*\./, '')} Eased a notch (${easeTxt(w, e)}): ${gd.why}` };
  }
  // Runs get a push on a green day too, as rides always have: one more rep (Aggressive, not in the taper).
  if (gd.act === 'ok' && g.push === 'aggressive' && rd?.status === 'green') {
    const push = GD.pushWhy(g), id = `${r.id}:up`, u = push && r.id.startsWith('tri:') ? workoutById(id) : null;
    if (u && JSON.stringify(u.steps) !== JSON.stringify(w.steps)) return { id, reason: `${r.reason} One more rep today (${u.name}). ${push}` };
  }
  return gd.why ? { ...r, reason: `${r.reason} ${gd.why}` } : r;
}
// "Step 2 of 4": what his last quality runs have earned, for Today's reason.
const RUN_KIND = { runQ: 'race', runI: 'int' };
function runStepTxt(power, role) {
  const o = triOpts(), s = o.runStep || 0, m = RP.MAX_STEP[pushSetting()], ph = raceCtx().phase, back = o.back?.[RUN_KIND[role]] || 0;
  if (ph === 'race') return '';   // race week has its own power, nothing goes on top or comes off
  if (back) return ` ${back === 1 ? 'A notch' : 'Two notches'} down: you couldn’t hold the last ${back === 1 ? 'one' : 'ones'}. It climbs back as soon as one goes right.`;
  return s ? ` Step ${s} of ${m}: ${power(s)}${s >= 2 && ph !== 'taper' ? ' and one more rep' : ''}, because you’ve handled your last quality runs.` : '';
}
function runForPlan(item, rd) {
  if (!item.tri) return { id: item.ref, reason: 'From your calendar.' };
  if (rundown(rd) && item.role !== 'runE') return { id: 'tri:run-easy:30', reason: `${rd.ill ? 'Possible illness (several warning signs at once)' : `${rdTag(rd)}${rd.manual ? '' : ' — very low'}`}: today’s run becomes 30 min easy.` };
  const b = T.feedbackBias(fbState()).run;
  const fbTxt = (up, down) => (b > 0 ? up : b < 0 ? down : '');
  const rr = item.rest && raceRest(item.date);
  if (rr) return { id: item.ref, reason: `Day ${rr.k} after your ${rr.name}: easy on purpose. The race was the hard session, and the fitness from it comes while you recover. Normal training is back ${rr.back}.` };
  const F = fitMode() || (cyc().plan.event && cyc().plan.event < P.iso());   // no race, or it has been run: nothing left to count toward
  const why = F ? {
    runQ: `Tempo blocks at ${runQPct(item)}% CP${fbTxt(' (nudged up, runs have kept feeling easy)', ' (eased a little, runs have kept feeling hard)')}: they lift your CP for little fatigue.${runStepTxt((n) => `+${n}% power`, 'runQ')}`,
    runI: `Intervals: they raise your ceiling, so everything below it gets easier.${runStepTxt(() => 'a little more power', 'runI')}`,
    runL: `Long run: 10 min past your longest recent run${fbTxt(`, plus ${Math.round(10 * b)} because runs have kept feeling easy`, `, minus ${Math.round(-10 * b)} because runs have kept feeling hard`)}, up to the block’s target.`,
    runE: P.weekKind(gym.planState()) === 'fittri' && P.locationOn(gym.planState(), item.date || P.iso(), settings.location) === 'hitch' ? 'Easy run: time on your feet without stress (no pool offshore, so a short run takes the swim’s place).' : 'Easy run, under 80% CP: time on your feet without stress. It keeps the hard days hard.',
    brickR: 'Brick part 2: after the ride, change and get on the treadmill — a separate workout, start it when you’re set up.',
  }[item.role] || (fitMode() ? 'From your fitness week.' : 'From your week.') : {
    runQ: `Race-power blocks at ${runQPct(item)}% CP${['base', 'build'].includes(triOpts().ramp?.phase) ? ' — a little under race power this early; it climbs to race power as the race gets closer' : ''}${fbTxt(' (nudged up — runs have kept feeling easy)', ' (eased a little — runs have kept feeling hard)')}: makes ${T.raceOf(raceType()).short} run pace feel normal.${runStepTxt((n) => `+${n}% power`, 'runQ')}`,
    runI: `Intervals above race pace: they raise the ceiling so ${T.raceOf(raceType()).short} pace feels easier.${runStepTxt(() => 'a little more power', 'runI')}`,
    runL: `Long run: 10 min past your longest recent run${fbTxt(`, plus ${Math.round(10 * b)} because runs have kept feeling easy`, `, minus ${Math.round(-10 * b)} because runs have kept feeling hard`)}, capped at the phase target.`,
    runE: P.weekKind(gym.planState()) === 'tri' && P.locationOn(gym.planState(), item.date || P.iso(), settings.location) === 'hitch'
      ? 'Easy run: time on your feet without stress (no pool offshore, so a short run takes the swim’s place).'
      : `Easy run, under 80% CP: time on your feet without stress — most ${T.raceOf(raceType()).short} fitness is built from easy running, and it keeps the hard days hard.`,
    brickR: 'Brick part 2: after the ride, change and get on the treadmill — a separate workout, start it when you’re set up.',
  }[item.role] || `From your ${T.raceOf(raceType()).short} week.`;
  return { id: item.ref, reason: why + (rd?.status === 'red' ? ' Readiness is low — still do it, at the bottom of each range.' : '') };
}
// Why each strength day on the 70.3 week is what it is (gym split / Tonal focus).
const STRENGTH_WHY = {
  lower: 'Legs: a heavy squat and a hip hinge at 4–6 reps, then one leg at a time, hamstrings or hips, calves and core. Always with weight. It makes cycling and running cheaper. The main lifts stay the same for about two hitches so the weight can go up. Lift after today’s endurance session.',
  'tn-lower': 'Legs: a squat and a hip hinge at 4–6 reps, then one leg at a time, calves and core. Always with weight. It makes running and cycling cheaper. The main lifts stay the same for a few weeks.',
  push: 'Push + core: presses at 8–12 reps, shoulders, triceps and core — posture late in the run. Accessories change every session.',
  Legs: 'Heavy legs: a strength class (heavier, fewer reps) is picked over HIIT/burn classes — heavy lifting makes cycling and running cheaper without adding bulk, high-rep burn just adds fatigue. Lift after today’s endurance session.',
  pull: 'Pull + core: rows, pull-ups/pulldowns — the swim muscles — and core for holding position on the bike.',
  Pull: 'Pull + core: back and core — the swim muscles and position on the bike.',
  upper: 'Push + core: presses at 6–10 reps and core — posture late in the run.',
  Push: 'Push + core: chest, shoulders and core.',
};

// The reason for a planned strength day, ending with what's coming up on this race's week (not always "the long ride").
// A planned leg day that became upper body because he trained legs the day before (plan.js legsAgain).
const didLegsTxt = (item) => (item.legsDid && item.auto && !P.legsItem(item) ? `You did legs ${item.legsDid === P.addDays(P.iso(), -1) ? 'yesterday' : `on ${P.parse(item.legsDid).toLocaleDateString([], { weekday: 'long' })}`}, so this leg day is upper body. ` : dealtTxt(item));
// Swapped after a missed strength day: the freshest muscles go first (plan.js redeal).
function dealtTxt(item) {
  const d = P.dealtFor(gym.planState(), item);
  if (d && P.skipped(gym.planState(), d)) return `You skipped ${P.parse(d).toLocaleDateString([], { weekday: 'long' })}, so the plan changed: the freshest muscles go first. `;
  return d ? `You missed strength on ${P.parse(d).toLocaleDateString([], { weekday: 'long' })}, so the plan changed: the freshest muscles go first. ` : '';
}
const OWN_WHY = { legs: 'Legs first while they’re fresh: a squat, a hip hinge, then single-leg work, with full rests.', push: 'Presses, shoulders and triceps.', pull: 'Rows, pulldowns and biceps.', core: 'Core.' };
function strengthWhy(focus, date = P.iso()) {
  if (MX.mixNow()) return OWN_WHY[/lower|legs/i.test(focus) ? 'legs' : /push|upper2/i.test(focus) ? 'push' : /pull|upper/i.test(focus) ? 'pull' : 'core'];
  const base = STRENGTH_WHY[focus]; if (!base) return '';
  if (/^pull$/i.test(focus) && !T.raceOf(raceType()).sports.includes('swim')) return `Pull + core: rows, pull-ups/pulldowns and core — a strong back keeps you upright when ${fitMode() ? 'you’re tired' : 'the race gets long'}.`;
  if (!/^(push|upper|Push)$/.test(focus)) return base;
  const pl = gym.planState(), its = P.itemsIn(pl, P.addDays(date, 1), P.addDays(date, 2), settings.location);
  const KEY = { L: 'the long ride', brickB: 'the long ride and brick', runL: 'the long run', runQ: `the ${P.ROLE_NAME.runQ}`, runI: 'the run intervals', Q: 'the quality ride' };
  const next = its.find((i) => KEY[i.role]);
  if (!next) return base + ' Upper body only, so your legs stay fresh for the runs and rides.';
  const when = next.date === P.addDays(date, 1) ? 'tomorrow' : P.parse(next.date).toLocaleDateString([], { weekday: 'long' });
  return `${base} Keep legs out of it — ${KEY[next.role]} ${next.role === 'runI' ? 'are' : 'is'} ${when}.`;
}

// ---------------------------------------------------------------- the week in a paragraph
function weekParagraph(r) {
  const home = whereNow() === 'home';
  const pl = gym.planState(), from = P.iso(), ev = cyc().plan.event, inWeek = ev && ev >= from && ev <= P.addDays(from, 6);
  // Up to the race, when it's this week: what comes after it isn't this week's work.
  const to = inWeek ? P.addDays(ev, -1) : P.addDays(from, 6);
  const items = to >= from ? P.itemsIn(pl, from, to, settings.location) : [];
  const day = (d) => (d === from ? 'today' : d === P.addDays(from, 1) ? 'tomorrow' : P.parse(d).toLocaleDateString([], { weekday: 'short' }));
  const days = (f) => [...new Set(items.filter(f).map((i) => day(i.date)))];
  const on = (d) => (/^to/.test(day(d)) ? day(d) : `on ${day(d)}`);
  const list = (a) => (a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a.at(-1) : a[0] || '');
  const strength = items.filter((i) => i.kind === 'gym' || i.kind === 'tonal');
  const legs = days((i) => (i.kind === 'gym' || i.kind === 'tonal') && /lower|Legs/.test(i.focus || ''));
  const swims = days((i) => i.kind === 'swim');
  const longRide = items.find((i) => i.kind === 'bike' && i.role === 'L'), brick = items.find((i) => i.role === 'brickR'), longRun = items.find((i) => i.role === 'runL');
  const lr = longRide && workoutById(longRide.ref), ln = longRun && workoutById(longRun.ref);
  const best = Object.entries(r.ready).filter(([k, v]) => k !== 'overall' && v != null).sort((a, b) => b[1] - a[1]);
  const weak = r.top.filter((c) => home || !c.homeOnly).map((c) => c.title.toLowerCase());
  const sw = swimState(), RT0 = T.raceOf(raceType());
  const parts = [];
  const bl = fitMode() ? blockNow() : null;
  if (bl) parts.push(`Week ${bl.week} of 12, ${T.phaseLabel(r.phase, raceType()).toLowerCase()}. You’re at ${r.ready.overall}% of what this part of the block asks for${best.length > 1 ? `: ${best.map(([k, v]) => `${k} ${v}%`).join(', ')}` : ''}.`);
  else parts.push(`You’re ${r.ready.overall}% race-ready${ev && ev < from ? '' : inWeek ? (ev === from ? ' — and it’s race day' : ` and it’s race week: the ${esc(RT0.short)} is ${on(ev)}`) : r.weeksToGo != null ? ` with ${r.weeksToGo} weeks to go (${T.PHASE_LABEL[r.phase].toLowerCase()} phase)` : ''}: ${best.map(([k, v]) => `${k} ${v}%`).join(', ')}.`);
  if (!bl && best.length > 1 && best[0][1] > 0) parts.push(`${best[0][0][0].toUpperCase() + best[0][0].slice(1)} is your strongest leg.`);
  const plan = [];
  if (home && swims.length) plan.push(`${swims.length} swim${swims.length > 1 ? 's' : ''} (${list(swims)}) at swim level ${sw.level} — ${T.SWIM_LEVELS[sw.level].label.toLowerCase()}, building to ${(r.raceInfo?.dist?.swim || (bl ? 1500 : 1900)).toLocaleString()} m non-stop`);
  if (lr) plan.push(`a ${T.fmtMin(Math.round(compile(lr, 1).total / 60))} long ride ${on(longRide.date)}${brick ? ' with a brick run after (change, then start the run)' : ''}`);
  else if (brick) plan.push(`a brick ${on(brick.date)} (ride, change, then run)`);
  if (ln) plan.push(`a ${T.fmtMin(Math.round(compile(ln, 1).total / 60))} long run ${on(longRun.date)}`);
  // Today's run as Today has it (the guard may have made it an easy one).
  const keyRuns = items.filter((i) => i.role === 'runI' || i.role === 'runQ').map((i) => `${workoutById((i.date === from && ui.todayRes?.[i.id]?.ref) || i.ref)?.name || 'run'} ${day(i.date)}`);
  if (keyRuns.length && P.weekKind(pl) === 'run') plan.push(`key runs: ${list(keyRuns)}`);
  else if (bl) { const hard = [...keyRuns, ...days((i) => i.role === 'Q').map((d) => `quality ride ${d}`)]; if (hard.length) plan.push(`hard sessions: ${list(hard)}`); }
  const easyRides = days((i) => i.kind === 'bike' && i.role === 'E');
  if (easyRides.length && P.weekKind(pl) === 'run') plan.push(`${home ? 'the bike' : 'the BikeErg'} ${list(easyRides)} (${ridePhase(from).taper ? 'easy spins this close to the race' : 'easy next to a hard run, harder only when recovery is good'})`);
  const FOC = { lower: 'legs', Legs: 'legs', upper: 'upper body', Core: 'core', pull: 'pull', Pull: 'pull', upper2: 'push', push: 'push', Push: 'push', full: 'full body', Full: 'full body' };
  if (strength.length) plan.push(`strength ${strength.length}× (${list(strength.map((i) => `${day(i.date)} ${FOC[i.focus] || 'strength'}`))})`);
  if (plan.length) parts.push(`This week: ${list(plan)}.`);
  if (!home && r.raceInfo?.sports?.includes('swim')) parts.push('Offshore there’s no pool, so swims wait until you’re home — the bike and run carry the week.');
  const fb = T.feedbackBias(fbState());
  if (fb.all > 0) parts.push(`Workouts have kept feeling easy, so Forge is pushing ${fb.all >= 0.75 ? 'a notch' : 'a little'} harder — it builds up slowly, no big jumps.`);
  else if (fb.all < 0) parts.push(`Workouts have kept feeling hard, so Forge has eased ${fb.all <= -0.75 ? 'a notch' : 'a little'} — keep telling it how they feel.`);
  return parts.join(' ');
}

// ---------------------------------------------------------------- 70.3: weak spots from Strava (Stryd runs, rides, swims) + Forge
const DISC = { swim: 'Swim', bike: 'Bike', run: 'Run', brick: 'Brick', all: 'Overall' };
// Race type (Race tab): '703' unless Korey picks another. Mirrored into the calendar plan so its week follows the race.
const raceType = () => (T.RACES[cyc().plan.raceType] ? String(cyc().plan.raceType) : '703');
// No race, just fitness (Korey, Dec 28 2026): a race type without a date (tri.js `fit`), in 12-week blocks from
// cyc.plan.fitFrom (a Monday).
const fitMode = () => T.isFit(raceType());
const blockNow = (date = P.iso()) => T.blockAt(cyc().plan.fitFrom || P.mondayOf(P.iso()), date);
// How long a planned strength session is: Today, the Calendar and the watch all say the same (the Calendar said 45 min for
// a day that turned out to be 30). A coming day goes by how close the race is on that day.
function strengthMins(base, item, rc = gym.planState().tri !== false ? raceCtx() : null) {
  if (item.minutes) return Math.max(30, item.minutes);
  // Someone's own week: 30 min next to that day's cardio, the full time on a day of its own.
  if (MX.mixNow()) return item.date && P.itemsOn(gym.planState(), item.date, settings.location).some((i) => CARDS.includes(i.kind)) ? Math.min(30, base) : base;
  if (!rc) return base;
  const ev = cyc().plan.event, wk = ev && item.date ? (Date.parse(ev + 'T12:00:00') - Date.parse(item.date + 'T12:00:00')) / (7 * 864e5) : null;
  const phase = item.date > P.iso() ? T.phaseFor(wk != null && wk < 0 ? null : wk, rc.type) : rc.phase;
  return T.strengthMinutes(base, { type: rc.type, phase, keyDay: !!item.keyDay });
}
function raceCtx() {
  const p = cyc().plan, type = raceType();
  if (T.isFit(type)) { const b = blockNow(); return { type, R: T.raceOf(type), phase: T.phaseFor(b.toGo, type), weeksToGo: null, block: b }; }
  const wk = p.event ? T.daysTo(p.event) / 7 : null;   // whole days: the phase turns at midnight, not at noon
  // A race that's over: back to base (it stayed "race week" for good, with strength cut to 30 min), as in tri.analyze.
  return { type, R: T.raceOf(type), phase: T.phaseFor(wk != null && wk < 0 ? null : wk, type), weeksToGo: wk };
}
// Ride phase on a date. With the race week on, it follows the race type's phases (same as the Race tab) and has no
// scheduled recovery weeks (Korey: no deloads except the week before the race; readiness pushes, it doesn't coddle).
const RIDE_PHASE = { base: 'Base', build: 'Build', specific: 'Specialty', taper: 'Specialty', race: 'Race week' };
function ridePhase(date) {
  if (gym.planState().tri === false) return C.phaseOn(date, cyc().plan);
  const p = cyc().plan;
  if (fitMode()) { const f = T.phaseFor(blockNow(date).toGo, raceType()); return { phase: RIDE_PHASE[f], race: f, week: null, recovery: false, taper: false, weeksToGo: null }; }
  const wk = p.event ? (Date.parse(p.event + 'T12:00:00') - Date.parse(date + 'T12:00:00')) / (7 * 864e5) : null;
  if (wk != null && wk < 0) return { phase: 'Base', race: 'base', week: null, recovery: false, taper: false, weeksToGo: null };
  const ph = T.phaseFor(wk, raceType());
  return { phase: RIDE_PHASE[ph], race: ph, week: null, recovery: false, taper: ph === 'taper' || ph === 'race', weeksToGo: wk == null ? null : Math.max(0, Math.round(wk)) };
}
// The calendar plan syncs newest-wins as a whole, so the race switch is set only after a pull has brought this
// device the other devices' plan (Fable: a stale plan stamped at start-up could win over newer edits made elsewhere).
// Offline (pull failed) it still runs: the race week matters more than a possible edit from another device.
// Only once this phone has the other one's settings: a fresh install would stamp its empty ones as the newest and wipe
// the goal, the never-suggest list and the Tonal settings everywhere.
function goalOnce() {
  if (settings.relayUrl && !gym.pullOk()) return;
  if (!store.isNew && !MX.mixNow() && gym.planState().tri !== false && gym.goalOnce('tri', 'triGoalSet')) setTimeout(() => toast(fitMode() ? 'Strength goal set: heavy legs, 4–6 reps' : `Strength goal set for your ${T.raceOf(raceType()).short}: heavy legs, 4–6 reps`), 1500);
}
function afterPlanPull() { try { goalOnce(); startLegs(); syncRaceToPlan(); keepOwnWeek(); } catch (e) { console.warn(e); } }
// The race was saved, changed or cleared here: into the plan — after a plan pull that's on its way (it runs afterPlanPull
// itself; written now, this older copy would replace the other device's newer one) — and the plan is checked again.
function raceToPlan() { if (planPull) planPull.finally(checkPlan); else { syncRaceToPlan(); checkPlan(); } }
// Was a race (plan.race: { date, type }) run? Its sport on that day, and most of it: an easy ride on a race day that didn't
// happen isn't the race.
function raceRan(r) {
  const RT = T.raceOf(r.type), acts = allActivities().filter((a) => RT.sports.includes(a.sport) && P.iso(new Date(a.startedAt)) === r.date);
  if (RT.sports.join() !== 'run') return acts.reduce((t, a) => t + (a.summary?.secs || 0), 0) >= 45 * 60;
  // Forge stopped on the watch in the middle of it: the pieces of that day together.
  if (acts.some((a) => a.cut) && acts.reduce((t, a) => t + (a.summary?.distance || 0), 0) >= 0.9 * RT.dist.run) return true;
  return acts.some((a) => { const m = a.summary?.distance || 0; return m > 0 ? m >= 0.9 * RT.dist.run : (a.summary?.secs || 0) >= RT.dist.run / 4; });
}
// Leg days keep clear of the weeks around them from the Monday after this version first opened on any device
// (plan.legsFrom): set once, never moved — a second device moving it on would put a week in progress back to its old days.
function startLegs() {
  if (settings.relayUrl && !gym.pullOk()) return;      // offline: not before this device has the other one's plan
  const pl = gym.planState();
  if (!pl.legsFrom) gym.setPlan({ ...pl, legsFrom: P.addDays(P.mondayOf(P.iso()), 7) }, false);
}
function syncRaceToPlan() {
  // No race means no date, whichever device set what.
  if (fitMode() && cyc().plan.event) cyc().plan.event = null;
  const pl = gym.planState(), t = raceType(), ev = cyc().plan.event;
  // A race date ahead: the calendar is always the race's week (Korey: "today's workouts should be working towards
  // target race") — an old "plain cycling + strength week" switch can't leave Today off-plan.
  const tri = (ev && ev >= P.iso()) || fitMode() ? true : pl.tri;
  // The plan knows the race: the days after it are easy (plan.restAfter). The one just run is kept when the next is set.
  const was = pl.race || null, same = (was?.date || null) === (ev || null) && (!ev || was.type === t || ev < P.iso()), race = same ? was : ev ? { date: ev, type: t } : null;
  const raced = !same && was && (was.date < P.iso() || (was.date === P.iso() && raceRan(was))) && !was.missed ? was : pl.raced || null;
  if ((pl.raceType || '703') !== t || tri !== pl.tri || !same) gym.setPlan({ ...pl, raceType: t, tri, race, raced }, false);
}
function triAnalysis() {
  const acts = allActivities().filter((a) => a.sport === 'bike' || a.sport === 'run' || a.sport === 'swim');
  const p = cyc().plan;
  return { r: T.analyze(acts, { ftp: settings.ftp, cp: settings.cp, raceDate: p.event || null, raceName: p.eventName || '', raceType: raceType(), where: whereNow(), swimLevel: swimState().level, bias: T.feedbackBias(fbState()), toGo: fitMode() ? blockNow().toGo : null,
    // (Intervals: a run with the jogs in never averages race pace.)
    reps: (runCpRuns() || []).flatMap((x) => (x.at >= Date.now() - 42 * 864e5 ? x.reps || [] : [])) }), n: acts.length };
}
const raceLine = (r) => (r.weeksToGo != null ? `${r.weeksToGo} wk to ${esc(r.raceName || 'race day')} · ${T.PHASE_LABEL[r.phase]}` : 'Set your race date');
// Which of this week's planned sessions work on a weak spot (Korey: weak spots with their own workout picks were
// confusing next to Today — so they now point at the plan, which is already built from the same analysis).
const COVER = {
  'swim-none': (i) => i.kind === 'swim', 'swim-freq': (i) => i.kind === 'swim', 'swim-long': (i) => i.kind === 'swim' && /long/.test(i.ref || ''),
  brick: (i) => i.role === 'brickR', 'bike-long': (i) => i.role === 'L' || i.role === 'brickB', 'bike-freq': (i) => i.kind === 'bike',
  'run-long': (i) => i.role === 'runL', 'run-pace': (i) => i.role === 'runQ' || i.role === 'brickR', 'run-freq': (i) => i.kind === 'run', 'run-ef': (i) => i.role === 'runE' || i.role === 'runL',
  volume: (i) => i.role === 'L' || i.role === 'runL',
};
let weekCache = { key: '', items: [] };
function weekItems() {
  const from = P.iso(), key = from + '|' + JSON.stringify(gym.planState()).length + '|' + settings.location + '|' + raceType();
  if (weekCache.key !== key) weekCache = { key, items: P.itemsIn(gym.planState(), from, P.addDays(from, 6), settings.location) };
  return weekCache.items;
}
function planWorkoutId(item) {
  const rd = tonal.cachedReadiness()?.readiness || null;
  if (item.date === P.iso() && ui.todayRes?.[item.id]?.ref) return ui.todayRes[item.id].ref;
  if (item.kind === 'bike') return rideFor(item, null, rd?.status, rd).id;
  if (item.kind === 'run') return runFor(item, rd).id;
  return item.ref;
}
function coverHTML(c) {
  const f = COVER[c.id]; if (!f) return '';
  const day = (d) => (d === P.iso() ? 'Today' : P.parse(d).toLocaleDateString([], { weekday: 'short' }));
  const hits = weekItems().filter(f).slice(0, 3).map((i) => ({ i, w: workoutById(planWorkoutId(i)) })).filter((x) => x.w);
  if (!hits.length) return c.homeOnly && whereNow() !== 'home' ? '<div class="fc-cov mute">Swims wait until you’re home — no pool offshore.</div>'
    : `<div class="fc-cov mute">Not in this week’s plan. <button class="linkbtn" data-tri-cal="${c.fix.join(',')}">Add it to the calendar</button></div>`;
  return `<div class="fc-cov"><span class="mute">Your plan covers it:</span> ${hits.map(({ i, w }) => `<button class="linkbtn" data-tri-info="${w.id}">${day(i.date)} · ${esc(w.name)} ›</button>`).join(' ')}</div>`;
}
function checkHTML(c, full) {
  return `<div class="fc-item d-${c.disc}">
    <div class="fc-k">${DISC[c.disc]}</div>
    <div class="fc-t">${esc(c.title)}</div>
    <div class="fc-e">${esc(c.evidence)}</div>
    ${full ? `<div class="fc-why">${esc(c.why)}</div>` : ''}
    ${coverHTML(c)}
  </div>`;
}
// The race this training is for: one line on Today, and at the top of Plan → race the countdown, where you are in its
// phases, how ready each leg is and this week's top focus.
function renderFocus() {
  renderRateCard();
  const own = EZ.on() ? MX.homeTop() : ''; $('#focus').classList.toggle('race', !!own); $('#focus').innerHTML = own || goalBar(); { const m = EZ.on() ? '' : MX.hisMeter(); $('#fit-card').innerHTML = m; $('#fit-card').hidden = !m; } $('#focus').hidden = false;
  if ($('#view-race').classList.contains('active')) { const h = $('#race .race-hero'); if (h) { h.outerHTML = raceHero(); drawAhead(); } }
}
// The bar toward the race, back on Today (Korey, Dec 28 2026: "I miss the progress bar towards race goal"): how far through
// the plan he is, phase by phase, how race-ready, and his goal time against what his training says today. Without a race
// it's the 12-week block and his fitness.
function goalBar() {
  const p = cyc().plan, rc = raceCtx(), days = raceDays(), box = (name, right, tl, l, r) => `<div class="gb-t"><b>${name}</b><span>${right}</span></div>${tl}<div class="gb-s"><span>${l}</span><span>${r}</span></div>`;
  if (rc.block) {
    const f = fitnessNow();
    return box('Building fitness', `Week ${rc.block.week} of 12`, phaseBar(rc), T.phaseLabel(rc.phase, rc.type), f ? `Fitness ${Math.round(f.ctl)}${f.up ? `, ${f.up > 0 ? `up ${f.up}` : `down ${-f.up}`} ${f.since}` : ''}` : '');
  }
  if (days == null || days < 0) return `<div class="gb-t"><b>${days == null ? 'Set your race' : 'Race done'}</b>${CHEV}</div><div class="gb-s"><span>${days == null ? 'Or just build fitness, without one' : 'Set the next one, or just build fitness'}</span></div>`;
  const c = raceCount(days, rc), { r, n } = triAnalysis(), g = goalNow();
  return box(esc(p.eventName || rc.R.label), days === 0 ? 'Race day' : `${c[0]} ${c[1]}`, phaseBar(rc), `${T.PHASE_LABEL[rc.phase]}${n ? `, ${r.ready.overall}% ready` : ''}`, g ? `now ${fmtRace(g.now)}, goal ${fmtRace(g.goal)}` : '') + (n ? aheadLine() : '');
}
// His goal time and what his training says he'd run today (run races with a goal set on the race page).
function goalNow() { try { const r = raceSpec(); return r && !r.need && r.goal ? { goal: r.goal, way: r.way, now: Math.round(RPC.bestTime(r.dist, r)) } : null; } catch (e) { return null; } }
// Fitness (the 42-day load, as in History) and how it moved since this block began — or over a week, in its first one.
let fitCache = { key: '' };
// The number of a week of one's own (0 to 100), the same on Today, the plan page and in Progress.
const ownFit = () => FT.fitness(workLately(), P.iso(), Date.now(), settings.fitBase);
function fitnessNow() {
  const b = blockNow(), acts = allActivities(), key = [P.iso(), b.day, acts.length, acts[0]?.startedAt, gym.allSessions().length].join('|');
  if (fitCache.key === key) return fitCache.v;
  let v = null;
  try {
    const now = Date.now(), n = b.day >= 7 ? b.day : 7, own = EZ.on() && ownFit();
    if (EZ.on()) { const s = own?.series || [], was = s[Math.max(0, s.length - 1 - n)]; fitCache = { key, v: own ? { ctl: own.score, up: own.score - Math.round(was?.v ?? own.score), since: b.day >= 7 ? 'this block' : 'in 7 days' } : null }; return fitCache.v; }
    const pm = PGM.shownDays(PGM.pmc(fitLoads(), { days: n + 2, now })).slice(-n - 1), last = pm[pm.length - 1];
    if (last?.ctl) v = { ctl: last.ctl, up: Math.round(last.ctl - pm[0].ctl), since: b.day >= 7 ? 'this block' : 'in 7 days' };
  } catch (e) { console.warn(e); }
  fitCache = { key, v };
  return v;
}
// ---------------------------------------------------------------- how ready he'll be (js/ahead.js)
// Korey: "Can you make a how ready i will be under the race readiness and anything you can think else to add". The plan played
// forward to race day (or the end of the fitness block). It takes a moment, so it's kept until something it uses changes; Today
// asks for it without waiting (now = false) and is drawn again when it's there.
let aheadCache = { key: '', v: null }, aheadT = 0;
function aheadNow(now = true) {
  const end = fitMode() ? P.addDays(cyc().plan.fitFrom || P.mondayOf(P.iso()), blockNow().n * T.BLOCK_WEEKS * 7 - 1) : cyc().plan.event, today = P.iso();
  if (!end || end <= today) return null;
  const acts = allActivities().filter((a) => a.sport === 'bike' || a.sport === 'run' || a.sport === 'swim'), pl = gym.planState();
  const sp = raceSpec(), key = [today, end, raceType(), sp?.eff?.toFixed(6), sp?.tau, pushSetting(), acts.length, acts[0]?.startedAt, settings.cp, settings.ftp, cyc().plan.goal, cyc().plan.pace, settings.location, swimState().level, fbState().length, gym.allSessions().length, JSON.stringify({ ...pl, comp: 0 })].join('|');
  if (aheadCache.key === key) return aheadCache.v;
  if (!now) { clearTimeout(aheadT); aheadT = setTimeout(() => { if (session) return; aheadNow(); renderFocus(); }, 400); return null; }
  let v = null;
  try { v = lookAheadNow(acts, pl, end, today); } catch (e) { console.warn('ahead', e); }
  aheadCache = { key, v };
  return v;
}
function lookAheadNow(acts, pl, end, today) {
  const F = fitMode(), bias = T.feedbackBias(fbState()), spec = raceSpec(), done = new Set(matchDone(P.itemsOn(pl, today, settings.location), actsByDate(today, today)[today] || []).planned.filter((x) => x.act).map((x) => x.item.id));
  const items = P.itemsIn(pl, today, F ? end : P.addDays(end, -1), settings.location).filter((i) => !done.has(i.id));
  const opts = (d) => ({ ftp: settings.ftp, cp: settings.cp, raceDate: F ? null : end, raceType: raceType(), swimLevel: swimState().level, bias, toGo: F ? Math.max(0.1, T.blockAt(cyc().plan.fitFrom || P.mondayOf(today), d).toGo) : null });
  // One of each kind is worked out, not every session of the coming months.
  const phase = (d) => (F ? '' : T.phaseFor((P.dayNum(end) - P.dayNum(d)) / 7, raceType())), short = (d) => ['taper', 'race'].includes(phase(d));
  const mins = new Map(), loads = new Map(), kind = (i) => [i.kind, i.role || i.focus || '', i.kind === 'gym' || i.kind === 'tonal' ? '' : i.ref, short(i.date) ? phase(i.date) : ''].join('|');
  // The taper's sessions as they'll be then (shorter), not as they'd be today.
  const thenW = (i, next) => T.resolve(i.ref, { ...triOpts(), ramp: T.rampOf((P.dayNum(end) - P.dayNum(i.date)) / 7, raceType()), next });
  const minutesOf = (i) => { const k = kind(i); if (!mins.has(k)) { let m = 0; try { const w = workoutById(i.ref); m = i.kind === 'swim' ? w?.minutes || 0 : w ? compile(w, 1).total / 60 : 0; } catch (e) { m = 0; } mins.set(k, m); } return mins.get(k); };
  const loadOf = (i, next = null) => { const k = kind(i); if (!loads.has(k)) { let L = 40; try { const w = next && short(i.date) && String(i.ref || '').startsWith('tri:') && i.kind !== 'swim' ? thenW(i, next) : null; L = w ? plannedLoad(w, refFor(w.sport)).TSS : itemLoad(i); if ((i.kind === 'gym' || i.kind === 'tonal') && phase(i.date) === 'race') L *= 0.65; } catch (e) { L = 40; } loads.set(k, L); } return loads.get(k); };      // (race week lifts less: fewer sets)
  const now = Date.now(), pm = PGM.pmc(fitLoads(), { days: 43, now }), y = pm.at(-2), t = pm.at(-1);
  const v = AH.lookAhead({ acts, items, type: raceType(), end, today, opts, minutesOf, loadOf, fit: y?.ctl ? { ctl: y.ctl, atl: y.atl } : null, loadToday: t?.load || 0, cap: (sim, at) => { const c = GD.longRunCap(sim, at, { push: pushSetting() }); return c && !c.warn ? c.min : null; }, race: spec && !spec.need ? spec : { cp: settings.cp } });
  if (v) v.fitNow = PGM.shownDays(pm).at(-1)?.ctl ?? null;
  // One likely time everywhere: rounded, and today's own once there's no training left to gain from.
  return v && { ...v, likely: v.time ? (v.weeks > 0.5 ? RPC.roundTime(v.time.mid) : Math.round(v.time.now)) : null, F, end, past: pm.slice(0, -1).map((x) => ({ date: x.date, ctl: x.ctl })), way: spec?.way || null, short: T.raceOf(raceType()).short };
}
// About: a finish time months ahead isn't known to the second.
const aboutTime = (s) => { const k = s >= 2 * 3600 ? 60 : s >= 3600 ? 30 : 10; return fmtRace(Math.round(s / k) * k); };
const aheadLine = () => { const v = aheadNow(false); return v && !v.resting ? `<div class="gb-s"><span>With the plan, ${v.plan.overall}% by race day</span><span>${v.likely ? `about ${fmtRace(v.likely)}` : ''}</span></div>` : ''; };
const FRESH = (x) => (x > 15 ? 'very fresh' : x > 5 ? 'fresh' : x >= -10 ? 'not tired' : 'still tired');
const GOAL_THEN = { easy: ['var(--good)', 'Within reach by then'], good: ['var(--good)', 'A good goal by then'], limit: ['var(--good)', 'Right at your limit by then'], stretch: ['var(--warn)', 'A stretch, even by then'], out: ['var(--bad)', 'Too fast, even by then'] };
const LEG = { swim: ['swim', 'Swims', 'Long swim'], bike: ['ride', 'Rides', 'Long ride'], run: ['run', 'Runs', 'Long run'] };
function aheadHTML() {
  const v = aheadNow(); if (!v) return '';
  const day = (d) => P.parse(d).toLocaleDateString([], { month: 'short', day: 'numeric' }), long = (s, x) => (s === 'swim' ? `${x.toLocaleString()} m` : T.fmtMin(x)), wk = (x) => +x.toFixed(1);
  const row = (name, x, sub, cls = '') => `<div class="hl ${cls}"><div class="hl-h"><span>${name}</span><b>${x}%</b></div><div class="hl-bar"><i style="width:${Math.max(2, x)}%"></i></div>${sub ? `<div class="ah-s">${sub}</div>` : ''}</div>`;
  const parts = (r) => (v.legs.length > 1 ? v.legs.map((k) => `${k} ${r[k]}%`).join(', ') : '');
  const g = v.gap, own = v.own && !v.same && !v.resting, gap = own && g ? `<p class="ah-p"><b>What would help most:</b> ${g.k === 'often' ? `${LEG[g.sport][0]} ${g.goal}× a week. At your rate it’s ${wk(g.v)}×.` : `the long ${LEG[g.sport][0]}. At your rate it gets to ${long(g.sport, g.v)}, the ${v.F ? 'block' : 'race'} asks for ${long(g.sport, g.goal)}.`}</p>` : '';
  const num = (n, k, e) => `<div><b>${n}</b><span>${k}</span><em>${e}</em></div>`, t = v.time, f = v.fitness, c = v.cp, up = f ? Math.round(f.then) - Math.round(v.fitNow ?? f.now) : 0;
  const nums = [t ? num(fmtRace(v.likely), `${esc(v.short)}, likely`, v.weeks > 0.5 ? `${aboutTime(t.fast)} to ${fmtRace(Math.min(RPC.roundTime(t.slow), Math.floor(t.now / 10) * 10))}` : 'what you have now') : v.F && c ? num(`${c.mid} W`, 'Run power (CP)', `${c.low} to ${c.high} W, ${c.now} now`) : '',
    f ? num(Math.round(f.then), 'Fitness', up > 0 ? `up ${up} from now` : up < 0 ? `down ${-up} from now` : 'as now') : '', f && !v.F ? num(`${f.fresh > 0 ? '+' : f.fresh < 0 ? '−' : ''}${Math.abs(Math.round(f.fresh))}`, 'Freshness', FRESH(f.fresh)) : ''].filter(Boolean).join('');
  const w = v.goal && !v.way && GOAL_THEN[v.goal.then.verdict], goal = w ? `<div class="rp-say" style="--c:${w[0]}"><b>${fmtRace(v.goal.t)}: ${w[1].toLowerCase()}</b><div class="sub">It takes ${v.goal.then.need} W for the race. You can hold about ${v.goal.now.can} W that long now, likely ${v.goal.then.can} W by then${v.goal.then.verdict === 'out' && v.goal.best.verdict !== 'out' ? ', a little more if everything goes well' : ''}.</div></div>` : '';
  const steps = v.resting ? [] : [...v.steps.flatMap((s) => [s.by ? [LEG[s.sport][2], `${s.was ? `${long(s.sport, s.was)} now` : 'none yet'}, ${long(s.sport, s.top)} by ${day(s.by)}`] : s.was >= s.goal ? [LEG[s.sport][2], `${long(s.sport, s.was)}, long enough already`] : null,
    s.wkPlan > s.wk + 0.2 ? [`${LEG[s.sport][1]} a week`, `${s.wk ? `${wk(s.wk)} now` : 'none now'}, ${Math.round(s.wkPlan * 2) / 2} with the plan`] : null]).filter(Boolean), ...(v.hard ? [['Hard sessions', `${v.hard} to go`]] : [])];
  return `<div class="ahead"><div class="fc-title">${v.F ? 'By the end of this block' : 'How ready you’ll be on race day'}</div>
    ${v.resting ? `${row('Race-ready', v.plan.overall, parts(v.plan))}<p class="ah-p">The training is in. From here rest makes you faster, more work doesn’t.</p>` : `${row('If you do the plan', v.plan.overall, parts(v.plan))}${own ? row('Training like the last 4 weeks', v.own.overall, [parts(v.own), t ? `about ${aboutTime(t.own)} for the ${esc(v.short)}` : ''].filter(Boolean).join(', '), 'own') : ''}${v.late ? '<p class="ah-p">Too close to race day to change much. Do what’s left of the plan and rest.</p>' : v.same ? '<p class="ah-p">You’re training the way the plan asks. Keep it going.</p>' : ''}${gap}`}
    <div class="gym-l">${v.F ? 'By then' : 'On the day'}${v.resting ? '' : ', if you do the plan'}</div><div class="fit-nums ah-n">${nums}</div>${goal}
    ${steps.length ? `<div class="gym-l">What gets you there</div><dl class="ah-l">${steps.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>` : ''}
    ${v.line && v.line.length > 7 ? `<div class="gym-l">Fitness until ${v.F ? 'the end of the block' : 'race day'}</div><div id="ahead-chart"></div>` : ''}
    <details class="ah-how"><summary class="meta">How this is worked out</summary><p class="fine">Forge plays your plan forward, session by session, on top of what you’ve really done, then checks it against what ${v.F ? 'the end of the block' : 'race day'} asks for. The second number does the same at the rate you trained the last 4 weeks. It changes as you train, skip days or change the plan.${t ? ' The time is an estimate: runners like you got about 3 to 6% faster over 10K in 10 to 12 weeks of training, some hardly at all, some 9%. Heat, hills, sleep and a bad day aren’t in it.' : ''}</p></details></div>`;
}
// The fitness line: what was, and where the plan takes it. A point a week, and the day itself.
function drawAhead() {
  const host = $('#ahead-chart'), v = aheadCache.v; if (!host || !v?.line) return;
  const past = v.past.filter((_, i, a) => (a.length - 1 - i) % 7 === 0), next = v.line.filter((_, i, a) => (i + 1) % 7 === 0 || i === a.length - 1).filter((x, i, a) => i !== a.length - 2 || P.dayNum(a.at(-1).date) - P.dayNum(x.date) > 2);
  const xs = [...past, ...next].map((x) => Date.parse(x.date + 'T12:00:00')), r = (x) => Math.round(x * 10) / 10;
  PG.chart(host, { xs, xFmt: (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }), h: 140, label: 'Fitness so far and with the plan', series: [
    { name: 'So far', color: '#cbeff8', ys: [...past.map((x) => r(x.ctl)), ...next.map(() => null)] },
    { name: 'With the plan', color: '#8a9499', dash: '5 5', ys: [...past.map((x, i) => (i === past.length - 1 ? r(x.ctl) : null)), ...next.map((x) => r(x.ctl))] }] });
}
// The plan as one line: its phases, lit up to now, with a marker for today.
function phaseBar(rc) {
  const F = !!rc.block, [tp, sp, bd] = rc.R.weeks, wk = F ? rc.block.toGo : Math.max(0, rc.weeksToGo);
  const H = F ? T.BLOCK_WEEKS : Math.max(bd + 6, Math.ceil(wk) + 2);
  const segs = (F ? [['base', H, bd], ['build', bd, sp], ['specific', sp, 0]] : [['base', H, bd], ['build', bd, sp], ['specific', sp, tp], ['taper', tp, 1], ['race', 1, 0]]).filter(([, a, b]) => a > b);
  const SHORT = { base: 'Base', build: 'Build', specific: F ? 'Peak' : 'Specific', taper: 'Taper', race: '' };
  const at = (w) => Math.max(0, Math.min(100, ((H - w) / H) * 100)), pos = at(wk);
  return `<div class="hero-tl" role="img" aria-label="${T.phaseLabel(rc.phase, rc.type)}${F ? `, week ${rc.block.week} of 12` : ` phase, ${Math.round(wk)} weeks to race day`}">
      ${segs.map(([k, a, b]) => `<i class="ht-${k}${k === rc.phase ? ' on' : ''}" style="width:${(((a - b) / H) * 100).toFixed(2)}%"></i>`).join('')}
      <u style="width:${pos.toFixed(1)}%"></u><b class="ht-now" style="left:${pos.toFixed(1)}%"></b></div>
    <div class="hero-tl-l">${segs.map(([k, a, b]) => `<span style="width:${(((a - b) / H) * 100).toFixed(2)}%"${k === rc.phase ? ' class="on"' : ''}>${(a - b) / H > 0.09 ? SHORT[k] : ''}</span>`).join('')}</div>`;
}
$('#fit-card').addEventListener('click', () => MX.fitSheet());
$('#focus').addEventListener('click', (e) => { if (e.target.closest('[data-fit]')) { MX.fitSheet(); return; } openTab('race'); });
$('#focus').addEventListener('keydown', (e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTab('race'); } });
const raceDays = () => { const ev = cyc().plan.event; return ev ? P.dayNum(ev) - P.dayNum(P.iso()) : null; };   // calendar days, 0 = race day
const raceCount = (days, rc) => (days >= 14 ? [Math.round(Math.max(0, rc.weeksToGo)), 'weeks to go'] : days === 0 ? ['Today', 'race day'] : [days, days === 1 ? 'day to go' : 'days to go']);
function raceHero() {
  const p = cyc().plan, rc = raceCtx(), RT = rc.R, days = raceDays();
  const { r, n } = triAnalysis();
  const legs = n && !RT.own ? ['swim', 'bike', 'run'].filter((k) => RT.sports.includes(k) && r.ready[k] != null)
    .map((k) => `<div class="hl"><div class="hl-h"><span>${k[0].toUpperCase() + k.slice(1)}</span><b>${r.ready[k]}%</b></div><div class="hl-bar"><i style="width:${Math.max(2, r.ready[k])}%"></i></div></div>`).join('') : '';
  const top = n ? r.top.find((c) => whereNow() === 'home' || !c.homeOnly) : null;
  const focus = RT.own ? '' : `<div class="hero-focus"><span class="hf-k">This week’s focus</span><span class="hf-t">${top ? esc(top.title) : n ? 'No big gaps, keep the plan going' : 'Weak spots and targets come with your data'}</span></div>`;
  if (rc.block) {
    const b = rc.block, f = fitnessNow(), was = fitWas();
    const num = (k, v, d, u = '', since = 'this block') => (v ? `<div><b>${v}</b><span>${k}</span><em>${d > 0 ? `up ${d}${u} ${since}` : d < 0 ? `down ${-d}${u} ${since}` : b.week === 1 ? '' : 'no change yet'}</em></div>` : '');
    return `<div class="race-hero"><div class="hero-top">
      <div class="hero-id"><div class="hero-name">Building fitness</div><div class="hero-date">${RT.own ? 'Your own week' : `${esc(RT.label)}, no race`}</div><div class="hero-k">${T.phaseLabel(rc.phase, rc.type)}${b.n > 1 ? `, block ${b.n}` : ''}</div></div>
      <div class="hero-count"><b>${b.week}</b><span>week of 12</span></div>
    </div>
    ${phaseBar(rc)}
    <div class="fit-nums">${num('Fitness', f ? Math.round(f.ctl) : 0, f?.up || 0, '', f?.since)}${RT.sports.includes('run') && !RT.own ? num('Run power (CP)', settings.cp, settings.cp - was.cp, ' W') : ''}${RT.sports.includes('bike') && !RT.own ? num('Bike power (FTP)', settings.ftp, settings.ftp - was.ftp, ' W') : ''}</div>
    ${legs ? `<div class="hero-legs"><div class="hl-t">Of what this part of the block asks for <b>${r.ready.overall}%</b></div>${legs}</div>` : ''}
    ${n && !RT.own ? aheadHTML() : ''}
    ${focus}</div>`;
  }
  const ready = legs ? `<div class="hero-legs"><div class="hl-t">Race-ready <b>${r.ready.overall}%</b></div>${legs}</div>` : '<p class="hero-sub">Connect Strava in Settings to see how ready each leg is.</p>';
  if (days == null || days < 0) return `<div class="race-hero"><div class="hero-name">${days == null ? 'Set your race' : 'Race done. Set your next one'}</div>
      <p class="hero-sub">Pick the race and its date below and every workout is built toward it. No race in mind? Choose <b>Build fitness</b>.</p>${ready}</div>`;
  const count = raceCount(days, rc), g = goalNow();
  return `<div class="race-hero"><div class="hero-top">
      <div class="hero-id"><div class="hero-name">${esc(p.eventName || RT.label)}</div>
        <div class="hero-date">${P.parse(p.event).toLocaleDateString([], { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' })}</div>
        <div class="hero-k">${T.PHASE_LABEL[rc.phase]}${rc.phase === 'race' ? '' : ' phase'}</div></div>
      <div class="hero-count"><b>${count[0]}</b><span>${count[1]}</span></div>
    </div>
    ${phaseBar(rc)}
    ${g ? `<div class="gb-s"><span>Your training says ${fmtRace(g.now)} today</span><span>goal ${fmtRace(g.goal)}${g.way ? `, ${WAY_SAY[g.way].name.toLowerCase()}` : ''}</span></div>` : ''}
    ${ready}
    ${n && !RT.own ? aheadHTML() : ''}
    ${focus}</div>`;
}
// FTP and CP when this block began (settings.fitLog: every change, oldest first; the first entry holds the values before it).
function fitWas() {
  const t0 = Date.parse((cyc().plan.fitFrom || P.mondayOf(P.iso())) + 'T00:00:00') + (blockNow().n - 1) * T.BLOCK_WEEKS * 7 * 864e5, log = [...(settings.fitLog || [])].sort((a, b) => a.at - b.at);
  const at = (k, now) => { const before = log.filter((x) => x.at <= t0 && x[k]).pop() || log.find((x) => x[k]); return before ? before[k] : now; };
  return { cp: at('cp', settings.cp), ftp: at('ftp', settings.ftp) };
}
// A race or just fitness. The race he had is kept and comes back when he wants one again.
function trainFor(kind, quiet = false) {
  const p = cyc().plan, was = { raceType: p.raceType, event: p.event || null, eventName: p.eventName || '', goal: p.goal || null, pace: p.pace || null, fitFrom: p.fitFrom || null, kept: p.kept || null, fitKept: p.fitKept || null }, pl0 = gym.planState(), wasPl = { tri: pl0.tri, comp: pl0.comp, edits: pl0.edits, past: pl0.past };
  if (T.isFit(kind)) {
    if (kind === 'own' && !MX.mixNow() && !gym.planState().mix) { MX.setupSheet(); return; }
    if (!fitMode()) { p.kept = { raceType: raceType(), event: was.event, eventName: was.eventName, goal: was.goal, pace: was.pace }; p.fitFrom = P.mondayOf(P.iso());
      // Back within two weeks: the same block goes on. Later: a new one, still the same kind of training.
      const f = p.fitKept; if (f && T.isFit(f.raceType)) { if (kind === 'fit' && f.raceType !== 'own') kind = f.raceType; if (f.from && f.left >= P.addDays(P.iso(), -14)) p.fitFrom = f.from; } }
    p.raceType = kind; p.event = null; p.eventName = ''; p.goal = null; p.pace = null;
  } else {
    if (fitMode()) p.fitKept = { raceType: raceType(), from: p.fitFrom, left: P.iso() };
    const k = p.kept || {}, ahead = k.event && k.event >= P.iso();
    p.raceType = T.RACES[k.raceType] && !T.isFit(k.raceType) ? k.raceType : '703'; p.event = ahead ? k.event : null; p.eventName = ahead ? k.eventName || '' : ''; p.goal = ahead ? k.goal || null : null; p.pace = ahead ? k.pace || null : null; p.kept = null;
  }
  if (was.raceType === 'own' && p.raceType !== 'own') leaveMix();
  // Notes about sessions moved for the old goal say nothing about the new week.
  const pl = gym.planState(); if (pl.comp?.log?.length) gym.setPlan({ ...pl, comp: { ...pl.comp, log: [] } });
  const done = () => { triCache.at = 0; saveCyc(); raceToPlan(); raceTabLabel(); renderRaceTab(); renderToday(); renderCycCard(); renderFocus(); renderCalendarTab(); };
  done();
  if (quiet) return;
  if (T.isFit(kind) && T.isFit(was.raceType)) { toast(`Built around ${T.raceOf(kind).label.toLowerCase()}`); return; }
  toast(T.isFit(kind) ? `No race: just building fitness${was.event ? '. Your race is kept if you want it back' : ''}` : p.event ? `Back to ${p.eventName || T.raceOf(p.raceType).label}` : 'Set your race and its date',
    { label: 'Undo', fn: () => { Object.assign(p, was); done(); gym.setPlan({ ...gym.planState(), ...wasPl }); renderToday(); renderCalendarTab(); } });
}
function bindTri(root) {
  root.onclick = (e) => {
    const inf = e.target.closest('[data-tri-info]'); if (inf) { const w = workoutById(inf.dataset.triInfo); if (w?.sport === 'swim') swimSheet(w); else if (w) openWorkout(w); return; }
    const c = e.target.closest('[data-tri-cal]'); if (c) { calendarSheet(c.dataset.triCal.split(',')); return; }
    if (e.target.closest('[data-add-strength]')) { addStrengthSheet(); return; }
  };
}
function swimSheet(w, whyToday) {
  if (!w) return;
  const st = swimState(), key = 'swm' + Date.now();
  ui.feelMeta = { ...(ui.feelMeta || {}), [key]: { key, sport: 'swim', name: w.name, manual: w } };
  sheet(`<h2>${esc(w.name)}</h2><div class="desc">${esc(w.desc)} About ${w.minutes} min · ${w.meters.toLocaleString()} m.</div>
    <div class="meta">Swim level ${st.level} of 10 · ${esc(T.SWIM_LEVELS[st.level].label)}</div>
    ${swimSVG(w, 'profile lg')}
    <ol class="swim-sets">${w.sets.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
    ${whyBlock(whyToday, w.why)}
    <p class="fine">${watchLink() ? 'On your Apple Watch: Forge → Pool swim → pick this swim. The watch counts lengths, moves you through the set and times the rests.' : 'In the Forge iPhone app this swim is also on your Apple Watch (Forge → Pool swim).'} Freestyle, breaststroke and sidestroke only.</p>
    <div class="fc-title" style="margin-top:10px">Swam it without the watch? How hard was it?</div>${feelButtons(key)}
    <div class="btnrow"><button class="btn" id="swim-cal">Add to calendar</button><button class="btn ghost" data-close>Done</button></div>`, (b) => {
    $('#swim-cal', b).onclick = () => calendarSheet([w.id]);
    b.querySelectorAll('[data-feel], [data-rpe]').forEach((x) => (x.onclick = () => {
      logSwim({ name: w.name, id: w.id, level: w.level, meters: w.meters, secs: w.minutes * 60, at: Date.now(), done: 1, ...(x.dataset.rpe ? { rpe: +x.dataset.rpe } : { feel: x.dataset.feel }) });
      closeSheet();
    }));
  });
}
// A finished swim (from the watch or the button above): into the log (counts as a workout), then the level moves.
function logSwim(x) {
  const st = swimState();
  if (x.feelOnly) {   // its effort, picked on the watch after the swim was sent
    const l = st.log.find((y) => Math.abs(y.at - x.at) < 2000), ans = answerOf(x);
    if (!l) { if (Date.now() - x.at < 3 * 864e5) throw new Error('its swim isn’t here yet'); return; }
    const has = fbState().find((f) => f.key === 'sw' + l.at); if (!ans || (has && has.feel !== 'skip')) return;
    recordFeel({ key: 'sw' + l.at, sport: 'swim', name: l.name, ...ans, done: l.done ?? 1, at: l.at, secs: l.secs }); renderRateCard(); renderHistory(); return;
  }
  if (st.log.some((l) => l.at === x.at)) return;
  const sw = byIdSafe(swimRef(x));
  st.log.push({ at: x.at, name: x.name, id: x.id, ...(x.watch ? { watch: true } : {}), wk: sw && (!x.name || sw.name === x.name) ? snapOf(sw) : null, level: x.level, meters: Math.round(x.meters || 0), secs: Math.round(x.secs || 0), done: x.done ?? 1, feel: x.feel || null });
  st.log = st.log.slice(-200);
  const ans = answerOf(x);
  if (ans) recordFeel({ key: 'sw' + x.at, sport: 'swim', name: x.name, ...ans, done: x.done ?? 1, at: x.at, secs: x.secs });
  else { saveCyc(); renderFocus(); toast('Swim saved. Tell Forge how hard it was on Today'); }
  renderHistory?.();
  if (x.watch) pushStravaSoon();   // its 20 min wait starts now
}
// Put one workout (or a brick's ride + run) on a day in the next week.
function calendarSheet(ids) {
  const ws = ids.map(workoutById).filter(Boolean);
  if (!ws.length) return;
  const days = Array.from({ length: 8 }, (_, i) => P.addDays(P.iso(), i));
  const lab = (d, i) => (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : P.parse(d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }));
  sheet(`<h2>Add to calendar</h2><div class="desc">${ws.map((w) => esc(w.name)).join(' → ')}${ws.length > 1 ? ' (same day, ride first)' : ''}</div>
    <div class="chips wrap">${days.map((d, i) => `<button class="chip" data-day="${d}">${lab(d, i)}</button>`).join('')}</div>
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" data-close>Cancel</button></div>`, (b) => {
    b.onclick = (e) => {
      const d = e.target.closest('[data-day]'); if (!d) return;
      let p = gym.planState();
      for (const w of ws) p = P.addItem(p, { date: d.dataset.day, kind: w.sport, ref: w.id });
      gym.setPlan(p); closeSheet(); toast(`Added to ${d.textContent}`); renderToday(); renderCalendarTab();
    };
  });
}
// Strength on this race's week (Race tab), with a button to add one more session.
// Korey: "add an option to add strength session to 10k or race focus tab". The 4× stays; this adds on top.
function strengthWeekCard() {
  const pl = gym.planState(), from = P.iso(), items = P.itemsIn(pl, from, P.addDays(from, 6), settings.location).filter((i) => i.kind === 'gym' || i.kind === 'tonal');
  const lab = (d) => (d === from ? 'Today' : d === P.addDays(from, 1) ? 'Tomorrow' : P.parse(d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }));
  const name = (i) => (i.kind === 'gym' ? `Gym · ${gym.splitLabel(i.focus)}` : `Tonal · ${i.focus}`);
  return `<div class="card"><div class="fc-head"><span class="fc-title">Strength this week</span><span class="meta">${items.length}× in the next 7 days</span></div>
    ${items.map((i) => `<div class="sw-row"><span class="meta">${lab(i.date)}</span> <b>${esc(name(i))}</b>${i.added ? ' <span class="meta">· added</span>' : ''}</div>`).join('') || '<div class="fc-e">No strength on the calendar this week.</div>'}
    <div class="btnrow" style="margin-top:10px"><button class="btn ghost" data-add-strength>+ Add a strength session</button></div>
    <p class="fine">Adds to the calendar — gym on offshore days, Tonal at home. At least 30 min, like every strength session.</p></div>`;
}
// Korey: "give options when clicking add strength session" — day, gym or Tonal, focus (with what it's for and a
// suggestion from this week's plan), length. Never under 30 min.
const ADD_FOCUS = {
  gym: [['full', 'Full body', 'A bit of everything — the safest extra session'], ['upper', 'Upper body', 'Push + pull, legs stay fresh for the runs'],
    ['pull', 'Pull', 'Back and biceps — posture, and the swim muscles'], ['push', 'Push', 'Chest, shoulders, triceps and core'],
    ['lower', 'Legs', 'Heavy squat and hinge, one leg at a time, calves — always weighted']],
  tonal: [['Push', 'Push', 'Chest, shoulders, triceps'], ['Pull', 'Pull', 'Back and biceps'], ['Legs', 'Legs', 'Quads, glutes, hamstrings'], ['Core', 'Core', 'Short core class — easy on the legs']],
};
function addStrengthSheet() {
  const pl = gym.planState(), from = P.iso(), days = Array.from({ length: 8 }, (_, i) => P.addDays(from, i));
  const lab = (d) => (d === from ? 'Today' : d === P.addDays(from, 1) ? 'Tomorrow' : P.parse(d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }));
  const on = (d) => P.itemsIn(pl, d, d, settings.location);
  const isStr = (i) => i.kind === 'gym' || i.kind === 'tonal';
  const legsF = (f) => /lower|Legs/.test(f || '');
  const KEY = { L: 'long ride', brickB: 'long ride', runL: 'long run', runQ: 'race-pace run', runI: 'run intervals', Q: 'quality ride' };
  // Suggestion: the freshest muscles by that day that aren't planned or trained right around it (P.freshOrder).
  const fresh = {}, order = (day) => (fresh[day] ||= freshFor(day));
  const suggest = (day, where) => { const o = order(day).find((x) => !x.why) || order(day)[0]; return { id: where === 'gym' ? { pull: 'pull', push: 'push', legs: 'lower' }[o.g] : FRESH_TONAL[o.g], why: freshWhy(o, true) }; };
  const inOrder = (day, where) => { const L = ADD_FOCUS[where], at = (id) => { const k = order(day).findIndex((o) => (where === 'gym' ? FRESH_GYM[o.g].includes(id) : FRESH_TONAL[o.g] === id)); return k < 0 ? 9 : k; }; return L.map((x, i) => ({ x, i })).sort((a, b) => at(a.x[0]) - at(b.x[0]) || a.i - b.i).map(({ x }) => { const o = order(day)[at(x[0])]; return [...x, o?.why || '']; }); };
  const st = { day: null, where: null, focus: null, min: 45 };
  const draw = (b) => {
    const tg = (x, v) => (x === v ? 'on' : '');
    let html = `<div class="chips wrap">${days.map((d) => { const has = on(d).filter(isStr).length; return `<button class="chip ${tg(st.day, d)}" data-day="${d}">${lab(d)}${has ? ' · has strength' : P.isNoGo(pl, d, settings.location) ? ' · no-go day' : ''}</button>`; }).join('')}</div>`;
    if (st.day) {
      const loc = P.locationOn(pl, st.day, settings.location), sug = suggest(st.day, st.where);
      const busy = on(st.day).filter((i) => !isStr(i)).map((i) => workoutById(i.ref)?.name).filter(Boolean);
      html += `<div class="pg-sub">${lab(st.day)} · ${loc === 'hitch' ? 'offshore' : 'home'}${busy.length ? ` · also ${esc(busy.join(', '))}` : ''}</div>
        <div class="seg small as-where"><button class="${tg(st.where, 'gym')}" data-where="gym">Gym</button><button class="${tg(st.where, 'tonal')}" data-where="tonal">Tonal</button></div>
        ${st.where === 'tonal' && loc === 'hitch' ? '<div class="fine as-warn">Tonal is at home — this day is offshore.</div>' : ''}
        <div class="pg-sub">Focus</div>
        <div class="list as-focus">${inOrder(st.day, st.where).map(([id, name, txt, why]) => `<button class="card hcard ${tg(st.focus, id)}" data-focus="${id}"><b>${esc(name)}</b>${id === sug.id ? ` <span class="as-sug">Suggested — ${esc(sug.why)}</span>` : ''}<div class="meta">${esc(txt)}${why ? `, ${esc(why)}` : ''}</div></button>`).join('')}</div>
        <div class="pg-sub">Length</div>
        <div class="chips">${[30, 45, 60].map((m) => `<button class="chip ${tg(st.min, m)}" data-min="${m}">${m} min</button>`).join('')}</div>
        ${legsF(st.focus) && on(P.addDays(st.day, 1)).some((i) => KEY[i.role]) ? `<div class="fine as-warn">Heads-up: the ${KEY[on(P.addDays(st.day, 1)).find((i) => KEY[i.role]).role]} is the next day — legs may be heavy for it.</div>` : ''}`;
    }
    html += `<div class="btnrow" style="margin-top:12px"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="as-add" ${st.day && st.focus ? '' : 'disabled'}>${st.day && st.focus ? `Add ${esc(ADD_FOCUS[st.where].find((x) => x[0] === st.focus)[1])} · ${st.min} min` : 'Pick a day and focus'}</button></div>`;
    b.querySelector('#as-body').innerHTML = html;
  };
  sheet(`<h2>Add a strength session</h2><div class="desc">On top of the 4× in your plan. Pick a day, gym or Tonal, a focus and how long.</div><div id="as-body"></div>`, (b) => {
    draw(b);
    b.onclick = (e) => {
      const t = e.target.closest('[data-day],[data-where],[data-focus],[data-min],#as-add'); if (!t) return;
      if (t.dataset.day) {
        st.day = t.dataset.day;
        const loc = P.locationOn(pl, st.day, settings.location);
        // Same rule as the plan: offshore the gym, at home Tonal (when switched on there).
        const opts = P.strengthOptions(pl, loc);
        st.where = loc === 'hitch' ? (opts.includes('gym') || !opts.length ? 'gym' : opts[0]) : (opts.includes('tonal') || !opts.length ? 'tonal' : opts[0]);
        st.focus = suggest(st.day, st.where).id;
      } else if (t.dataset.where) { st.where = t.dataset.where; st.focus = suggest(st.day, st.where).id; }
      else if (t.dataset.focus) st.focus = t.dataset.focus;
      else if (t.dataset.min) st.min = +t.dataset.min;
      else if (t.id === 'as-add') {
        const prof = P.shiftOn(pl, st.day) === 'nights' ? 'nights' : 'days';
        const item = st.where === 'gym' ? { kind: 'gym', focus: st.focus, profile: prof, minutes: st.min } : { kind: 'tonal', focus: st.focus, minutes: st.min };
        gym.setPlan(P.addItem(gym.planState(), { date: st.day, ...item }));
        closeSheet(); toast(`${ADD_FOCUS[st.where].find((x) => x[0] === st.focus)[1]} · ${st.min} min added — ${lab(st.day)}`);
        renderToday(); renderCalendarTab(); if ($('#view-race').classList.contains('active')) renderRaceTab(); renderFocus();
        return;
      }
      draw(b);
    };
  });
}
// The Race tab's button shows the race type (70.3, Marathon, …).
function raceTabLabel() { P.setFit(fitMode()); ownLook(); $$('[data-race]').forEach((b) => { b.textContent = T.raceOf(raceType()).short; }); }
// What someone with their own week doesn't need on the screen: power numbers, the ride and run libraries, the offshore switch (unless a
// hitch is entered). And Strava: rows and Peloton classes come in only for them (Korey: "Ignore all Peloton workouts").
function ownLook() {
  const m = MX.mixNow(), on = !!m, two = !on || !!gym.planState().hitches?.length || settings.location === 'hitch';
  P.setOwn(on); document.body.classList.toggle('own', on); document.documentElement.classList.remove('own-wait'); try { if (on) localStorage.setItem('forge.own', '1'); else localStorage.removeItem('forge.own'); } catch (e) {}
  if (EZ.dress(on)) queueMicrotask(() => { if (!on && ui.view === 'menu') openTab('train'); else markTabs(); }); $('#where-b').hidden = !two; if (!two) $('#where-seg').hidden = true;
  if (strava.setAllow({ peloton: !!m?.peloton, row: !!m?.cardio.includes('row'), all: on, max: on ? settings.maxHr || 180 : 0 }) && settings.relayUrl) loadStrava(true);
}
// Leaving it: what the lifting is for and the highest heart rate go back to what they were.
function leaveMix() {
  const b = settings.beforeMix; if (!b) return; delete settings.beforeMix;
  gym.setLift(b.goal, null); if (settings.maxHrAbout) { delete settings.maxHrAbout; if (b.maxHr) settings.maxHr = b.maxHr; else delete settings.maxHr; }
}
// A week set up or changed (mix-ui.js setupSheet).
function applyMix(mix, a) {
  delete settings.setup;
  // Everything it replaces, for Undo and for the day someone goes back to a race (leaveMix).
  const before = raceType() === 'own' ? null : { cyc: structuredClone(cyc().plan), plan: gym.planState(), goal: gym.goalNow(), weight: settings.weight, maxHr: settings.maxHr ?? null, had: !!(cyc().plan.event || gym.planState().hitches?.length || allActivities().length) };
  if (before) settings.beforeMix = { goal: before.goal, maxHr: before.maxHr };
  const pl = gym.planState(), was = raceType(), since = pl.mix?.since || P.mondayOf(P.iso());
  gym.setPlan({ ...pl, mix: { ...mix, since, ...(M_raceOf(pl.mix) && mix.cardio.includes('run') ? { race: withRace({ ...mix, since }, pl.mix.race, P.iso()).race } : {}) }, modes: { ...pl.modes, home: { ...pl.modes?.home, tonal: a.tonal, gym: a.gym } }, comp: { ...(pl.comp || {}), log: [] } });
  if (a.lbEdited && +a.lb >= 80 && +a.lb <= 400) settings.weight = Math.round((+a.lb / 2.20462) * 10) / 10;
  if (mix.age && !(settings.maxHr > 0 && !settings.maxHrAbout)) { settings.maxHr = Math.round(208 - 0.7 * mix.age); settings.maxHrAbout = true; }
  gym.setLift({ strength: 'strength', cardio: 'endurance' }[mix.focus] || 'muscle', a.gym ? mix.lift : null);
  if (was !== 'own') trainFor('own', true); else { saveCyc(); checkPlan(); }
  // The first time on a new phone there's no earlier week: nothing of it is shown or made up.
  if (!pl.mix && !allActivities().length) { const { past, comp, ...rest } = gym.planState(); gym.setPlan({ ...rest, since: P.iso() }); }
  toast(M_raceOf(pl.mix) && !mix.cardio.includes('run') && toRace(pl.mix, P.iso()) >= 0 ? `Your week is set. Without running in it, the ${MX.raceTitle(pl.mix.race)} is off your plan` : 'Your week is set', before?.had ? { label: 'Undo', fn: () => { cyc().plan = before.cyc; settings.weight = before.weight; leaveMix(); saveCyc(); gym.setPlan(before.plan); triCache.at = 0; raceTabLabel(); renderRaceTab(); renderToday(); renderCycCard(); renderFocus(); renderCalendarTab(); renderPlanSettings(); toast('Back as it was'); } } : undefined);
  ownLook(); renderToday(); renderCalendarTab(); renderRaceTab(); renderFocus(); renderPlanSettings();
}
// A race in someone's own week, or none.
function setOwnRace(race) {
  const pl = gym.planState(), was = pl.mix; let mix = was;
  if (race && !mix.cardio.includes('run')) { const now = weekFor(mix, P.iso()); mix = { ...mix, ...makeMix({ ...mix, cardio: ['run', ...mix.cardio] }), was: { week: now, to: P.addDays(P.mondayOf(P.iso()), 6) } }; }      // (a running race without running in the week: it goes in)
  mix = withRace(mix, race, P.iso());
  const show = () => { checkPlan(); renderRaceTab(); renderToday(); renderFocus(); renderCalendarTab(); }; gym.setPlan({ ...pl, mix }); cyc().plan.kept = null; saveCyc(); show(); window.scrollTo(0, 0);
  toast(race ? `${MX.raceTitle(race)} is in your plan` : 'Race removed', { label: 'Undo', fn: () => { gym.setPlan({ ...gym.planState(), mix: was }); show(); } }, true);
}
// Before a race could be part of someone's own week, setting one moved them to the plan built on a trainer and power meters (KICKR rides, no
// Peloton). Whoever has a week of their own and didn't leave it on purpose gets it back, with the race in it. Someone who never made one: nothing.
function keepOwnWeek() {
  if (settings.relayUrl && !gym.pullOk()) return;      // (not before this device has the other one's plan: it would replace a newer one)
  const pl0 = gym.planState(), m1 = betterWeek(pl0.mix, P.iso()); if (m1 && m1 !== pl0.mix) gym.setPlan({ ...pl0, mix: m1 });      // (a better week, from next Monday)
  const pl = gym.planState(), m = pl.mix, p = cyc().plan, t = raceType(), today = P.iso(); if (!Array.isArray(m?.week) || m.left || pl.hitches?.length) return;
  const as = (type, date, name) => (RUN_RACES[type] && date && date >= today ? { type, date, name: name || '' } : null), race = as(t, p.event, p.eventName) || as(p.kept?.raceType, p.kept?.event, p.kept?.eventName);
  if (t === 'own') { if (!race || m.race) return; gym.setPlan({ ...pl, mix: withRace(m, race, today) }); p.kept = null; saveCyc(); renderToday(); renderFocus(); renderCalendarTab(); return; }
  if (!T.isFit(t) && !RUN_RACES[t] && p.event && p.event >= today) return;      // (a triathlon with a date: theirs)
  gym.setPlan({ ...pl, mix: race ? withRace(m, race, today) : m }); settings.beforeMix = { goal: gym.goalNow(), maxHr: settings.maxHrAbout ? null : settings.maxHr ?? null };
  if (m.age && !(settings.maxHr > 0 && !settings.maxHrAbout)) { settings.maxHr = Math.round(208 - 0.7 * m.age); settings.maxHrAbout = true; }
  gym.setLift({ strength: 'strength', cardio: 'endurance' }[m.focus] || 'muscle', pl.modes?.home?.gym ? m.lift : null); trainFor('own', true); p.kept = null; saveCyc(); syncRaceToPlan(); raceTabLabel(); renderPlanSettings(); renderToday(); renderFocus(); renderCalendarTab(); renderRaceTab();      // (now, not after the plan pull that may be on its way)
  toast(race ? `Back on your own week, with your ${race.name || RUN_RACES[race.type].label} in it` : 'Back on your own week');
}
// ---------------------------------------------------------------- race pacer (js/racepace.js)
// Korey: "a race pace live pace controller during the race. Referencing my training. Putting in a goal and figuring out
// the best pacing throughout the race". Run races only. The goal (cyc.plan.goal, seconds) and the course's markers
// (cyc.plan.unit) sync with the race; the watch gets the plan with every context, so it paces without the phone.
function raceSpec() {
  const p = cyc().plan, RT = T.raceOf(raceType());
  if (RT.fit || RT.sports.join() !== 'run' || !(settings.cp > 0)) return null;
  const st = runCpState(), e = RPC.effFromRuns(runCpRuns(), { cp: settings.cp, re: ui.runCpRes?.re || st.re || null, kg: settings.weight || 80 });
  if (!e) return { need: true, short: RT.short };
  const dist = RT.short === '10K' ? 10000 : RT.short === '5K' ? 5000 : RT.dist.run === 21097 ? 21097.5 : RT.dist.run;
  const s = { dist, cp: settings.cp, tau: st.tau || 60, eff: e.eff }, best = RPC.bestTime(dist, s);
  // A goal that can't belong to this distance (the race type changed on another device) isn't one.
  // One of the three ways to run it (cyc.plan.pace) is worked out fresh each time, from how strong the plan should have him by
  // race day (ahead.js); a time he typed himself stays as it is.
  const gain = p.event && p.event > P.iso() ? AH.gainOf(P.dayNum(AH.peakOf(p.event, raceType())) - P.dayNum(P.iso()) > 0 ? (P.dayNum(AH.peakOf(p.event, raceType())) - P.dayNum(P.iso())) / 7 : 0).mid : 0, ways = RPC.waysFor(s, gain), way = RPC.WAYS[p.pace] ? p.pace : null;
  const goal = way ? ways[way] : p.goal >= best * 0.6 && p.goal <= best * 2.5 ? p.goal : null;
  // At today's fitness: what a practice at race pace is run at (never quicker than he can race today).
  const nowT = Math.round(way ? RPC.waysFor(s, 0)[way] : Math.max(goal || 0, best));
  return { nowT, ways, way, gain, name: p.eventName || RT.label, short: RT.short, dist, goal, date: p.event || null, unit: p.unit === 'km' ? 1000 : RPC.MI, cp: settings.cp, tau: st.tau || 60, hrMax: hrBounds().max, ...e };
}
const raceForWatch = (r) => ({ name: r.name, dist: r.dist, goal: r.goal, eff: +r.eff.toFixed(6), cp: r.cp, tau: r.tau, hrMax: r.hrMax || null, date: r.date, unit: r.unit, ...(r.way ? { way: r.way } : {}), today: r.nowT, at: Date.now() - (Date.now() % 36e5) });      // (`at` to the hour: the context isn't sent again for every minute)
// Korey: "Add going for it, steady, and safe options and figure out pacing from those" (racepace.js WAYS: how each spreads the effort).
const WAY_SAY = {
  go: { name: 'Going for it', say: 'Goal power from the first step, nothing kept back. Your best day if it goes right, a hard last part if it doesn’t.', segs: ['straight onto goal power, not over it', 'hold it when it starts to hurt', 'everything that’s left'] },
  steady: { name: 'Steady', say: 'Near even effort, a touch held back at the start. What your training should give you.', segs: ['hold back, let people go', 'steady, the same effort up and down hills', 'hold it, this is where it’s won', 'everything that’s left'] },
  safe: { name: 'Safe', say: 'Start easy, get quicker in every part, finish strong.', segs: ['easy on purpose, it should feel slow', 'settle in, breathing under control', 'a little quicker, pass people', 'finish strong, you have it'] },
};
const GOAL_SAY = {
  easy: ['var(--good)', 'Within reach', 'Your training says you can go faster than this.'],
  good: ['var(--good)', 'A good goal', 'Right for your training, with a little in hand.'],
  limit: ['var(--good)', 'Right at your limit', 'This is what your training says you can do on a good day.'],
  stretch: ['var(--warn)', 'A stretch', 'A little more than your training shows. Everything has to go right.'],
  out: ['var(--bad)', 'Too fast for now', 'More than your training shows. The pacer would drop to the best time you can still run.'],
};
// "1:08:30", "68:30", "68", "5:15" (hours for a marathon) or just the digits (the iPhone's number keys have no ":"):
// of the ways to read it, the one nearest to what he can run (best, seconds).
const goalDigits = (v) => { const d = String(v || '').replace(/\D/g, '').slice(0, 6); return d.length < 3 ? d : (d.length > 4 ? `${d.slice(0, -4)}:` : '') + `${d.slice(-4, -2)}:${d.slice(-2)}`; };
function parseGoal(v, best) {
  const a = String(v || '').trim().split(/[:.\s]+/).map(Number);
  if (!a.length || a.length > 3 || a.some((x) => !Number.isFinite(x) || x < 0) || a.slice(1).some((x) => x > 59)) return null;
  const ways = a.length === 3 ? [a[0] * 3600 + a[1] * 60 + a[2]] : a.length === 2 ? [a[0] * 3600 + a[1] * 60, a[0] * 60 + a[1]] : [a[0] * 60, a[0] * 3600];
  return ways.sort((x, y) => Math.abs(Math.log(x / best)) - Math.abs(Math.log(y / best)))[0] || null;
}
function racePacerCard() {
  const r = raceSpec();
  if (!r) return '';
  if (r.need) return `<div class="card" id="race-pacer"><div class="fc-title">Race pacer</div><p class="fine">Do one run with your Stryd and Forge can work out your ${esc(r.short)} goal and pace it live on your watch.</p></div>`;
  const best = Math.round(RPC.bestTime(r.dist, r)), u = r.unit === 1000 ? 'km' : 'mi', per = u === 'km' ? 'a km' : 'a mile', pace = (s) => fmtRace(Math.round(s / (r.dist / 1609.344))), paceV = (v) => fmtRace(Math.round(r.unit / v)), mark = (m) => `${(m / r.unit).toFixed(1)} ${u}`;
  const c = r.goal && !r.way ? RPC.checkGoal(r) : null, pl = r.goal ? RPC.planOf(r, r.unit) : null;
  const [col, head, say] = c ? GOAL_SAY[c.verdict] : [];
  const room = r.rep?.hr ? RP.roomOf(runCpRuns().filter((x) => Date.now() - x.at < 30 * 864e5).flatMap((x) => x.reps || []), { cp: r.cp, hrMax: hrBounds().max }) : null;
  const does = (k, i, n) => (WAY_SAY[k || 'steady'].segs.length === n ? WAY_SAY[k || 'steady'].segs[i] : '');
  return `<div class="card" id="race-pacer">
    <div class="fc-head"><span class="fc-title">How will you run it?</span><span class="meta">paced live on your watch</span></div>
    <p class="fc-para">Your training says about <b>${fmtRace(best)}</b> for the ${esc(r.short)} right now: ${paceV(r.dist / best)} ${per} at ${Math.round(r.dist / best / r.eff)} W.${r.gain > 0.004 ? ` With the plan you should be about ${Math.round(r.gain * 100) || 1}% stronger by race day, and that’s what these are built on. They get quicker as your run power goes up, and slower toward race day if it doesn’t.` : ''}</p>
    <div class="rp-ways" id="race-ways" role="radiogroup" aria-label="How to run the race">${Object.entries(WAY_SAY).map(([k, w]) => `<button class="rp-way ${r.way === k ? 'on' : ''}" role="radio" aria-checked="${r.way === k}" data-way="${k}"><span><b>${w.name}</b><em>${w.say}</em></span><span class="rp-t"><b>${fmtRace(r.ways[k])}</b><em>${paceV(r.dist / r.ways[k])} ${per}, ${Math.round(r.dist / r.ways[k] / r.eff)} W</em></span></button>`).join('')}</div>
    ${r.from === 'reps' && r.rep ? `<p class="fine">From ${r.n} race-pace intervals, like ${new Date(r.rep.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}: ${r.rep.p} W at ${fmtPace(r.rep.v)} a mile${r.rep.hr ? `, heart rate ${r.rep.hr}` : ''}.${room && room.room >= RP.ROOM ? ` Your heart rate there was about ${room.room} beats lower than I’d expect at that effort, so you may be faster than this. A CP test on fresh legs would tell.` : ''}</p>` : '<p class="fine">It gets sharper as you do race-pace runs with the Stryd.</p>'}
    <label class="field"><span>Or your own time</span><input id="race-goal" inputmode="numeric" value="${r.goal && !r.way ? fmtRace(r.goal) : ''}" placeholder="${fmtRace(r.ways.steady)}"></label>
    ${c ? `<div class="rp-say" style="--c:${col}"><b>${head}</b><div class="sub">${say} It takes ${c.need} W; you can hold about ${c.can} W for that long.</div></div>` : ''}
    ${pl ? `<div class="fc-head" style="margin-top:12px"><span class="fc-title">The pacing${r.way ? `, ${WAY_SAY[r.way].name.toLowerCase()}` : ''}</span><span class="meta">${fmtRace(r.goal)}, avg ${pl.avg} W</span></div>
    ${pl.segs.map((s, i, a) => `<div class="rp-seg"><span>${i === 0 ? `First ${mark(s.to)}` : i === a.length - 1 ? `Last ${mark(s.to - s.from)}` : `To ${mark(s.to)}`}</span><span><b>${s.w} W</b>, ${paceV(s.v)} ${per}<em>${does(r.way, i, a.length)}</em></span></div>`).join('')}
    <details><summary class="meta">Clock at each ${u === 'km' ? 'kilometer' : 'mile'}</summary><table class="rp-table"><tr><th>${u === 'km' ? 'Km' : 'Mile'}</th><th>Split</th><th>Clock</th></tr>${pl.splits.map((s, i) => `<tr><td>${i === pl.splits.length - 1 ? 'Finish' : s.n}</td><td>${fmtRace(s.lap)}</td><td>${fmtRace(s.t)}</td></tr>`).join('')}</table></details>` : ''}
    <div class="gym-l">Markers on the course</div><div class="chips" id="race-unit"><button class="chip ${u === 'mi' ? 'on' : ''}" data-u="mi">Miles</button><button class="chip ${u === 'km' ? 'on' : ''}" data-u="km">Kilometers</button></div>
    <p class="fine">${onWatch() ? (r.date && r.date < P.iso() ? 'The race date has passed, so it’s off your watch. Set a new date and it’s back.' : r.goal ? 'It’s on your watch under <b>Race pacer</b> and works without the phone.' : 'Set a goal and it goes to your watch.') : 'Runs on your Apple Watch through the Forge iPhone app.'} It shows your finish time, how far ahead or behind you are, and the watts to hold. If you lose time it spreads it over the rest of the race. <b>Tap the flag at each marker</b>: watches read a course a little long, and that corrects it. Try <b>Practice 2 miles</b> on the watch before race day.</p>
  </div>`;
}
function bindRacePacer(root) {
  const set = (k, v, msg, way = null) => { cyc().plan[k] = v; if (k === 'goal') cyc().plan.pace = way; saveCyc(); renderRaceTab(); renderToday(); toast(msg); };
  const goal = (s) => {
    const r = raceSpec(), best = RPC.bestTime(r.dist, r);
    if (!s || s < best * 0.6 || s > best * 2.5) { toast('Type it like 1:08:00'); return; }
    set('goal', s, `Goal ${fmtRace(s)} saved`);
  };
  const f = root.querySelector('#race-goal');
  if (f) {
    f.oninput = () => { const v = goalDigits(f.value); if (/^[\d:]*$/.test(f.value) && v !== f.value) f.value = v; };
    f.onchange = () => { const r = raceSpec(); if (f.value.trim()) goal(parseGoal(f.value, RPC.bestTime(r.dist, r))); else set('goal', null, 'Goal removed'); };
  }
  // (The time goes along as the goal: a device with an older version paces it too.)
  root.querySelector('#race-ways')?.addEventListener('click', (e) => { const b = e.target.closest('[data-way]'), k = b?.dataset.way; if (!k) return; const t = raceSpec().ways[k]; set('goal', t, `${WAY_SAY[k].name}: ${fmtRace(t)}`, k); });
  root.querySelector('#race-unit')?.addEventListener('click', (e) => { const b = e.target.closest('[data-u]'); if (b) set('unit', b.dataset.u, `Markers every ${b.dataset.u === 'km' ? 'kilometer' : 'mile'}`); });
}
// What the push setting does, without the race weeks when there's no race.
const pushSay = () => { const t = GD.PUSH_MODES.find(([k]) => k === pushSetting())[2]; return fitMode() ? t.replace(/On green days 12 to 3 weeks out, longer race-power blocks/i, 'On green days in the build and peak weeks, longer tempo blocks').replace(/race-power/g, 'tempo').replace(/race pace/g, 'tempo') : t; };
const FIT_SAY = {
  fit: 'Two hard sessions a week, one on the bike and one running, a long ride and a long run, easy days between.',
  fitdu: 'Like running and riding, plus a run straight off the long ride every week, so you’re ready when a duathlon comes up.',
  fitrun: 'Five runs a week: intervals, a tempo run, a long run and two easy ones. The bike fills the other days without the impact.',
  fitbike: 'Two hard rides and a long ride a week, steady rides between and one easy run.',
  fittri: 'Three swims at home, two hard sessions, a long ride and a long run. Offshore, runs take the swims’ place.',
};
// Someone's own week (js/mix.js): the block, the week as they set it up, and the way to change it.
function renderOwn(root) {
  root.innerHTML = `${MX.raceNow() && toRace(MX.mixNow(), P.iso()) >= 0 ? '' : raceHero()}${MX.raceCards()}${MX.weekCard()}
    <details class="card" id="fit-form"><summary class="fc-title">Another kind of plan${CHEV}</summary><p class="fine">These have set weekdays and go by power meters on a trainer and in your shoes. Forge changes its layout for them. Your week is kept: “My own mix” brings it back.</p><div class="chips wrap"><button class="chip" data-kind="race">A triathlon or bike race</button>${Object.entries(T.RACES).filter(([, x]) => x.fit).map(([k, x]) => `<button class="chip ${k === raceType() ? 'on' : ''}" data-kind="${k}" aria-pressed="${k === raceType()}">${esc(x.label)}</button>`).join('')}</div></details>`;
  root.querySelector('#fit-form').onclick = (e) => { const k = e.target.closest('[data-kind]')?.dataset.kind; if (!k || k === raceType()) return; const pl = gym.planState(); gym.setPlan({ ...pl, mix: { ...pl.mix, left: true } }); trainFor(k); };      // (`left`: on purpose, see keepOwnWeek)
  MX.bindRace(root);
  root.querySelector('#mix-card')?.addEventListener('click', (e) => { const k = e.target.closest('[data-mix]')?.dataset.mix; if (k === 'setup') MX.setupSheet(); else if (k === 'classes') MX.saveClassSheet(); });
}
function renderRaceTab() {
  const root = $('#race'); if (!root) return;
  if (T.raceOf(raceType()).own) { renderOwn(root); return; }
  const { r, n } = triAnalysis();
  const p = cyc().plan;
  const bar = (v, t) => `<div class="rb"><i style="width:${Math.round(Math.min(1, t ? v / t : 0) * 100)}%"></i></div>`;
  const D = r.disc, Tg = r.targets;
  const row = (k, name, line1, v, t, line2) => `<div class="rc-row"><div class="rc-n">${name}</div><div class="rc-d"><div>${line1}</div>${bar(v, t)}<div class="meta">${line2}</div></div></div>`;
  const home = whereNow() === 'home';
  const checks = r.checks.filter((c) => c.sev >= 0.1 && (home || !c.homeOnly));
  const RT = T.raceOf(raceType()), has = (k) => RT.sports.includes(k), wk = RT.week;
  const [tpW, spW, bdW] = RT.weeks, wkTxt = (x) => `${x} wk`;
  const distTxt = ['swim', 'bike', 'run'].filter(has).map((k) => `${k[0].toUpperCase() + k.slice(1)} ${RT.dist[k] >= 1000 ? `${+(RT.dist[k] / 1000).toFixed(1)} km` : `${RT.dist[k]} m`}`).join(' · ');
  const sm = (ph, key) => T.strengthMinutes(60, { type: raceType(), phase: ph, keyDay: key });
  // What he opened stays open when the page is drawn again (another race type, Strava arriving).
  const formOpen = $('#race-form') ? $('#race-form').open : !(raceDays() >= 0 && raceDays() != null), howOpen = !!$('#race-how')?.open;
  const F = !!RT.fit;
  setTimeout(drawAhead, 0);
  const next = raceDays() != null && raceDays() >= 0 && !F;      // a race ahead: how to run it comes right after how ready he'll be
  root.innerHTML = `${raceHero()}${next ? racePacerCard() : ''}
    <div class="seg" id="train-for" role="group" aria-label="What you train for"><button data-kind="race" class="${F ? '' : 'on'}" aria-pressed="${!F}">A race</button><button data-kind="fit" class="${F ? 'on' : ''}" aria-pressed="${F}">Build fitness</button></div>
    ${F ? `<div class="card" id="fit-form"><div class="gym-l">Build it around</div>
      <div class="chips wrap">${Object.entries(T.RACES).filter(([, x]) => x.fit).map(([k, x]) => `<button class="chip ${k === raceType() ? 'on' : ''}" data-kind="${k}" aria-pressed="${k === raceType()}">${esc(x.label)}</button>`).join('')}</div>
      <p class="fine">${FIT_SAY[raceType()]}</p>
      <p class="fine">No race, no taper, no end date. Training runs in 12-week blocks: 4 weeks base, 4 build with longer and harder intervals, 4 peak. Then the next block starts from your new fitness. Strength stays 4× a week at full length.</p>
    </div>` : `<details class="card" id="race-form" ${formOpen ? 'open' : ''}><summary class="fc-title">Race, name and date${CHEV}</summary>
      <label class="field"><span>Race type</span><select id="race-type">${Object.entries(T.RACES).filter(([, x]) => !x.fit).map(([k, x]) => `<option value="${k}" ${k === raceType() ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
      <label class="field"><span>Race name</span><input id="race-name" value="${esc(p.eventName || '')}" placeholder="e.g. ${RT === T.RACES[703] ? 'IRONMAN 70.3 Gulf Coast' : esc(RT.label)}"></label>
      <label class="field"><span>Race date</span><input id="race-date" type="date" value="${p.event || ''}"></label>
      <div class="btnrow"><button class="btn primary" id="race-save">Save</button>${p.event ? '<button class="btn ghost" id="race-clear">Remove date</button>' : ''}</div>
      <p class="fine">${esc(RT.label)}: ${distTxt}. Forge counts back from race day: Base → Build (${wkTxt(bdW)} out) → Race-specific (${wkTxt(spW)}) → Taper (${tpW < 1.5 ? 'last week' : wkTxt(tpW)}) → Race week. Long sessions shrink in the taper; intensity stays. Your cycling plan uses the same date.</p>
      <p class="fine"><b>Strength</b> stays 4× a week all the way to race day. Late in the build it gets shorter on key cardio days so the race sessions get your best legs: ${sm('build', true) < 60 ? `about ${sm('build', true)} min in Build, ` : ''}${sm('specific', true)} min in Race-specific, ${sm('taper', false)} min in the taper — <b>never under 30, never dropped</b>. Lighter lifting (fewer sets) only in the last 7 days.</p>
    </details>`}
    ${next ? '' : racePacerCard()}
    ${n ? `<div class="card">
      <div class="fc-head"><span class="fc-title">This week</span><span class="meta">${WHERE_LABEL[whereNow()]}</span></div>
      <p class="fc-para">${esc(weekParagraph(r))}</p>
      <div class="fc-head" style="margin-top:12px"><span class="fc-title">Last 6 weeks vs ${T.phaseLabel(r.phase === 'taper' || r.phase === 'race' ? 'specific' : r.phase, raceType()).toLowerCase()} targets</span></div>
      ${has('swim') ? row('swim', 'Swim', `${D.swim.perWk}× a week · longest ${D.swim.longM ? D.swim.longM.toLocaleString() + ' m' : '—'}`, Math.min(D.swim.perWk / Tg.swim.n, D.swim.longM / Tg.swim.long), 1, `Target ${Tg.swim.n}× a week · ${Tg.swim.long.toLocaleString()} m continuous${home ? '' : ' · pool at home only'}`) : ''}
      ${has('bike') ? row('bike', 'Bike', `${D.bike.perWk}× a week · ${D.bike.hrsWk} h · longest ${T.fmtMin(D.bike.longMin)}`, Math.min(D.bike.perWk / Tg.bike.n, D.bike.longMin / Tg.bike.long), 1, `Target ${Tg.bike.n}× a week · long ride ${T.fmtMin(Tg.bike.long)}`) : ''}
      ${has('run') ? row('run', 'Run', `${D.run.perWk}× a week · ${D.run.hrsWk} h · longest ${T.fmtMin(D.run.longMin)}`, Math.min(D.run.perWk / Tg.run.n, D.run.longMin / Tg.run.long), 1, `Target ${Tg.run.n}× a week · long run ${T.fmtMin(Tg.run.long)}${r.run.medianPctCp ? ` · runs average ${r.run.medianPctCp}% CP` : ''}`) : ''}
      ${Tg.brick ? row('brick', 'Bricks', `${r.bricks.length} in 6 weeks`, r.bricksPerWk, Tg.brick, `Target ${Tg.brick >= 1 ? 'one a week' : 'one every two weeks'} · a run within an hour of a ride`) : ''}
      <div class="meta" style="margin-top:6px">${r.hrsWk} h a week of endurance training (strength not counted) · target about ${Tg.hrs} h.</div>
    </div>
    <h3 class="lib-h">Weak spots${home ? '' : ` · ${WHERE_LABEL[whereNow()]}`}</h3>
    <div class="card focus">${checks.length ? checks.map((c) => checkHTML(c, true)).join('') : '<div class="fc-e">Nothing stands out — keep building.</div>'}</div>
    ${r.onTrack.length ? `<div class="card"><div class="fc-title">On track</div><div class="fc-e">${esc(r.onTrack.join(' · '))}</div></div>` : ''}` : `<div class="card"><div class="fc-e">Connect Strava in Settings to see how your training lines up with ${F ? 'the plan' : 'the race'}.</div></div>`}
    ${strengthWeekCard()}
    ${F || (!RT.bike && raceSpec()?.ways) ? '' : `<div class="card">
      <div class="fc-title">Race-day starting points</div>
      ${RT.bike ? `<div class="rc-row"><div class="rc-n">Bike</div><div class="rc-d">${r.race.bike ? `<b>${r.race.bike[0]}–${r.race.bike[1]} W</b> · ${Math.round(RT.bike[0] * 100)}–${Math.round(RT.bike[1] * 100)}% of FTP ${settings.ftp} W` : 'Set your FTP'}</div></div>` : ''}
      ${RT.run ? `<div class="rc-row"><div class="rc-n">Run</div><div class="rc-d">${r.race.run ? `<b>${r.race.run[0]}–${r.race.run[1]} W</b> · ${Math.round(RT.run[0] * 100)}–${Math.round(RT.run[1] * 100)}% of CP ${settings.cp} W (Stryd)` : 'Set your CP'}</div></div>` : ''}
      <p class="fine">Starting points, not rules — check them in ${has('bike') && has('run') ? 'brick runs' : RT.run ? 'race-pace runs' : 'race-power rides'} and adjust. Hot days and hilly courses call for the low end.</p>
    </div>`}
    ${has('swim') ? `<div class="card">
      <div class="fc-head"><span class="fc-title">Swim level</span><span class="meta">${swimState().level} of 10 · ${esc(T.SWIM_LEVELS[swimState().level].label)}</span></div>
      <div class="lvl-steps">${Array.from({ length: 10 }, (_, i) => `<i class="${i < swimState().level ? 'on' : ''}"></i>`).join('')}</div>
      <p class="fine">Level 1 is 25 m at a time with long rests; level 10 swims 1,900 m without stopping. Freestyle, breaststroke and sidestroke only. It moves slowly, one level at a time: two “Too easy”s (or one plus a “Good”, or three “Good”s) move you up; one “Couldn’t finish” just repeats the level — it only steps back after two (or one plus a “Hard”).</p>
      <div class="btnrow"><button class="btn ghost sm" id="swim-down">− Level</button><button class="btn ghost sm" id="swim-up">+ Level</button></div>
    </div>` : ''}
    <div class="card" id="push-card">
      <div class="fc-title">How hard Forge pushes</div>
      <div class="chips" data-push>${GD.PUSH_MODES.map(([k, n]) => `<button class="chip ${pushSetting() === k ? 'on' : ''}" data-push-k="${k}">${n}</button>`).join('')}</div>
      <p class="fine" id="push-desc"><b>${esc(GD.PUSH_MODES.find(([k]) => k === pushSetting())[1])}:</b> ${esc(pushSay())}</p>
      <p class="fine">Whatever the setting, some things never change: nothing hard the same day as, or within 18 h of, another hard session, no hard sessions in the same sport on back-to-back days, never 3 hard days in a row, low readiness or possible illness${F ? '' : ', and the taper'}. The long-run cap holds on Conservative and Standard; Aggressive only warns.</p>
    </div>
    <details class="card" id="race-how" ${howOpen ? 'open' : ''}>
      <summary class="fc-title">How Forge picks your rides and runs${CHEV}</summary>
      ${F ? `<ul class="why-list">
        <li><b>The week</b> is fixed so the hard sessions land fresh: ${wk === 'run' ? 'intervals Tue, tempo run Thu, long run Sun, easy runs Mon and Fri, the bike Wed and Sat' : wk === 'bike' ? 'quality rides Tue and Thu, long ride Sat, steady rides Mon and Wed, an easy run Sun' : `quality ride Tue, ${wk === 'du' ? 'tempo run Thu, long ride Sat with a run straight after' : 'run intervals Thu, long ride Sat'}, long run Sun, ${wk === 'fittri' ? 'swims Mon, Wed and Fri at home' : 'easy days between'}`}. Tuesdays offshore stay free and their work moves.</li>
        <li><b>Through each 12-week block</b> the hard work builds: threshold in base, VO2 repeats that get longer in build, the most of it in peak. Tempo blocks and long sessions grow with it. Then the next block starts from your new fitness.</li>
        ${has('bike') ? `<li><b>Quality rides</b> come from your cycling levels. <b>Green → a stretch</b> past your level, <b>amber → one step past</b>, <b>red → one you can finish</b>.</li>` : ''}
        <li><b>${has('bike') && has('run') ? 'Long ride and long run' : has('run') ? 'The long run' : 'The long ride'}</b> grow${has('bike') && has('run') ? '' : 's'} from your longest recent one (${[has('bike') && '+20 min ride', has('run') && '+10 min run'].filter(Boolean).join(', ')} each time), up to the block’s target.</li>
        <li><b>Hard sessions are spaced</b>: about 48 h apart, two a week by default, never three hard days in a row, no heavy legs in the 24 h before a hard run. Only very low readiness (under 35) or possible illness swaps a session for an easy one.</li>
        <li><b>Your feedback</b> and your heart rate move things slowly, no big jumps either way. Quality runs move on up to ${RP.MAX_STEP[pushSetting()]} step${RP.MAX_STEP[pushSetting()] === 1 ? '' : 's'} on your setting, and a new CP starts the steps again.</li>
        <li><b>If you miss a day</b>, the most important session goes on the next day it can: ${P.keyOrder(raceType(), r.phase).filter((k) => (k !== 'brickB' || wk === 'du') && (has('bike') || !['L', 'Q', 'brickB'].includes(k)) && (k !== 'runI' || wk !== 'du') && (k !== 'runQ' || wk === 'du' || wk === 'run') && (has('run') || !/^run/.test(k))).map((k) => (k === 'brickB' ? 'the brick' : P.ROLE_NAME[k])).join(', then ')}. Missed strength goes to the next strength day.</li>
      </ul>` : `      <ul class="why-list">
        <li><b>The week</b> is fixed so the key sessions land fresh: ${wk === 'run' ? `intervals Tue, race-pace run Thu, long run Sun, easy runs Mon and Fri, and the bike on the days without a run (Wed and Sat), so there’s cardio almost every day` : wk === 'bike' ? 'quality rides Tue and Thu, long ride Sat, steady rides Mon and Wed, an easy run Sun' : `quality ride Tue, race-power run Thu, long ride + brick run Sat, long run Sun${wk === 'du' ? ', easy runs where the swims would be' : ''} (offshore, with Tuesday off: the race-power run Wed on fresh legs, the quality ride Thu)`}; heavy legs Tue and Thu (after the endurance session, 48 h before the weekend), pull Mon, push Fri. Strength 4× a week.</li>
        ${wk === 'run' ? `<li><b>Rides</b> on a ${esc(RT.short)} week support the running${home ? '' : ' (BikeErg offshore)'}: riding builds the same heart and lungs without the pounding, but it can’t replace race-specific running — so the intervals, race-pace run and long run always stay runs. The day before or after a hard run the ride is easy. With no hard run on either side and <b>green recovery</b>, it’s ${supportZone(raceType(), r.phase === 'race' || r.phase === 'taper' ? 'specific' : r.phase).toLowerCase()} work, once a week at most — ${home ? 'usually Saturday. It never takes anything off your key runs' : 'at home. Offshore the Saturday ride follows Friday’s race-pace run, so it stays easy'}. Amber is a steady ride, red a 40-min spin, and race week only easy spins.</li>
        <li><b>If you miss a day</b>, the most important run you missed goes on the next day it can: for you now that order is ${P.keyOrder(raceType(), r.phase).map((k) => P.ROLE_NAME[k]).join(', then ')}. Other hard runs shift a day or two so they stay 48 h apart, and an easy session makes way. Easy sessions aren’t made up. Miss the make-up too and the top one gets one more try.</li>` : ''}
        ${wk === 'run' ? '' : `<li><b>Quality rides</b> come from your cycling levels and the phase (Base → sweet spot, tempo, threshold · Build → threshold and sweet spot with some VO2 · Race-specific → threshold and sweet spot — no sprint work for endurance racing). Readiness sets the starting point: <b>green → a stretch</b> past your level, <b>amber → one step past</b>, <b>red → one you can finish</b> (still real work).</li>`}
        <li><b>As the race gets closer</b> the race-pace work builds: in base it's a little under race power (−3%) with shorter, fewer blocks; through the build the blocks get longer and the power climbs to race power; the race-specific phase has the most of it (${has('run') ? `long run finishing with 20–30 min at race power` : ''}${has('run') && has('bike') ? ', ' : ''}${has('bike') ? 'long ride with up to 3 × 20 min at race power' : ''}${wk === 'run' ? `, intervals at their longest — ${RT.run && RT.run[0] >= 0.95 ? 'threshold in base, then VO2 repeats from 2 to 4 min' : 'sweet spot in base, then threshold blocks from 6 to 12 min'}` : ''}). The taper keeps the intensity and cuts the time; race week is short openers. ${r.ramp ? `<b>Now: ${T.PHASE_LABEL[r.ramp.phase]}${r.ramp.phase === 'build' || r.ramp.phase === 'specific' ? ` (${Math.round(r.ramp.f * 100)}% through)` : ''}.</b>` : ''}</li>
        <li><b>Hard sessions are spaced</b> (the hard-session guard, today only): about 48 h between hard sessions (VO2, threshold, long race-pace work, races), two a week by default — a third only on the bike on a green day — never 3 hard days in a row, 72 h between hard runs on an amber day, no heavy legs in the 24 h before a key run, and the first nights of a night hitch (and the day after a swap back to days) no harder than productive. When a rule fires Today says which rule and why: a hard session in the same sport the day before, heavy legs or a full week take one notch off; a night start, a swap day or a hard session in the other sport only cap it at productive, so the same reason never costs two notches. On a green day with nothing in the way, Today says why it’s pushing. Long runs stay within about 10% of your recent longest (rounded up to the next 5 min). A missed key session is made up only where it keeps its spacing — the next day is fine after a hard session in the other sport (a notch easier) — else its race-power minutes go into the weekend’s long session.</li>
        <li><b>Only very low readiness</b> (under 35) or possible illness swaps a ride or run for an easy one. Low readiness alone doesn’t cancel anything — you’ll be told to stay at the bottom of the range.</li>
        <li><b>${has('bike') && has('run') ? 'Long ride and long run' : has('run') ? 'The long run' : 'The long ride'}</b> grow${has('bike') && has('run') ? '' : 's'} from your longest recent one (${[has('bike') && '+20 min ride', has('run') && '+10 min run'].filter(Boolean).join(', ')} each time), capped at the phase target (${[has('bike') && `${T.fmtMin(Tg.bike.long)} ride`, has('run') && `${T.fmtMin(Tg.run.long)} run`].filter(Boolean).join(', ')} now).</li>
        <li><b>Your feedback</b> (your effort from 1 to 10 after every workout, plus how runs went against the ±8% power range and your heart-rate drift) adjusts things <b>slowly — no big jumps either way</b>. One great or awful day changes nothing; it takes 3 workouts in a sport pointing the same way to start, and each further one adds a little, up to at most +15 min on the long ride, +10 min on the long run, 2% race-run power and one notch on quality rides (that notch only after 5–6 agree). A workout you couldn’t finish eases things a touch straight away. Ride levels move at most half a level per ride, the swim level one at a time after a few swims agree.</li>
        <li><b>Quality runs move on</b> as you handle them: each step adds 1% power (half that on VO2 repeats), and from step 2 one more rep — up to ${RP.MAX_STEP[pushSetting()]} step${RP.MAX_STEP[pushSetting()] === 1 ? '' : 's'} on your setting. Forge goes by your answer and by your heart rate on the work intervals, not the whole-run average. A struggle takes one step back, and a new CP starts the steps again. Rate your runs: an unrated one doesn’t count.</li>
        <li><b>Runs</b> use your Stryd CP: easy &lt; 80%, steady 77%${RT.run ? `, ${RT.short} race power ${Math.round(RT.run[0] * 100)}–${Math.round(RT.run[1] * 100)}%` : ''}.${has('bike') && has('run') ? ' Bricks are two separate workouts — ride, change, then start the run.' : ''}</li>
      </ul>`}
    </details>
    ${F || (p.event && p.event >= P.iso()) ? '' : `<div class="card"><label class="toggle"><input type="checkbox" id="tri-week" ${gym.planState().tri !== false ? 'checked' : ''}> <span>Calendar follows the ${esc(RT.short)} week</span></label>
      <p class="fine">Off goes back to the plain cycling + strength week. With a race date set, the calendar always follows the race.</p></div>`}
    <p class="fine">From Strava (Stryd runs, Zwift/TrainerRoad rides, swims), Forge rides and swims on your watch, merged so each workout counts once. FTP and CP come from Settings.</p>`;
  const saveRace = (msg) => {
    p.eventName = $('#race-name').value.trim(); p.event = $('#race-date').value || null; if (p.raceType !== $('#race-type').value) p.goal = null;      // a goal belongs to its distance
    p.raceType = $('#race-type').value;
    triCache.at = 0; saveCyc(); raceToPlan(); raceTabLabel(); renderRaceTab(); renderToday(); renderCycCard(); renderFocus(); toast(msg);
  };
  bindRacePacer(root);
  $('#train-for').onclick = (e) => { const k = e.target.closest('[data-kind]')?.dataset.kind; if (k && (k === 'fit') !== fitMode()) trainFor(k); };
  $('#fit-form')?.addEventListener('click', (e) => { const k = e.target.closest('[data-kind]')?.dataset.kind; if (k && k !== raceType()) trainFor(k); });
  if ($('#race-save')) $('#race-save').onclick = () => saveRace(p.event || $('#race-date').value ? 'Race saved' : 'Saved');
  if ($('#race-type')) $('#race-type').onchange = () => saveRace(`Training for: ${T.raceOf($('#race-type').value).label}`);
  $('#race-clear')?.addEventListener('click', () => { p.event = null; triCache.at = 0; saveCyc(); raceToPlan(); renderRaceTab(); renderToday(); renderCycCard(); });
  const lv = (d) => { const st = swimState(); st.level = Math.max(1, Math.min(10, st.level + d)); st.credit = 0; triCache.at = 0; saveCyc(); renderRaceTab(); renderFocus(); toast(`Swim level ${st.level}`); };
  if ($('#swim-up')) { $('#swim-up').onclick = () => lv(1); $('#swim-down').onclick = () => lv(-1); }
  $('[data-push]')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-push-k]'); if (!b) return;
    settings.push = b.dataset.pushK; triCache.at = 0; saveCyc();
    renderRaceTab(); renderToday(); renderCycCard(); renderRunTab();
    toast(`Push: ${GD.PUSH_MODES.find(([k]) => k === settings.push)[1]}`);
  });
  if ($('#tri-week')) $('#tri-week').onchange = (e) => { gym.setPlan({ ...gym.planState(), tri: e.target.checked }); renderToday(); renderCalendarTab(); toast(e.target.checked ? `Calendar follows the ${RT.short} week` : 'Back to the cycling + strength week'); };
  bindTri(root);
}

// One line under the readiness row: which race and phase today's plan is built for, and what readiness does to it.
// Korey: "use that data along with recovery but push, not baby" — green stretches, amber is full targets, red still
// trains (bottom of the ranges); only very low readiness (< 35) or possible illness swaps a session for an easy one.
const raceName = () => cyc().plan.eventName || (MX.raceNow() ? MX.raceTitle(MX.raceNow()) : T.raceOf(raceType()).label);
// The race's day: his (Race tab) or the one in someone's own week (js/mix.js).
function evDate() { return cyc().plan.event || MX.raceNow()?.date || null; }
function raceCard() {
  if (MX.raceNow()) return MX.raceDay();
  const run = runWeek(gym.planState()), r = raceSpec();
  return `<div class="slot plain"><span class="sl-n">★</span><span><span class="name">${esc(raceName())}</span><span class="kind">Race day. Nothing else is planned today.</span></span></div>
    <div class="note">${run ? `Warm up 10–15 min easy with 3 or 4 short pick-ups, ${r?.way === 'go' ? 'go straight onto goal power, not over it' : 'start a touch slower than you want to, then race'}.` : 'A short, easy warm-up, start a touch slower than you want to, then race.'}${r?.goal ? ` Goal <b>${fmtRace(r.goal)}</b>: start Race pacer on your watch.` : ''}</div>`;
}
// `eased`: what the hard-session guard did to today's key run ('easy' | 'notch'); toRace: days to the race.
function todayPlanLine(rd, { eased = null, toRace = null } = {}) {
  const bits = [];
  if (toRace === 0) return '';
  const rr = !rundown(rd) && raceRest(P.iso());
  if (rr) return `<div class="td-plan">Day ${rr.k} after your ${esc(rr.name)}: <b>easy</b>, back to normal ${esc(rr.back)}</div>`;
  if (rd?.score != null && !rundown(rd) && (toRace != null && toRace > 0 && toRace <= 2 || eased)) {
    bits.push(toRace > 0 && toRace <= 2 ? `Race in ${toRace} day${toRace > 1 ? 's' : ''}: fresh legs come first` : eased === 'easy' ? '<b>Easy run</b> today: your last hard sessions need a day' : 'Today’s run is a notch easier');
  } else if (rd?.score != null && rundown(rd)) {
    bits.push(`${rd.manual ? 'You picked easy' : rd.ill ? 'Possible illness' : 'Very low readiness'}: easy versions today`);
  }
  return bits.length ? `<div class="td-plan">${bits.join('. ')}</div>` : '';
}
// One line on each of Today's workouts: what it does for the race (Korey: "today's workouts should be working towards
// target race"). From the slot's role in the race week; nothing without a race date.
function racePurpose(item) {
  const p = cyc().plan, F = fitMode();
  if (!F && (!p.event || p.event < P.iso() || gym.planState().tri === false)) return '';
  const RT = T.raceOf(raceType()), D = RT.dist || {}, has = (k) => RT.sports.includes(k);
  const km = (m) => (m >= 1000 ? `${+(m / 1000).toFixed(1)} km` : `${m} m`);
  const race = RT.short;
  const role = item.role || '', k = item.kind;
  const byRole = F ? {
    L: 'Endurance: the engine everything else sits on', brickB: 'Endurance on the bike', brickR: 'Running on tired legs',
    runL: 'Long run: durability, form when tired', runQ: 'Tempo: lifts your CP for little fatigue', runI: 'Intervals: raise your ceiling', runE: 'Easy miles: aerobic base, little fatigue',
    swim: 'Swim skill', swimQ: 'Swim fitness', swimL: 'Swimming longer without stopping',
    Q: 'Raises your FTP', E: has('bike') ? 'Easy aerobic work, little fatigue' : 'Builds the engine without the impact',
  } : {
    L: has('bike') ? `Builds the endurance for the ${km(D.bike)} bike` : `Aerobic fitness for the ${race} without running impact`,
    brickB: 'The ride before a run off the bike — race-day order',
    brickR: `Running on tired legs, like the ${km(D.run || 0)} after the bike`,
    runL: `Long run — durability for the ${km(D.run || 0)} run`,
    runQ: `Race pace — practises your ${race} run power`,
    runI: `Intervals — raise your ceiling so ${race} pace feels easier`,
    runE: `Easy miles — aerobic base for the ${race}, little fatigue`,
    swim: `Swim skill toward the ${km(D.swim || 0)} swim`, swimQ: `Swim fitness for the ${km(D.swim || 0)} swim`, swimL: `Distance toward swimming the full ${km(D.swim || 0)}`,
    Q: has('bike') ? `Raises bike power — your ${race} pace becomes easier` : `Aerobic fitness for the ${race} without running impact`,
    E: has('bike') ? `Easy aerobic work toward the ${race}, little fatigue` : `Builds the engine you run the ${race} with — no impact on the legs`,
  };
  // The role only holds for the plan's own workout: not after a calendar edit, a "Use for today" swap or an
  // easy version on a run-down day (Fable: a long ride changed to a run still said "builds the bike endurance").
  const ROLE_KIND = { L: 'bike', brickB: 'bike', Q: 'bike', E: 'bike', brickR: 'run', runL: 'run', runQ: 'run', runI: 'run', runE: 'run', swim: 'swim', swimQ: 'swim', swimL: 'swim' };
  const changed = !item.auto || ui.todayRes?.[item.id]?.swapped || (ROLE_KIND[role] !== k)
    || (rundown(tonal.cachedReadiness()?.readiness) && !['E', 'runE', 'swim'].includes(role));
  // A key run cut to an easy one today (hard-session guard, low readiness) isn't race pace or intervals any more.
  if (k === 'run' && /^tri:run-easy/.test(ui.todayRes?.[item.id]?.ref || '')) return byRole.runE;
  if (byRole[role] && !changed) return byRole[role];
  if (k === 'swim') return byRole.swim;
  if (F) return k === 'gym' || k === 'tonal' ? (/lower|Legs/.test(item.focus || '') ? 'Leg strength: makes riding and running cheaper' : 'Strength: posture and durability') : k === 'run' ? 'Run fitness' : k === 'bike' ? 'Bike fitness' : '';
  if (k === 'gym' || k === 'tonal') return /lower|Legs/.test(item.focus || '') ? `Leg strength — holds form late in the ${race}, fewer injuries` : `Strength — posture and durability for the ${race}`;
  if (k === 'run') return `Run fitness for the ${race}`;
  if (k === 'bike') return has('bike') ? `Bike fitness for the ${race}` : `Aerobic fitness for the ${race}`;
  return '';
}
// The workout library (ride list, cycling levels, connections, Strength builder) lives on its own page now, opened
// from Home — it used to hang below Today as an endless list of rides (Korey: "random rides at the bottom").
// The Strength screen opens on today's planned gym session (its focus, gym and minutes) while that isn't done yet. A leg day
// on the card used to open on Auto, which can pick something else.
const gymToday = () => todayContext().planned.find(({ item, act }) => item.kind === 'gym' && !act)?.item || null;
function prepareGym(item) {
  gym.prepare({ planned: true, profile: item.profile, split: item.auto && !item.fixedFocus ? 'auto' : ui.todayRes?.[item.id]?.focus || item.focus, minutes: ui.todayRes?.[item.id]?.minutes || strengthMins(gym.profiles().find((p) => p.id === item.profile)?.minutes || 45, item) });
}
// Lift opens where he is: today's planned gym session, else the shift's gym offshore or the Tonal at home, with what
// that place has saved. Once per situation: a focus, time or place he picks there himself stays when he comes back to it.
const gymKey = (it = gymToday(), r = it && ui.todayRes[it.id]) => [P.iso(), whereNow(), it?.id, r?.focus || it?.focus, r?.minutes, it?.profile].join('|');
function openGym() {
  const it = gymToday(), at = whereNow(), key = gymKey(it);
  if (ui.gymFor === key) return;
  ui.gymFor = key;
  if (it) prepareGym(it); else gym.prepare({ profile: at === 'home' ? null : at, tonal: at === 'home' && homeTonal() });
}
// The place was switched in the header while Lift is open: that place's workout.
function showLift() { if (ui.view === 'train' && !$('#lib').hidden && ui.sport === 'strength') { openGym(); gym.renderBuilder($('#gym-panel')); } }
// Tonal's classes for a muscle group, without those that need something he doesn't have for it (Lift, Home, "For your Tonal you have").
const classesFor = (group) => { const no = gym.tonalPrefs().no || []; return (ui.lib?.[group] || []).filter((w) => !(/^(Legs|Core)$/.test(group) && /\b(body ?weight|plyo\w*|jump\w*)\b/i.test(w.title || '')) && ![w.accessories || []].flat().flatMap((x) => (typeof x === 'string' ? [x] : [x?.name, x?.type, x?.accessory])).some((x) => typeof x === 'string' && no.includes(TB_gear(x)))); };
// A kind of workout inside a sentence: "threshold", but "VO2" keeps its capitals.
const lowKind = (s) => String(s || '').toLowerCase().replace(/\bvo2\b/g, 'VO2');
const homeTonal = () => P.strengthOptions(gym.planState(), 'home').includes('tonal');
// The Tonal as a place on the Lift screen: classes for a focus and length, the plan's own for today first.
function tonalClasses(focus, minutes, picked) {
  const { plan, planned } = todayContext(), it = planned.find(({ item, act }) => item.kind === 'tonal' && !act)?.item, res = it && ui.todayRes[it.id];
  const auto = focus === 'auto', group = auto ? res?.focus || plan.strength.group : focus;
  const done = [...(tonal.cached()?.workouts || []), ...gym.asTonalLike()];
  const list = pickTonalList(classesFor(group), done, auto && plan.strength.light, { seen: settings.tonalSeen || {}, day: P.iso(), minMin: picked && gym.tonalLen() ? Math.max(12, minutes - 8) : Math.max(20, minutes - 12), maxMin: minutes + (picked && gym.tonalLen() ? 8 : 5) });
  // The plan's own class goes first, unless he set a time here that it doesn't come near.
  const first = auto && res?.pick && (!picked || Math.abs(res.pick.min - minutes) <= 12 || !list.length) ? res.pick : null;
  return { focus: group, why: String((auto && (res?.why || plan.strength.reason)) || '').replace(/<[^>]+>/g, ''), list: [...(first ? [first] : []), ...list.filter((w) => w.id !== first?.id)].slice(0, 6), loading: !!ui.libLoading };
}
// Today's Tonal session for the workouts Forge builds: { focus, item, minutes, light, why }.
function tonalToday() {
  const { plan, planned } = todayContext(), it = planned.find(({ item, act }) => item.kind === 'tonal' && !act)?.item || null, res = it && ui.todayRes[it.id];
  return { focus: res?.focus || plan.strength.group, item: it, minutes: res?.planMin || null, light: res ? !!res.light : !!plan.strength.light, why: String(res?.why || plan.strength.reason || '').replace(/<[^>]+>/g, '') };
}
// Tonal's own list of moves: what there is now; asked for once when it's missing or a week old.
function tonalMoves() {
  if (!ui.movesAsked && settings.relayUrl && settings.relayKey) {
    ui.movesAsked = true;
    const show = () => { if (ui.view === 'train' && !$('#lib').hidden && ui.sport === 'strength') gym.renderBuilder($('#gym-panel')); };
    // It failed: asked again in a minute while Lift is open, when he opens it, and as soon as there's a connection.
    tonal.fetchMoves(settings, { fresh: !!ui.movesFresh }).then(() => { ui.movesErr = ''; ui.movesFresh = false; }, (e) => { ui.movesErr = e.message || 'no connection'; const again = () => { clearTimeout(ui.movesT); removeEventListener('online', again); if (ui.movesErr) { ui.movesAsked = false; show(); } }; ui.movesT = setTimeout(again, 60e3); addEventListener('online', again); }).then(show);
  }
  return tonal.moves();
}
function classSheet(w) {
  sheet(`<h2>${esc(w.title)}</h2><div class="desc">Tonal, ${w.min} min${w.level ? `, ${esc(w.level.toLowerCase())}` : ''}</div>
    ${w.desc ? `<p class="desc">${esc(w.desc)}</p>` : ''}${w.regions?.length ? `<p class="fine">Works ${esc(w.regions.join(', '))}.</p>` : ''}
    <p class="desc">Open the Tonal app and search “${esc(w.title)}”.</p><div class="btnrow"><button class="btn" data-close>Done</button></div>`);
}
function openLib(sport) {
  $('#home').hidden = true; $('#lib').hidden = false;
  if (sport) { if (sport === 'strength') openGym(); setSport(sport); }
  renderPills(); markTabs(); window.scrollTo(0, 0);
}
function closeLib() { if ($('#lib').hidden) return; $('#lib').hidden = true; $('#home').hidden = false; renderPills(); markTabs(); window.scrollTo(0, 0); }
$$('[data-open-lib]').forEach((b) => (b.onclick = () => openLib(b.dataset.openLib)));
$('#home [data-add-strength]').onclick = () => addStrengthSheet();
const EXTRA_KIND = { gym: 'Strength', tonal: 'Tonal', run: 'Run', bike: 'Ride', swim: 'Swim', row: 'Row' };
function renderToday() {
  const el = $('#today');
  const { rd, loc, plan, planned, extra = [], legsDue, pl } = todayContext();
  try { syncWatch(planned); } catch (e) { console.warn(e); }
  try { renderPicker('bike', $('#bike-pick')); } catch (e) { console.warn(e); }
  const pLoad = plannedStrainLoad(planned);
  ui.todayCtx = { today: P.iso(), rd, loc, planned, extra, pl };
  ui.strainPlanned = pLoad; try { renderStrain(); } catch (e) { console.warn(e); }
  const trainer = loc === 'hitch' ? 'BikeErg' : 'KICKR';
  // Each session is one line (minutes, name, what it is) that opens for why, the graph and the buttons.
  const CAL = '<button class="linkbtn" data-today-cal>Move or change</button>', more = (id) => `<button class="linkbtn" data-open="${id}">Details</button>`;
  const slots = planned.map(({ item, act }) => {
    const r = ui.todayRes[item.id] || {};
    if (act) { const I = actInfo(act, item); return { legs: false, act, info: I, name: I.name, kind: standIn(act, item) ? `${EXTRA_KIND[act.kind] || 'Workout'} done instead of ${esc(P.sessionName(item))}` : `${P.KIND_LABEL[item.kind]} done` }; }
    if (MX.isEff(r.ref || item.ref)) return MX.slotOf(item, r);
    if (item.kind === 'bike' || item.kind === 'run') {
      const cw = workoutById(r.ref);
      if (!cw) return null;
      const L = plannedLoad(cw, refFor(cw.sport)), run = cw.sport === 'run';
      return { legs: false, min: compile(cw, 1).total / 60, name: cw.name, kind: `${run ? 'Run' : trainer}, ${cw.cat}`, meta: `${fmtDur(compile(cw, 1).total)}, ${L.TSS} ${run ? 'RSS' : 'TSS'}`, why: r.why, pic: profileHtml(cw, 72),
        go: `Start the ${run ? 'run' : 'ride'}`, btn: `data-today-start="${cw.id}"` };
    }
    if (item.kind === 'swim') {
      const sw = workoutById(item.ref);
      if (!sw) return null;
      return { legs: false, min: sw.minutes, name: sw.name, kind: `Swim, level ${sw.level}`, meta: `${sw.meters.toLocaleString()} m, about ${sw.minutes} min: freestyle, breaststroke, sidestroke`, pic: swimSVG(sw), go: 'See the swim set', btn: `data-today-swim="${sw.id}"` };
    }
    if (item.kind === 'gym') {
      return { legs: /^lower/.test(r.focus || ''), min: r.minutes, name: gym.splitLabel(r.focus), kind: `Gym, ${esc(gym.placeName(r.profileName))}`, meta: `${r.minutes} min, built from your equipment and last weights`, why: r.why, go: `Build ${gym.splitLabel(r.focus)}`, btn: `data-today-gym="${item.id}"` };
    }
    if (item.kind === 'tonal') {
      if (r.mine) return { legs: r.focus === 'Legs', min: r.minutes, name: gym.splitLabel(r.split), kind: `Tonal, ${r.light ? 'light ' : ''}${r.focus.toLowerCase()}, rests built in`, meta: `${r.minutes} min${r.minutes !== r.planMin ? ', your pick for today' : ''}, built by Forge with a rest after every set`, why: r.why, go: 'Open the workout', btn: `data-today-tonal="${item.id}"`, alt: `<button class="linkbtn" data-today-tonal="${item.id}">Shorter or longer</button>` };
      const pk = r.pick;
      return { legs: r.focus === 'Legs', min: pk?.min || item.minutes || 40, name: pk ? esc(pk.title) : `${r.focus} session`, kind: `Tonal, ${r.light ? 'light ' : ''}${r.focus.toLowerCase()}`,
        meta: pk ? `${pk.min} min${pk.level ? `, ${pk.level.toLowerCase()}` : ''}: ${pk.regions.slice(0, 4).join(', ')}` : ui.libLoading ? 'Finding a Tonal workout…' : `Pick any ${r.focus.toLowerCase()} workout on Tonal`, why: r.why,
        go: pk ? 'Open the Tonal class' : 'Find a Tonal class', btn: `data-today-tonal="${item.id}"`, alt: r.alts?.length > 1 ? `<button class="linkbtn" data-today-tonal="${item.id}">${r.alts.length - 1} other classes</button>` : '' };
    }
    return null;
  }).map((x, i) => x && { ...x, item: planned[i].item, done: !!planned[i].act }).filter(Boolean);
  // A make-up, or a session the app moved to fit one: say where it came from.
  const wdOf = (d) => P.parse(d).toLocaleDateString([], { weekday: 'long' });
  for (const x of slots) { const t = x.done ? '' : x.item.madeUp && x.item.madeUp !== P.iso() ? `made up from ${wdOf(x.item.madeUp)}` : x.item.shiftedBy && x.item.from !== P.iso() ? `moved from ${wdOf(x.item.from)}` : ''; if (t) x.kind += `, ${t}`; }
  // Workouts done today that the plan didn't have (a strength session on a ride day, an extra run): shown done too, so
  // everything you did today is on Today (Korey: "didn't show today's workouts completed").
  for (const a of extra) { const I = actInfo(a, null); slots.push({ legs: false, done: true, extra: true, act: a, info: I, item: { id: 'x' + slots.length, kind: a.kind },
    name: I.name, kind: `${EXTRA_KIND[a.kind] || 'Workout'} done, extra` }); }
  const triWeek = pl.tri !== false;
  if (!triWeek) slots.sort((a, b) => b.legs - a.legs);
  // Someone's own week with strength as the weak spot: upper body goes before the cardio. What's first gets done, it's the better order for strength and costs the
  // heart and lungs nothing (Murlasits 2018, Eddens 2018); legs before a run would cost the run (Doma 2013), so those stay after it.
  const str1 = (x) => !x.done && !x.legs && ['gym', 'tonal'].includes(x.item.kind), first1 = EZ.on() && slots.some(str1) && slots.some((x) => !x.done && !['gym', 'tonal'].includes(x.item.kind)) && MX.liftFirst(); if (first1) slots.sort((a, b) => str1(b) - str1(a));
  const strengthOn = P.strengthOptions(pl, loc).length > 0;
  const hasStrength = planned.some(({ item }) => item.kind === 'gym' || item.kind === 'tonal');
  const hasRide = planned.some(({ item }) => item.kind === 'bike');
  let note = '';
  const ev = evDate(), toRace = ev ? P.dayNum(ev) - P.dayNum(P.iso()) : null, raceDay = toRace === 0;
  // No-go day (travel / shift swap / offshore Tuesday): say why, and offer what fits if there's time.
  const nogo = !raceDay && (!P.isRestDay(pl, P.iso()) || P.skipped(pl, P.iso())) && P.isNoGo(pl, P.iso(), settings.location) && !slots.some((x) => !x.done);
  // No cardio on a run-race day: offer the ride (or missed run) that fits.
  const CARD = (k) => CARDS.includes(k);
  const noCardio = !raceDay && !nogo && !P.isNoGo(pl, P.iso(), settings.location) && runWeek(pl) && !planned.some(({ item }) => CARD(item.kind)) && !extra.some((a) => CARD(a.kind));
  const skip = nogo && P.skipped(pl, P.iso());
  const sug = skip ? [] : nogo ? noGoSuggest(P.iso()) : noCardio ? cardioSuggest(rd) : [];
  if (!nogo && !raceDay && !slots.length && !sug.length) note = EZ.on() && MX.raceSoon() ? `Rest on purpose, so your legs are fresh for the ${esc(MX.raceTitle(MX.raceNow()))}. Adding something now only costs you.` : 'Rest day. Recovery is when the training sinks in. Feeling great? Add something under ' + (EZ.on() ? 'Do something else.' : 'Plan.');
  else if (hasStrength && (hasRide || planned.some(({ item }) => item.kind === 'run'))) note = slots.every((x) => x.done) || (EZ.on() && slots.some((x) => x.done && !x.extra)) ? '' : first1 ? 'Lift first today. Strength is your weak spot, and doing it first is how it gets done.' : triWeek ? `Ride or run first, then lift — or split them morning and evening (6 h+ apart). The endurance session is the one that matters most${fitMode() ? '' : ' for the race'}.` : slots[0].legs ? 'Leg day and a ride: lift first while the legs are fresh, or split them morning and evening.' : 'Ride first while you’re fresh, then lift — or split them morning and evening.';
  // Not when a leg session is coming in the next two days anyway, or a hard run is (heavy legs the day before cost it).
  const legsSoon = P.itemsIn(pl, P.addDays(P.iso(), 1), P.addDays(P.iso(), 2), settings.location).some((i) => /lower|Legs/.test(i.focus || '') || (i.date === P.addDays(P.iso(), 1) && P.KEY_ROLES.includes(i.role)));
  if (!nogo && !raceDay && !hasStrength && strengthOn && legsDue && !legsSoon && !raceRest(P.iso())?.legs) note += `${note ? ' ' : ''}Legs are fresh and a leg day is due — move a strength session onto today under Plan.`;
  el.hidden = false;
  const plain = (n, name, kind, rest = '') => `<div class="slot plain"><span class="sl-n">${n}</span><span><span class="name">${name}</span><span class="kind">${kind}</span></span></div>${rest}`;
  const sugs = () => sug.map((o, i) => `<button class="sug" data-nogo-add="${i}"><span class="name">${esc(o.name)}</span><span class="kind">${esc(o.meta)}</span></button>`).join('');
  const first = slots.find((x) => !x.done);
  el.innerHTML = `
    ${rd?.none || rd?.manual ? `<div class="td-feel"><span>${EZ.on() ? 'Last night isn’t in yet. How do you want to go today?' : 'No health data today. How hard? (optional)'}</span>${['easy', 'normal', 'hard'].map((k) => `<button class="chip ${rd.manual === k ? 'on' : ''}" data-feel="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>` : ''}
    ${todayPlanLine(rd, { eased: planned.map(({ item, act }) => !act && ui.todayRes[item.id]?.eased).find(Boolean) || null, toRace })}
    ${raceDay && !extra.some((a) => a.kind !== 'gym' && a.kind !== 'tonal' && (a.h?.summary?.secs || 0) >= 900) ? raceCard() : ''}
    ${slots.map((x, i) => {
      if (x.done) return `<${x.act ? `button data-done="${i}"` : 'div'} class="slot done"><span class="sl-n">✓</span><span><span class="name">${esc(x.name)}</span><span class="kind">${x.kind}${x.act?.meta ? `, ${esc(x.act.meta.replace(/ · /g, ', '))}` : ''}</span></span></${x.act ? 'button' : 'div'}>`;
      const rp = racePurpose(x.item);
      return `<details class="slot" data-slot="${esc(x.item.id)}" ${ui.todayOpen?.has(x.item.id) ? 'open' : ''}><summary><span class="sl-n">${Math.round(x.min)}<small>min</small></span><span><span class="name">${x.name}</span><span class="kind">${x.kind}</span></span>${CHEV}</summary>
        <div class="sl-b">${rp ? `<div class="race-why">${esc(rp)}</div>` : ''}${x.why ? `<div class="why">${x.why}</div>` : ''}<div class="meta">${x.meta}</div>${x.pic || ''}
          <div class="actions">${x === first ? '' : `<button class="btn primary" ${x.btn}>${x.go}</button>`}${more(x.item.id)}${CAL}${x.alt || ''}</div></div></details>`;
    }).join('')}
    ${skip ? `<div class="today-nogo">${plain('–', 'Skipped today', 'The rest of the plan has moved around it.', `<button class="linkbtn" data-unskip>Undo</button>`)}</div>`
    : nogo ? `<div class="today-nogo">${plain('–', 'No training planned', `Day off: ${esc(noGoWhy(pl, P.iso(), settings.location)).toLowerCase()}. This week’s sessions are on the other days. If you do have time, these fit best:`, sugs())}</div>`
    : sug.length ? `<div class="today-cardio">${plain('+', rundown(rd) && !rd.manual ? 'Rest, or an easy spin' : sug.length > 1 ? 'Room for one of these' : 'Room for a ride', 'No cardio today', sugs())}</div>`
    : slots.length || raceDay ? '' : plain('–', 'Nothing planned', 'Rest')}
    ${note ? `<div class="note">${note}</div>` : ''}`;
  // The next thing to do, always in reach.
  const go = $('#today-go');
  go.hidden = !first || raceDay;
  if (first) { go.innerHTML = first.go; go.onclick = () => begin(first); }
  if (EZ.on()) ownToday(!!first);
  el.querySelectorAll('details[data-slot]').forEach((d) => d.addEventListener('toggle', () => { ui.todayOpen ||= new Set(); if (d.open) ui.todayOpen.add(d.dataset.slot); else ui.todayOpen.delete(d.dataset.slot); }));
  const begin = (x) => { if (MX.isEff(ui.todayRes[x.item.id]?.ref || x.item.ref)) openEff(x.item); else if (x.item.kind === 'tonal') tonalSheet(x.item); else if (x.item.kind === 'gym') startPlanned(x.item); else if (x.item.kind === 'swim') swimSheet(workoutById(x.item.ref)); else { const w = workoutById(ui.todayRes[x.item.id]?.ref); if (w?.sport === 'run') chooseWhere(w, null); else if (w) openWorkout(w); } };
  renderWeek();
  el.querySelectorAll('[data-today-start]').forEach((b) => (b.onclick = () => { const w = workoutById(b.dataset.todayStart); if (w?.sport === 'run') chooseWhere(w, null); else openWorkout(w); }));
  el.querySelector('[data-unskip]')?.addEventListener('click', () => undoSkip(P.iso(), calCtx));
  el.querySelectorAll('[data-today-cal]').forEach((b) => (b.onclick = () => openTab('calendar')));
  el.querySelectorAll('[data-feel]').forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const k = b.dataset.feel, cur = settings.feelToday;
    settings.feelToday = cur?.pick === k && cur.date === rd?.target ? null : { date: rd?.target || P.iso(), pick: k };
    store.saveSettings(settings);
    renderReady(); try { renderStrain(); } catch (x) {}
    toast(settings.feelToday ? `${FEEL_PICK[k].label.split(' —')[0]} — today’s workouts adjusted` : 'Back to the plan as written');
  }));
  el.querySelectorAll('[data-nogo-add]').forEach((b) => (b.onclick = () => { const o = sug[+b.dataset.nogoAdd]; gym.setPlan(o.apply(gym.planState())); toast(`Added ${o.name}`); renderToday(); renderCalendarTab(); }));
  el.querySelectorAll('[data-today-eff]').forEach((b) => (b.onclick = () => { const x = planned.find(({ item }) => item.id === b.dataset.todayEff); if (x) openEff(x.item); }));
  el.querySelectorAll('[data-today-swim]').forEach((b) => (b.onclick = () => swimSheet(workoutById(b.dataset.todaySwim))));
  renderFocus();
  el.querySelectorAll('[data-today-gym]').forEach((b) => (b.onclick = () => startPlanned(planned.find(({ item }) => item.id === b.dataset.todayGym).item)));
  el.querySelectorAll('[data-today-tonal]').forEach((b) => (b.onclick = () => tonalSheet(planned.find(({ item }) => item.id === b.dataset.todayTonal).item)));
  // A finished workout: what it was (name, description, steps / sets) and its numbers.
  el.querySelectorAll('[data-done]').forEach((x) => (x.onclick = () => {
    const sl = slots[+x.dataset.done]; if (!sl?.act) return;
    if (sl.act.h?.source === 'gym') gym.openSessionById(sl.act.h.id); else doneSheet(sl.act, sl.info, esc(sl.act.meta || ''));
  }));
  // Details: graph, description and why.
  el.querySelectorAll('[data-open]').forEach((x) => (x.onclick = () => { const it = planned.find(({ item }) => item.id === x.dataset.open)?.item; if (it) workoutDetails(it); }));
}

// ---------------------------------------------------------------- the week as basalt columns (Today and Plan)
// Load per day in the strain meter's units: what was done, and for today and the days ahead what the plan holds.
const itemLoads = new Map();
function itemLoad(item) {
  const today = item.date === P.iso(), key = [P.iso(), item.id, item.date, item.kind, item.ref, item.focus, item.extend, item.minutes, item.rest, settings.ftp, settings.cp, today && ui.todayRes?.[item.id]?.ref].join('|');
  if (itemLoads.has(key)) return itemLoads.get(key);
  let L = 40;
  if (MX.isEff(item.ref)) L = MX.loadOf(workoutById(item.ref));
  else if (item.kind === 'bike' || item.kind === 'run') { const w = workoutById(planWorkoutId(item)); if (w) L = plannedLoad(w, refFor(w.sport)).TSS; }
  else if (item.kind === 'swim') L = (workoutById(item.ref)?.minutes || 30) * 0.9;
  else if (item.kind === 'gym') L = (today && ui.todayRes?.[item.id]?.minutes || strengthMins(45, item)) * 1.15;
  else L = (item.minutes || 40) * 1.2;
  if (itemLoads.size > 400) itemLoads.clear();
  itemLoads.set(key, L);
  return L;
}
function loadsBetween(from, to) {
  const today = P.iso(), out = {}, hb = hrBounds();
  if (from <= today) for (const [d, list] of Object.entries(strainByDay(Date.parse(from + 'T00:00:00')))) out[d] = list.reduce((a, w) => a + SX.workoutLoad(w, hb).load, 0);
  if (to >= today) { const ahead = {}; for (const it of P.itemsIn(gym.planState(), today, to, settings.location)) ahead[it.date] = (ahead[it.date] || 0) + itemLoad(it); for (const [d, L] of Object.entries(ahead)) out[d] = Math.max(out[d] || 0, L); }
  return out;
}
function renderWeek() {
  const el = $('#week-chart'), today = P.iso(), mon = P.mondayOf(today), days = Array.from({ length: 7 }, (_, i) => P.addDays(mon, i));
  let L = {}; try { L = loadsBetween(mon, days[6]); } catch (e) { console.warn(e); }
  const top = Math.max(90, ...Object.values(L));
  el.innerHTML = `<span class="week">${days.map((d) => `<span${d === today ? ' class="on"' : ''}>${stone(12 + 116 * ((L[d] || 0) / top), d === today ? 'ice' : '')}<em>${P.parse(d).toLocaleDateString([], { weekday: 'short' })}</em></span>`).join('')}</span>`;
}
$('#week-chart').addEventListener('click', () => openTab('calendar'));

// ---------------------------------------------------------------- workout details: graph, description, why
// A class, or a run with another watch (js/mix-ui.js).
function openEff(item) { const r = item.date === P.iso() ? ui.todayRes[item.id] || {} : {}; MX.effSheet({ ...item, useRef: r.ref || item.ref }, r.eased ? r.why : ''); }
function workoutDetails(item) {
  const r = ui.todayRes[item.id] || {};
  if (MX.isEff(r.ref || item.ref)) { openEff(item); return; }
  if (item.kind === 'bike' || item.kind === 'run') { const w = workoutById(r.ref || item.ref); if (w) openWorkout(w, { why: r.why }); return; }
  if (item.kind === 'swim') { const w = workoutById(item.ref); if (w) swimSheet(w, r.why); return; }
  if (item.kind === 'tonal') { tonalSheet(item); return; }
  if (item.kind === 'gym') gymSheet(item);
}
// What each kind of session does, for workouts that don't carry their own "why".
const ZONE_WHY = {
  Recovery: 'Easy spinning moves blood through tired legs and adds a little aerobic time without costing recovery.',
  Endurance: 'Zone 2 builds the aerobic base — more mitochondria, better fat burning — which is most of what a 70.3 needs.',
  Tempo: 'Steady, sustained work just below threshold: close to how a 70.3 bike feels, and it builds the ability to hold power for hours.',
  'Sweet Spot': 'Sweet spot (88–94% FTP) raises FTP with less fatigue than threshold work — the best bang for the time.',
  Threshold: 'Work at FTP pushes your threshold up, so every steadier effort becomes a smaller share of what you can do.',
  'VO2 Max': 'Short hard efforts raise your aerobic ceiling, which lifts everything below it, including threshold and race pace.',
  Anaerobic: 'Very hard short efforts — mostly for sharpness; a 70.3 needs little of this.',
};
// The same with no race in sight.
const FIT_WHY = { Endurance: 'Zone 2 builds the aerobic base: more mitochondria, better fat burning. Everything harder stands on it.', Tempo: 'Steady, sustained work just below threshold: it builds the ability to hold power for hours.',
  'VO2 Max': 'Short hard efforts raise your aerobic ceiling, which lifts everything below it, threshold included.', Anaerobic: 'Very hard short efforts, mostly for sharpness.' };
const zoneWhy = (cat) => (fitMode() && FIT_WHY[cat]) || ZONE_WHY[cat];
const whyBlock = (today, purpose) => (today || purpose ? `<div class="why-box"><div class="fc-title">Why this workout</div>${today ? `<p>${esc(today)}</p>` : ''}${purpose && purpose !== today ? `<p>${esc(purpose)}</p>` : ''}</div>` : '');
// A swim set as a picture: one bar per length block (width = time, colour = stroke), gaps are rests.
const STROKE_COLOR = { free: '#cbeff8', breast: '#7c9097', side: '#46555b' };
function swimSVG(w, cls = 'profile') {
  const pace = (T.SWIM_LEVELS[w.level] || T.SWIM_LEVELS[1]).pace;
  const parts = w.steps.map((s) => ({ s, d: s.k === 'rest' ? s.s : s.m * pace / 100 * ({ breast: 1.15, side: 1.2 }[s.k] || 1) }));
  const total = parts.reduce((t, p) => t + p.d, 0) || 1;
  let x = 0;
  const H = { free: 92, breast: 62, side: 46 };
  const rects = parts.map(({ s, d }) => {
    const x0 = (x / total) * 1000; x += d;
    if (s.k === 'rest') return '';
    const wdt = Math.max(2, (d / total) * 1000 - 2);
    return `<rect x="${x0.toFixed(1)}" y="${100 - H[s.k]}" width="${wdt.toFixed(1)}" height="${H[s.k]}" fill="${STROKE_COLOR[s.k]}"><title>${s.m} m ${esc(s.label)}</title></rect>`;
  }).join('');
  return `<svg class="${cls}" viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" aria-label="Swim set">${rects}</svg>
    <div class="swim-key"><span><i style="background:${STROKE_COLOR.free}"></i>Freestyle</span><span><i style="background:${STROKE_COLOR.breast}"></i>Breaststroke</span><span><i style="background:${STROKE_COLOR.side}"></i>Sidestroke</span><span>gaps = rest</span></div>`;
}
function tonalSheet(item) {
  const r = ui.todayRes[item.id] || {}, pk = r.pick;
  if (r.mine && item.date === P.iso()) { gym.prepare({ tonal: true, today: true }); ui.gymFor = gymKey(); openLib('strength'); return; }
  const lvl = (x) => (x ? x[0] + x.slice(1).toLowerCase() : '');
  const alts = (r.alts || []).filter((w) => w.id !== pk?.id);
  sheet(`<div class="tag">Tonal · ${esc(r.focus || '')}</div>
    <h2>${pk ? esc(pk.title) : `${esc(r.focus || 'Strength')} session`}</h2>
    ${pk ? `<div class="stats compact"><div class="stat"><div class="k">Time</div><div class="v">${pk.min} min</div></div><div class="stat"><div class="k">Level</div><div class="v">${lvl(pk.level) || '—'}</div></div><div class="stat"><div class="k">Type</div><div class="v">${esc(pk.type || 'Class')}</div></div></div>
      ${pk.desc ? `<p class="desc">${esc(pk.desc)}</p>` : ''}
      ${pk.regions?.length ? `<div class="chips wrap">${pk.regions.map((m) => `<span class="chip">${esc(m)}</span>`).join('')}</div>` : ''}
      <p class="fine">Open the Tonal app → search “${esc(pk.title)}”. Forge rotates recent coach-led classes: nothing you did in the last 4 weeks, and not the same class it suggested in the last week.</p>`
      : `<p class="desc">${ui.libLoading ? 'Finding Tonal classes…' : ui.libErr ? `Couldn’t load Tonal’s classes (${esc(ui.libErr)}). Pick any ${esc((r.focus || '').toLowerCase())} class on Tonal for now.` : `No ${esc((r.focus || '').toLowerCase())} class fits today — pick any on Tonal.`}</p>`}
    ${whyBlock(r.why, item.fixedFocus && !String(r.why || '').startsWith(strengthWhy(r.focus, item.date)) ? strengthWhy(r.focus, item.date) : '')}
    ${alts.length ? `<div class="fc-title" style="margin-top:12px">Other classes</div>${alts.map((w) => `<button class="card alt-class" data-alt="${w.id}"><b>${esc(w.title)}</b><span class="meta">${w.min} min · ${lvl(w.level)}${w.regions?.length ? ' · ' + esc(w.regions.slice(0, 3).join(', ')) : ''}</span></button>`).join('')}` : ''}
    ${!pk && !ui.libLoading ? '<div class="btnrow"><button class="btn" id="lib-retry">Try loading classes again</button></div>' : ''}
    ${item.date === P.iso() && r.focus !== 'Core' ? '<div class="btnrow"><button class="btn" id="tonal-mine">Build one with rests instead</button></div>' : ''}
    <div class="btnrow"><button class="btn ghost" data-close>Done</button></div>`, (b) => {
    b.querySelectorAll('[data-alt]').forEach((x) => (x.onclick = () => {
      settings.tonalChoice = { [item.id]: x.dataset.alt }; store.saveSettings(settings);
      renderToday(); tonalSheet(item);
    }));
    $('#tonal-mine', b)?.addEventListener('click', () => { closeSheet(); gym.useTonalMine(); renderToday(); tonalSheet(item); });
    $('#lib-retry', b)?.addEventListener('click', async () => { closeSheet(); ui.lib = null; localStorage.removeItem('forge.tonallib.v3'); await loadToday(); });
  });
}
function gymSheet(item) {
  const r = ui.todayRes[item.id] || {};
  const tri = gym.planState().tri !== false;
  sheet(`<div class="tag">Gym · ${esc(r.profileName || '')}</div>
    <h2>${esc(gym.splitLabel(r.focus))}</h2>
    <div class="stats"><div class="stat"><div class="k">Time</div><div class="v">${r.minutes} min</div></div><div class="stat"><div class="k">Big lifts</div><div class="v">${tri ? '3 × 4–6' : '3 × 6–10'}</div></div><div class="stat"><div class="k">Others</div><div class="v">${tri ? '3 × 6–10' : '3 × 8–12'}</div></div></div>
    <p class="desc">Built from the equipment in this gym and your last weights. Each set you rate (easy / good / hard / failed) sets the next weight. Leave about 2 reps in the tank.</p>
    ${whyBlock(r.why, item.fixedFocus ? '' : '')}
    <div class="btnrow"><button class="btn primary" id="gym-go">Build workout</button><button class="btn ghost" data-close>Done</button></div>`, (b) => {
    $('#gym-go', b).onclick = () => { closeSheet(); startPlanned(item); };
  });
}

function setSport(v) { ui.sport = v; renderList(); }
// Start (or open) a calendar item.
function startPlanned(item) {
  const r = ui.todayRes[item.id] || {};
  if (MX.isEff(item.ref)) { openEff(item); return; }
  if (item.kind === 'swim') { const w = workoutById(item.ref); if (w) swimSheet(w); return; }
  if (item.kind === 'run') { const w = workoutById(r.ref || item.ref); if (w) chooseWhere(w, null); return; }
  if (item.kind === 'bike') { const w = workoutById(r.ref || (item.auto && item.quality ? adaptiveRide(item, null).id : item.ref)); if (w) openWorkout(w); return; }
  if (item.kind === 'gym') {
    openTab('lift'); prepareGym(item); gym.renderBuilder($('#gym-panel'));
    return;
  }
  openTab('train'); closeLib(); setTimeout(() => $('#today').scrollIntoView({ behavior: 'smooth' }), 50);
}

// ---------------------------------------------------------------- Calendar tab
// Finished workouts by local date: Forge rides, gym sessions, Strava activities and Tonal workouts.
// Rides and runs get `int` (hard) and `vol` (long) from the guard's classify: a make-up keeps 48 h from hard ones. Not in
// actsByDate itself: guardShape looks up the plan (planInfoFor), which calls actsByDate again.
function markHard(list = []) {
  const now = Date.now(); let ref = null;
  for (const a of list) {
    if (!a.h || a.int != null || (a.kind !== 'bike' && a.kind !== 'run')) continue;
    try { const c = GD.classify(guardShape(a.h, now), (ref ||= { ftp: settings.ftp, cp: settings.cp, ...hrBounds(), raceDate: cyc().plan.event || null, raceType: raceType() })); a.int = !!c.int; a.vol = !!c.vol; } catch (err) { console.warn(err); }
  }
  return list;
}
// With two runs (or rides) planned on a day, the hard one done is the hard one planned (P.matchDay reads `int`).
const twoOfAKind = (items) => ['run', 'bike'].some((k) => items.filter((i) => i.kind === k).length > 1);
// … and a hard run planned isn't ticked off by an easy ride.
const rodeInstead = (items, acts) => items.some((i) => i.role === 'runI' || i.role === 'runQ') && acts.some((a) => a.kind === 'bike');
const needHard = (items, acts) => twoOfAKind(items) || rodeInstead(items, acts);
const matchDone = (items, acts) => P.matchDay(items, needHard(items, acts) ? markHard(acts) : acts);
// Did a strength session train the legs? (Mostly thighs and glutes — a short full-body session isn't a leg day; Tonal: its
// target area or name.)
const LEG_NAME = /\bleg|lower body|glute|squat/i;
const legSets = (h) => ['Quads', 'Glutes', 'Hamstrings'].reduce((t, m) => t + (h.muscleSets?.[m] || 0), 0);
const legDay = (h) => { const n = legSets(h), rest = Object.entries(h.muscleSets || {}).reduce((t, [m, v]) => t + (['Quads', 'Glutes', 'Hamstrings', 'Calves'].includes(m) ? 0 : v), 0); return n >= 4 && n >= rest; };
// The groups a strength session trained ('legs', 'push', 'pull'), for dealing the week again after a missed day (P.redeal).
const PUSH_M = ['Chest', 'Shoulders', 'Triceps'], PULL_M = ['Back', 'Biceps'];
function trainedGroups(a) {
  let m = a.kind === 'gym' ? a.h.muscleSets || {} : {};
  if (a.kind === 'tonal' && a.tonal?.durationSec > 0 && a.tonal.durationSec < 600) return [];      // a few sets of curls aren't a pull day
  if (a.kind === 'tonal') { const w = a.tonal || {}; m = Array.isArray(w.muscles) && w.muscles.length ? Object.fromEntries(w.muscles.map((x) => [fatigueMod.canon(x.group) || x.group, x.value / 25])) : Object.fromEntries(fatigueMod.musclesOf(w).map((x) => [x, 4])); }
  const sum = (l) => l.reduce((t, k) => t + (m[k] || 0), 0), v = { legs: sum(['Quads', 'Glutes', 'Hamstrings']) / 1.5, push: sum(PUSH_M), pull: sum(PULL_M) }, top = Math.max(...Object.values(v));
  return Object.keys(v).filter((k) => v[k] >= (a.kind === 'gym' ? 4 : 2) && v[k] >= top * 0.4);
}
const trainedLegs = (a) => (a.kind === 'gym' ? legDay(a.h) : a.kind === 'tonal' && LEG_NAME.test(`${a.tonal?.targetArea || ''} ${a.tonal?.name || ''}`));
// Why the builder's Auto leaves the legs out today ('' = it may pick them): it used to look at tired muscles only.
function noLegsWhy() {
  const pl = gym.planState(), t = P.iso(), y = P.addDays(t, -1), n = P.addDays(t, 1), acts = actsByDate(y, t);
  if ((acts[t] || []).some(trainedLegs)) return 'you already did legs today';
  if ((acts[y] || []).some(trainedLegs)) return 'you did legs yesterday';
  const next = P.itemsOn(pl, n, settings.location), legs = next.find(P.legsItem), key = next.find((i) => P.keyItem(i) && (i.kind === 'run' || i.kind === 'bike'));
  return legs ? 'a leg day is planned for tomorrow' : key ? `they stay fresh for tomorrow’s ${P.sessionName(key)}` : '';
}
// When each muscle group was last trained before the days a plan check looks at (`acts`): a group left for two weeks goes first.
function lastTrained(today) {
  const out = {}, acts = actsByDate(P.addDays(today, -45), P.addDays(today, -9));
  for (const d of Object.keys(acts).sort()) for (const a of acts[d]) for (const g of a.groups || []) out[g] = d;
  return out;
}
function actsByDate(from, to) {
  const out = {};
  const add = (t, a) => { if (!t) return; const d = P.iso(new Date(t)); if (d < from || d > to) return; (out[d] ||= []).push({ ...a, at: t }); };
  for (const h of allActivities()) {
    const kind = h.source === 'gym' ? 'gym' : h.sport === 'run' ? 'run' : h.sport === 'swim' ? 'swim' : h.sport === 'row' ? 'row' : 'bike';
    const meta = h.source === 'gym' ? `${h.summary.sets} sets · ${fmtDur(h.summary.secs)}` : kind === 'swim' ? `${fmtDur(h.summary.secs)}${h.summary.distance ? ` · ${h.summary.distance.toLocaleString()} m` : ''}` : `${fmtDur(h.summary.secs)}${MX.mixNow() ? (h.summary.avgHr ? ` · ${h.summary.avgHr} bpm` : '') : h.summary.tss ? ` · ${h.summary.tss} ${kind === 'run' ? 'RSS' : 'TSS'}` : ''}`;
    const a = { kind, name: h.name, meta, h, ...(h.part ? { part: true } : {}) };
    add(h.startedAt, kind === 'gym' ? { ...a, legs: trainedLegs(a), groups: trainedGroups(a) } : a);
  }
  for (const w of tonal.cached()?.workouts || []) add(Date.parse(w.start), { kind: 'tonal', name: w.name, meta: `${Math.round((w.durationSec || 0) / 60)} min${w.volumeLb ? ` · ${w.volumeLb.toLocaleString()} lb` : ''}`, tonal: w, legs: trainedLegs({ kind: 'tonal', tonal: w }), groups: trainedGroups({ kind: 'tonal', tonal: w }) });
  return out;
}

// A run week's coming ride: { id } as it stands, and `up` = the zone it becomes if recovery is good that day (no hard run
// that day, the day before or after; not in the taper) or ''.
function comingRide(item) {
  const pl = gym.planState(), day = supportFor(item.date, null, null, item.extend || null);
  if (item.extend || P.itemsOn(pl, P.addDays(item.date, -1), settings.location).some(HARD_RUN)) return { id: day.id, up: '' };
  const g = supportFor(item.date, null, null, null, 'green');
  return { id: day.id, up: g.kind === 'hard' ? g.zone : '' };
}
function describe(item) {
  const today = P.iso();
  const r = item.date === today ? ui.todayRes[item.id] || {} : {};
  const loc = P.locationOn(gym.planState(), item.date, settings.location);
  if (MX.isEff(r.ref || item.ref)) return MX.infoOf(workoutById(r.ref || item.ref));
  if (item.kind === 'bike' || item.kind === 'run') {
    // Run-race weeks: the coming rides as they'll be (js/support.js), with "… if recovery is good" where that applies.
    const sup = item.date > today && item.kind === 'bike' && item.role === 'E' && item.auto && runWeek() ? comingRide(item) : null;
    const w = workoutById(r.ref || sup?.id || (item.auto && item.quality && item.kind === 'bike' ? adaptiveRide(item, null).id : item.ref));
    if (!w) return { kind: P.KIND_LABEL[item.kind], name: 'Workout', meta: '' };
    const L = plannedLoad(w, refFor(w.sport));
    const up = sup?.up ? ` · ${sup.up.toLowerCase()} if recovery is good` : '';
    if (up) return { kind: `${loc === 'hitch' ? 'BikeErg' : 'KICKR'} · ${w.cat}`, name: w.name, meta: `${fmtDur(compile(w, 1).total)} · ${L.TSS} TSS${up}`, why: r.why };
    return { kind: `${w.sport === 'run' ? 'Run' : loc === 'hitch' ? 'BikeErg' : 'KICKR'} · ${w.cat}`, name: w.name, meta: `${fmtDur(compile(w, 1).total)} · ${L.TSS} ${w.sport === 'run' ? 'RSS' : 'TSS'}`, why: r.why };
  }
  if (item.kind === 'swim') {
    const w = workoutById(item.ref);
    return { kind: 'Swim', name: w?.name || 'Swim', meta: w ? `${w.meters.toLocaleString()} m · about ${w.minutes} min` : '' };
  }
  if (item.kind === 'gym') {
    const prof = gym.profiles().find((p) => p.id === item.profile) || gym.profiles()[0];
    return { kind: `Gym · ${gym.placeName(prof?.name || 'gym')}`, name: gym.splitLabel(r.focus || item.focus), meta: `${r.minutes || strengthMins(prof?.minutes || 45, item)} min${item.date > today && item.auto ? ' · focus may shift with recovery' : ''}`, why: r.why };
  }
  const focus = r.focus || item.focus;
  if (r.mine || (item.date !== today && gym.tonalMine(focus))) return { kind: 'Tonal', name: gym.splitLabel(r.split || gym.tonalSplit(focus, item)), meta: `${r.minutes || Math.max(30, strengthMins(gym.tonalPrefs().minutes, item))} min · built by Forge with rests`, why: r.why };
  return { kind: 'Tonal', name: r.pick ? r.pick.title : `${focus} session`, meta: r.pick ? `${r.pick.min} min · ${focus}` : `${focus}${item.minutes ? ` · about ${item.minutes} min` : ''} · coach-led class picked on the day`, why: r.why };
}

// Korey: "Says built by freshest first but when you pull up to build legs is first when it should be push". Every list of
// strength focuses is in the order the plan would pick for that day (P.freshOrder), and says why.
function freshFor(date, skip = null) {
  const t = P.iso();
  return P.freshOrder(gym.planState(), date || t, { today: t, fallback: settings.location, acts: actsByDate(P.addDays(t, -21), t), last: lastTrained(t), skip });
}
const freshWhy = (o, first) => o.why || (first ? (o.days < 60 ? `freshest, ${o.days} days since the last one` : 'freshest') : '');
const FRESH_GYM = { legs: ['lower'], push: ['push'], pull: ['pull'] };
const FRESH_TONAL = { legs: 'Legs', push: 'Push', pull: 'Pull' };
function planOptions(kind, loc, date, item = null) {
  if (CARDS.includes(kind)) { const l = MX.optionsFor(kind, !!item); if (l) return l; }
  if (kind === 'swim') return T.SWIM_IDS.map((id) => { const w = T.resolve(id); return { name: w.name, meta: `${w.meters.toLocaleString()} m · about ${w.minutes} min`, patch: { kind: 'swim', ref: id } }; });
  if (kind === 'bike' || kind === 'run') {
    let list = LIBRARY.filter((w) => w.sport === kind);
    const mins = kind === 'bike' && loc === 'hitch' ? 30 : C.VOLUME_MIN[cyc().plan.volume || 'mid'].Q;
    const made = kind !== 'bike' ? [] : C.ZONES.map((z) => ({ name: `${z} · made for you`, meta: `${mins} min · at your level on the day`, patch: { kind, ref: `gen:${z}:auto:${mins}` } }));
    if (kind === 'bike') { const m = new Map(list.map((w) => [w, compile(w, 1).total])); return [...made.map((o) => ({ ...o, group: 'At your level' })), ...list.sort((a, b) => CATEGORIES.indexOf(a.cat) - CATEGORIES.indexOf(b.cat) || m.get(a) - m.get(b)).map((w) => ({ name: w.name, meta: `${Math.round(m.get(w) / 60)} min${w.proof ? ', tested in trials' : ''}`, group: w.cat, patch: { kind, ref: w.id } }))]; }
    return [...made, ...list.map((w) => ({ name: w.name, meta: `${w.cat} · ${fmtDur(compile(w, 1).total)}`, patch: { kind, ref: w.id } }))];
  }
  if (kind === 'gym') {
    const prof = P.shiftOn(gym.planState(), date || P.iso()) === 'nights' ? 'nights' : 'days';
    const order = freshFor(date, item?.id), keys = [...order.flatMap((o) => FRESH_GYM[o.g]), 'upper', 'full'], best = order.find((o) => !o.why);
    const said = (k) => { const o = order.find((x) => FRESH_GYM[x.g].includes(k)); return o ? freshWhy(o, o === best) : ''; };
    return [...keys.filter((k) => gym.SPLIT_KEYS.includes(k)), ...gym.SPLIT_KEYS.filter((k) => !keys.includes(k))].map((k) => ({ name: gym.splitLabel(k), meta: `Built from your gym equipment${said(k) ? ` · ${said(k)}` : ''}`, patch: { kind, focus: k, profile: prof } }));
  }
  const order = freshFor(date, item?.id), best = order.find((o) => !o.why), said = (g) => { const o = order.find((x) => FRESH_TONAL[x.g] === g); return o ? freshWhy(o, o === best) : ''; };
  return [...order.map((o) => FRESH_TONAL[o.g]), 'Core'].map((g) => ({ name: `${g} session`, meta: `${gym.tonalMine(g) ? 'Tonal · built by Forge with rests' : 'Tonal · coach-led class'}${said(g) ? ` · ${said(g)}` : ''}`, patch: { kind: 'tonal', focus: g } }));
}

// No-go day (travel / shift swap / offshore Tuesday): nothing is planned, but if Korey has time these fit best —
// a key session missed earlier this week that the plan let go, an easy spin, or a short upper-body session.
function noGoSuggest(date) {
  if (MX.cardioKinds()) return [];
  const pl = gym.planState(), fb = settings.location, out = [];
  const loc = P.locationOn(pl, date, fb), mon = P.mondayOf(date), today = P.iso();
  const madeUp = new Set(P.itemsIn(pl, mon, P.addDays(mon, 13), fb).filter((i) => i.madeUp).map((i) => `${i.id}@${i.madeUp}`));
  if (today > mon && !raceRest(date)) {
    const acts = actsByDate(mon, today);
    for (let d = mon; d < today && out.length < 1; d = P.addDays(d, 1)) {
      for (const { item, act } of matchDone(P.itemsOn(pl, d, fb), acts[d] || []).planned) {
        if (act || madeUp.has(`${item.id}@${d}`) || !(P.KEY_ROLES.includes(item.role) || item.quality)) continue;
        if (item.kind === 'swim' && loc === 'hitch') continue;
        const day = P.parse(d).toLocaleDateString([], { weekday: 'long' });
        out.push({ name: `Catch up ${day}'s ${P.sessionName(item)}`, meta: `You missed it and nothing replaced it — the most useful thing to do today`, apply: (p) => P.moveItem(p, item, date) });
        break;
      }
    }
  }
  out.push({ name: `Easy ${loc === 'hitch' ? 'BikeErg' : 'KICKR'} spin · 40 min`, meta: 'Loosens the legs after travel; costs no recovery', apply: (p) => P.addItem(p, { date, kind: 'bike', ref: 'b-recovery-40' }) });
  const opts = P.strengthOptions(pl, loc);
  const where = loc === 'hitch' ? (opts.includes('gym') || !opts.length ? 'gym' : opts[0]) : (opts.includes('tonal') || !opts.length ? 'tonal' : opts[0]);
  const prof = P.shiftOn(pl, date) === 'nights' ? 'nights' : 'days';
  out.push(where === 'gym'
    ? { name: 'Gym upper body · 30 min', meta: 'Push + pull, legs stay fresh for the key sessions', apply: (p) => P.addItem(p, { date, kind: 'gym', focus: 'upper', profile: prof, minutes: 30 }) }
    : { name: 'Tonal core · 30 min', meta: 'Short, easy on the legs', apply: (p) => P.addItem(p, { date, kind: 'tonal', focus: 'Core', minutes: 30 }) });
  return out;
}

// A run-race day that isn't a no-go day but has no cardio (you moved it, or it was let go): Korey wants cardio almost
// every day, so Today offers the most useful thing — a key run missed in the last few days if it keeps its 48 h, then the
// ride that fits (js/support.js). One tap adds it; nothing is added on its own.
function cardioSuggest(rd) {
  const pl = gym.planState(), fb = settings.location, today = P.iso(), out = [];
  const acts = actsByDate(P.addDays(today, -4), today), ref = guardCtx(rd);
  const near = P.itemsIn(pl, P.addDays(today, -1), P.addDays(today, 1), fb);
  const hardNext = near.some((i) => i.date > today && HARD_RUN(i)), longNext = near.some((i) => i.date > today && i.role === 'runL');
  const s = supportFor(today, rd, ref), w = workoutById(s.id);
  const ranHard = ref.acts.some((a) => a.sport === 'run' && Date.now() - (a.startedAt + (a.summary?.secs || 0) * 1000) < 40 * 3600e3 && GD.classify(a, ref.ref).int);
  const ev = evDate(), toRace = ev ? P.dayNum(ev) - P.dayNum(today) : null, late = toRace != null && toRace >= 0 && toRace <= 3;   // as compensate: nothing is made up in the last 3 days
  if (!rundown(rd) && rd?.status !== 'red' && !hardNext && !ranHard && !late && !raceRest(today)) {
    const order = P.keyOrder(raceType(), raceCtx().phase), miss = [];
    for (let k = 4; k >= 1; k--) {
      const d = P.addDays(today, -k);
      if (d < (pl.since || '')) continue;
      for (const { item, act } of matchDone(P.itemsOn(pl, d, fb), acts[d] || []).planned) if (!act && order.includes(item.role) && item.kind === 'run' && !(item.role === 'runL' && longNext)) miss.push({ item, d });
    }
    // Not when the same kind of run is coming in the next 3 days anyway (5 for the long run).
    const soon = P.itemsIn(pl, today, P.addDays(today, 5), fb);
    const m = miss.sort((a, b) => order.indexOf(a.item.role) - order.indexOf(b.item.role)).find(({ item }) => !soon.some((y) => y.role === item.role && (item.role === 'runL' || P.dayNum(y.date) - P.dayNum(today) <= 3)));
    if (m) out.push({ name: `Catch up ${P.parse(m.d).toLocaleDateString([], { weekday: 'long' })}'s ${P.sessionName(m.item)}`, meta: 'You missed it, and no hard run is next to today — the most useful thing you could do', apply: (p) => P.moveItem(p, m.item, today) });
  }
  if (w) out.push({ name: `${w.name} · ${Math.round(compile(w, 1).total / 60)} min on the ${P.locationOn(pl, today, fb) === 'hitch' ? 'BikeErg' : 'KICKR'}`, meta: rundown(rd) && !rd.manual ? 'Recovery is very low: rest is the better choice today. If you want to move, spin easy.' : s.why,
    apply: (p) => P.addItem(p, { date: today, kind: 'bike', role: 'E', ref: s.id, support: true }) });
  return out;
}

// Once a day, once the finished workouts have loaded, missed sessions of the last few days are looked at:
// key ones move to the best free day, easy ones are let go (P.compensate). Runs only when Strava/Tonal loaded
// cleanly — offshore Wi-Fi drops would otherwise make done workouts look missed.
// Each holds the day it last loaded: a page left open past midnight looks again before it calls yesterday's work missed.
const loaded = { strava: false, tonal: false, sync: false, gym: false };
const doneByDate = (from, to, pl = gym.planState()) => { const acts = actsByDate(from, to); for (const [d, l] of Object.entries(acts)) if (needHard(P.itemsOn(pl, d, settings.location), l)) markHard(l); return acts; };
const allIn = () => { const t = P.iso(); return Object.values(loaded).every((x) => x === t); };
function checkPlan() {
  const v = Object.values(loaded);
  if (allIn()) { runCompensate(); if (!EZ.on()) renderFocus(); }
  else if (v.every(Boolean) && !session) refreshAll();
}
function noteLoaded(k, ok = true) {
  if (!ok) return;
  loaded[k] = P.iso();
  checkPlan();
}
// Tonal only matters for home days: when it can't be reached and the last few days were offshore, don't wait for it.
function homeLately() { const pl = gym.planState(), t = P.iso(); for (let i = 0; i <= 4; i++) if (P.locationOn(pl, P.addDays(t, -i), settings.location) === 'home') return true; return false; }
let compT;
function runCompensate() {
  const today = P.iso(), pl = gym.planState();
  // Once a day — again when a session it called missed turns up later (watch or Strava late) or the schedule changed.
  if (pl.comp?.ran === today && !P.placeChanged(pl, { today, fallback: settings.location, raceDate: evDate() }) && !P.raceWrong(pl, { today, ran: raceRan }) && !P.turnedUp(pl, { today, fallback: settings.location, acts: doneByDate(P.addDays(today, -10), today, pl) })) return;
  if (session) { clearTimeout(compT); compT = setTimeout(checkPlan, 10 * 60e3); return; }   // after the workout
  const fb = settings.location;
  const acts = actsByDate(P.addDays(today, -8), today);
  Object.values(acts).forEach(markHard);
  // A planned session's minutes, so a weekend long session counts as a hard day only when it really is long.
  const minutesOf = (it) => { try { const w = it.kind === 'bike' || it.kind === 'run' ? workoutById(it.ref) : null; return w ? Math.round(compile(w, 1).total / 60) : null; } catch { return null; } };
  // How many more race-power minutes a long session really takes (a 90-min ride or 50-min run may have no room).
  const roomOf = (it, n) => {
    try {
      const ref = String(it.ref || ''), base = ref.replace(/:rp\d+/g, ''), cur = +(ref.match(/:rp(\d+)/)?.[1] || 0);
      return rpMin(workoutById(`${base}:rp${cur + n}`)) - rpMin(workoutById(cur ? `${base}:rp${cur}` : base));
    } catch { return 0; }
  };
  const r = P.compensate(pl, { today, fallback: fb, acts, raceDate: evDate(), phase: raceCtx().phase, minutesOf, roomOf, raced: raceRan, last: lastTrained(today) });
  r.plan.comp.ran = r.plan.comp.mine = today;      // (`mine`: an older version leaves it alone, plan.js compensate)
  gym.setPlan(r.plan, false);
  if (r.notes.length) {
    const moved = r.notes.filter(P.isChange);
    toast(moved.length ? `${/^(New schedule|Plan fixed)/.test(moved[0]) ? '' : 'Plan adjusted: '}${moved[0]}${moved.length > 1 ? ` (+${moved.length - 1} more under ${EZ.on() ? 'Week' : 'Plan'})` : ''}` : `${r.notes.length} missed session${r.notes.length > 1 ? 's' : ''} let go${EZ.on() ? '. Nothing to catch up on' : ', see Plan'}`);
    renderToday(); renderCalendarTab();
  }
}

const calCtx = {
  plan: () => gym.planState(),
  setPlan: (p) => gym.setPlan(p),
  fallback: () => settings.location,
  race: () => (evDate() ? { date: evDate(), name: raceName() } : null),
  doneToday: () => (actsByDate(P.iso(), P.iso())[P.iso()] || []).length > 0,
  loads: loadsBetween,
  acts: doneByDate,
  describe,
  options: (kind, loc, date, item) => planOptions(kind, loc, date, item),
  cardio: () => MX.cardioKinds(), onWeek: () => MX.setupSheet(),
  noGoSuggest,
  onStart: startPlanned,
  onOpenAct: (a) => openActivity(a.h, a.tonal),
  sheet: (h, b) => sheet(h, b), closeSheet: () => closeSheet(), toast: (m, act, first) => toast(m, act, first),
  redraw: () => { renderToday(); renderCalendarTab(); },
  onChange: () => { syncLocationToPlan(); checkPlan(); renderToday(); renderCalendarTab(); renderPlanSettings(); },
};
function renderCalendarTab() {
  if (!$('#view-calendar').classList.contains('active')) return;
  try { todayContext(); } catch (e) { console.warn(e); }
  renderCalendar($('#calendar'), calCtx);
}
async function openActivity(h, tw) {
  if (tw) { toast(`Tonal: ${tw.name}`); return; }
  if (!h) return;
  if (h.source === 'gym') { gym.openSessionById(h.id); return; }
  if (h.source === 'strava') { window.open(`https://www.strava.com/activities/${h.stravaId}`, '_blank', 'noopener'); return; }
  const ride = (await store.getRide(h.id)) || (await sync.getRemoteRide(settings, h.id));
  if (ride) showSummary(ride); else toast('Ride details not found on this device.');
}
$('#hist-seg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]'); if (!b) return;
  ui.histView = b.dataset.v; $$('#hist-seg button').forEach((x) => x.classList.toggle('on', x === b));
  $('#history').hidden = ui.histView !== 'list'; $('#progress').hidden = ui.histView !== 'progress';
  if (ui.histView === 'list') renderHistory(); else renderProgressTab();
});
// Progress (Calendar → Progress): training load (fitness / fatigue / form), records, strength and cardio gains.
// Daily load = the strain meter's load for every workout that day (js/strain.js), so the two always agree.
function dailyLoads(days = 300) {
  const byDay = {}, hb = hrUsual();
  for (const [d, list] of Object.entries(strainByDay(Date.now() - days * 864e5))) byDay[d] = list.reduce((a, w) => a + SX.workoutLoad(w, hb).load, 0);
  return byDay;
}
// FTP / CP history for Progress. `before` = the values just replaced: logged first when the log is empty, so the
// first change shows as a step (from → to) and not as a flat line at the new value.
function noteFitness(before) {
  const log = (settings.fitLog ||= []);
  if (!log.length && before && (before.ftp !== settings.ftp || before.cp !== settings.cp)) log.push({ at: Date.now() - 1, ftp: before.ftp, cp: before.cp });
  const last = log[log.length - 1];
  if (last && last.ftp === settings.ftp && last.cp === settings.cp) return;
  log.push({ at: Date.now(), ftp: settings.ftp, cp: settings.cp });
  settings.fitLog = log.slice(-60);
}
// Strava is re-fetched for 63 days and Tonal for ~45, so Progress keeps its own record (settings.pgKeep, synced):
// daily load, Tonal pounds per week and the monthly cardio bests. Inside the fetched window the fresh numbers win;
// older days keep the larger of what was kept and what's still in the data.
function progressData() {
  // FTP history also comes from accepted-FTP changes (ftpLog: newest first, {at, from, to}).
  const fit = [...(settings.fitLog || [])];
  for (const x of cyc().ftpLog || []) if (!fit.some((f) => Math.abs(f.at - x.at) < 60e3)) fit.push({ at: x.at, ftp: x.to }, { at: x.at - 1, ftp: x.from });
  const now = Date.now(), cutoff = now - 40 * 864e5;
  const acts = allActivities().map((h) => ({ ...h, sport: actSport(h) === 'strength' ? 'strength' : actSport(h) }));
  const tonalW = tonal.cached()?.workouts || [];
  const keep = settings.pgKeep || {};
  const fit2 = fitLoads(), loads = PGM.mergeKept(settings.pgKeep?.loads, dailyLoads(400), { cutoff, period: 'day', now });
  const tonalWk = Object.fromEntries(PGM.weeklyVolume({ tonal: tonalW }, { weeks: 60, now }).map((w) => [w.week, w.tonal]));
  const keptTonal = PGM.mergeKept(keep.tonal, tonalWk, { cutoff, period: 'week', now });
  const monthsFresh = Object.fromEntries(PGM.monthlyCardio(acts, { months: 24, now }).map((m) => [m.month, { ride: m.ride, rideN: m.rideN, runEf: m.runEf, runN: m.runN, hrs: m.hrs }]));
  const keptMonths = PGM.mergeKept(keep.months, monthsFresh, { cutoff, period: 'month', now, combine: PGM.combineMonth });
  const next = { ...(settings.pgKeep?.on ? { on: settings.pgKeep.on } : {}), loads: loads.kept, tonal: keptTonal.kept, months: keptMonths.kept };
  if (JSON.stringify(Object.entries(next).sort()) !== JSON.stringify(Object.entries(settings.pgKeep || {}).sort())) { settings.pgKeep = next; store.saveSettings(settings); sync.pushSettings(settings); }
  const vol = PGM.weeklyVolume({ gym: gym.historyEntries() }, { weeks: 12, now }).map((w) => ({ ...w, tonal: Math.round(keptTonal.all[w.week] || 0) }));
  const months = PGM.monthlyCardio([], { months: 6, now }).map((m) => ({ ...m, ...(keptMonths.all[m.month] || {}), label: m.label }));
  return {
    loads: loads.all, fit: fit2, own: EZ.on() ? (ownFit()?.series || []).map((x) => ({ d: x.d, v: Math.min(100, x.v) })) : null, since: loads.since, sessions: gym.allSessions(), bodyLb: gym.bodyWeightLb(), tonal: tonalW,
    gymEntries: gym.historyEntries(), acts, vol, months,
    fitLog: fit.sort((a, b) => a.at - b.at), ftp: settings.ftp, cp: settings.cp,
  };
}
function renderProgressTab() {
  if (!$('#view-history').classList.contains('active') || ui.histView !== 'progress') return;
  try { (EZ.on() ? PG.renderOwn : PG.renderProgress)($('#progress'), progressData(), ui.progress || (ui.progress = {})); } catch (e) { console.warn(e); $('#progress').innerHTML = '<div class="card fine">Progress could not be drawn.</div>'; }
}

// With hitch dates entered, Forge flips Home/Hitch (KICKR/BikeErg) for you once a day.
function syncLocationToPlan() {
  const pl = gym.planState();
  if (!pl.hitches.length) return;
  const today = P.iso();
  const loc = P.locationOn(pl, today, settings.location);
  const sh = P.shiftOn(pl, today);
  if (settings.locAutoFor === today + loc + (sh || '')) return;
  settings.locAutoFor = today + loc + (sh || '');
  if (sh && sh !== settings.shift) { settings.shift = sh; markWhere(); }
  if (loc !== settings.location) {
    settings.location = loc; store.saveSettings(settings);
    markWhere();
    if (devices.trainer && devices.trainer.state !== 'connected') devices.trainer = null;
    renderList();
    toast(loc === 'hitch' ? 'Offshore today — switched to the BikeErg and your gym' : 'Home today — switched to the KICKR and Tonal');
  } else store.saveSettings(settings);
}
function renderPlanSettings() {
  const box = $('#plan-status'); if (!box) return;
  const pl = gym.planState();
  const today = P.iso();
  const nx = P.hitchOn(pl, today) || pl.hitches.find((h) => h.start > today);
  const fmt = (d) => P.parse(d).toLocaleDateString([], { month: 'short', day: 'numeric' });
  const sw = (loc) => P.strengthOptions(pl, loc).map((k) => P.KIND_LABEL[k]).join(' + ') || 'off';
  if (MX.mixNow() && !pl.hitches.length) { box.innerHTML = `<p class="help-p">Strength: <b>${sw('home')}</b>. Your week is under Menu, Change your week.</p>`; return; }
  box.innerHTML = `<p class="help-p">Strength at home: <b>${sw('home')}</b> · offshore: <b>${sw('hitch')}</b>.<br>${nx ? `${P.hitchOn(pl, today) ? 'On hitch' : 'Next hitch'}: <b>${fmt(nx.start)} – ${fmt(nx.end)}</b> · ${nx.shift === 'nights' ? 'nights' : 'days'}${nx.swapAt ? ` → ${P.shiftOn(pl, nx.swapAt)}` : ''}` : 'No offshore dates entered — the plan uses the place picked at the top of Today.'}</p>`;
}
$('#plan-setup').onclick = () => setupSheet(calCtx);
$('#mix-setup').onclick = () => MX.setupSheet();

async function loadToday() {
  renderToday();
  if (!settings.relayUrl || !settings.relayKey || ui.lib) return;
  ui.libLoading = true; renderToday();
  ui.libErr = '';
  try { ui.lib = await loadLibrary(settings); } catch (e) { ui.libErr = e.message || 'no connection'; }
  ui.libLoading = false; renderToday();
  if (ui.view === 'train' && !$('#lib').hidden && ui.sport === 'strength') gym.renderBuilder($('#gym-panel'));
}

// ---------------------------------------------------------------- Body tab
let bodyMod = null, body3d = null, bodyHours = 0, bodyPick = null;
const TH = 30;
const hoursTo = (v, target) => (v <= target ? 0 : TH * Math.log(v / target));
const whenLabel = (h) => {
  if (h <= 0.5) return 'now';
  const d = new Date(Date.now() + h * 3600e3);
  const sameDay = d.toDateString() === new Date().toDateString();
  return (sameDay ? 'today ' : d.toLocaleDateString([], { weekday: 'short' }) + ' ') + d.toLocaleTimeString([], { hour: 'numeric' }).replace(':00', '');
};

// Top of the Body tab: readiness, how recovered legs / pull / push / core are (the body map's own fatigue) and the night's
// three numbers, each opening Health.
const GROUPS = { Legs: ['Quads', 'Glutes', 'Hamstrings'], Pull: ['Back', 'Biceps'], Push: ['Chest', 'Shoulders', 'Triceps'], Core: ['Abs', 'Obliques'] };
function renderBodyTop() {
  const data = tonal.cachedReadiness(), rd = data?.readiness || null, row = rd?.today || {};
  $('#body-ready').innerHTML = rd ? `<b>${rd.manual ? '–' : rd.score ?? '–'}</b>${esc(readySay(rd))}` : '';
  const f = fatigueMod.project(fatigueMod.fatigueNow(tonal.cached(), fatigueActs()).f, bodyHours);
  const cols = Object.entries(GROUPS).map(([n, ms]) => [n, Math.round(100 - ms.reduce((t, m) => t + (f[m] || 0), 0) / ms.length)]), best = cols.reduce((a, c) => (c[1] > a[1] ? c : a))[0];
  $('#body-cols').innerHTML = `<div class="cols" role="img" aria-label="Recovered: ${cols.map(([n, v]) => `${n} ${v}%`).join(', ')}">${cols.map(([n, v]) => `<div class="${n === best ? 'on' : ''}"><b>${v}</b>${stone(12 + v * 1.3, n === best ? 'ice' : '')}<em>${n}</em></div>`).join('')}</div>`;
  // The night readiness was scored from; nothing when there is none, never an older night's numbers.
  const day = row, hm = (h) => `${Math.floor(h + 1 / 120)} h ${Math.round((h % 1) * 60) % 60} min`;
  $('#body-lines').innerHTML = [['Sleep', day.sleep ? hm(day.sleep) + (day.nap ? `, nap ${hm(day.nap)}` : '') : null], ['Resting heart rate', day.rhr ? Math.round(day.rhr) : null], ['Heart rate variability', day.hrv ? `${Math.round(day.hrv)} ms` : null]]
    .filter(([, v]) => v != null).map(([k, v]) => `<button data-go="health"><span>${k}</span><b>${v}</b></button>`).join('');
}

async function openBody() {
  try {
    bodyMod ||= await import('./body.js');
    if (!body3d) body3d = bodyMod.createBody($('#body-canvas'), (m) => { bodyPick = m; renderBody(); }, (msg) => { ui.bodyStatus = msg; renderBody(); });
    else body3d.resume();
  } catch (e) {
    ui.bodyStatus = null;
    const m = $('#body-msg'); m.hidden = false;
    m.innerHTML = `The 3D view didn’t load (${e.message}). <button class="chip" id="body-reload">Reload Forge</button>`;
    $('#body-reload').onclick = () => { try { sessionStorage.setItem('forge.openBody', '1'); } catch (x) {} location.reload(); };
    return;
  }
  renderBody(); renderTonal();
  if (settings.relayUrl && settings.relayKey) {
    const c = tonal.cached();
    if (!c || Date.now() - Date.parse(c.fetchedAt) > 5 * 60e3) {
      try { await tonal.fetchTonal(settings); ui.tonalErr = ui.bodyTonalErr = null; renderTonal(); } catch (e) { ui.tonalErr = ui.bodyTonalErr = e.message; try { strengthCard(); } catch (x) { console.warn(x); } }
      renderBody();
    }
  }
}

function renderBody() {
  if (!bodyMod) return;
  const { MUSCLES, fatigueNow, project, fatigueCSS, musclesOf } = bodyMod;
  const tc = tonal.cached();
  const { f: now, src } = fatigueNow(tc, fatigueActs());
  const f = project(now, bodyHours);
  body3d?.setFatigue(f);
  const msg = $('#body-msg');
  if (ui.bodyStatus) { msg.hidden = false; msg.textContent = ui.bodyStatus; }
  else if (!tc) {
    msg.hidden = false;
    msg.innerHTML = !settings.relayUrl || !settings.relayKey
      ? (EZ.on() ? 'Connect Tonal to see your muscles. <button class="chip" id="body-go-settings">Connect</button>' : 'This browser doesn’t have your Tonal connection yet. <button class="chip" id="body-go-settings">Open Settings</button>')
      : (ui.bodyTonalErr ? `Couldn’t reach Tonal: ${ui.bodyTonalErr}` : 'Loading your Tonal data…');
    $('#body-go-settings')?.addEventListener('click', () => openTab('settings', 'tonal'));
  }
  else msg.hidden = true;

  // Picked muscle card
  const pk = $('#body-pick');
  if (bodyPick) {
    const v = Math.round(f[bodyPick]);
    const who = [...new Set(src[bodyPick] || [])];
    pk.hidden = false;
    pk.innerHTML = `<b><span class="sw" style="background:${fatigueCSS(v)}"></span>${bodyPick}</b><br>${v}% fatigued · ${100 - v}% ready<br>
      <span style="color:var(--mute)">${v > 20 ? `Ready ≈ ${whenLabel(hoursTo(now[bodyPick], 20))}` : 'Ready to train'}${who.length ? `<br>From: ${who.slice(0, 2).join(', ')}` : ''}</span>`;
  } else pk.hidden = true;

  // Muscle list, most fatigued first
  $('#muscle-list').innerHTML = MUSCLES.slice().sort((a, b) => f[b] - f[a]).map((m) => {
    const v = Math.round(f[m]);
    return `<div class="mrow ${bodyPick === m ? 'sel' : ''}" data-m="${m}"><span>${m}</span><div class="bar"><i style="width:${Math.max(3, v)}%;background:${fatigueCSS(v)}"></i></div>
      <span class="when2">${v <= 20 ? 'ready' : `ready ${whenLabel(hoursTo(now[m], 20))}`}</span></div>`;
  }).join('');

  // Ready-for guidance at the selected time
  const mx = (...ms) => Math.max(...ms.map((m) => f[m]));
  const mxNow = (...ms) => Math.max(...ms.map((m) => now[m]));
  const rows = [
    ['Bike / run intervals', ['Quads', 'Glutes', 'Hamstrings', 'Calves'], 40],
    ['Easy ride or run', ['Quads', 'Glutes', 'Hamstrings', 'Calves'], 70],
    ['Tonal legs', ['Quads', 'Glutes', 'Hamstrings'], 25],
    ['Tonal push (chest · shoulders · triceps)', ['Chest', 'Shoulders', 'Triceps'], 25],
    ['Tonal pull (back · biceps)', ['Back', 'Biceps'], 25],
    ['Core', ['Abs', 'Obliques'], 25],
  ];
  $('#ready-for').innerHTML = rows.map(([label, ms, th]) => {
    const ok = mx(...ms) <= th;
    return `<div><span>${label}</span><span class="${ok ? 'ok' : 'no'}">${ok ? '✓ ready' : `≈ ${whenLabel(hoursTo(mxNow(...ms), th))}`}</span></div>`;
  }).join('');

  // Recent work
  const cutoff = Date.now() - 4 * 864e5;
  const items = [
    ...(tc?.workouts || []).filter((w) => Date.parse(w.start) >= cutoff).map((w) => ({ t: Date.parse(w.start), name: w.name, meta: `Tonal · ${Math.round((w.durationSec || 0) / 60)} min${w.volumeLb ? ` · ${w.volumeLb.toLocaleString()} lb` : ''}`, ms: musclesOf(w) })),
    ...allActivities().filter((h) => h.startedAt >= cutoff).map((h) => (h.source === 'gym'
      ? { t: h.startedAt, name: h.name, meta: `Gym · ${fmtDur(h.summary.secs)} · ${h.summary.sets} sets`, ms: Object.entries(h.muscleSets || {}).sort((a, b) => b[1] - a[1]).map(([m]) => m) }
      : { t: h.startedAt, name: h.name, meta: `${h.source === 'strava' ? 'Strava · ' : h.source === 'watch-run' ? 'Watch · ' : ''}${h.sport === 'run' ? 'Run' : h.sport === 'swim' ? 'Swim' : h.sport === 'row' ? 'Row' : 'Ride'} · ${fmtDur(h.summary.secs)}${h.summary.tss && !MX.mixNow() ? ` · ${h.summary.tss} ${h.sport === 'run' ? 'RSS' : 'TSS'}` : ''}`,
        ms: h.sport === 'run' ? ['Calves', 'Quads', 'Hamstrings', 'Glutes'] : ['Quads', 'Glutes', 'Hamstrings', 'Calves'] })),
  ].sort((a, b) => b.t - a.t);
  $('#recent-work').innerHTML = items.length ? items.map((i) => `<div class="rw"><div class="t"><b>${esc(i.name)}</b><span>${tonal.ago(new Date(i.t).toISOString())}</span></div>
    <div class="mute">${i.meta}</div>
    <div class="chips2">${i.ms.slice(0, 5).map((m) => `<em style="border-color:${fatigueCSS(Math.max(35, now[m]))}">${m}</em>`).join('')}</div></div>`).join('')
    : '<div class="mute">No workouts in the last 4 days.</div>';
}

$('#when-seg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-h]'); if (!b) return;
  bodyHours = +b.dataset.h; $$('#when-seg button').forEach((x) => x.classList.toggle('on', x === b)); renderBody(); renderBodyTop();
});
$('.body-ctrls').addEventListener('click', (e) => {
  const s = e.target.closest('[data-side]')?.dataset.side;
  if (s) body3d?.view(s);
  if (e.target.id === 'body-spin') e.target.classList.toggle('on', body3d?.spin());
});
$('#muscle-list').addEventListener('click', (e) => {
  const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return;
  bodyPick = bodyPick === m ? null : m; body3d?.highlight(bodyPick); renderBody();
});

// ---------------------------------------------------------------- nav + banners
// Four tabs (Korey picked it with the Alpha design, Dec 28 2026): Today, Plan (week, race), Body (body, health, history)
// and Lift. Runs, rides and settings open from Today.
const TAB_OF = { race: 'calendar', run: 'train', health: 'body', history: 'body', settings: null };
function markTabs() {
  const at = ui.view === 'train' && !$('#lib').hidden && ui.sport === 'strength' ? 'lift' : ui.view, of = EZ.on() ? EZ.TAB_OF : TAB_OF, on = at in of ? of[at] : at;
  $$('#tabs button').forEach((x) => { const y = x.dataset.view === on; x.classList.toggle('on', y); if (y) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
  headerClear();
}
// Korey, Dec 28 2026: "The wolf is hidden". He's on every screen, beside the title, and nothing covers him. Scrolled to
// the top the header has no ground of its own.
function headerClear() {
  $('#top').classList.toggle('clear', window.scrollY < 30 && $('#where-seg').hidden);
  $('#wolf').classList.toggle('low', ui.view === 'health' || ui.view === 'history');
  $('#wolf').hidden = ui.view === 'body' || (ui.view === 'train' && $('#lib').hidden);   // those two have their own
}
window.addEventListener('scroll', headerClear, { passive: true });
headerClear();   // from the first moment, not after the first scroll: his ears were cut off on opening
function openTab(v, part) {
  if (v === 'lift') { openTab('train'); openLib('strength'); return; }
  if (v === 'settings' && ui.view !== 'settings') ui.backTo = ui.view;
  if (v === 'settings') EZ.only(EZ.on() ? part : null);      // (a week of one's own: the part that was asked for, not the long page)
  if (v === 'train') closeLib();
  ui.view = v;
  $$('.view').forEach((x) => x.classList.toggle('active', x.id === `view-${v}`));
  openWhere(false); markTabs(); window.scrollTo(0, 0);
  if (v === 'run') renderRunTab();
  renderPills();
  if (v === 'body') { renderBodyTop(); openBody(); } else body3d?.pause();
  if (v === 'health') { renderHealthTab(); refreshDay(); }
  if (v === 'calendar') renderCalendarTab();
  if (v === 'history') { if (ui.histView === 'progress') renderProgressTab(); else renderHistory(); }
  if (v === 'race') renderRaceTab();
  if (v === 'menu') renderMenuTab();
  if (v === 'settings') { renderOffline(); renderStravaNote(); renderStravaSend(); }
}
// ---------------------------------------------------------------- a week of one's own: the menu and Today's own rows (js/easy.js)
// What's missing from the watch and what to do about it; null when nothing is.
function lateNight() {
  const d = tonal.cachedReadiness(), r = d?.readiness, l = EZ.lastNight(d?.days); if (!l || l >= P.iso() || !(r?.none || r?.manual || r?.pending)) return null;      // (his own Easy / Normal / Hard pick doesn't bring the night in)
  if (r.pending && new Date().getHours() < 4) return null;      // (after midnight: she hasn't slept yet)
  const n = P.dayNum(P.iso()) - P.dayNum(l), day = n > 6 ? P.parse(l).toLocaleDateString([], { month: 'short', day: 'numeric' }) : P.parse(l).toLocaleDateString([], { weekday: 'long' });
  return { what: n === 1 ? 'Last night isn’t in yet' : `Nothing from your watch since ${day}`, how: 'Open your watch’s app (Garmin Connect, for example), let it finish syncing, then tap Sync here' };
}
const nightIn = () => (tonal.cachedReadiness()?.days || []).some((x) => x.date === P.iso() && (x.sleep != null || x.rhr != null));
function connections() {
  const on = !!(settings.relayUrl && settings.relayKey), d = tonal.cachedReadiness(), n = d?.days?.length && EZ.lastNight(d.days), first = 'Connect Tonal first';
  return {
    tonal: !on ? { ok: false, say: 'Not connected yet' } : ui.tonalErr ? { ok: false, say: 'Didn’t answer just now' } : tonal.cached() ? { ok: true, say: 'Connected' } : { say: 'Checking' },
    strava: !on ? { ok: false, say: first } : ui.stravaConnected ? { ok: true, say: 'Connected' } : ui.stravaErr ? { ok: false, say: ui.stravaErr } : ui.stravaConnected === false ? { ok: false, say: 'Not connected yet' } : { say: 'Checking' },
    apple: !on ? { ok: false, say: first } : !n ? { ok: false, say: nativeHealth() || d?.lastIngest ? 'Not connected yet' : 'Connect it in the iPhone app' } : d.readiness?.none || d.readiness?.manual ? { ok: false, say: lateNight()?.what || 'Last night isn’t in yet' } : { ok: true, say: 'Connected' },
  };
}
function renderMenuTab() {
  if (!EZ.on()) { openTab('train'); return; }
  const m = MX.mixNow(); EZ.renderMenu($('#menu'), { race: MX.raceNow() && P.dayNum(MX.raceNow().date) >= P.dayNum(P.iso()) ? `${MX.raceTitle(MX.raceNow())}, ${P.parse(MX.raceNow().date).toLocaleDateString([], { month: 'short', day: 'numeric' })}. How ready you are` : '', tonal: homeTonal(), peloton: !!m?.peloton, conn: connections() }, openEasy);
}
function redrawMenu() { if (ui.view === 'menu' && EZ.on()) renderMenuTab(); }      // (what each connection does, as its answer comes in)
function openEasy(k) {
  const hist = (v) => { openTab('history'); $(`#hist-seg [data-v=${v}]`).click(); };
  ({ add: () => openAdd(P.iso(), calCtx), lift: () => openTab('lift'), classes: () => MX.saveClassSheet(), setup: () => MX.setupSheet(), week: () => openTab('calendar'), health: () => openTab('health'), body: () => openTab('body'),
    race: () => { openTab('race'); if (!MX.raceNow()) $('#own-race')?.scrollIntoView({ block: 'center' }); }, strain: () => { renderStrain(); strainSheet(); }, history: () => hist('list'), progress: () => hist('progress'),
    words: () => sheet(EZ.wordsHtml()) }[k] || (() => openTab('settings', k)))();
}
function ownToday(todo) {
  const c = connections(), next = c.tonal.ok === false && !settings.relayKey ? ['tonal', 'Connect Tonal'] : c.apple.ok === false && nativeHealth() && !EZ.lastNight(tonal.cachedReadiness()?.days) ? ['apple', 'Connect Apple Health for your readiness score'] : ui.stravaConnected === false && !ui.stravaErr ? ['strava', 'Connect Strava so your workouts come in'] : null;
  $('#ez-skip').hidden = !todo; $('#ez-setup').hidden = !next; if (next) { $('#ez-setup-s').textContent = next[1]; $('#ez-setup').onclick = () => openTab('settings', next[0]); }
  const pl = gym.planState(), mon = [P.mondayOf(P.iso()), pl.since || ''].sort().at(-1), sun = P.addDays(P.mondayOf(P.iso()), 6), done = doneByDate(mon, P.iso()), its = P.itemsIn(pl, mon, sun, settings.location).filter((x) => !x.fill); let n = 0;
  for (let d = mon; d <= P.iso(); d = P.addDays(d, 1)) n += P.matchDay(its.filter((x) => x.date === d), done[d] || []).planned.filter((x) => x.act).length;
  $('#ez-done').textContent = its.length ? `${n} of ${its.length} done` : '';
}
$('#ez-add').onclick = () => openAdd(P.iso(), calCtx);
$('#ez-skip').onclick = () => skipDay(P.iso(), calCtx);
$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (!b) return; if (b.dataset.view === 'menu') EZ.clearFind($('#menu')); openTab(b.dataset.view); });
document.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) openTab(b.dataset.go === 'back' ? ui.backTo || 'train' : b.dataset.go); else if (!e.target.closest('.top')) openWhere(false); });
$('#where-b').addEventListener('click', () => openWhere($('#where-seg').hidden));
$('#where-seg').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { openWhere(false); setWhere(b.dataset.v); } });
$('#gear').addEventListener('click', () => openTab('settings'));
$('#chips').addEventListener('click', (e) => { const c = e.target.closest('[data-cat]'); if (c) { const x = $('#chips').scrollLeft; ui.cat = c.dataset.cat; renderList(); $('#chips').scrollLeft = x; } });
$('#lens').addEventListener('click', (e) => { const c = e.target.closest('[data-len]'); if (c) { const x = $('#lens').scrollLeft; ui.len = c.dataset.len; renderList(); $('#lens').scrollLeft = x; } });
// A type opened or closed: its rides are drawn only when it is open.
$('#list').addEventListener('toggle', (e) => { const k = e.target.dataset?.kind; if (!k) return; ui.kindOpen ||= new Set(); if (e.target.open === ui.kindOpen.has(k)) return; if (e.target.open) ui.kindOpen.add(k); else ui.kindOpen.delete(k); renderList(); }, true);
$('#list').addEventListener('click', (e) => { const c = e.target.closest('[data-id]'); if (c) openWorkout(workoutById(c.dataset.id)); });

function renderBanner() {
  const b = $('#bt-banner');
  if (!hasBluetooth() && !settings.simulate) {
    b.hidden = false;
    b.innerHTML = `Viewing mode — to ride, open Forge in <b>Bluefy</b> (Safari can’t reach Bluetooth). <button class="chip" id="try-sim">Try simulated devices</button>`;
    $('#try-sim').onclick = () => { settings.simulate = true; store.saveSettings(settings); fillSettings(); renderBanner(); toast('Simulated devices on — turn off in Settings'); };
  } else if (settings.simulate) {
    b.hidden = false;
    b.innerHTML = `Simulated devices are on. Turn them off in Settings to use your real trainer.`;
  } else b.hidden = true;
}

function renderResume() {
  const live = store.loadLive();
  const b = $('#resume-banner');
  if (gym.hasLive() && !$('#lift').hidden) { b.hidden = true; return; }
  if (gym.hasLive()) {
    b.hidden = false;
    b.innerHTML = `<b>Gym workout in progress.</b><div class="btnrow"><button class="btn primary" data-r="gym">Back to it</button></div>`;
    b.onclick = (e) => { if (e.target.closest('[data-r=gym]')) { b.hidden = true; gym.openLive(); } };
    return;
  }
  const w = live && workoutById(live.workoutId);
  if (!w || Date.now() - live.savedAt > 12 * 3600e3 || !live.samples?.length) { b.hidden = true; return; }
  b.hidden = false;
  b.innerHTML = `<b>Unfinished workout:</b> ${w.name} · ${fmtDur(live.elapsed)} done.
    <div class="btnrow"><button class="btn primary" data-r="resume">Resume</button><button class="btn" data-r="save">Save as is</button><button class="btn ghost" data-r="drop">Discard</button></div>`;
  b.onclick = (e) => {
    const a = e.target.closest('[data-r]')?.dataset.r; if (!a) return;
    b.hidden = true;
    if (a === 'drop') store.clearLive();
    if (a === 'resume') { toast(`Connect your ${w.sport === 'run' ? 'Stryd' : 'trainer'}, then tap Resume`); startRide(w, live); }
    if (a === 'save') { session = new Session({ workout: w, settings }); session.restore(live); finishRide(); }
  };
}

// ---------------------------------------------------------------- boot
// One-tap setup link: ?ftp=190&cp=250&lb=185 fills Settings, then the numbers are removed from the address.
(function applySetupLink() {
  const q = new URLSearchParams(location.search);
  if (!['ftp', 'cp', 'lb'].some((k) => q.has(k))) return;
  const set = [];
  if (q.has('ftp')) { settings.ftp = clamp(+q.get('ftp'), 50, 600, settings.ftp); set.push(`FTP ${settings.ftp} W`); }
  if (q.has('cp')) { const was = settings.cp; settings.cp = clamp(+q.get('cp'), 50, 700, settings.cp); if (was !== settings.cp) { runCpSetByYou(was); setTimeout(updateRunCp); } set.push(`CP ${settings.cp} W`); }
  if (q.has('lb')) { settings.weight = clamp(+q.get('lb') / LB, 36, 180, settings.weight); set.push(`${Math.round(settings.weight * LB)} lb`); }
  store.saveSettings(settings);
  ['ftp', 'cp', 'lb'].forEach((k) => q.delete(k));
  window.history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : '') + location.hash);
  setTimeout(() => toast(`Settings updated: ${set.join(' · ')}`), 300);
})();
// Tonal's strength score by region, and what it was before (Tonal only sends today's): kept each day it changed, for someone's own week.
const tonalScore = () => { const s = tonal.cached()?.strength; if (!s) return null; const k = (n) => +(Object.entries(s).find(([x]) => x.toLowerCase().startsWith(n))?.[1]) || 0; return { overall: k('overall'), upper: k('upper'), lower: k('lower'), core: k('core') }; };
function noteScore() {
  const s = EZ.on() && tonalScore(); if (!s?.overall) return; const l = (cyc().score ||= []), was = l.at(-1), v = { overall: Math.round(s.overall), upper: Math.round(s.upper), lower: Math.round(s.lower), core: Math.round(s.core) }; if (was && was.overall === v.overall && was.upper === v.upper && was.lower === v.lower && was.core === v.core) return;
  if (was?.at === P.iso()) Object.assign(was, v); else l.push({ at: P.iso(), ...v }); cyc().score = l.slice(-80); saveCyc();
}
// Everything done in the last four months with its load, the strain meter's own, for the fitness meter of a week of one's own (js/fitness.js): with walks,
// classes and strength from Strava, which nothing else counts as load.
let workCache = { key: '' };
function workLately() {
  const o = strava.others(), h = strava.older(), key = [P.iso(), h.length, allActivities().length, allActivities()[0]?.startedAt, (tonal.cached()?.workouts || []).length, o.length, fbState().length, (settings.runLog || []).length, hrUsual().max, hrUsual().rest].join('|'); if (workCache.key === key) return workCache.v;
  const from = Date.now() - 125 * 864e5, hb = hrUsual(), v = Object.values(strainByDay(from)).flat().map((w) => ({ at: w.at, sport: w.sport, name: String(w.name || '').replace(/^Tonal · /, ''), min: (w.secs || 0) / 60, load: SX.workoutLoad(w, hb).load }));
  const counts = (a) => a.sport === 'strength' || a.sport === 'cardio' || (a.sport === 'walk' ? GAPS.brisk(a, hb.max) : (a.summary?.avgHr || 0) >= 0.6 * hb.max);      // (a stroll or some stretching is no workout: the same line as the gaps')
  for (const a of o) { const s = a.summary || {}, min = (s.secs || 0) / 60; if (a.startedAt >= from && counts(a)) v.push({ at: a.startedAt, sport: a.sport, name: a.name || '', min, load: a.sport === 'strength' || s.avgHr ? SX.workoutLoad({ sport: a.sport === 'strength' ? 'strength' : 'walk', secs: s.secs, avgHr: s.avgHr || null }, hb).load : min * (a.sport === 'cardio' ? 0.75 : 0.45) }); }
  // The two months before those, from Strava too: the same rules.
  for (const a of h) if (['run', 'bike', 'row', 'swim'].includes(a.sport) || counts({ ...a, summary: a })) v.push({ at: a.at, sport: a.sport, name: '', min: a.secs / 60, load: SX.workoutLoad({ sport: a.sport, secs: a.secs, avgHr: a.avgHr, effort: a.effort, powerTss: a.power }, hb).load, old: true });
  workCache = { key, v }; return v;
}
// Where the number runs on from, moved along once a day. Kept with the settings, without calling it an edit (another phone's newer plan stays).
function keepFit(b) { const o = settings.fitBase; if (b && (!o || ['d', 'on', 'c', 's'].some((k) => o[k] !== b[k]))) { settings.fitBase = b; store.saveSettings(settings); } }
// The daily loads his fitness is worked out from, the same for Today, History, Progress and the race forecast: what Progress keeps, four months of Strava
// behind that, and before the first cardio or strength Forge knows about as much as in the weeks after it (js/fitness.js, kept in settings.fitBase). Else
// the number climbs for months just because Forge began counting.
let fitCacheL = { key: '' };
function fitLoads() {
  const w = workLately(), now = Date.now(), today = P.iso(), key = `${workCache.key}|${Object.keys(settings.pgKeep?.loads || {}).length}|${settings.fitBase?.on}|${gym.allSessions().length}`; if (fitCacheL.key === key) return fitCacheL.v;
  const fresh = dailyLoads(200), kept = Object.keys(settings.pgKeep?.loads || {}).sort()[0], known = w.filter((x) => !x.old);
  for (const x of w) if (x.old && !known.some((y) => Math.abs(y.at - x.at) < 30 * 6e4)) { const d = P.iso(new Date(x.at)); fresh[d] = (fresh[d] || 0) + x.load; }
  const m = PGM.mergeKept(settings.pgKeep?.loads, fresh, { cutoff: now - 40 * 864e5, period: 'day', now }), v = { ...m.all };
  let b = FT.begin(FT.once(w.filter((x) => x.at <= now)), today, settings.fitBase);
  // (Strength is known from the first day Progress kept, when that is before Tonal's own 45 days.)
  if (b && !b.sf) b = { ...b, sf: b.s && kept && kept < b.s && !settings.pgKeep.on ? kept : b.s }; if (b) keepFit(b);
  if (settings.pgKeep?.on !== today && Object.keys(m.kept).length) { settings.pgKeep = { ...settings.pgKeep, loads: m.kept, on: today }; store.saveSettings(settings); }
  // (Cardio only before the very first load there is: what Progress kept from before has it in already.)
  const first = Object.keys(m.all).sort()[0] || today, cf = b?.c && (b.c < first ? b.c : first), sf = b?.s && (b.sf || b.s);
  if (b) for (let d = P.addDays(today, -700); d < today && (d < cf || d < sf); d = P.addDays(d, 1)) { const g = (cf && d < cf ? b.u[0] : 0) + (sf && d < sf ? b.u[1] : 0); if (g) v[d] = (v[d] || 0) + g; }
  fitCacheL = { key: `${workCache.key}|${Object.keys(settings.pgKeep?.loads || {}).length}|${settings.fitBase?.on}|${gym.allSessions().length}`, v }; return v;
}
// His meter: the same number, which way it goes, why, what raises it (MX.meter) and the alpha's scars.
function hisFit() {
  // A new phone: not a number from the Tonal alone, and another one a second later.
  if (!(strava.histReady() && tonal.cached()) && !allIn() && !(settings.fitBase?.on < P.iso())) return null;
  try { const now = Date.now(), pm = PGM.pmc(fitLoads(), { days: 50, now }), f = FT.fitness(workLately(), P.iso(), now, settings.fitBase, { series: pm, scale: 1 }); if (f) { keepFit(f.base); hisScars(f); } else if (allIn() && settings.scars?.n) { settings.scars = { ...settings.scars, n: 0 }; store.saveSettings(settings); showScars(); } return f; } catch (e) { console.warn('fitness', e); return null; }
}
const hisRaceWeek = () => { const d = raceDays(); return d != null && d >= 0 && d <= 7 && !fitMode(); };
function hisScars(f) {
  // Only once everything he did is in (the first drawing of a new phone knows the Tonal alone): a low start would hand out all five at once.
  if (!strava.histReady() || !tonal.cached()) { showScars(); return; }
  // And none is taken while a list is still loading (days without opening Forge look like days off until they are in), nor around a race: its own week and the
  // one after it, when resting is the plan (the dip of the last days before it shows the morning after). Then there is no word of losing one either.
  // (Training without a race right after one: the race is in plan.raced then.)
  const d = raceDays(), ran = gym.planState().raced, k = ran?.date && !ran.missed ? P.dayNum(P.iso()) - P.dayNum(ran.date) : -1, race = !fitMode() && d != null && d >= -7 && d <= 7 || k >= 0 && k <= 7 || !!raceRest(P.iso()), keep = race || !allIn();
  const was = settings.scars, s = FT.scars(f, was, P.iso(), keep); if (!s) return; f.scars = { ...s, ...(keep ? { under: null } : {}), race };
  if (!was || s.n !== was.n || s.from !== was.from) { settings.scars = { from: s.from, at: s.at, n: s.n }; store.saveSettings(settings); if (was && (s.won || s.lost)) setTimeout(() => toast(s.won ? `Stronger. Your fitness is up ${s.up}%, and the alpha has a new scar` : 'Weaker. Your fitness dropped, and the alpha lost a scar'), 1200); }
  showScars();
}
// The picture on Today (and the wolf behind the other screens stays as he is).
function showScars() { const n = EZ.on() ? 0 : Math.min(settings.scars?.n || 0, FT.SCARS), i = $('.th > img'), src = n ? `img/scar${n}.webp` : 'img/stare.webp'; if (i && !EZ.on() && i.getAttribute('src') !== src) i.src = src; }
// His next four within a week, for "To raise it".
function hisNext() {
  const t = P.iso(), race = evDate(), done = new Set(MXdone().map((y) => y.id)), its = P.itemsIn(gym.planState(), t, P.addDays(t, 6), settings.location).filter((y) => !done.has(y.id) && !(y.date === race && !fitMode())).sort((a, b) => a.date.localeCompare(b.date));
  return its.map((y) => { const str = y.kind === 'gym' || y.kind === 'tonal', n = str ? `${P.sessionName(y)} workout` : plannedInfo(y)?.name || byIdSafe(planWorkoutId(y))?.name; return n ? { d: y.date, name: n, load: itemLoad(y) } : null; }).filter((x) => x && x.load > 0).slice(0, 4);
}
const MXdone = () => { const t = P.iso(); return matchDone(P.itemsOn(gym.planState(), t, settings.location), actsByDate(t, t)[t] || []).planned.filter((x) => x.act).map((x) => x.item); };
MX.init({
  plan: () => gym.planState(), cyc, save: saveCyc, esc, toast: (m, x) => toast(m, x), sheet: (h, b) => sheet(h, b), closeSheet: () => closeSheet(), workout: workoutById, graph: (w, h) => profileHtml(w, h),
  why: (t, p) => whyBlock(t, p), feelButtons, feel: (f) => recordFeel({ ...f, feel: null }), bias: () => T.feedbackBias(fbState()), hr: () => ({ max: settings.maxHr || (hrBounds().max > 180 ? hrBounds().max : 0), about: !!settings.maxHrAbout }),
  acts: () => allActivities(), lb: () => (settings.weight ? Math.round(settings.weight * 2.20462) : ''), redraw: () => { renderToday(); renderHistory(); renderCalendarTab(); renderStrain(); }, apply: applyMix,
  lock: () => { ui.sheetLock = true; },
  racing: () => (cyc().plan.event && !fitMode() ? T.raceOf(raceType()).short : fitMode() && raceType() !== 'own' ? 'fitness' : ''),
  setRace: setOwnRace, chev: CHEV, other: () => strava.others(),
  // Strength in the last five weeks (Tonal, and what was done in Forge), what's still to come in the next nine days, and what today already had.
  lifts: () => Object.values(actsByDate(P.addDays(P.iso(), -35), P.iso())).flat().filter((a) => a.kind === 'gym' || a.kind === 'tonal').map((a) => ({ at: a.at, secs: a.kind === 'tonal' ? a.tonal.durationSec || 0 : a.h.summary.secs, groups: a.groups || [] })),
  score: () => tonalScore(), scores: () => cyc().score || [], work: () => workLately(),
  // Where the fitness number runs on from, moved along once a day. Kept with the settings, without calling it an edit of his or hers (another phone's newer plan stays).
  fitBase: () => settings.fitBase || null, keepFit, hisFit, hisNext, hisRace: () => hisRaceWeek(), low: () => rundown(tonal.cachedReadiness()?.readiness || null),
  // A workout still to come as load, and today's as it is now (an easy one when not recovered).
  ahead: (y) => { const r = (y.date === P.iso() && ui.todayRes?.[y.id]) || {}; if (y.kind === 'gym' || y.kind === 'tonal') return { load: liftLoad(y, r), ref: null }; const ref = r.ref || y.ref, w = workoutById(ref); return { load: w ? (MX.isEff(w.id) ? MX.loadOf(w) : plannedLoad(w, refFor(w.sport)).TSS) : 0, ref }; },
  coming: () => { const t = P.iso(), done = new Set(MXdone().map((y) => y.id)); return P.itemsIn(gym.planState(), t, P.addDays(t, 9), settings.location).filter((y) => !done.has(y.id)); }, didToday: () => MXdone(),
  haveForge: () => { openTab('settings'); setTimeout(() => $('#relay-form')?.scrollIntoView({ block: 'center' }), 60); },
});
gym.init({
  settings: () => settings,
  fatigue: () => fatigueMod.fatigueNow(tonal.cached(), fatigueActs()).f,
  readiness: () => tonal.cachedReadiness()?.readiness || null,
  tonalWorkouts: () => tonal.cached()?.workouts || [],
  noLegs: () => noLegsWhy(),
  sheet: (h, b) => sheet(h, b), closeSheet: () => closeSheet(), toast: (m, act) => toast(m, act),
  beep, say, keepAwake, releaseWake: () => { if (session) return; try { wakeLock?.release(); } catch (e) {} wakeLock = null; },
  // "How did that feel?" in the gym summary right after a session (feeds strain and learning).
  stravaRow: (key) => stravaRowHtml(key),
  feelAsk: (meta) => { ui.feelMeta = { ...(ui.feelMeta || {}), [meta.key]: meta }; return fbState().some((f) => f.key === meta.key) ? '' : `<div class="card survey"><h3>${HOW_HARD}</h3><p class="fine" style="margin-top:0">The whole session, not the hardest set. It adds to today’s strain and shapes what Forge gives you next.</p>${feelButtons(meta.key)}</div>`; },
  bindFeel: (root, after) => bindFeel(root, after),
  watchLink: () => watchLink(),
  raceShort: () => T.raceOf(raceType()).short,
  // A place's settings changed on the Lift screen: today's card and the plan's minutes follow.
  // His own change on Lift isn't a new situation: the focus he picked for today stays with it.
  onPlace: () => { try { renderToday(); renderCalendarTab(); if (ui.gymFor) ui.gymFor = gymKey(); } catch (e) { console.warn(e); } },
  get tonal() { return homeTonal() ? { focuses: ['Push', 'Pull', 'Legs', 'Core'], classes: tonalClasses, open: classSheet, today: tonalToday, moves: tonalMoves, feel: () => { const rd = tonal.cachedReadiness()?.readiness; return !rd || rd.none || rd.manual || rd.score == null ? {} : { score: Math.round(rd.score), low: rundown(rd) || rd.score < 50, high: rd.status === 'green' }; }, movesErr: () => ui.movesErr || '', // (One Forge built and he did: under its name, or anything done on the Tonal that day.)
    done: (b) => { const l = tonal.cached()?.workouts; return !l || l.some((w) => +new Date(w.start) >= b.at - 36e5 && (w.name === b.title || P.iso(new Date(w.start)) === P.iso(new Date(b.at)))); }, refresh: () => { ui.movesFresh = true; ui.movesAsked = false; tonalMoves(); }, send: (w) => tonal.sendWorkout(settings, w) } : null; },
  // A session started on the phone opens on the watch too and stays in step with it (native app only).
  mirrorLift: watchLink() ? { start: (state) => startWatchLift(state), sync: (state) => syncWatchLift(state) } : null,
  onChange: () => {
    pushStravaSoon();
    renderHistory(); renderResume(); renderToday(); renderCalendarTab(); renderPlanSettings(); renderRateCard();
    if (ui.sport === 'strength') gym.renderBuilder($('#gym-panel'));
    if (bodyMod) renderBody();
    try { strengthCard(); } catch (e) { console.warn('strength card', e); }
  },
});
// The 70.3 week lifts for the race: heavy 4–6-rep legs, 6–10-rep upper body (goal '70.3', set once; change it any time).
try { raceTabLabel(); } catch (e) { console.warn(e); }
if (!settings.relayUrl) goalOnce();
syncLocationToPlan();
markWhere();
fillSettings();
renderList();
try { renderHistory(); } catch (e) { console.warn('history', e); }   // never in the way of the rest of the app
renderBanner();
renderResume();
loadReadiness();
autoSyncHealth();
loadTonal();
loadToday();
renderStrava().then(() => loadStrava());
if (/strava=connected/.test(location.search) || location.hash === '#settings') {
  const part = /strava=connected/.test(location.search) ? 'strava' : null;
  if (part) { toast('Strava connected ✓'); window.history.replaceState(null, '', location.pathname); }
  openTab('settings', part);
}
async function pullSync() {
  const r = await sync.pull(settings, history);
  // A workout saved while the pull was on its way (✓ on the finish screen) isn't in its list: keep it.
  const got = new Set(r.history.map((h) => h.id)), fresh = history.filter((h) => !got.has(h.id));
  // (Its rides come without their Strava marks: those found here are kept, and new ones are looked at.)
  const marks = new Map(history.filter((h) => h.strava).map((h) => [h.id, h.strava]));
  history = (fresh.length ? [...fresh, ...r.history].sort((a, b) => b.startedAt - a.startedAt) : r.history).map((h) => (h.strava || !marks.has(h.id) ? h : { ...h, strava: marks.get(h.id) }));
  if (fresh.length || marks.size) store.saveHistory(history);
  checkRideMarks().catch((e) => console.warn('ride marks', e));
  noteLoaded('sync', r.ok !== false);   // once the other device's rides are in
  renderHistory(); renderToday();
  if (r.settingsChanged) { triCache.at = 0; if (loaded.gym) raceToPlan(); raceTabLabel(); if (ui.view === 'race') renderRaceTab(); fillSettings(); renderList(); updateRunCp(); }
  if (bodyMod) renderBody();
}
pullSync();
pullPlan();
renderPlanSettings();
// Finished workouts still on the watch, or waiting on this phone: fetched whenever Forge opens or comes back.
if (watchLink()) {
  askWatch();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') askWatch(); });
}
// Coming back to Forge refreshes everything (Tonal, readiness, synced rides) — no need to reload the page.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || session) return;
  refreshAll();
});
function refreshAll() {
  for (const k of Object.keys(loaded)) loaded[k] = false;   // a new day's make-up check waits for fresh data
  pullSync(); pullPlan(); syncLocationToPlan(); renderToday(); loadReadiness(); autoSyncHealth(); refreshDay(); loadStrava(); loadTonal().then(() => { if (bodyMod) renderBody(); renderCalendarTab(); });
}
function pullPlan() {
  const p = gym.pull().then(() => { if (planPull === p) planPull = null; afterPlanPull(); noteLoaded('gym', gym.pullOk()); });
  return (planPull = p);
}
refreshDay();
// A new phone with nothing on it: set the training up first (someone who already uses Forge goes to Settings from there).
// (It comes back until a week is saved or the relay is connected.)
if (store.isNew && !settings.relayKey && !history.length) { settings.setup = 'wait'; store.saveSettings(settings); }
if (settings.setup === 'wait' && !settings.relayKey) MX.setupSheet({ first: true });
try { keepOwnWeek(); } catch (e) { console.warn(e); }
ownLook();
if (location.hash === '#health') openTab('health');
if (location.hash === '#calendar') openTab('calendar');
if (location.hash === '#strength') openTab('lift');
renderHealthSettings();
try { if (sessionStorage.getItem('forge.openBody')) { sessionStorage.removeItem('forge.openBody'); openTab('body'); } } catch (e) {}
if (!NATIVE && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__forge = { get session() { return session; }, devices, settings, gym, P };
