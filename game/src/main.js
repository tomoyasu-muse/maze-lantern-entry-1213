// Lantern Labyrinth — game state, input, movement, wisps and the run loop.
//
// You are a lantern-bearer crossing five procedurally generated stone
// mazes. Each level hides a brass key in a dead end; the marked EXIT gate
// stays barred until you hold it. The explored map (right panel) fills in
// as you walk, the run is timed and every step is counted, gems reward
// detours, and violet wisps hunt the corridors. Clear all five gates to
// escape. Keyboard (WASD/arrows, Shift sprint) or click-to-walk.

import {
  VIEW_W, VIEW_H, HUD_H, SIDE_W, TILE, LEVELS,
  PLAYER_SPEED, SPRINT_SPEED, PLAYER_RADIUS, EXPLORE_RADIUS, MAX_HEARTS,
} from './config.js';
import { generateMaze, findPath, openNeighbours, isSolidTile } from './maze.js';
import { drawGame } from './render.js';
import { ensureAudio, setMuted, isMuted, sfx, startAmbient } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = VIEW_W;
canvas.height = VIEW_H;

const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
const shotSeed = Number(params.get('seed') || 1213) >>> 0;

const state = {
  mode: 'title',
  animTime: 0,
  runSeed: shotName ? shotSeed : (Date.now() % 1000000000),
  levelIndex: 0,
  maze: null,
  explored: new Set(),
  player: { x: 1.5, y: 1.5, dir: -Math.PI / 2, moving: false, stepPhase: 0, invuln: 0 },
  cam: { x: 8, y: 8 },
  hearts: MAX_HEARTS,
  hasKey: false,
  gateOpen: false,
  gemsThisLevel: 0,
  gemsRun: 0,
  gemsRunTotal: LEVELS.reduce((sum, l) => sum + l.gems, 0),
  timeRun: 0,
  timeLevel: 0,
  steps: 0,
  score: 0,
  scoreAtLevelStart: 0,
  gemsAtLevelStart: 0,
  path: null,
  particles: [],
  message: null,
  muted: false,
  bestTime: null,
  lastLevelTime: 0,
  lastStars: 1,
  winStars: 1,
  lockedMsgAt: -10,
  wispWarnAt: -10,
  stepSoundAt: 0,
  dustAt: 0,
};

const keys = new Set();
let lastTimestamp = performance.now();

// ------------------------------------------------------------ level setup
function levelSeed(index) {
  return (state.runSeed + index * 7919) >>> 0;
}

function startLevel(index) {
  state.levelIndex = index;
  state.maze = generateMaze(levelSeed(index), LEVELS[index]);
  state.explored = new Set();
  state.hasKey = false;
  state.gateOpen = false;
  state.gemsThisLevel = 0;
  state.timeLevel = 0;
  state.path = null;
  state.particles = [];
  state.scoreAtLevelStart = state.score;
  state.gemsAtLevelStart = state.gemsRun;
  const { start } = state.maze;
  state.player.x = start.x * 2 + 1.5;
  state.player.y = start.y * 2 + 1.5;
  state.player.dir = -Math.PI / 2;
  state.player.invuln = 0;
  state.player.moving = false;
  exploreAround(start.x, start.y, EXPLORE_RADIUS);
  snapCamera();
}

function newRun(seed) {
  if (seed !== undefined) state.runSeed = seed >>> 0;
  state.hearts = MAX_HEARTS;
  state.gemsRun = 0;
  state.timeRun = 0;
  state.steps = 0;
  state.score = 0;
  startLevel(0);
  state.mode = 'playing';
  setMessage(`Level 1 — ${LEVELS[0].name}. Find the brass key!`, 3.6);
}

function restartLevel() {
  state.score = state.scoreAtLevelStart;
  state.gemsRun = state.gemsAtLevelStart;
  state.hearts = Math.max(state.hearts, 1);
  startLevel(state.levelIndex);
  state.mode = 'playing';
  setMessage(`${LEVELS[state.levelIndex].name} — again. The key is still out there.`, 3);
}

function setMessage(text, seconds = 3) {
  state.message = { text, until: state.animTime + seconds };
}

