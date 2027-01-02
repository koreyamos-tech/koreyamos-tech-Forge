// The wolf picture of a workout (Korey, Dec 28 2026: "Send the wolf to Strava too"): 1080 × 1350, his face, the workout as
// basalt columns and the numbers. Strava only takes pictures from its partners' apps, so Forge makes it and he adds it by
// hand (Save Image, then Edit in Strava). main.js wolfPicture shows and shares it. A week of one's own has its own wolf and colours (css/her.css).
import { litOf } from './stones.js';

const W = 1080, H = 1350;
const HIS = { dir: '', BG: '#050606', clear: 'rgba(5,6,6,0)', TXT: '#eef3f4', SOFT: '#c3cdd1', MUTE: '#93a0a5', ICE: '#cbeff8', mid: 'rgba(203,239,248,.22)', ROCK: '#3e4a4e' }, OWN = { dir: 'her/', BG: '#150f12', clear: 'rgba(21,15,18,0)', TXT: '#f8f0ea', SOFT: '#dfd0ca', MUTE: '#b3a19e', ICE: '#f3c7b1', mid: 'rgba(243,199,177,.22)', ROCK: '#6a565b' };
const NUM = '"Sofia Sans Extra Condensed", "Avenir Next Condensed", "Arial Narrow", sans-serif', TEXT = '"Sofia Sans", system-ui, sans-serif';
const load = (name) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = new URL(`../img/${name}.webp`, import.meta.url).href; });

// The columns: a compiled workout's steps, or a list of heights 0–1 (a strength session's sets).
function cols(c, sport, heights) {
  if (heights?.length) return heights.map((h) => ({ w: 1, h, lit: h > 0.85 ? 'ice' : '' }));
  if (!c?.steps?.length) return [];
  const top = Math.max(1.05, ...c.steps.map((s) => Math.max(s.pct, s.pct2)));
  return c.steps.flatMap((s) => { const n = Math.max(1, Math.round((s.d / c.total) * 26)); return Array.from({ length: n }, (_, k) => { const p = s.pct + (s.pct2 - s.pct) * ((k + 0.5) / n); return { w: s.d / c.total / n, h: p / top, lit: litOf(p, sport) }; }); });
}
// { title, when, stats: [[value, label]…] (up to 6), c, sport, heights } → a canvas
export async function workoutCard({ title, when = '', stats = [], c = null, sport = 'run', heights = null }) {
  const { dir, BG, clear, TXT, SOFT, MUTE, ICE, mid, ROCK } = document.body.classList.contains('own') ? OWN : HIS;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), [wolf, rock, ice] = await Promise.all(['stare', 'rock', 'ice'].map((x) => load(dir + x)));
  try { await Promise.all([document.fonts.load(`600 100px ${NUM}`), document.fonts.load(`600 40px ${TEXT}`)]); } catch (e) {}
  g.fillStyle = BG; g.fillRect(0, 0, W, H);
  if (wolf) { const s = Math.max(W / wolf.naturalWidth, 900 / wolf.naturalHeight), w = wolf.naturalWidth * s, h = wolf.naturalHeight * s; g.drawImage(wolf, (W - w) / 2, -105, w, h); }   // his whole face stays above the columns
  let f = g.createLinearGradient(0, 560, 0, 800); f.addColorStop(0, clear); f.addColorStop(1, BG); g.fillStyle = f; g.fillRect(0, 560, W, 240); g.fillStyle = BG; g.fillRect(0, 800, W, H - 800);
  // columns, their feet on one line
  const list = cols(c, sport, heights), sum = list.reduce((t, x) => t + x.w, 0) || 1, foot = 890, max = 118, gap = 3; let x = 60; const span = W - 120;
  for (const k of list) {
    const w = span * k.w / sum, h = Math.max(14, k.h * max), im = k.lit === 'ice' ? ice : rock, dw = Math.max(2, w - gap), top = foot - h;
    if (im) { const sh = Math.min(im.naturalHeight, (h / dw) * im.naturalWidth); g.drawImage(im, 0, 0, im.naturalWidth, sh, x, top, dw, h); if (k.lit === 'mid') { g.fillStyle = mid; g.fillRect(x, top, dw, h); } } else { g.fillStyle = k.lit === 'ice' ? ICE : ROCK; g.fillRect(x, top, dw, h); }
    x += w;
  }
  const fit = (t, size, font, most) => { let s = size; do { g.font = `600 ${s}px ${font}`; s -= 4; } while (g.measureText(t).width > most && s > 24); };
  g.textBaseline = 'alphabetic'; g.fillStyle = TXT; fit(title, 104, NUM, W - 120); g.fillText(title, 58, 988);
  g.fillStyle = MUTE; g.font = `400 34px ${TEXT}`; g.fillText(when, 60, 1036); g.textAlign = 'right'; g.fillStyle = SOFT; g.fillText('Forge', W - 60, 1036); g.textAlign = 'left';
  const n = Math.min(6, stats.length), per = n <= 4 ? Math.max(1, n) : 3, cw = (W - 120) / per, rows = Math.ceil(n / per) || 1, big = rows > 1 ? 88 : 120;
  stats.slice(0, n).forEach(([v, l], i) => { const cx = 60 + (i % per) * cw, cy = 1036 + (rows > 1 ? 108 + Math.floor(i / per) * 136 : 170); g.fillStyle = TXT; fit(String(v), big, NUM, cw - 34); g.fillText(String(v), cx - 2, cy); g.fillStyle = MUTE; g.font = `400 30px ${TEXT}`; g.fillText(l, cx, cy + 38); });
  return cv;
}
export const toBlob = (cv) => new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.92));
