import Matter from "matter-js";
import { sfx, setMuted, isMuted, unlockAudio } from "./sound";
import { store } from "./store";
import { LEVELS, BOARD_W, BOARD_H, type Level } from "./levels";

const { Engine, Bodies, Body, Composite, Events } = Matter;
type MBody = Matter.Body;

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

type State = "menu" | "drawing" | "running" | "won" | "paused" | "over";
type Pt = { x: number; y: number };

const BALL_R = 16;
const LINE_W = 9;
const CUP_W = 96, CUP_H = 64, CUP_T = 10;
const STEP_MS = 1000 / 60;

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("game");
const ctx = canvas.getContext("2d")!;
const ui = {
  hud: $("hud"), level: $("hud-level"), name: $("hud-name"), tries: $("hud-tries"), mute: $("btn-mute"),
  toolbar: $("toolbar"), inkBar: $("ink-bar"), go: $<HTMLButtonElement>("btn-go"), undo: $<HTMLButtonElement>("btn-undo"), clear: $<HTMLButtonElement>("btn-clear"),
  toast: $("toast"), start: $("screen-start"), levels: $("levels"), startBest: $("start-best"),
  win: $("screen-win"), winTitle: $("win-title"), winStars: $("win-stars"), winDetail: $("win-detail"), next: $<HTMLButtonElement>("btn-next"),
  pauseScreen: $("screen-pause"), pauseStats: $("pause-stats"),
  over: $("screen-over"), overScore: $("over-score"), overStats: $("over-stats"),
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const engine = Engine.create({ gravity: { x: 0, y: 1, scale: 0.0012 } });
const world = engine.world;

let state: State = "menu";
let pausedFrom: State = "drawing";
let levelIndex = 0;
let level: Level = LEVELS[0];
let ball: MBody | null = null;
let spinner: MBody | null = null;
let lines: { pts: Pt[]; bodies: MBody[]; len: number }[] = [];
let current: Pt[] | null = null;
let inkUsed = 0;
let tries = 0, runT = 0, stillT = 0, inCupT = 0, levelTime = 0;
let accumulator = 0, last = performance.now(), toastTimer = 0;
let dpr = 1, scale = 1, offX = 0, offY = 0;
let session = { solved: 0, stars: 0, tries: 0, time: 0 };
let stars: number[] = JSON.parse(store.get("stars") || "[]");

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

function layout() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth, h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const top = 62, bottom = 80, pad = 8;
  const aw = w - pad * 2, ah = h - top - bottom;
  scale = Math.min(aw / BOARD_W, ah / BOARD_H);
  offX = pad + (aw - BOARD_W * scale) / 2;
  offY = top + (ah - BOARD_H * scale) / 2;
}
const toWorld = (sx: number, sy: number): Pt => ({ x: (sx - offX) / scale, y: (sy - offY) / scale });

// ---------------------------------------------------------------------------
// Level setup
// ---------------------------------------------------------------------------

function loadLevel(i: number) {
  levelIndex = i;
  level = LEVELS[i];
  Composite.clear(world, false);
  lines = [];
  inkUsed = 0;
  tries = 0;
  levelTime = 0;
  spinner = null;

  const s = { isStatic: true, friction: 0.05, restitution: 0.3 };
  const T = 80;
  // Side walls only: the floor is open so a missed ball falls away
  Composite.add(world, [
    Bodies.rectangle(-T / 2, BOARD_H / 2, T, BOARD_H * 3, s),
    Bodies.rectangle(BOARD_W + T / 2, BOARD_H / 2, T, BOARD_H * 3, s),
  ]);
  for (const w of level.walls ?? []) Composite.add(world, Bodies.rectangle(w.x + w.w / 2, w.y + w.h / 2, w.w, w.h, { ...s, angle: w.angle ?? 0, label: "wall" }));
  for (const b of level.bumpers ?? []) Composite.add(world, Bodies.circle(b.x, b.y, b.r, { isStatic: true, restitution: 1.1, label: "bumper" }));
  if (level.spinner) {
    spinner = Bodies.rectangle(level.spinner.x, level.spinner.y, level.spinner.len, 16, { isStatic: true, friction: 0.05, label: "wall" });
    Composite.add(world, spinner);
  }
  // The cup: a floor and two sides
  const c = level.cup;
  Composite.add(world, [
    Bodies.rectangle(c.x, c.y - CUP_T / 2, CUP_W, CUP_T, { ...s, restitution: 0, label: "cup" }),
    Bodies.rectangle(c.x - CUP_W / 2 + CUP_T / 2, c.y - CUP_H / 2, CUP_T, CUP_H, { ...s, label: "cup" }),
    Bodies.rectangle(c.x + CUP_W / 2 - CUP_T / 2, c.y - CUP_H / 2, CUP_T, CUP_H, { ...s, label: "cup" }),
  ]);
  placeBall();
  state = "drawing";
  show(ui.toolbar, true);
  renderHud();
  renderInk();
  showToast(`Level ${i + 1}<small>${level.name}</small>`, 1.6);
}

