// Basalt columns: every chart in Forge is built from them (css .stone). Stone = easy or still to come, ice = hard or now.
const px = (h) => Math.max(3, Math.round(h));
export const stone = (h, lit = '') => `<i class="stone${lit ? ` ${lit}` : ''}" style="height:${px(h)}px"></i>`;
// How hard a step is, as stone: plain below ~76% (runs 82%), lighter through tempo, ice from sweet spot up.
export const litOf = (pct, sport = 'bike') => (pct >= (sport === 'run' ? 0.9 : 0.88) ? 'ice' : pct >= (sport === 'run' ? 0.82 : 0.76) ? 'mid' : '');

// The columns of a compiled workout: each step gets as many as fit its time, all as high as its power. A ramp climbs.
export function columns(c, sport, { width = 350, each = 12 } = {}) {
  const top = Math.max(1.05, ...c.steps.map((s) => Math.max(s.pct, s.pct2)));
  return c.steps.map((s) => {
    const n = Math.max(1, Math.min(40, Math.round((s.d / c.total) * width / each)));
    return { i: s.i, d: s.d, start: s.start, cols: Array.from({ length: n }, (_, k) => { const pct = s.pct + (s.pct2 - s.pct) * ((k + 0.5) / n); return { h: pct / top, lit: litOf(pct, sport) }; }) };
  });
}
export function workoutStones(c, sport, { cls = 'profile', h = 44, now = null, each, label = 'The workout’s steps' } = {}) {
  return `<div class="stones ${cls}" style="height:${h}px" role="img" aria-label="${label}">${columns(c, sport, { each: each || (h > 90 ? 18 : 12) }).map((s) =>
    `<span style="flex:${s.d} 1 0"${now != null && s.i > now ? ' class="later"' : ''} data-i="${s.i}">${s.cols.map((x) => stone(x.h * h, x.lit)).join('')}</span>`).join('')}</div>`;
}

// The same columns on a canvas (the live graph, with the power and heart-rate lines over them).
const pics = {};
if (typeof Image !== 'undefined') for (const k of ['rock', 'ice']) { pics[k] = new Image(); pics[k].src = new URL(`../img/${k}.webp`, import.meta.url).href; }
export function drawColumns(g, c, sport, { W, H, y, now = null }) {
  for (const s of c.steps) {
    const x0 = (s.start / c.total) * W, w = (s.d / c.total) * W, n = Math.max(1, Math.round(w / 14)), cw = w / n;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, pct = s.pct + (s.pct2 - s.pct) * t, top = y(s.from + (s.to - s.from) * t), h = H - top, lit = litOf(pct, sport), im = pics[lit === 'ice' ? 'ice' : 'rock'];
      g.globalAlpha = now != null && s.start > now ? 0.42 : 1;
      const x = x0 + k * cw, dw = Math.max(1, cw - 1);
      if (im?.complete && im.naturalWidth) { const sh = Math.min(im.naturalHeight, (h / dw) * im.naturalWidth); g.drawImage(im, 0, 0, im.naturalWidth, sh, x, top, dw, h); if (lit === 'mid') { g.fillStyle = 'rgba(203,239,248,.22)'; g.fillRect(x, top + 2, dw, h - 2); } }
      else { g.fillStyle = lit === 'ice' ? '#cbeff8' : lit === 'mid' ? '#6f8187' : '#3e4a4e'; g.fillRect(x, top, dw, h); }
    }
  }
  g.globalAlpha = 1;
}
