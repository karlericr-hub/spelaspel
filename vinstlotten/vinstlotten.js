'use strict';

// Hitta vinstlotten: 173 x 173 stickor, varav en har en aning avvikande färg.

const GRID = 173;

// Belopp och andel i procent. Andelarna summerar till 99,9 (avrundning),
// så de används som vikter i stället för som exakta procent.
const PRIZES = [
  [10000, 66.7],
  [20000, 10.6],
  [50000, 4.5],
  [100000, 3.0],
  [265000, 13.1],
  [1000000, 0.5],
  [2800000, 1.5],
];

// Alla mått på "cell" är CSS-pixlar per ruta i nätet.
const MAX_CELL = 90;
const FADE_START = 14;    // här och utzoomat ser vinstlotten ut som alla andra
const FADE_END = 30;      // här syns färgskillnaden fullt ut
const TINT = '196, 84, 62';
const TINT_MAX = 0.24;
const TAP_SLOP = 9;       // så långt får fingret glida och ändå räknas som tryck
const MIN_TARGET = 12;    // minsta träffradie runt vinstlotten

const $ = (id) => document.getElementById(id);
const area = $('area');
const canvas = $('board');
const ctx = canvas.getContext('2d');
const hint = $('hint');
const win = $('win');

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---------- Omgång ----------

let winner = { col: 0, row: 0 };
let prize = 0;
let found = false;

function pickPrize() {
  const total = PRIZES.reduce((sum, [, weight]) => sum + weight, 0);
  let r = Math.random() * total;
  for (const [amount, weight] of PRIZES) {
    r -= weight;
    if (r < 0) return amount;
  }
  return PRIZES[0][0];
}

function newRound() {
  const index = Math.floor(Math.random() * GRID * GRID);
  winner = { col: index % GRID, row: Math.floor(index / GRID) };
  prize = pickPrize();
  found = false;
  miss = null;
  win.hidden = true;
  $('app').inert = false;
  velocity = null;
  pointers.clear();
  fitAll();
  showHint('Zooma in och leta efter stickan med annan färg!', 4500);
}

function showWin() {
  found = true;
  velocity = null;
  $('win-sum').textContent = prize.toLocaleString('sv-SE') + ' kr!';
  win.hidden = false;
  $('app').inert = true;
  // Trycket som hittade lotten ska inte också träffa en knapp i rutan
  win.classList.add('locked');
  setTimeout(() => win.classList.remove('locked'), 450);
  $('win-new').focus({ preventScroll: true });
}

let hintTimer = 0;
function showHint(text, ms) {
  hint.textContent = text;
  hint.classList.add('show');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => hint.classList.remove('show'), ms);
}

// ---------- Vy ----------

// Skärmposition = ruta * cell + (x, y)
const view = { x: 0, y: 0, cell: 1 };
let width = 0;
let height = 0;
let dpr = 1;

const minCell = () => Math.min(width, height) * 0.97 / GRID;

function clampView() {
  view.cell = clamp(view.cell, minCell(), MAX_CELL);
  const size = view.cell * GRID;
  const axis = (pos, room) => {
    const margin = Math.min(24, room * 0.015 + view.cell * 0.5);
    if (size + margin * 2 <= room) return (room - size) / 2;
    return clamp(pos, room - size - margin, margin);
  };
  view.x = axis(view.x, width);
  view.y = axis(view.y, height);
}

function fitAll() {
  view.cell = minCell();
  clampView();
  requestDraw();
}

// Zoomar så att punkten (px, py) på skärmen ligger kvar på samma sticka
function zoomAt(px, py, cell) {
  const next = clamp(cell, minCell(), MAX_CELL);
  const k = next / view.cell;
  view.x = px - (px - view.x) * k;
  view.y = py - (py - view.y) * k;
  view.cell = next;
}

function resize() {
  const w = area.clientWidth;
  const h = area.clientHeight;
  if (!w || !h) return;
  const wasFitted = !width || view.cell <= minCell() * 1.01;
  const midCol = (width / 2 - view.x) / view.cell;
  const midRow = (height / 2 - view.y) / view.cell;
  width = w;
  height = h;
  dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  if (wasFitted) {
    view.cell = minCell();
  } else {
    view.x = w / 2 - midCol * view.cell;
    view.y = h / 2 - midRow * view.cell;
  }
  clampView();
  draw();
}

// ---------- Ritning ----------

// Alla stickor är likadana, så hela nätet målas som ett upprepat mönster.
// En ruta per storlek gör att det blir skarpt både in- och utzoomat.
const tiles = new Map();

function tilePattern(size) {
  if (tiles.has(size)) return tiles.get(size);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const t = c.getContext('2d');
  t.scale(size, size);
  const stick = (x, y, w, h) => {
    const r = w / 2;
    t.beginPath();
    t.moveTo(x, y + r);
    t.arc(x + r, y + r, r, Math.PI, 0);
    t.lineTo(x + w, y + h - r);
    t.arc(x + r, y + h - r, r, 0, Math.PI);
    t.closePath();
  };
  stick(0.28, 0.07, 0.44, 0.86);
  t.fillStyle = '#e6bf86';
  t.fill();
  if (size >= 32) {
    t.clip();
    t.fillStyle = '#d3a868';
    t.fillRect(0.63, 0, 0.09, 1);
    t.fillStyle = '#f0d09e';
    t.fillRect(0.34, 0, 0.05, 1);
  }
  const pattern = ctx.createPattern(c, 'repeat');
  tiles.set(size, pattern);
  return pattern;
}

let miss = null;   // senast tryckta nitlott