function exploreAround(cx, cy, radius) {
  const { cols, rows } = state.maze;
  const r = Math.ceil(radius);
  for (let y = Math.max(0, cy - r); y <= Math.min(rows - 1, cy + r); y++) {
    for (let x = Math.max(0, cx - r); x <= Math.min(cols - 1, cx + r); x++) {
      if (Math.hypot(x - cx, y - cy) <= radius + 0.4) state.explored.add(y * cols + x);
    }
  }
}

function playerCell() {
  return {
    x: Math.min(state.maze.cols - 1, Math.max(0, Math.floor(state.player.x / 2))),
    y: Math.min(state.maze.rows - 1, Math.max(0, Math.floor(state.player.y / 2))),
  };
}

function snapCamera() {
  state.cam.x = state.player.x;
  state.cam.y = state.player.y;
  clampCamera();
}

function clampCamera() {
  const vwTiles = (VIEW_W - SIDE_W) / TILE;
  const vhTiles = (VIEW_H - HUD_H) / TILE;
  const { tileW, tileH } = state.maze;
  state.cam.x = tileW <= vwTiles
    ? tileW / 2
    : Math.min(tileW - vwTiles / 2 + 0.6, Math.max(vwTiles / 2 - 0.6, state.cam.x));
  state.cam.y = tileH <= vhTiles
    ? tileH / 2
    : Math.min(tileH - vhTiles / 2 + 0.6, Math.max(vhTiles / 2 - 0.6, state.cam.y));
}

// ---------------------------------------------------------------- movement
function collides(x, y) {
  const r = PLAYER_RADIUS;
  const tx0 = Math.floor(x - r), tx1 = Math.floor(x + r);
  const ty0 = Math.floor(y - r), ty1 = Math.floor(y + r);
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      if (!isSolidTile(state.maze, tx, ty)) continue;
      const nearestX = Math.max(tx, Math.min(tx + 1, x));
      const nearestY = Math.max(ty, Math.min(ty + 1, y));
      if (Math.hypot(x - nearestX, y - nearestY) < r) return true;
    }
  }
  return false;
}

function movePlayer(dx, dy, dt, speed) {
  const len = Math.hypot(dx, dy);
  if (len < 0.001) { state.player.moving = false; return 0; }
  const vx = (dx / len) * speed * dt;
  const vy = (dy / len) * speed * dt;
  const p = state.player;
  const beforeX = p.x, beforeY = p.y;
  if (!collides(p.x + vx, p.y)) p.x += vx;
  else if (Math.abs(vx) > 0.001 && state.animTime - state.lockedMsgAt > 0.4) sfx.bump();
  if (!collides(p.x, p.y + vy)) p.y += vy;
  const moved = Math.hypot(p.x - beforeX, p.y - beforeY);
  p.moving = moved > 0.0005;
  if (p.moving) {
    p.dir = Math.atan2(dy, dx);
    p.stepPhase += moved * 5.2;
    state.steps += moved;               // one step counted per tile walked
    if (state.steps - state.stepSoundAt > 0.62) {
      state.stepSoundAt = state.steps;
      sfx.step();
    }
  }
  return moved;
}

function updatePlayer(dt) {
  let dx = 0, dy = 0;
  if (keys.has('arrowleft') || keys.has('a')) dx -= 1;
  if (keys.has('arrowright') || keys.has('d')) dx += 1;
  if (keys.has('arrowup') || keys.has('w')) dy -= 1;
  if (keys.has('arrowdown') || keys.has('s')) dy += 1;
  const sprint = keys.has('shift');
  const speed = sprint ? SPRINT_SPEED : PLAYER_SPEED;

  if (dx !== 0 || dy !== 0) {
    state.path = null;
    movePlayer(dx, dy, dt, speed);
    return;
  }
  if (state.path && state.path.length) {
    const target = state.path[0];
    const tx = target.x * 2 + 1.5, ty = target.y * 2 + 1.5;
    const ddx = tx - state.player.x, ddy = ty - state.player.y;
    if (Math.hypot(ddx, ddy) < 0.09) {
      state.path.shift();
      if (!state.path.length) state.path = null;
    } else {
      movePlayer(ddx, ddy, dt, speed);
    }
    return;
  }
  state.player.moving = false;
}

