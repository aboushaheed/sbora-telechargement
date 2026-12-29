import { getStroke } from './ink.mjs';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s) => document.querySelector(s);
const PEN = { thinning: 0.35, smoothing: 0.6, streamline: 0.45 };

function fillStroke(g, points, size, color, options = PEN) {
  if (points.length < 1) return;
  const o = getStroke(points, { ...options, size });
  g.fillStyle = color;
  g.beginPath();
  o.forEach(([x, y], i) => { const [a, b] = o[(i + 1) % o.length]; if (i) g.quadraticCurveTo(x, y, (x + a) / 2, (y + b) / 2); else g.moveTo((x + a) / 2, (y + b) / 2); });
  g.fill();
}
/** Matches the drawing buffer to the size on screen; returns the context in CSS pixels. */
function fit(canvas) {
  const r = Math.min(devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) { canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); }
  const g = canvas.getContext('2d');
  g.setTransform(r, 0, 0, r, 0, 0);
  g.clearRect(0, 0, w, h);
  return [g, w, h];
}
function scheduler(draw) { let id = 0; return () => { id ||= requestAnimationFrame(() => { id = 0; draw(); }); }; }
function onPen(el, target, { down, move, up, hover }) {
  let active = null;
  const at = (e) => { const b = target.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  el.addEventListener('pointerdown', (e) => { if (e.button || e.target.closest('a, .dock')) return; active = e.pointerId; el.setPointerCapture(e.pointerId); down(at(e)); });
  el.addEventListener('pointermove', (e) => { hover?.(at(e)); if (e.pointerId !== active) return; for (const c of e.getCoalescedEvents?.() ?? [e]) move(at(c)); });
  const end = (e) => { if (e.pointerId === active) { active = null; up?.(); } };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('pointerleave', () => hover?.(null));
}
function whenSeen(el, run, threshold = 0.4) { const o = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { o.disconnect(); run(); } }, { threshold }); o.observe(el); }