function placeBall() {
  if (ball) Composite.remove(world, ball);
  ball = Bodies.circle(level.ball.x, level.ball.y, BALL_R, { restitution: 0.35, friction: 0.02, frictionAir: 0.004, density: 0.002, label: "ball" });
  // Created as a normal body, then pinned, so Matter keeps its mass for when Go unpins it
  Body.setStatic(ball, true);
  Composite.add(world, ball);
}

// ---------------------------------------------------------------------------
// Drawing lines
// ---------------------------------------------------------------------------

function inkLeft() { return Math.max(0, level.ink - inkUsed); }

function addPoint(p: Pt) {
  if (!current) return;
  p = { x: clamp(p.x, 4, BOARD_W - 4), y: clamp(p.y, 4, BOARD_H - 4) };
  // Don't draw on top of the ball
  if (Math.hypot(p.x - level.ball.x, p.y - level.ball.y) < BALL_R + LINE_W) return;
  const prev = current[current.length - 1];
  if (!prev) { current.push(p); return; }
  let d = Math.hypot(p.x - prev.x, p.y - prev.y);
  if (d < 10) return;
  const left = inkLeft() - pathLen(current);
  if (left <= 0) return;
  if (d > left) { // stop exactly where the ink runs out
    const f = left / d;
    p = { x: prev.x + (p.x - prev.x) * f, y: prev.y + (p.y - prev.y) * f };
    d = left;
  }
  current.push(p);
  if (Math.random() < 0.3) sfx.draw();
  renderInk();
}

function finishLine() {
  if (!current) return;
  const pts = current;
  current = null;
  if (pts.length < 2) { renderInk(); return; }
  const bodies: MBody[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const body = Bodies.rectangle((a.x + b.x) / 2, (a.y + b.y) / 2, len + LINE_W * 0.8, LINE_W, {
      isStatic: true, angle: Math.atan2(b.y - a.y, b.x - a.x), friction: 0.02, restitution: 0.2, chamfer: { radius: LINE_W / 2 - 0.5 }, label: "line",
    });
    bodies.push(body);
  }
  Composite.add(world, bodies);
  const len = pathLen(pts);
  lines.push({ pts, bodies, len });
  inkUsed += len;
  renderInk();
}

function undo() {
  if (state !== "drawing") return;
  const l = lines.pop();
  if (!l) return;
  Composite.remove(world, l.bodies);
  inkUsed -= l.len;
  sfx.undo();
  renderInk();
}

function clearLines() {
  if (state !== "drawing") return;
  for (const l of lines) Composite.remove(world, l.bodies);
  lines = [];
  inkUsed = 0;
  sfx.undo();
  renderInk();
}

function pathLen(pts: Pt[]) {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return s;
}

// ---------------------------------------------------------------------------
// Running
// ---------------------------------------------------------------------------

function go() {
  if (state === "running") { resetBall(); return; }
  if (state !== "drawing" || !ball) return;
  unlockAudio();
  Body.setStatic(ball, false);
  state = "running";
  tries++;
  session.tries++;
  runT = 0; stillT = 0; inCupT = 0;
  sfx.go();
  renderHud();
}

function resetBall() {
  placeBall();
  state = "drawing";
  renderHud();
}

function fail(msg: string) {
  sfx.fail();
  showToast(msg, 1.4);
  resetBall();
}