// ------------------------------------------------------------------- wisps
function updateWisps(dt) {
  const pc = playerCell();
  for (const wisp of state.maze.wisps) {
    if (wisp.wait > 0) { wisp.wait -= dt; continue; }
    const tx = wisp.tx * 2 + 1.5, ty = wisp.ty * 2 + 1.5;
    const dx = tx - wisp.px, dy = ty - wisp.py;
    const dist = Math.hypot(dx, dy);
    const step = wisp.speed * 2 * dt;   // speed is cells/sec, positions are tiles
    if (dist <= step) {
      wisp.px = tx; wisp.py = ty;
      wisp.x = wisp.tx; wisp.y = wisp.ty;
      chooseWispTarget(wisp, pc);
    } else {
      wisp.px += (dx / dist) * step;
      wisp.py += (dy / dist) * step;
    }
    // warning shimmer when a wisp closes in
    const pd = Math.hypot(wisp.px - state.player.x, wisp.py - state.player.y);
    if (pd < 4.2 && pd > 1.2 && state.animTime - state.wispWarnAt > 4) {
      state.wispWarnAt = state.animTime;
      sfx.wispNear();
    }
    if (pd < 0.66) hurtPlayer(wisp.px, wisp.py, 'A wisp snuffed at your lantern!');
  }
}

function chooseWispTarget(wisp, pc) {
  const { cells, cols, rows } = state.maze;
  const neighbours = openNeighbours(cells, cols, rows, wisp.x, wisp.y);
  if (!neighbours.length) { wisp.wait = 0.5; return; }
  const distToPlayer = Math.abs(pc.x - wisp.x) + Math.abs(pc.y - wisp.y);
  let next = null;
  if (distToPlayer <= 8 && Math.random() < 0.62) {
    const path = findPath(cells, cols, rows, { x: wisp.x, y: wisp.y }, pc);
    if (path && path.length > 1) next = path[1];
  }
  if (!next) {
    const forward = neighbours.filter((n) => !(n.x === wisp.prevX && n.y === wisp.prevY));
    const pool = forward.length ? forward : neighbours;
    next = pool[Math.floor(Math.random() * pool.length)];
  }
  wisp.prevX = wisp.x; wisp.prevY = wisp.y;
  wisp.tx = next.x; wisp.ty = next.y;
  if (Math.random() < 0.16) wisp.wait = 0.35 + Math.random() * 0.6;
}

// ------------------------------------------------------------------ damage
function burst(x, y, color, count = 16, speed = 2.4) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = (0.3 + Math.random() * 0.7) * speed;
    state.particles.push({
      x, y,
      vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.5,
      life: 0.55 + Math.random() * 0.5,
      maxLife: 1.05,
      size: 2.6 + Math.random() * 2.6,
      color,
    });
  }
}

function hurtPlayer(fromX, fromY, message) {
  const p = state.player;
  if (p.invuln > 0 || state.mode !== 'playing') return;
  state.hearts -= 1;
  p.invuln = 2;
  sfx.hurt();
  burst(p.x, p.y, '#ff8f8f', 18, 3);
  const ang = Math.atan2(p.y - fromY, p.x - fromX);
  const kx = p.x + Math.cos(ang) * 0.85, ky = p.y + Math.sin(ang) * 0.85;
  if (!collides(kx, ky)) { p.x = kx; p.y = ky; }
  state.path = null;
  if (state.hearts <= 0) {
    // The lantern gutters out: relight at the start, clock keeps running.
    state.hearts = MAX_HEARTS;
    state.timeRun += 15;
    state.timeLevel += 15;
    state.score = Math.max(0, state.score - 200);
    p.x = state.maze.start.x * 2 + 1.5;
    p.y = state.maze.start.y * 2 + 1.5;
    p.invuln = 2.5;
    snapCamera();
    setMessage('Your lantern went out! Relit at the start — +15s penalty.', 3.6);
  } else {
    setMessage(`${message} ${state.hearts} ${state.hearts === 1 ? 'heart' : 'hearts'} left.`, 2.6);
  }
}