/* The board at the top: the logo's letter writes itself, then the visitor writes. */
{
  const hero = $('.hero'), canvas = $('.hero canvas'), slot = $('.slot');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M414 178 C420 238 402 268 372 268 C344 268 333 244 335 204 C335 244 322 268 294 268 C266 268 255 242 257 198 C263 304 236 358 174 358 C114 358 88 308 102 242');
  const L = path.getTotalLength(), mark = Array.from({ length: 141 }, (_, i) => { const p = path.getPointAtLength((L * i) / 140); return [p.x, p.y]; });
  let strokes = [], color = '#1f5fe0', shown = calm ? 1 : 0, dot = calm ? 1 : 0, kept = true;
  const draw = scheduler(() => {
    const [g] = fit(canvas), a = canvas.getBoundingClientRect(), b = slot.getBoundingClientRect(), k = b.width / 400;
    if (kept) {
      const put = ([x, y]) => [b.left - a.left + (x - 58) * k, b.top - a.top + (y - 68) * k];
      fillStroke(g, mark.slice(0, Math.max(1, Math.round(shown * mark.length))).map(put), 46 * k, '#1f5fe0', { thinning: 0, smoothing: 0.5, streamline: 0 });
      if (dot) { const [x, y] = put([102, 240]); g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(x, y, 37 * k * dot, 0, 7); g.fill(); }
    }
    for (const s of strokes) fillStroke(g, s.points, 9, s.color);
  });
  onPen(hero, canvas, { down: (p) => { strokes.push({ color, points: [p] }); draw(); }, move: (p) => { strokes.at(-1).points.push(p); draw(); } });
  document.querySelectorAll('.dock [data-color]').forEach((b) => b.addEventListener('click', () => { color = b.dataset.color; document.querySelectorAll('.dock [data-color]').forEach((x) => x.setAttribute('aria-pressed', x === b)); }));
  $('.dock [data-clear]').addEventListener('click', () => { strokes = []; kept = false; draw(); });
  new ResizeObserver(draw).observe(hero);
  if (!calm) { let t0; const step = (t) => { t0 ??= t; const x = (t - t0 - 350) / 1700; shown = Math.max(0, Math.min(1, x)); shown = shown * shown * (3 - 2 * shown); const d = Math.max(0, Math.min(1, (x - 1.02) * 4.5)); dot = d ? 1 + 2.7 * (d - 1) ** 3 + 1.7 * (d - 1) ** 2 : 0; draw(); if (d < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); }
}

/* The camera's view and its correction: a real homography, solved in the page. */
function homography(from, to) {
  const m = [];
  from.forEach(([x, y], i) => { const [u, v] = to[i]; m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); });
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k < 9; k++) m[r][k] -= f * m[c][k]; }
  }
  const h = m.map((r, i) => r[8] / r[i]);
  return ([x, y]) => { const w = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; };
}
{
  const wall = $('.wall'), eye = $('.eye'), sw = $('.switch'), note = $('.lab-note');
  const SQUARE = [[0, 0], [1, 0], [1, 1], [0, 1]], SEEN = [[0.2, 0.3], [0.86, 0.13], [0.93, 0.84], [0.13, 0.72]];
  const toCamera = homography(SQUARE, SEEN), toWall = homography(SEEN, SQUARE);
  const line = (pts, n = 24) => pts.flatMap((p, i) => (i ? Array.from({ length: n }, (_, k) => [pts[i - 1][0] + ((p[0] - pts[i - 1][0]) * (k + 1)) / n, pts[i - 1][1] + ((p[1] - pts[i - 1][1]) * (k + 1)) / n]) : [p]));
  let strokes = [line([[0.14, 0.24], [0.44, 0.24], [0.44, 0.72], [0.14, 0.72], [0.14, 0.24]]), Array.from({ length: 73 }, (_, i) => [0.71 + 0.15 * Math.cos((i / 36) * Math.PI), 0.48 + 0.24 * Math.sin((i / 36) * Math.PI)])].map((s) => s.map(toCamera));
  let mix = 0, tip = null, pressed = false, touched = false;
  const draw = scheduler(() => {
    const [g, w, h] = fit(wall), k = w / 800;
    g.strokeStyle = '#e4ebfb'; g.lineWidth = 1;
    for (let i = 1; i < 16; i++) { g.beginPath(); g.moveTo((w * i) / 16, 0); g.lineTo((w * i) / 16, h); g.stroke(); }
    for (let i = 1; i < 10; i++) { g.beginPath(); g.moveTo(0, (h * i) / 10); g.lineTo(w, (h * i) / 10); g.stroke(); }
    const off = '#e8453c', on = '#1f5fe0';
    for (const s of strokes) fillStroke(g, s.map((c) => { const [x, y] = toWall(c); return [(c[0] + (x - c[0]) * mix) * w, (c[1] + (y - c[1]) * mix) * h]; }), 9 * k + 2, mix > 0.5 ? on : off, { thinning: 0, smoothing: 0.5, streamline: 0.2 });
    if (tip) { const [x, y] = [tip[0] * w, tip[1] * h]; g.strokeStyle = '#0d1d42'; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, 13, 0, 7); g.stroke(); }
    const [e, ew, eh] = fit(eye);
    e.fillStyle = '#05070d'; e.fillRect(0, 0, ew, eh);
    e.strokeStyle = '#8fa6dd'; e.lineWidth = 1.5; e.setLineDash([6, 6]); e.beginPath(); SEEN.forEach(([x, y], i) => e[i ? 'lineTo' : 'moveTo'](x * ew, y * eh)); e.closePath(); e.stroke(); e.setLineDash([]);
    e.fillStyle = '#ffd23f'; for (const [x, y] of [...SQUARE, [0.5, 0.5]].map((c) => toCamera([0.08 + 0.84 * c[0], 0.08 + 0.84 * c[1]]))) { e.fillRect(x * ew - 7, y * eh - 1, 14, 2); e.fillRect(x * ew - 1, y * eh - 7, 2, 14); }
    e.strokeStyle = 'rgb(255 255 255 / 45%)'; e.lineWidth = 2; for (const s of strokes) { e.beginPath(); s.forEach(([x, y], i) => e[i ? 'lineTo' : 'moveTo'](x * ew, y * eh)); e.stroke(); }
    if (tip) { const [x, y] = toCamera(tip), r = pressed ? 26 : 9, s = e.createRadialGradient(x * ew, y * eh, 0, x * ew, y * eh, r); s.addColorStop(0, '#fff'); s.addColorStop(0.3, '#fff'); s.addColorStop(1, 'rgb(255 255 255 / 0%)'); e.globalAlpha = pressed ? 1 : 0.5; e.fillStyle = s; e.beginPath(); e.arc(x * ew, y * eh, r, 0, 7); e.fill(); e.globalAlpha = 1; }
  });
  let run = 0;
  const set = (on) => {
    sw.setAttribute('aria-checked', on); note.textContent = on ? note.dataset.on : note.dataset.off;
    const a = mix, b = on ? 1 : 0, id = ++run; let t0;
    if (calm) { mix = b; return draw(); }
    const step = (t) => { if (id !== run) return; t0 ??= t; const x = Math.min(1, (t - t0) / 900), s = 1 - (1 - x) ** 3; mix = a + (b - a) * s; draw(); if (x < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };
  sw.addEventListener('click', () => { touched = true; set(sw.getAttribute('aria-checked') !== 'true'); });
  const unit = ([x, y]) => [Math.max(0, Math.min(1, x / wall.clientWidth)), Math.max(0, Math.min(1, y / wall.clientHeight))];
  onPen(wall, wall, { down: (p) => { if (!touched) { touched = true; } if (strokes.length > 11) strokes.shift(); tip = unit(p); pressed = true; strokes.push([toCamera(tip)]); draw(); }, move: (p) => { tip = unit(p); strokes.at(-1).push(toCamera(tip)); draw(); }, up: () => { pressed = false; draw(); }, hover: (p) => { tip = p && unit(p); draw(); } });
  $('.lab [data-clear]').addEventListener('click', () => { strokes = []; draw(); });
  new ResizeObserver(draw).observe(wall); new ResizeObserver(draw).observe(eye);
  whenSeen(wall, () => setTimeout(() => { if (!touched) set(true); }, calm ? 0 : 1500), 0.6);
}

/* The tools, filmed in Sbora. */
{
  const tabs = [...document.querySelectorAll('.tabs button')], video = $('.screen video'), text = $('.screen p');
  let seen = false;
  const show = (b, focus) => {
    tabs.forEach((x) => { x.setAttribute('aria-selected', x === b); x.tabIndex = x === b ? 0 : -1; });
    text.textContent = b.dataset.text; video.poster = b.dataset.src + '.jpg'; video.src = b.dataset.src + '.mp4'; video.setAttribute('aria-label', b.textContent);
    if (seen && !calm) video.play().catch(() => {});
    if (focus) { b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'nearest', inline: 'center' }); }
  };
  tabs.forEach((b, i) => {
    b.addEventListener('click', () => show(b));
    b.addEventListener('keydown', (e) => { const rtl = document.dir === 'rtl', d = { ArrowDown: 1, ArrowUp: -1, ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[e.key]; if (d) { e.preventDefault(); show(tabs[(i + d + tabs.length) % tabs.length], true); } });
  });
  whenSeen(video, () => { seen = true; if (!calm) video.play().catch(() => {}); });
}