function draw() {
  const cell = view.cell * dpr;
  const x = view.x * dpr;
  const y = view.y * dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  let size = 4;
  while (size < cell && size < 256) size *= 2;
  const pattern = tilePattern(size);
  const k = cell / size;
  pattern.setTransform(new DOMMatrix([k, 0, 0, k, x, y]));

  const left = Math.max(0, x);
  const top = Math.max(0, y);
  const right = Math.min(canvas.width, x + cell * GRID);
  const bottom = Math.min(canvas.height, y + cell * GRID);
  ctx.fillStyle = pattern;
  ctx.fillRect(left, top, right - left, bottom - top);

  // Färga bara de pixlar där det redan finns en sticka
  const fade = clamp((view.cell - FADE_START) / (FADE_END - FADE_START), 0, 1);
  if (fade > 0) {
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = `rgba(${TINT}, ${TINT_MAX * fade})`;
    ctx.fillRect(x + winner.col * cell, y + winner.row * cell, cell, cell);
    ctx.globalCompositeOperation = 'source-over';
  }

  if (miss) {
    ctx.strokeStyle = '#fff7e8';
    ctx.lineWidth = 2 * dpr;
    ctx.strokeRect(x + miss.col * cell, y + miss.row * cell, cell, cell);
  }
}

// ---------- Bildruta ----------

let frame = 0;
let lastTime = 0;
let velocity = null;   // glid efter att man släppt, px/ms

function requestDraw() {
  if (!frame) frame = requestAnimationFrame(tick);
}

function tick(now) {
  frame = 0;
  if (velocity) {
    const dt = Math.min(now - lastTime, 40);
    lastTime = now;
    view.x += velocity.x * dt;
    view.y += velocity.y * dt;
    const decay = Math.exp(-dt / 260);
    velocity.x *= decay;
    velocity.y *= decay;
    if (Math.hypot(velocity.x, velocity.y) < 0.02) velocity = null;
  }
  clampView();
  draw();
  if (velocity) requestDraw();
}

// ---------- Fingrar och mus ----------

const pointers = new Map();
let tap = null;
let trail = [];

const local = (e) => {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};

function pinchState() {
  const [a, b] = [...pointers.values()];
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
  };
}

canvas.addEventListener('pointerdown', (e) => {
  if (found || pointers.size >= 2 || (e.pointerType === 'mouse' && e.button !== 0)) return;
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  const p = local(e);
  // Ett tryck som bara stoppar glidet ska inte öppna en sticka
  tap = pointers.size === 0 && !velocity ? p : null;
  velocity = null;
  pointers.set(e.pointerId, p);
  trail = [{ ...p, t: e.timeStamp }];
});

canvas.addEventListener('pointermove', (e) => {
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  const p = local(e);

  if (pointers.size === 2) {
    const before = pinchState();
    pointers.set(e.pointerId, p);
    const after = pinchState();
    view.x += after.x - before.x;
    view.y += after.y - before.y;
    zoomAt(after.x, after.y, view.cell * after.dist / before.dist);
  } else {
    if (tap && Math.hypot(p.x - tap.x, p.y - tap.y) <= TAP_SLOP) return;
    tap = null;
    pointers.set(e.pointerId, p);
    view.x += p.x - prev.x;
    view.y += p.y - prev.y;
    trail.push({ ...p, t: e.timeStamp });
    while (trail.length > 2 && e.timeStamp - trail[0].t > 100) trail.shift();
  }
  clampView();
  requestDraw();
});

function release(e) {
  if (!pointers.delete(e.pointerId)) return;
  if (pointers.size > 0) {
    trail = [];
    return;
  }
  if (e.type === 'pointerup') {
    if (tap) {
      pressStick(tap);
    } else if (trail.length > 1) {
      const a = trail[0];
      const b = trail[trail.length - 1];
      const dt = b.t - a.t;
      if (dt > 0 && e.timeStamp - b.t < 60) {
        velocity = { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt };
        lastTime = performance.now();
        requestDraw();
      }
    }
  }
  tap = null;
  trail = [];
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (found) return;
  velocity = null;
  const p = local(e);
  const step = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
  zoomAt(p.x, p.y, view.cell * Math.exp(-clamp(step, -120, 120) * 0.0025));
  clampView();
  requestDraw();
}, { passive: false });

// Hindra att Safari zoomar hela sidan
document.addEventListener('gesturestart', (e) => e.preventDefault());

function pressStick(p) {
  const col = Math.floor((p.x - view.x) / view.cell);
  const row = Math.floor((p.y - view.y) / view.cell);
  if (col < 0 || row < 0 || col >= GRID || row >= GRID) return;
  if (view.cell <= FADE_START) {
    showHint('Zooma in mer för att välja en sticka', 2000);
    return;
  }
  const reach = Math.max(view.cell / 2, MIN_TARGET);
  const dx = Math.abs(p.x - view.x - (winner.col + 0.5) * view.cell);
  const dy = Math.abs(p.y - view.y - (winner.row + 0.5) * view.cell);
  if (dx <= reach && dy <= reach) {
    showWin();
    return;
  }
  miss = { col, row };
  requestDraw();
  showHint('Ingen vinst – leta vidare!', 1500);
}

// ---------- Start ----------

$('new-round').addEventListener('click', newRound);
$('win-new').addEventListener('click', newRound);
new ResizeObserver(resize).observe(area);
// Webbläsaren kan återställa sidan från minnet: även då blir det en ny sticka
window.addEventListener('pageshow', (e) => { if (e.persisted) newRound(); });

resize();
newRound();