// ----------------------------------------------------------------- pickups
function updatePickups() {
  const p = state.player;
  const { maze } = state;
  if (!state.hasKey) {
    const kx = maze.key.x * 2 + 1.5, ky = maze.key.y * 2 + 1.5;
    if (Math.hypot(p.x - kx, p.y - ky) < 0.72) {
      state.hasKey = true;
      state.gateOpen = true;
      state.score += 250;
      sfx.key();
      setTimeout(() => sfx.gate(), 260);
      burst(kx, ky, '#ffe08a', 26, 3);
      setMessage('Brass key found — the EXIT gate grinds open! Follow the beacon.', 3.8);
    }
  }
  for (const gem of maze.gems) {
    if (gem.taken) continue;
    const gx = gem.x * 2 + 1.5, gy = gem.y * 2 + 1.5;
    if (Math.hypot(p.x - gx, p.y - gy) < 0.66) {
      gem.taken = true;
      state.gemsThisLevel += 1;
      state.gemsRun += 1;
      state.score += 100;
      sfx.gem(state.gemsRun);
      burst(gx, gy, '#7ef0da', 14, 2.2);
      setMessage(`Gem collected (${state.gemsThisLevel}/${maze.gems.length}) — +100`, 1.8);
    }
  }
  // spikes
  const pc = playerCell();
  for (const spike of maze.spikes) {
    if (spike.x !== pc.x || spike.y !== pc.y) continue;
    const raised = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(state.animTime * 1.7 + spike.phase));
    if (raised > 0.84) hurtPlayer(spike.x * 2 + 1.5, spike.y * 2 + 1.5, 'Spike plate!');
  }
  // exit
  if (pc.x === maze.exit.x && pc.y === maze.exit.y) {
    if (state.gateOpen) completeLevel();
    else if (state.animTime - state.lockedMsgAt > 2.4) {
      state.lockedMsgAt = state.animTime;
      sfx.locked();
      setMessage('The EXIT gate is barred. You need the brass key first!', 2.8);
    }
  }
}

function completeLevel() {
  const level = LEVELS[state.levelIndex];
  state.lastLevelTime = state.timeLevel;
  const timeBonus = Math.max(0, Math.round((level.par - state.timeLevel) * 5));
  const gemBonus = state.gemsThisLevel === state.maze.gems.length ? 300 : 0;
  state.score += 500 + timeBonus + gemBonus;
  state.lastStars = 1
    + (state.timeLevel <= level.par ? 1 : 0)
    + (state.gemsThisLevel >= Math.ceil(state.maze.gems.length * 0.6) ? 1 : 0);
  burst(state.player.x, state.player.y, '#8dffb0', 40, 3.6);
  if (state.levelIndex >= LEVELS.length - 1) {
    state.mode = 'win';
    const totalPar = LEVELS.reduce((s, l) => s + l.par, 0);
    state.winStars = 1
      + (state.timeRun <= totalPar ? 1 : 0)
      + (state.gemsRun >= state.gemsRunTotal * 0.6 ? 1 : 0);
    if (!state.bestTime || state.timeRun < state.bestTime) state.bestTime = state.timeRun;
    sfx.win();
  } else {
    state.mode = 'levelclear';
    sfx.levelClear();
  }
  state.path = null;
}

function nextLevel() {
  const index = state.levelIndex + 1;
  startLevel(index);
  state.mode = 'playing';
  setMessage(`Level ${index + 1} — ${LEVELS[index].name}. Find the brass key!`, 3.6);
  sfx.ui();
}