/* A demonstration request: the choices become a ready-written email. */
{
  const form = $('.book'), day = form.elements.day, iso = (d) => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); day.min = iso(tomorrow);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const date = day.value && new Date(day.value + 'T12:00').toLocaleDateString(form.lang === 'ar' ? 'ar-MA' : 'fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const body = form.dataset.body.replace('{kit}', $('.choose').dataset.answered ? $('.plan').textContent : form.dataset.any).replace('{mode}', form.elements.mode.value).replace('{day}', date || form.dataset.any).replace('{slot}', form.elements.slot.value);
    const link = `${form.getAttribute('action')}?subject=${encodeURIComponent(form.dataset.subject)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;
    if (form.dispatchEvent(new CustomEvent('request', { detail: link, cancelable: true }))) location.href = link;
  });
}

/* What the classroom already has decides what the kit brings. */
{
  const form = $('.choose'), plans = [...document.querySelectorAll('.plans li')], gear = document.querySelectorAll('.gear li');
  const update = () => {
    const board = form.elements.board.value === '1', beam = form.elements.beam.value === '1', i = board ? (beam ? 0 : 2) : beam ? 1 : 3;
    plans.forEach((p, k) => (k === i ? p.setAttribute('aria-current', 'true') : p.removeAttribute('aria-current')));
    $('.plan').textContent = plans[i].querySelector('h3').textContent;
    [[2, board], [3, beam]].forEach(([k, has]) => { gear[k].classList.toggle('owned', has); gear[k].querySelector('small').hidden = !has; });
  };
  form.addEventListener('change', () => { form.dataset.answered = 'yes'; update(); }); update();
}