function win() {
  state = "won";
  const used = inkUsed / level.ink;
  const got = used <= 0.45 ? 3 : used <= 0.75 ? 2 : 1;
  const prevStars = stars[levelIndex] || 0;
  if (got > prevStars) { stars[levelIndex] = got; store.set("stars", JSON.stringify(stars)); }
  if (!prevStars) session.solved++;
  session.stars += Math.max(0, got - prevStars);
  sfx.win();
  show(ui.toolbar, false);
  ui.winTitle.textContent = got === 3 ? "Perfect!" : "In the cup!";
  ui.winStars.innerHTML = [0, 1, 2].map(() => `<span>⭐</span>`).join("");
  ui.winStars.querySelectorAll("span").forEach((s, i) => { if (i < got) setTimeout(() => s.classList.add("on"), 200 + i * 250); });
  ui.winDetail.textContent = `Used ${Math.round(used * 100)}% of the ink in ${tries} ${tries === 1 ? "try" : "tries"}.${got < 3 ? " Use less ink for more stars." : ""}`;
  const lastLevel = levelIndex + 1 >= LEVELS.length;
  ui.next.textContent = lastLevel ? "See summary" : "Next level";
  setTimeout(() => { if (state === "won") { show(ui.win, true); ui.next.focus({ preventScroll: true }); } }, 500);
}

// ---------------------------------------------------------------------------
// Flow
// ---------------------------------------------------------------------------

const show = (el: HTMLElement, on: boolean) => { el.hidden = !on; };

function goMenu() {
  state = "menu";
  loadLevel(firstUnsolved());
  state = "menu";
  ui.toast.classList.remove("show");
  show(ui.start, true); show(ui.win, false); show(ui.pauseScreen, false); show(ui.over, false); show(ui.hud, false); show(ui.toolbar, false);
  renderStart();
}

function firstUnsolved() {
  const i = LEVELS.findIndex((_, k) => !stars[k]);
  return i < 0 ? 0 : i;
}
const unlocked = (i: number) => i === 0 || !!stars[i - 1] || !!stars[i];

function play(i: number) {
  unlockAudio();
  show(ui.start, false); show(ui.win, false); show(ui.over, false); show(ui.pauseScreen, false); show(ui.hud, true);
  loadLevel(i);
}

function pause() {
  if (state !== "drawing" && state !== "running") return;
  pausedFrom = state;
  state = "paused";
  current = null;
  ui.pauseStats.textContent = `Level ${levelIndex + 1}: ${level.name} · ${tries} ${tries === 1 ? "try" : "tries"}`;
  show(ui.pauseScreen, true);
  $<HTMLButtonElement>("btn-resume").focus({ preventScroll: true });
}

function resume() {
  if (state !== "paused") return;
  show(ui.pauseScreen, false);
  state = pausedFrom;
  last = performance.now();
}