// -------------------------------------------------------------------- loop
function update(dt) {
  if (state.mode !== 'playing') return;
  state.timeRun += dt;
  state.timeLevel += dt;
  if (state.player.invuln > 0) state.player.invuln -= dt;
  updatePlayer(dt);
  updateWisps(dt);
  if (state.mode !== 'playing') return;   // a wisp may have ended the level
  updatePickups();
  const pc = playerCell();
  exploreAround(pc.x, pc.y, EXPLORE_RADIUS);
  // camera eases after the player
  const k = 1 - Math.exp(-dt * 7);
  state.cam.x += (state.player.x - state.cam.x) * k;
  state.cam.y += (state.player.y - state.cam.y) * k;
  clampCamera();
  // drifting dust in the lantern light
  if (state.animTime - state.dustAt > 0.14) {
    state.dustAt = state.animTime;
    state.particles.push({
      x: state.player.x + (Math.random() - 0.5) * 5,
      y: state.player.y + (Math.random() - 0.5) * 5,
      vx: (Math.random() - 0.5) * 0.22, vy: -0.12 - Math.random() * 0.2,
      life: 1.6, maxLife: 1.6, size: 1.5, color: '#ffe2a8',
    });
  }
}

function updateParticles(dt) {
  for (const pt of state.particles) {
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy += (pt.color === '#ffe2a8' ? 0 : 2.6) * dt;
    pt.life -= dt;
  }
  state.particles = state.particles.filter((pt) => pt.life > 0);
}

function frame(now) {
  const dt = Math.min(0.05, (now - lastTimestamp) / 1000);
  lastTimestamp = now;
  if (!shotName) {
    state.animTime += dt;
    update(dt);
    updateParticles(dt);
  }
  drawGame(ctx, state);
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------- input
function primaryAction() {
  ensureAudio();
  startAmbient();
  if (state.mode === 'title') { newRun(); sfx.ui(); }
  else if (state.mode === 'levelclear') nextLevel();
  else if (state.mode === 'win') newRun((state.runSeed + 104729) >>> 0);
  else if (state.mode === 'paused') { state.mode = 'playing'; sfx.ui(); }
}

window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
  if (key === 'shift') keys.add('shift');
  else keys.add(key);
  if (event.repeat) return;
  ensureAudio();
  if (key === 'enter' || key === ' ') primaryAction();
  else if (key === 'p' || key === 'escape') {
    if (state.mode === 'playing') { state.mode = 'paused'; sfx.ui(); }
    else if (state.mode === 'paused') { state.mode = 'playing'; sfx.ui(); }
  } else if (key === 'r' && (state.mode === 'playing' || state.mode === 'paused')) {
    restartLevel();
  } else if (key === 'm') {
    state.muted = setMuted(!isMuted());
    if (!state.muted) sfx.ui();
  }
});
window.addEventListener('keyup', (event) => {
  const key = event.key.toLowerCase();
  keys.delete(key === 'shift' ? 'shift' : key);
});
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('pointerdown', (event) => {
  ensureAudio();
  startAmbient();
  const rect = canvas.getBoundingClientRect();
  const sx = (event.clientX - rect.left) * (VIEW_W / rect.width);
  const sy = (event.clientY - rect.top) * (VIEW_H / rect.height);
  if (state.mode !== 'playing') { primaryAction(); return; }
  if (sx >= VIEW_W - SIDE_W || sy < HUD_H) return;
  // screen -> tile -> cell, then walk the BFS route there
  const vw = VIEW_W - SIDE_W, vh = VIEW_H - HUD_H;
  const tileX = state.cam.x + (sx - vw / 2) / TILE;
  const tileY = state.cam.y + (sy - HUD_H - vh / 2) / TILE;
  const cell = {
    x: Math.min(state.maze.cols - 1, Math.max(0, Math.floor(tileX / 2))),
    y: Math.min(state.maze.rows - 1, Math.max(0, Math.floor(tileY / 2))),
  };
  const from = playerCell();
  const path = findPath(state.maze.cells, state.maze.cols, state.maze.rows, from, cell);
  if (path && path.length > 1) {
    state.path = path.slice(1);
    sfx.ui();
  }
});

// ------------------------------------------------------- screenshot scenes
// Deterministic staged scenes for shots.json (?shot=cover&seed=1213 etc.).
// Each one is the real game state, posed mid-run: explored map partly
// filled, timer and counters running, exit marked.
function poseOnSolution(fraction, exploreRadius) {
  const { solution, cols } = state.maze;
  const idx = Math.min(solution.length - 1, Math.floor(solution.length * fraction));
  for (let i = 0; i <= idx; i++) {
    exploreAround(solution[i].x, solution[i].y, exploreRadius);
  }
  const cell = solution[idx];
  state.player.x = cell.x * 2 + 1.5;
  state.player.y = cell.y * 2 + 1.5;
  const next = solution[Math.min(solution.length - 1, idx + 1)];
  state.player.dir = Math.atan2(next.y - cell.y, next.x - cell.x);
  state.player.moving = true;
  state.player.stepPhase = 2.2;
  snapCamera();
  return idx;
}

function placeWispNear(wisp, cell) {
  wisp.x = cell.x; wisp.y = cell.y;
  wisp.tx = cell.x; wisp.ty = cell.y;
  wisp.px = cell.x * 2 + 1.5; wisp.py = cell.y * 2 + 1.5;
  state.explored.add(cell.y * state.maze.cols + cell.x);
}

function setupShot(name) {
  state.animTime = 12.34;
  if (name === 'title') {
    startLevel(0);
    poseOnSolution(0.34, 2.6);
    state.player.x = state.maze.start.x * 2 + 1.5;
    state.player.y = state.maze.start.y * 2 + 1.5;
    state.cam.x = state.maze.tileW / 2;
    state.cam.y = state.maze.tileH / 2;
    clampCamera();
    state.mode = 'title';
    return;
  }
  if (name === 'cover') {
    state.score = 1150;
    startLevel(1);
    const idx = poseOnSolution(0.58, 3.1);
    state.hasKey = true;
    state.gateOpen = true;
    state.maze.gems.slice(0, 4).forEach((g) => { g.taken = true; });
    state.gemsThisLevel = 4;
    state.gemsRun = 9;
    state.timeRun = 83.4;
    state.timeLevel = 83.4;
    state.steps = 148;
    state.hearts = 3;
    const ahead = state.maze.solution[Math.min(state.maze.solution.length - 1, idx + 4)];
    if (state.maze.wisps[0]) placeWispNear(state.maze.wisps[0], ahead);
    setMessage('Brass key found — the EXIT gate is open! Follow the beacon.', 999);
    state.mode = 'playing';
    return;
  }
  if (name === 'deep') {
    state.score = 2875;
    startLevel(3);
    const idx = poseOnSolution(0.42, 2.6);
    state.maze.gems.slice(0, 5).forEach((g) => { g.taken = true; });
    state.gemsThisLevel = 5;
    state.gemsRun = 24;
    state.timeRun = 246.8;
    state.timeLevel = 71.2;
    state.steps = 402;
    state.hearts = 2;
    const ahead = state.maze.solution[Math.min(state.maze.solution.length - 1, idx + 3)];
    const behind = state.maze.solution[Math.max(0, idx - 4)];
    if (state.maze.wisps[0]) placeWispNear(state.maze.wisps[0], ahead);
    if (state.maze.wisps[1]) placeWispNear(state.maze.wisps[1], behind);
    setMessage('Level 4 — Wispwood Deep. The key glints somewhere in the dark…', 999);
    state.mode = 'playing';
    return;
  }
  if (name === 'win') {
    state.score = 6425;
    startLevel(4);
    poseOnSolution(1, 2.8);
    state.hasKey = true;
    state.gateOpen = true;
    state.maze.gems.slice(0, 11).forEach((g) => { g.taken = true; });
    state.gemsThisLevel = 11;
    state.gemsRun = 41;
    state.timeRun = 512.6;
    state.timeLevel = 188.4;
    state.steps = 913;
    state.hearts = 2;
    state.winStars = 3;
    state.bestTime = 512.6;
    state.mode = 'win';
    return;
  }
  startLevel(0);
  state.mode = 'playing';
}

// --------------------------------------------------------------------- boot
if (shotName) {
  setupShot(shotName);
} else {
  startLevel(0);
  poseOnSolution(0.3, 2.6);
  state.player.x = state.maze.start.x * 2 + 1.5;
  state.player.y = state.maze.start.y * 2 + 1.5;
  state.cam.x = state.maze.tileW / 2;
  state.cam.y = state.maze.tileH / 2;
  clampCamera();
  state.mode = 'title';
}
window.__labyrinth = { state, newRun, startLevel, restartLevel, LEVELS };
requestAnimationFrame(frame);