function endSession() {
  state = "over";
  show(ui.pauseScreen, false); show(ui.win, false); show(ui.hud, false); show(ui.toolbar, false);
  const total = stars.reduce((a, b) => a + (b || 0), 0);
  ui.overScore.textContent = `${total} ★`;
  const tiles: [string, string][] = [
    ["New levels solved", String(session.solved)],
    ["Stars earned", String(session.stars)],
    ["Goes this session", String(session.tries)],
    ["Time", fmtTime(session.time)],
    ["Levels solved", `${stars.filter(Boolean).length} of ${LEVELS.length}`],
    ["All stars", `${total} of ${LEVELS.length * 3}`],
  ];
  ui.overStats.innerHTML = tiles.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
  show(ui.over, true);
  $<HTMLButtonElement>("btn-again").focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

function update(dt: number) {
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) ui.toast.classList.remove("show");
  if (state === "paused" || state === "over" || state === "menu") return;
  levelTime += dt;
  session.time += dt;

  accumulator += dt * 1000;
  let n = 0;
  while (accumulator >= STEP_MS && n++ < 5) {
    if (spinner && level.spinner) {
      Body.setAngle(spinner, levelTime * level.spinner.speed);
      Body.setAngularVelocity(spinner, level.spinner.speed * (STEP_MS / 1000));
    }
    Engine.update(engine, STEP_MS);
    accumulator -= STEP_MS;
  }
  if (n >= 5) accumulator = 0;

  if (state !== "running" || !ball) return;
  runT += dt;
  const p = ball.position;
  const c = level.cup;
  const inCup = Math.abs(p.x - c.x) < CUP_W / 2 - CUP_T && p.y > c.y - CUP_H && p.y < c.y;
  inCupT = inCup ? inCupT + dt : 0;
  if (inCupT > 0.35) { win(); return; }
  if (p.y > BOARD_H + 60) { fail("Missed! Try again"); return; }
  if ((level.lava ?? []).some((r) => p.x > r.x - BALL_R && p.x < r.x + r.w + BALL_R && p.y + BALL_R > r.y && p.y < r.y + r.h)) { fail("Too hot! Try again"); return; }
  stillT = ball.speed < 0.15 ? stillT + dt : 0;
  if (stillT > 1.5 || runT > 20) fail("Stuck! Try again");
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = window.innerWidth, h = window.innerHeight;
  ctx.fillStyle = "#f6f1e7";
  ctx.fillRect(0, 0, w, h);

  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offX, dpr * offY);
  // Paper board with a light grid
  ctx.fillStyle = "#fffdf8";
  roundRect(0, 0, BOARD_W, BOARD_H, 18); ctx.fill();
  ctx.save();
  roundRect(0, 0, BOARD_W, BOARD_H, 18); ctx.clip();
  ctx.strokeStyle = "rgba(76,201,240,.18)"; ctx.lineWidth = 1;
  for (let x = 40; x < BOARD_W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, BOARD_H); ctx.stroke(); }
  for (let y = 40; y < BOARD_H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(BOARD_W, y); ctx.stroke(); }

  const t = performance.now() / 1000;
  for (const r of level.lava ?? []) {
    ctx.fillStyle = "#ff5f6d";
    ctx.fillRect(r.x, r.y, r.w, r.h + 40);
    ctx.fillStyle = "#ffb703";
    for (let x = r.x; x < r.x + r.w; x += 26) { ctx.beginPath(); ctx.arc(x + 13, r.y + 4 + Math.sin(t * 4 + x) * 3, 6, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.restore();

  // Walls and other bodies
  for (const b of Composite.allBodies(world)) {
    if (b.label === "wall") poly(b, "#4a4e69");
    else if (b.label === "cup") poly(b, "#4cc9f0");
    else if (b.label === "bumper") {
      const r = (b as MBody & { circleRadius: number }).circleRadius;
      ctx.fillStyle = "#ff5f6d"; circle(b.position.x, b.position.y, r);
      ctx.fillStyle = "#fffdf8"; circle(b.position.x, b.position.y, r * 0.55);
      ctx.fillStyle = "#ff5f6d"; circle(b.position.x, b.position.y, r * 0.3);
    }
  }
  if (level.spinner) { ctx.fillStyle = "#2b2d42"; circle(level.spinner.x, level.spinner.y, 10); }
  // Cup flag
  ctx.fillStyle = "rgba(76,201,240,.15)";
  ctx.fillRect(level.cup.x - CUP_W / 2 + CUP_T, level.cup.y - CUP_H, CUP_W - CUP_T * 2, CUP_H - CUP_T);

  // Lines (pencil look)
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const l of lines) strokePath(l.pts, "#2b2d42", LINE_W);
  if (current) strokePath(current, "rgba(43,45,66,.55)", LINE_W);

  // Ball
  if (ball) {
    ctx.fillStyle = "rgba(0,0,0,.12)";
    circle(ball.position.x + 3, ball.position.y + 4, BALL_R);
    ctx.fillStyle = "#ff5f6d";
    circle(ball.position.x, ball.position.y, BALL_R);
    ctx.fillStyle = "rgba(255,255,255,.55)";
    circle(ball.position.x - 5, ball.position.y - 5, 4.5);
    if (state === "drawing") {
      ctx.strokeStyle = `rgba(255,95,109,${0.35 + Math.sin(t * 4) * 0.2})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(ball.position.x, ball.position.y, BALL_R + 7, 0, Math.PI * 2); ctx.stroke();
    }
  }
  // Board edge
  ctx.strokeStyle = "rgba(43,45,66,.15)"; ctx.lineWidth = 2;
  roundRect(0, 0, BOARD_W, BOARD_H, 18); ctx.stroke();
}

function strokePath(pts: Pt[], color: string, width: number) {
  if (pts.length < 1) return;
  ctx.strokeStyle = color; ctx.lineWidth = width;
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  if (pts.length === 1) ctx.lineTo(pts[0].x + 0.1, pts[0].y);
  ctx.stroke();
}

function poly(b: MBody, fill: string) {
  ctx.beginPath();
  b.vertices.forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
}
function circle(x: number, y: number, r: number) { ctx.beginPath(); ctx.arc(x, y, Math.max(0, r), 0, Math.PI * 2); ctx.fill(); }
function roundRect(x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function clamp(v: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, v)); }
function fmtTime(s: number) { const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`; }

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------

function renderHud() {
  ui.level.textContent = `Level ${levelIndex + 1}`;
  ui.name.textContent = level.name;
  ui.tries.textContent = tries ? `${tries} ${tries === 1 ? "try" : "tries"}` : "";
  ui.go.textContent = state === "running" ? "↺ Reset" : "Go ▶";
  ui.undo.disabled = state !== "drawing";
  ui.clear.disabled = state !== "drawing";
  ui.mute.textContent = isMuted() ? "🔇" : "🔊";
}

function renderInk() {
  const pending = current ? pathLen(current) : 0;
  ui.inkBar.style.width = `${Math.max(0, (level.ink - inkUsed - pending) / level.ink) * 100}%`;
}

function renderStart() {
  ui.levels.innerHTML = LEVELS.map((l, i) => {
    const s = stars[i] || 0;
    const open = unlocked(i);
    return `<button data-level="${i}" ${open ? "" : "disabled"} class="${i === firstUnsolved() ? "next" : ""}" aria-label="Level ${i + 1}, ${l.name}${s ? `, ${s} stars` : ""}">${i + 1}<small>${"★".repeat(s)}</small></button>`;
  }).join("");
  ui.levels.querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.addEventListener("click", () => play(Number(b.dataset.level))));
  const total = stars.reduce((a, b) => a + (b || 0), 0);
  ui.startBest.textContent = total ? `${total} of ${LEVELS.length * 3} stars so far` : "";
}

function showToast(html: string, secs = 1.2) {
  ui.toast.innerHTML = html;
  ui.toast.classList.add("show");
  toastTimer = secs;
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

canvas.addEventListener("pointerdown", (e) => {
  if (state !== "drawing") return;
  if (inkLeft() <= 1) { showToast("Out of ink. Undo or Clear", 1.2); return; }
  current = [];
  addPoint(toWorld(e.clientX, e.clientY));
  canvas.setPointerCapture?.(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => { if (current) addPoint(toWorld(e.clientX, e.clientY)); });
canvas.addEventListener("pointerup", finishLine);
canvas.addEventListener("pointercancel", finishLine);

window.addEventListener("keydown", (e) => {
  if ((e.key === "z" || e.key === "Z") && (e.ctrlKey || e.metaKey)) { e.preventDefault(); undo(); }
  if (e.key === "Enter" && document.activeElement === document.body && (state === "drawing" || state === "running")) { e.preventDefault(); go(); }
  if (e.key === "p" || e.key === "P" || e.key === "Escape") { if (state === "paused") resume(); else pause(); }
});
document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
window.addEventListener("blur", pause);
window.addEventListener("resize", layout);

Events.on(engine, "collisionStart", (ev) => {
  for (const pair of ev.pairs) {
    if (!ball || (pair.bodyA !== ball && pair.bodyB !== ball)) continue;
    sfx.bounce(ball.speed);
  }
});

ui.go.addEventListener("click", () => { go(); renderHud(); });
ui.undo.addEventListener("click", undo);
ui.clear.addEventListener("click", clearLines);
$("btn-start").addEventListener("click", () => play(firstUnsolved()));
$("btn-pause").addEventListener("click", pause);
$("btn-resume").addEventListener("click", resume);
$("btn-restart").addEventListener("click", () => { show(ui.pauseScreen, false); loadLevel(levelIndex); });
$("btn-end").addEventListener("click", endSession);
$("btn-pause-menu").addEventListener("click", goMenu);
ui.next.addEventListener("click", () => { if (levelIndex + 1 >= LEVELS.length) endSession(); else play(levelIndex + 1); });
$("btn-replay").addEventListener("click", () => play(levelIndex));
$("btn-levels").addEventListener("click", goMenu);
$("btn-again").addEventListener("click", () => play(firstUnsolved()));
$("btn-menu").addEventListener("click", goMenu);
ui.mute.addEventListener("click", () => { unlockAudio(); setMuted(!isMuted()); renderHud(); });

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

layout();
goMenu();
requestAnimationFrame(frame);

// Handy for automated checks
(window as unknown as { __game: object }).__game = {
  get state() { return state; },
  get level() { return levelIndex; },
  drawLine(pts: Pt[]) { if (state !== "drawing") return; current = []; for (const p of pts) addPoint(p); finishLine(); },
  go,
  play,
  get ball() { return ball ? [Math.round(ball.position.x), Math.round(ball.position.y), ball.isStatic] : null; },
};
