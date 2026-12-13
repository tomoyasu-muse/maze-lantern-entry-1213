// All drawing for Lantern Labyrinth: the lantern-lit maze view, the
// explored map panel that fills in as you walk, the timed/counted HUD,
// and the title / pause / clear / win overlays. Pure canvas, no images.

import {
  VIEW_W, VIEW_H, HUD_H, SIDE_W, TILE, LEVELS, LANTERN_RADIUS, PALETTE,
} from './config.js';
import { isSolidTile } from './maze.js';
import { tileHash } from './random.js';

const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = '"Segoe UI", system-ui, -apple-system, sans-serif';
const MONO = '"Cascadia Mono", Consolas, "SF Mono", monospace';
const GEM_COLORS = ['#3fd9c0', '#ff7eb6', '#b18cff', '#ffb84d'];

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx, str, x, y, { font = `16px ${SANS}`, color = PALETTE.text, align = 'left', baseline = 'middle' } = {}) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(str, x, y);
}

const torchCache = new WeakMap();
function torchesFor(maze) {
  let list = torchCache.get(maze);
  if (list) return list;
  list = [];
  for (let ty = 1; ty < maze.tileH - 1; ty++) {
    for (let tx = 1; tx < maze.tileW - 1; tx++) {
      if (!isSolidTile(maze, tx, ty)) continue;
      if (isSolidTile(maze, tx, ty + 1)) continue;      // needs floor below
      if (tileHash(tx, ty, 77) > 0.055) continue;
      if (list.some((t) => Math.abs(t.tx - tx) + Math.abs(t.ty - ty) < 7)) continue;
      list.push({ tx, ty, phase: tileHash(tx, ty, 78) * Math.PI * 2 });
    }
  }
  torchCache.set(maze, list);
  return list;
}

export function drawGame(ctx, state) {
  const t = state.animTime;
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  const bg = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  bg.addColorStop(0, '#0d1226');
  bg.addColorStop(1, '#070a16');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  drawMazeView(ctx, state, t);
  drawSidebar(ctx, state, t);
  drawHud(ctx, state, t);

  if (state.message && state.mode === 'playing') drawMessage(ctx, state);
  if (state.mode === 'title') drawTitle(ctx, state, t);
  if (state.mode === 'paused') drawPaused(ctx, state);
  if (state.mode === 'levelclear') drawLevelClear(ctx, state, t);
  if (state.mode === 'win') drawWin(ctx, state, t);
}

// ---------------------------------------------------------------- maze view
function drawMazeView(ctx, state, t) {
  const { maze, player } = state;
  const vx = 0, vy = HUD_H, vw = VIEW_W - SIDE_W, vh = VIEW_H - HUD_H;
  ctx.save();
  ctx.beginPath();
  ctx.rect(vx, vy, vw, vh);
  ctx.clip();

  const camX = state.cam.x, camY = state.cam.y;   // tile coords at centre
  const toScreenX = (tx) => vx + vw / 2 + (tx - camX) * TILE;
  const toScreenY = (ty) => vy + vh / 2 + (ty - camY) * TILE;

  // void beyond the maze walls
  ctx.fillStyle = '#05070f';
  ctx.fillRect(vx, vy, vw, vh);

  const tx0 = Math.max(0, Math.floor(camX - vw / 2 / TILE) - 1);
  const tx1 = Math.min(maze.tileW - 1, Math.ceil(camX + vw / 2 / TILE) + 1);
  const ty0 = Math.max(0, Math.floor(camY - vh / 2 / TILE) - 1);
  const ty1 = Math.min(maze.tileH - 1, Math.ceil(camY + vh / 2 / TILE) + 1);

  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const sx = toScreenX(tx), sy = toScreenY(ty);
      const solid = isSolidTile(maze, tx, ty);
      if (solid) drawWallTile(ctx, tx, ty, sx, sy);
      else drawFloorTile(ctx, state, tx, ty, sx, sy);
      // fog: bright inside the lantern, dim where explored, dark beyond
      const dx = tx + 0.5 - player.x, dy = ty + 0.5 - player.y;
      const dist = Math.hypot(dx, dy);
      const light = Math.max(0, Math.min(1, 1.15 - dist / LANTERN_RADIUS));
      const cx = Math.min(maze.cols - 1, Math.floor(tx / 2));
      const cy = Math.min(maze.rows - 1, Math.floor(ty / 2));
      const explored = state.explored.has(cy * maze.cols + cx);
      const alpha = explored ? 0.40 * (1 - light) : 0.80 * (1 - light * light);
      if (alpha > 0.01) {
        ctx.fillStyle = `rgba(3,5,14,${alpha.toFixed(3)})`;
        ctx.fillRect(sx, sy, TILE + 1, TILE + 1);
      }
    }
  }

  drawSpikes(ctx, state, t, toScreenX, toScreenY);
  drawExitGate(ctx, state, t, toScreenX, toScreenY);
  if (!state.hasKey) drawKeyItem(ctx, state, t, toScreenX, toScreenY);
  drawGems(ctx, state, t, toScreenX, toScreenY);
  drawTorches(ctx, state, t, toScreenX, toScreenY);
  if (state.path && state.path.length > 1) drawPath(ctx, state, t, toScreenX, toScreenY);
  for (const wisp of maze.wisps) drawWisp(ctx, state, wisp, t, toScreenX, toScreenY);
  drawPlayer(ctx, state, t, toScreenX, toScreenY);
  drawParticles(ctx, state, toScreenX, toScreenY);

  // lantern glow (additive) + exit beacon shimmer through the dark
  ctx.globalCompositeOperation = 'lighter';
  const px = toScreenX(player.x), py = toScreenY(player.y);
  const flicker = 1 + Math.sin(t * 9.3) * 0.02 + Math.sin(t * 23.7) * 0.015;
  const glow = ctx.createRadialGradient(px, py, 10, px, py, TILE * LANTERN_RADIUS * flicker);
  glow.addColorStop(0, 'rgba(255,196,92,0.40)');
  glow.addColorStop(0.45, 'rgba(255,170,70,0.17)');
  glow.addColorStop(1, 'rgba(255,150,50,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(vx, vy, vw, vh);
  ctx.globalCompositeOperation = 'source-over';

  // vignette
  const vig = ctx.createRadialGradient(vx + vw / 2, vy + vh / 2, vh * 0.42, vx + vw / 2, vy + vh / 2, vh * 0.95);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = vig;
  ctx.fillRect(vx, vy, vw, vh);

  drawEdgeMarker(ctx, state, t, vx, vy, vw, vh, toScreenX, toScreenY);
  ctx.restore();

  // frame
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.lineWidth = 2;
  ctx.strokeRect(vx + 1, vy + 1, vw - 2, vh - 2);
}

function drawFloorTile(ctx, state, tx, ty, sx, sy) {
  const h = tileHash(tx, ty, 3);
  const checker = ((tx >> 1) + (ty >> 1)) % 2 === 0;
  const base = checker ? [101, 92, 80] : [88, 79, 69];
  const lift = Math.floor(h * 14);
  ctx.fillStyle = `rgb(${base[0] + lift},${base[1] + lift},${base[2] + lift + 4})`;
  ctx.fillRect(sx, sy, TILE + 1, TILE + 1);
  // cobble inset
  ctx.strokeStyle = 'rgba(10,13,26,0.55)';
  ctx.lineWidth = 1.5;
  rr(ctx, sx + 3, sy + 3, TILE - 6, TILE - 6, 7);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(190,205,255,0.07)';
  rr(ctx, sx + 4.5, sy + 4.5, TILE - 9, TILE - 9, 6);
  ctx.stroke();
  // grit speckles
  ctx.fillStyle = 'rgba(200,212,255,0.10)';
  for (let i = 0; i < 3; i++) {
    const gx = sx + 6 + tileHash(tx, ty, 10 + i) * (TILE - 12);
    const gy = sy + 6 + tileHash(tx, ty, 20 + i) * (TILE - 12);
    ctx.fillRect(gx, gy, 2, 2);
  }
  // start rune
  const { maze } = state;
  if (tx === maze.start.x * 2 + 1 && ty === maze.start.y * 2 + 1) {
    ctx.strokeStyle = 'rgba(242,193,78,0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx + TILE / 2, sy + TILE / 2, TILE * 0.32, 0, Math.PI * 2);
    ctx.stroke();
    text(ctx, 'START', sx + TILE / 2, sy + TILE / 2, {
      font: `bold 9px ${SANS}`, color: 'rgba(255,224,138,0.9)', align: 'center',
    });
  }
}

function drawWallTile(ctx, tx, ty, sx, sy) {
  const h = tileHash(tx, ty, 5);
  const top = [92 + h * 24, 108 + h * 22, 156 + h * 24];
  const grad = ctx.createLinearGradient(sx, sy, sx, sy + TILE);
  grad.addColorStop(0, `rgb(${top[0] | 0},${top[1] | 0},${top[2] | 0})`);
  grad.addColorStop(0.28, `rgb(${(top[0] * 0.72) | 0},${(top[1] * 0.72) | 0},${(top[2] * 0.78) | 0})`);
  grad.addColorStop(1, `rgb(${(top[0] * 0.42) | 0},${(top[1] * 0.44) | 0},${(top[2] * 0.52) | 0})`);
  ctx.fillStyle = grad;
  ctx.fillRect(sx, sy, TILE + 1, TILE + 1);
  // lit cap + shadowed foot give the wall height
  ctx.fillStyle = 'rgba(225,235,255,0.20)';
  ctx.fillRect(sx, sy, TILE + 1, 5);
  ctx.fillStyle = 'rgba(4,6,14,0.45)';
  ctx.fillRect(sx, sy + TILE - 6, TILE + 1, 7);
  // brick seams
  ctx.strokeStyle = 'rgba(12,16,32,0.5)';
  ctx.lineWidth = 1.4;
  const seamY = sy + TILE * (0.38 + h * 0.24);
  ctx.beginPath();
  ctx.moveTo(sx, seamY); ctx.lineTo(sx + TILE, seamY);
  const seamX = sx + TILE * (0.25 + tileHash(tx, ty, 6) * 0.5);
  ctx.moveTo(seamX, sy + 5); ctx.lineTo(seamX, seamY);
  ctx.moveTo(seamX + TILE * 0.4 > sx + TILE ? seamX - TILE * 0.4 : seamX + TILE * 0.4, seamY);
  ctx.lineTo(seamX + TILE * 0.4 > sx + TILE ? seamX - TILE * 0.4 : seamX + TILE * 0.4, sy + TILE - 6);
  ctx.stroke();
  // moss creeping over some stones
  if (tileHash(tx, ty, 8) < 0.34) {
    ctx.fillStyle = 'rgba(74,160,96,0.35)';
    for (let i = 0; i < 4; i++) {
      const mx = sx + tileHash(tx, ty, 30 + i) * TILE;
      const my = sy + tileHash(tx, ty, 40 + i) * TILE * 0.7;
      ctx.beginPath();
      ctx.arc(mx, my, 3 + tileHash(tx, ty, 50 + i) * 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function cellExplored(state, cx, cy) {
  return state.explored.has(cy * state.maze.cols + cx);
}

function drawSpikes(ctx, state, t, toX, toY) {
  for (const spike of state.maze.spikes) {
    if (!cellExplored(state, spike.x, spike.y)) continue;
    const cx = toX(spike.x * 2 + 1.5), cy = toY(spike.y * 2 + 1.5);
    const raised = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.7 + spike.phase));
    ctx.fillStyle = '#232a44';
    rr(ctx, cx - TILE * 0.42, cy - TILE * 0.42, TILE * 0.84, TILE * 0.84, 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,107,107,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#c9d4f2';
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const bx = cx + i * TILE * 0.26, by = cy + j * TILE * 0.26;
        const hgt = TILE * 0.30 * raised;
        ctx.beginPath();
        ctx.moveTo(bx - 5, by + 4);
        ctx.lineTo(bx, by + 4 - hgt);
        ctx.lineTo(bx + 5, by + 4);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}

function drawExitGate(ctx, state, t, toX, toY) {
  const { maze } = state;
  const cx = toX(maze.exit.x * 2 + 1.5);
  const cy = toY(maze.exit.y * 2 + 1.5);
  const open = state.gateOpen;
  const pulse = 0.5 + 0.5 * Math.sin(t * 2.6);

  // beacon column so the way out reads through the dark
  const beacon = ctx.createLinearGradient(cx, cy - TILE * 3.4, cx, cy);
  beacon.addColorStop(0, 'rgba(87,227,137,0)');
  beacon.addColorStop(1, `rgba(87,227,137,${open ? 0.30 + pulse * 0.14 : 0.13})`);
  ctx.fillStyle = beacon;
  ctx.fillRect(cx - TILE * 0.34, cy - TILE * 3.4, TILE * 0.68, TILE * 3.4);

  // stone arch
  ctx.fillStyle = '#7c88ad';
  rr(ctx, cx - TILE * 0.52, cy - TILE * 0.78, TILE * 0.20, TILE * 1.28, 4); ctx.fill();
  rr(ctx, cx + TILE * 0.32, cy - TILE * 0.78, TILE * 0.20, TILE * 1.28, 4); ctx.fill();
  rr(ctx, cx - TILE * 0.58, cy - TILE * 0.92, TILE * 1.16, TILE * 0.26, 5); ctx.fill();
  ctx.fillStyle = 'rgba(230,238,255,0.35)';
  ctx.fillRect(cx - TILE * 0.58, cy - TILE * 0.92, TILE * 1.16, 4);

  // doorway: green light when open, barred dark when locked
  const doorGrad = ctx.createLinearGradient(cx, cy - TILE * 0.66, cx, cy + TILE * 0.5);
  if (open) {
    doorGrad.addColorStop(0, '#c9ffd9');
    doorGrad.addColorStop(0.55, '#57e389');
    doorGrad.addColorStop(1, '#1d7a44');
  } else {
    doorGrad.addColorStop(0, '#1a2138');
    doorGrad.addColorStop(1, '#0a0e1e');
  }
  ctx.fillStyle = doorGrad;
  rr(ctx, cx - TILE * 0.32, cy - TILE * 0.66, TILE * 0.64, TILE * 1.16, 8);
  ctx.fill();
  if (!open) {
    ctx.strokeStyle = '#aebadd';
    ctx.lineWidth = 3.4;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + i * TILE * 0.19, cy - TILE * 0.62);
      ctx.lineTo(cx + i * TILE * 0.19, cy + TILE * 0.46);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - TILE * 0.32, cy - TILE * 0.08);
    ctx.lineTo(cx + TILE * 0.32, cy - TILE * 0.08);
    ctx.stroke();
    drawPadlock(ctx, cx, cy + TILE * 0.08, 1);
  } else {
    // light spilling onto the floor + rising motes
    ctx.fillStyle = `rgba(120,255,170,${0.16 + pulse * 0.08})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy + TILE * 0.52, TILE * 0.62, TILE * 0.20, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // EXIT sign
  ctx.fillStyle = open ? '#14532d' : '#232a44';
  rr(ctx, cx - 30, cy - TILE * 1.28, 60, 22, 6);
  ctx.fill();
  ctx.strokeStyle = open ? PALETTE.exitGreen : '#5a6a94';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  text(ctx, 'EXIT', cx, cy - TILE * 1.28 + 11.5, {
    font: `bold 14px ${SANS}`, color: open ? '#b8ffd2' : '#c7d2f2', align: 'center',
  });
}

function drawPadlock(ctx, cx, cy, scale) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, -4, 6, Math.PI, 0);
  ctx.stroke();
  ctx.fillStyle = PALETTE.gold;
  rr(ctx, -8, -4, 16, 13, 3);
  ctx.fill();
  ctx.fillStyle = '#5c430c';
  ctx.beginPath();
  ctx.arc(0, 1.5, 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(-1.3, 1.5, 2.6, 4.5);
  ctx.restore();
}

function drawKeyShape(ctx, cx, cy, scale, angle = -0.5) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 4.4;
  ctx.beginPath();
  ctx.arc(-9, 0, 7, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-2.5, 0);
  ctx.lineTo(16, 0);
  ctx.stroke();
  ctx.lineWidth = 3.6;
  ctx.beginPath();
  ctx.moveTo(10, 0); ctx.lineTo(10, 7);
  ctx.moveTo(16, 0); ctx.lineTo(16, 9);
  ctx.stroke();
  ctx.restore();
}

function drawKeyItem(ctx, state, t, toX, toY) {
  const { maze } = state;
  if (!cellExplored(state, maze.key.x, maze.key.y)) return;
  const cx = toX(maze.key.x * 2 + 1.5);
  const cy = toY(maze.key.y * 2 + 1.5) + Math.sin(t * 2.4) * 4 - 4;
  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 44);
  glow.addColorStop(0, 'rgba(242,193,78,0.5)');
  glow.addColorStop(1, 'rgba(242,193,78,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(cx, cy, 44, 0, Math.PI * 2); ctx.fill();
  // pedestal ring
  ctx.strokeStyle = 'rgba(242,193,78,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 20, 20, 7, 0, 0, Math.PI * 2);
  ctx.stroke();
  drawKeyShape(ctx, cx, cy, 1.25, -0.5 + Math.sin(t * 1.8) * 0.12);
}

function drawGems(ctx, state, t, toX, toY) {
  for (const gem of state.maze.gems) {
    if (gem.taken || !cellExplored(state, gem.x, gem.y)) continue;
    const cx = toX(gem.x * 2 + 1.5);
    const cy = toY(gem.y * 2 + 1.5) + Math.sin(t * 2.8 + gem.x * 1.7 + gem.y) * 3;
    const color = GEM_COLORS[gem.hue % GEM_COLORS.length];
    const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, 26);
    glow.addColorStop(0, color + '66');
    glow.addColorStop(1, color + '00');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(cx, cy, 26, 0, Math.PI * 2); ctx.fill();
    // faceted diamond
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 13);
    ctx.lineTo(cx + 9, cy - 2);
    ctx.lineTo(cx, cy + 14);
    ctx.lineTo(cx - 9, cy - 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 13);
    ctx.lineTo(cx + 9, cy - 2);
    ctx.lineTo(cx - 9, cy - 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 9, cy - 2); ctx.lineTo(cx + 9, cy - 2);
    ctx.moveTo(cx, cy - 13); ctx.lineTo(cx, cy + 14);
    ctx.stroke();
  }
}

function drawTorches(ctx, state, t, toX, toY) {
  for (const torch of torchesFor(state.maze)) {
    const cx = Math.min(state.maze.cols - 1, Math.floor(torch.tx / 2));
    const cy = Math.min(state.maze.rows - 1, Math.floor(torch.ty / 2));
    if (!cellExplored(state, cx, cy)) continue;
    const sx = toX(torch.tx + 0.5), sy = toY(torch.ty + 0.85);
    const flick = Math.sin(t * 11 + torch.phase) * 0.16 + Math.sin(t * 23 + torch.phase * 2) * 0.08;
    const glow = ctx.createRadialGradient(sx, sy - 12, 2, sx, sy - 12, 62);
    glow.addColorStop(0, 'rgba(255,170,70,0.34)');
    glow.addColorStop(1, 'rgba(255,140,50,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(sx, sy - 12, 62, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3a2c1c';
    ctx.fillRect(sx - 2.5, sy - 8, 5, 14);
    ctx.fillStyle = '#ff9a3c';
    ctx.beginPath();
    ctx.ellipse(sx + flick * 4, sy - 15, 6.5, 11 + flick * 5, flick * 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd98a';
    ctx.beginPath();
    ctx.ellipse(sx + flick * 3, sy - 12, 3.4, 6.5 + flick * 3, flick * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPath(ctx, state, t, toX, toY) {
  ctx.strokeStyle = 'rgba(255,224,138,0.55)';
  ctx.lineWidth = 3;
  ctx.setLineDash([2, 9]);
  ctx.lineDashOffset = -t * 26;
  ctx.lineCap = 'round';
  ctx.beginPath();
  state.path.forEach((p, i) => {
    const sx = toX(p.x * 2 + 1.5), sy = toY(p.y * 2 + 1.5);
    if (i === 0) ctx.moveTo(toX(state.player.x), toY(state.player.y));
    else ctx.lineTo(sx, sy);
  });
  ctx.stroke();
  ctx.setLineDash([]);
  const end = state.path[state.path.length - 1];
  const ex = toX(end.x * 2 + 1.5), ey = toY(end.y * 2 + 1.5);
  ctx.strokeStyle = PALETTE.goldBright;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(ex, ey, 11 + Math.sin(t * 5) * 2.5, 0, Math.PI * 2);
  ctx.stroke();
}

function drawWisp(ctx, state, wisp, t, toX, toY) {
  const cx = Math.floor(wisp.px / 2), cy = Math.floor(wisp.py / 2);
  if (!cellExplored(state, cx, cy)) return;
  const sx = toX(wisp.px), sy = toY(wisp.py) + Math.sin(t * 3.1 + wisp.px) * 3.5;
  const glow = ctx.createRadialGradient(sx, sy, 2, sx, sy, 40);
  glow.addColorStop(0, 'rgba(177,140,255,0.55)');
  glow.addColorStop(1, 'rgba(140,90,255,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(sx, sy, 40, 0, Math.PI * 2); ctx.fill();
  // trailing tail
  ctx.fillStyle = 'rgba(150,110,255,0.5)';
  ctx.beginPath();
  ctx.moveTo(sx - 11, sy + 6);
  ctx.quadraticCurveTo(sx - 4 + Math.sin(t * 6 + wisp.py) * 5, sy + 26, sx, sy + 34);
  ctx.quadraticCurveTo(sx + 5 + Math.cos(t * 5.2 + wisp.px) * 5, sy + 24, sx + 11, sy + 6);
  ctx.closePath();
  ctx.fill();
  // body
  const body = ctx.createRadialGradient(sx - 4, sy - 6, 2, sx, sy, 17);
  body.addColorStop(0, '#e6dcff');
  body.addColorStop(0.55, '#a678ff');
  body.addColorStop(1, '#6a3df0');
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.arc(sx, sy, 15, 0, Math.PI * 2); ctx.fill();
  // eyes track the player
  const ang = Math.atan2(state.player.y - wisp.py, state.player.x - wisp.px);
  const ex = Math.cos(ang) * 3, ey = Math.sin(ang) * 2.4;
  ctx.fillStyle = '#1c1038';
  ctx.beginPath(); ctx.arc(sx - 5.5 + ex, sy - 2 + ey, 2.7, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(sx + 5.5 + ex, sy - 2 + ey, 2.7, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#1c1038';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(sx + ex, sy + 7 + ey, 3.6, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
}

function drawPlayer(ctx, state, t, toX, toY) {
  const p = state.player;
  if (p.invuln > 0 && Math.floor(t * 14) % 2 === 0 && state.mode === 'playing') return;
  const sx = toX(p.x), sy = toY(p.y);
  const bob = p.moving ? Math.abs(Math.sin(p.stepPhase)) * 3.2 : Math.sin(t * 2.2) * 1.1;
  const facing = Math.cos(p.dir) >= 0 ? 1 : -1;

  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + 17, 15, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(sx, sy - bob);
  ctx.scale(facing * 1.24, 1.24);
  // cloak
  const cloak = ctx.createLinearGradient(0, -20, 0, 20);
  cloak.addColorStop(0, '#2e7f86');
  cloak.addColorStop(1, '#17454f');
  ctx.fillStyle = cloak;
  ctx.beginPath();
  ctx.moveTo(0, -21);
  ctx.quadraticCurveTo(14, -16, 13, 2);
  ctx.quadraticCurveTo(14, 14, 17, 19);
  ctx.quadraticCurveTo(6, 15.5, 0, 19);
  ctx.quadraticCurveTo(-7, 15.5, -16, 19);
  ctx.quadraticCurveTo(-13, 10, -12.5, -2);
  ctx.quadraticCurveTo(-13, -16, 0, -21);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(140,240,225,0.35)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  // gold scarf
  ctx.fillStyle = PALETTE.gold;
  ctx.beginPath();
  ctx.ellipse(1, -8.5, 8.5, 3.6, 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-6, -7);
  ctx.quadraticCurveTo(-15 - (p.moving ? Math.sin(p.stepPhase) * 3 : 0), -1, -13, 7);
  ctx.quadraticCurveTo(-8, 5, -4.5, -3);
  ctx.closePath();
  ctx.fill();
  // hood + face
  ctx.fillStyle = '#256b73';
  ctx.beginPath(); ctx.arc(0.5, -15, 10.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f2c99a';
  ctx.beginPath(); ctx.arc(3, -13.5, 6.8, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#20303a';
  ctx.beginPath(); ctx.arc(5.6, -14.5, 1.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(1.2, -14.5, 1.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#20303a';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(3.6, -10.6, 2.4, Math.PI * 0.15, Math.PI * 0.8);
  ctx.stroke();
  // arm reaching to the lantern
  ctx.strokeStyle = '#1d5a63';
  ctx.lineWidth = 5.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(6, -4);
  ctx.lineTo(15, 3 + Math.sin(t * 2.6) * 1.4);
  ctx.stroke();
  ctx.restore();

  // lantern (unflipped, swings gently)
  const lx = sx + facing * 23, ly = sy - bob + 8 + Math.sin(t * 2.6) * 1.6;
  const lglow = ctx.createRadialGradient(lx, ly, 2, lx, ly, 34);
  lglow.addColorStop(0, 'rgba(255,210,110,0.75)');
  lglow.addColorStop(1, 'rgba(255,180,80,0)');
  ctx.fillStyle = lglow;
  ctx.beginPath(); ctx.arc(lx, ly, 34, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2b2118';
  rr(ctx, lx - 7.5, ly - 11, 15, 21, 3.5); ctx.fill();
  ctx.fillStyle = '#ffd98a';
  rr(ctx, lx - 5, ly - 8, 10, 15, 2); ctx.fill();
  ctx.fillStyle = '#ff9a3c';
  ctx.beginPath();
  ctx.ellipse(lx, ly + 0.5, 3, 5 + Math.sin(t * 12) * 0.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#2b2118';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(lx, ly - 13.5, 5.5, Math.PI, 0);
  ctx.stroke();
}

function drawParticles(ctx, state, toX, toY) {
  for (const pt of state.particles) {
    const a = Math.max(0, pt.life / pt.maxLife);
    ctx.fillStyle = pt.color;
    ctx.globalAlpha = a;
    ctx.beginPath();
    ctx.arc(toX(pt.x), toY(pt.y), pt.size * a + 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Green arrow at the viewport edge pointing to the exit gate. */
function drawEdgeMarker(ctx, state, t, vx, vy, vw, vh, toX, toY) {
  if (state.mode === 'title') return;
  const { maze, player } = state;
  const ex = toX(maze.exit.x * 2 + 1.5), ey = toY(maze.exit.y * 2 + 1.5);
  const margin = 46;
  if (ex > vx + margin && ex < vx + vw - margin && ey > vy + margin && ey < vy + vh - margin) return;
  const px = toX(player.x), py = toY(player.y);
  const ang = Math.atan2(ey - py, ex - px);
  const cx = vx + vw / 2, cy = vy + vh / 2;
  const rx = vw / 2 - margin, ry = vh / 2 - margin;
  const scale = Math.min(
    Math.abs(Math.cos(ang)) > 0.001 ? rx / Math.abs(Math.cos(ang)) : Infinity,
    Math.abs(Math.sin(ang)) > 0.001 ? ry / Math.abs(Math.sin(ang)) : Infinity,
  );
  const mx = cx + Math.cos(ang) * scale;
  const my = cy + Math.sin(ang) * scale;
  const pulse = 1 + Math.sin(t * 4) * 0.08;
  ctx.save();
  ctx.translate(mx, my);
  ctx.scale(pulse, pulse);
  ctx.fillStyle = 'rgba(10,26,18,0.88)';
  rr(ctx, -34, -17, 68, 34, 17);
  ctx.fill();
  ctx.strokeStyle = PALETTE.exitGreen;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.save();
  ctx.rotate(ang);
  ctx.fillStyle = PALETTE.exitGreen;
  ctx.beginPath();
  ctx.moveTo(24, 0); ctx.lineTo(10, -7); ctx.lineTo(10, 7);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  text(ctx, 'EXIT', -8, 0.5, { font: `bold 13px ${SANS}`, color: '#b8ffd2', align: 'center' });
  ctx.restore();
}

// ------------------------------------------------------------------- sidebar
function drawSidebar(ctx, state, t) {
  const x = VIEW_W - SIDE_W;
  const grad = ctx.createLinearGradient(x, 0, VIEW_W, 0);
  grad.addColorStop(0, '#121830');
  grad.addColorStop(1, '#0c1122');
  ctx.fillStyle = grad;
  ctx.fillRect(x, HUD_H, SIDE_W, VIEW_H - HUD_H);
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 1, HUD_H);
  ctx.lineTo(x + 1, VIEW_H);
  ctx.stroke();

  const pad = 20;
  let y = HUD_H + 16;
  text(ctx, 'EXPLORED MAP', x + pad, y + 8, { font: `bold 15px ${SANS}`, color: PALETTE.parchment });
  const pct = Math.round((state.explored.size / (state.maze.cols * state.maze.rows)) * 100);
  text(ctx, `${pct}%`, VIEW_W - pad, y + 8, { font: `bold 17px ${MONO}`, color: PALETTE.goldBright, align: 'right' });
  y += 30;
  // explored bar
  ctx.fillStyle = '#232c4c';
  rr(ctx, x + pad, y, SIDE_W - pad * 2, 8, 4); ctx.fill();
  ctx.fillStyle = PALETTE.teal;
  if (pct > 0) { rr(ctx, x + pad, y, (SIDE_W - pad * 2) * pct / 100, 8, 4); ctx.fill(); }
  y += 20;

  y = drawMinimap(ctx, state, t, x + pad, y, SIDE_W - pad * 2);
  y += 14;

  // objective
  ctx.fillStyle = 'rgba(28,36,64,0.85)';
  rr(ctx, x + pad, y, SIDE_W - pad * 2, 74, 10); ctx.fill();
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  text(ctx, 'OBJECTIVE', x + pad + 14, y + 17, { font: `bold 11px ${SANS}`, color: PALETTE.textDim });
  const rows = [
    { done: state.hasKey, label: state.hasKey ? 'Brass key in hand' : 'Find the brass key' },
    { done: state.gateOpen, label: state.gateOpen ? 'Gate open — reach the EXIT' : 'Unlock the exit gate' },
  ];
  rows.forEach((row, i) => {
    const ry = y + 38 + i * 21;
    ctx.strokeStyle = row.done ? PALETTE.exitGreen : '#5a6a94';
    ctx.lineWidth = 1.8;
    rr(ctx, x + pad + 14, ry - 7, 14, 14, 3);
    ctx.stroke();
    if (row.done) {
      ctx.strokeStyle = PALETTE.exitGreen;
      ctx.beginPath();
      ctx.moveTo(x + pad + 17, ry);
      ctx.lineTo(x + pad + 20.5, ry + 4);
      ctx.lineTo(x + pad + 26, ry - 4.5);
      ctx.stroke();
    }
    text(ctx, row.label, x + pad + 38, ry + 0.5, {
      font: `600 14.5px ${SANS}`, color: row.done ? '#b8ffd2' : PALETTE.text,
    });
  });
  y += 88;

  // compass to the current objective
  const target = state.hasKey ? state.maze.exit : state.maze.key;
  const pcx = Math.floor(state.player.x / 2), pcy = Math.floor(state.player.y / 2);
  const distCells = Math.abs(target.x - pcx) + Math.abs(target.y - pcy);
  const compX = x + pad + 34, compY = y + 36;
  ctx.fillStyle = '#1a2140';
  ctx.beginPath(); ctx.arc(compX, compY, 32, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  text(ctx, 'N', compX, compY - 23, { font: `bold 11px ${SANS}`, color: PALETTE.textDim, align: 'center' });
  const ang = Math.atan2(target.y - pcy, target.x - pcx);
  ctx.save();
  ctx.translate(compX, compY);
  ctx.rotate(ang);
  ctx.fillStyle = state.hasKey ? PALETTE.exitGreen : PALETTE.gold;
  ctx.beginPath();
  ctx.moveTo(24, 0); ctx.lineTo(4, -6.5); ctx.lineTo(8, 0); ctx.lineTo(4, 6.5);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = PALETTE.text;
  ctx.beginPath(); ctx.arc(compX, compY, 3.4, 0, Math.PI * 2); ctx.fill();
  text(ctx, state.hasKey ? 'To the exit gate' : 'To the brass key', compX + 46, compY - 11, {
    font: `600 14.5px ${SANS}`, color: PALETTE.text,
  });
  text(ctx, `${distCells} cells away (as the crow flies)`, compX + 46, compY + 11, {
    font: `12.5px ${SANS}`, color: PALETTE.textDim,
  });
  y += 84;

  // legend
  const legend = [
    ['#ffe08a', 'You'],
    ['#57e389', 'Exit gate'],
    ['#f2c14e', 'Brass key'],
    ['#3fd9c0', 'Gem (+100)'],
    ['#a678ff', 'Wisp — avoid!'],
  ];
  legend.forEach(([color, label], i) => {
    const lx = x + pad + (i % 2) * 142;
    const ly = y + Math.floor(i / 2) * 21;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(lx + 6, ly, 5, 0, Math.PI * 2); ctx.fill();
    text(ctx, label, lx + 18, ly + 0.5, { font: `13px ${SANS}`, color: PALETTE.textDim });
  });
  y += 68;

  text(ctx, 'WASD / Arrows — walk · Shift — sprint', x + pad, y, { font: `12.5px ${SANS}`, color: '#7e8ab0' });
  text(ctx, 'Click a corridor — walk there · P pause', x + pad, y + 19, { font: `12.5px ${SANS}`, color: '#7e8ab0' });
  text(ctx, 'R restart level · M mute', x + pad, y + 38, { font: `12.5px ${SANS}`, color: '#7e8ab0' });
}

function drawMinimap(ctx, state, t, x, y, w) {
  const { maze } = state;
  const cell = Math.min(w / maze.cols, 236 / maze.rows);
  const mw = cell * maze.cols, mh = cell * maze.rows;
  const mx = x + (w - mw) / 2, my = y;
  // parchment frame
  ctx.fillStyle = '#0a0e1e';
  rr(ctx, mx - 7, my - 7, mw + 14, mh + 14, 9); ctx.fill();
  ctx.strokeStyle = '#8a7648';
  ctx.lineWidth = 2;
  ctx.stroke();

  for (let cy = 0; cy < maze.rows; cy++) {
    for (let cx = 0; cx < maze.cols; cx++) {
      const px = mx + cx * cell, py = my + cy * cell;
      if (!cellExplored(state, cx, cy)) {
        ctx.fillStyle = (cx + cy) % 2 ? '#131a30' : '#10162a';
        ctx.fillRect(px, py, cell + 0.5, cell + 0.5);
        continue;
      }
      ctx.fillStyle = (cx + cy) % 2 ? '#e3d2a4' : '#dcc794';
      ctx.fillRect(px, py, cell + 0.5, cell + 0.5);
    }
  }
  // walls between explored cells (and around them)
  ctx.strokeStyle = '#4a3d22';
  ctx.lineWidth = Math.max(1.6, cell * 0.16);
  ctx.lineCap = 'square';
  ctx.beginPath();
  for (let cy = 0; cy < maze.rows; cy++) {
    for (let cx = 0; cx < maze.cols; cx++) {
      if (!cellExplored(state, cx, cy)) continue;
      const c = maze.cells[cy * maze.cols + cx];
      const px = mx + cx * cell, py = my + cy * cell;
      if (c.n) { ctx.moveTo(px, py); ctx.lineTo(px + cell, py); }
      if (c.w) { ctx.moveTo(px, py); ctx.lineTo(px, py + cell); }
      if (c.s) { ctx.moveTo(px, py + cell); ctx.lineTo(px + cell, py + cell); }
      if (c.e) { ctx.moveTo(px + cell, py); ctx.lineTo(px + cell, py + cell); }
    }
  }
  ctx.stroke();

  const dot = (cx, cy, color, r) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(mx + (cx + 0.5) * cell, my + (cy + 0.5) * cell, r, 0, Math.PI * 2);
    ctx.fill();
  };
  // gems + wisps only where explored
  for (const gem of maze.gems) {
    if (!gem.taken && cellExplored(state, gem.x, gem.y)) dot(gem.x, gem.y, '#159a86', Math.max(2, cell * 0.16));
  }
  for (const wisp of maze.wisps) {
    const wx = Math.floor(wisp.px / 2), wy = Math.floor(wisp.py / 2);
    if (cellExplored(state, wx, wy)) dot(wx, wy, '#7a4df0', Math.max(2.4, cell * 0.2));
  }
  // start
  dot(maze.start.x, maze.start.y, '#8a7648', Math.max(2.4, cell * 0.2));
  // key (always marked: it is the objective)
  if (!state.hasKey) {
    const kx = Math.min(mx + mw - 12, Math.max(mx + 12, mx + (maze.key.x + 0.5) * cell));
    const ky = Math.min(my + mh - 10, Math.max(my + 10, my + (maze.key.y + 0.5) * cell));
    ctx.fillStyle = 'rgba(242,193,78,0.35)';
    ctx.beginPath(); ctx.arc(kx, ky, cell * 0.62 + Math.sin(t * 4) * 1.5, 0, Math.PI * 2); ctx.fill();
    drawKeyShape(ctx, kx, ky, Math.max(0.42, cell / 26), -0.5);
  }
  // exit gate (always marked: the way out)
  const ex = Math.min(mx + mw - 13, Math.max(mx + 13, mx + (maze.exit.x + 0.5) * cell));
  const ey = Math.min(my + mh - 11, Math.max(my + 11, my + (maze.exit.y + 0.5) * cell));
  ctx.fillStyle = state.gateOpen ? 'rgba(87,227,137,0.4)' : 'rgba(87,227,137,0.18)';
  ctx.beginPath(); ctx.arc(ex, ey, cell * 0.7 + Math.sin(t * 4) * 1.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#14532d';
  rr(ctx, ex - cell * 0.34, ey - cell * 0.42, cell * 0.68, cell * 0.84, 2.5);
  ctx.fill();
  ctx.strokeStyle = PALETTE.exitGreen;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  text(ctx, 'EXIT', ex, ey - my < 20 ? ey + cell * 0.85 + 5 : ey - cell * 0.72 - 4, {
    font: `bold ${Math.max(9, cell * 0.62)}px ${SANS}`, color: '#57e389', align: 'center',
  });
  // player
  const pcx = state.player.x / 2 - 0.5, pcy = state.player.y / 2 - 0.5;
  const ppx = mx + (pcx + 0.5) * cell, ppy = my + (pcy + 0.5) * cell;
  ctx.fillStyle = 'rgba(255,224,138,0.4)';
  ctx.beginPath(); ctx.arc(ppx, ppy, cell * 0.55 + Math.sin(t * 5) * 1.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff3cf';
  ctx.beginPath(); ctx.arc(ppx, ppy, Math.max(3, cell * 0.26), 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8a5c0c';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.strokeStyle = '#8a5c0c';
  ctx.beginPath();
  ctx.moveTo(ppx, ppy);
  ctx.lineTo(ppx + Math.cos(state.player.dir) * cell * 0.55, ppy + Math.sin(state.player.dir) * cell * 0.55);
  ctx.stroke();

  return my + mh + 7;
}

// ----------------------------------------------------------------------- HUD
function drawHud(ctx, state, t) {
  ctx.fillStyle = '#0e1330';
  ctx.fillRect(0, 0, VIEW_W, HUD_H);
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, HUD_H - 1);
  ctx.lineTo(VIEW_W, HUD_H - 1);
  ctx.stroke();

  // brand
  const lx = 26, ly = HUD_H / 2;
  const glow = ctx.createRadialGradient(lx, ly, 2, lx, ly, 26);
  glow.addColorStop(0, 'rgba(255,210,110,0.7)');
  glow.addColorStop(1, 'rgba(255,180,80,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(lx, ly, 26, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2b2118';
  rr(ctx, lx - 6, ly - 10, 12, 19, 3); ctx.fill();
  ctx.fillStyle = '#ffd98a';
  rr(ctx, lx - 4, ly - 7, 8, 13, 2); ctx.fill();
  text(ctx, 'LANTERN LABYRINTH', 48, ly - 9, { font: `bold 16px ${SERIF}`, color: PALETTE.parchment });
  const level = LEVELS[state.levelIndex];
  text(ctx, `Level ${state.levelIndex + 1} of ${LEVELS.length} — ${level.name}`, 48, ly + 13, {
    font: `12.5px ${SANS}`, color: PALETTE.textDim,
  });

  // timed + counted stats, centre stage
  const stats = [
    { label: 'TIME', value: formatTime(state.timeRun), color: PALETTE.text },
    { label: 'STEPS', value: String(Math.floor(state.steps)), color: PALETTE.text },
    { label: 'GEMS', value: `${state.gemsThisLevel}/${state.maze.gems.length}`, color: PALETTE.teal },
    { label: 'SCORE', value: String(state.score), color: PALETTE.goldBright },
  ];
  let sx = 408;
  for (const stat of stats) {
    text(ctx, stat.label, sx, 17, { font: `bold 10.5px ${SANS}`, color: PALETTE.textDim });
    text(ctx, stat.value, sx, 42, { font: `bold 24px ${MONO}`, color: stat.color });
    sx += stat.label === 'TIME' ? 128 : 112;
  }

  // key state
  const kx = sx + 6;
  if (state.hasKey) {
    drawKeyShape(ctx, kx + 16, 34, 0.95, -0.5);
    text(ctx, 'KEY HELD', kx + 40, 42, { font: `bold 13px ${SANS}`, color: PALETTE.goldBright });
    text(ctx, 'GATE OPEN', kx + 40, 18, { font: `bold 10.5px ${SANS}`, color: PALETTE.exitGreen });
  } else {
    ctx.globalAlpha = 0.38;
    drawKeyShape(ctx, kx + 16, 34, 0.95, -0.5);
    ctx.globalAlpha = 1;
    text(ctx, 'NO KEY', kx + 40, 42, { font: `bold 13px ${SANS}`, color: PALETTE.textDim });
    text(ctx, 'GATE LOCKED', kx + 40, 18, { font: `bold 10.5px ${SANS}`, color: '#8a94b8' });
  }

  // hearts
  for (let i = 0; i < 3; i++) {
    drawHeart(ctx, VIEW_W - 34 - i * 34, HUD_H / 2, 13, i < state.hearts);
  }
  if (state.muted) {
    text(ctx, 'MUTED (M)', VIEW_W - 150, HUD_H / 2, { font: `bold 11px ${SANS}`, color: PALETTE.textDim, align: 'right' });
  }
  void t;
}

function drawHeart(ctx, cx, cy, size, filled) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(size / 16, size / 16);
  ctx.beginPath();
  ctx.moveTo(0, 11);
  ctx.bezierCurveTo(-15, 0, -11, -12, -4.5, -12);
  ctx.bezierCurveTo(-1.5, -12, 0, -9.5, 0, -7);
  ctx.bezierCurveTo(0, -9.5, 1.5, -12, 4.5, -12);
  ctx.bezierCurveTo(11, -12, 15, 0, 0, 11);
  ctx.closePath();
  if (filled) {
    const g = ctx.createLinearGradient(0, -12, 0, 11);
    g.addColorStop(0, '#ff8f8f');
    g.addColorStop(1, '#d63a4e');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.arc(-4.5, -6, 2.6, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.strokeStyle = '#55618a';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
}

function drawMessage(ctx, state) {
  const alpha = Math.min(1, Math.max(0, (state.message.until - state.animTime) / 0.6));
  if (alpha <= 0) return;
  ctx.font = `600 17px ${SANS}`;
  const w = ctx.measureText(state.message.text).width + 44;
  const x = (VIEW_W - SIDE_W - w) / 2, y = HUD_H + 16;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(12,17,36,0.9)';
  rr(ctx, x, y, w, 40, 20); ctx.fill();
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  text(ctx, state.message.text, x + w / 2, y + 20.5, {
    font: `600 17px ${SANS}`, color: '#ffe9b8', align: 'center',
  });
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------ overlays
function overlayPanel(ctx, w, h) {
  ctx.fillStyle = 'rgba(5,7,16,0.62)';
  ctx.fillRect(0, HUD_H, VIEW_W - SIDE_W, VIEW_H - HUD_H);
  const x = (VIEW_W - SIDE_W - w) / 2, y = HUD_H + (VIEW_H - HUD_H - h) / 2;
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, '#1a2142');
  grad.addColorStop(1, '#10162e');
  ctx.fillStyle = grad;
  rr(ctx, x, y, w, h, 18); ctx.fill();
  ctx.strokeStyle = '#8a7648';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(242,193,78,0.35)';
  ctx.lineWidth = 1.2;
  rr(ctx, x + 7, y + 7, w - 14, h - 14, 13);
  ctx.stroke();
  return { x, y, w, h, cx: x + w / 2 };
}

function drawStars(ctx, cx, y, count, scale = 1) {
  for (let i = 0; i < 3; i++) {
    const sx = cx + (i - 1) * 52 * scale;
    ctx.save();
    ctx.translate(sx, y);
    ctx.scale(scale, scale);
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const r = k % 2 === 0 ? 19 : 8;
      const a = -Math.PI / 2 + k * Math.PI / 5;
      const px = Math.cos(a) * r, py = Math.sin(a) * r;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    if (i < count) {
      ctx.fillStyle = PALETTE.gold;
      ctx.fill();
      ctx.strokeStyle = '#a8741a';
    } else {
      ctx.fillStyle = '#2a3358';
      ctx.fill();
      ctx.strokeStyle = '#55618a';
    }
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();
  }
}

function drawTitle(ctx, state, t) {
  const p = overlayPanel(ctx, 640, 520);
  // lantern emblem
  const lx = p.cx, ly = p.y + 66;
  const glow = ctx.createRadialGradient(lx, ly, 4, lx, ly, 74);
  glow.addColorStop(0, 'rgba(255,210,110,0.65)');
  glow.addColorStop(1, 'rgba(255,180,80,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(lx, ly, 74, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2b2118';
  rr(ctx, lx - 15, ly - 24, 30, 46, 6); ctx.fill();
  ctx.fillStyle = '#ffd98a';
  rr(ctx, lx - 10, ly - 17, 20, 32, 4); ctx.fill();
  ctx.fillStyle = '#ff9a3c';
  ctx.beginPath();
  ctx.ellipse(lx, ly + 2, 5.5, 10 + Math.sin(t * 10) * 1.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#2b2118';
  ctx.lineWidth = 3.4;
  ctx.beginPath(); ctx.arc(lx, ly - 30, 10, Math.PI, 0); ctx.stroke();

  text(ctx, 'LANTERN LABYRINTH', p.cx, p.y + 142, {
    font: `bold 47px ${SERIF}`, color: PALETTE.parchment, align: 'center',
  });
  text(ctx, 'Five stone mazes. One brass key in each. Your lantern, your map, your clock.', p.cx, p.y + 176, {
    font: `italic 16.5px ${SERIF}`, color: PALETTE.textDim, align: 'center',
  });

  const lines = [
    ['Explore', 'the map on the right fills in as you walk'],
    ['Find the brass key', 'in a dead end — the EXIT stays barred without it'],
    ['Reach the glowing EXIT', 'before the wisps dim your lantern'],
    ['Grab gems', 'for score — every second and step is counted'],
  ];
  lines.forEach(([head, rest], i) => {
    const ly2 = p.y + 216 + i * 34;
    ctx.fillStyle = PALETTE.gold;
    ctx.beginPath(); ctx.arc(p.x + 74, ly2, 4, 0, Math.PI * 2); ctx.fill();
    text(ctx, head, p.x + 90, ly2, { font: `bold 16.5px ${SANS}`, color: PALETTE.text });
    const w = ctx.measureText(head).width;
    text(ctx, ` — ${rest}`, p.x + 90 + w, ly2, { font: `15.5px ${SANS}`, color: PALETTE.textDim });
  });

  text(ctx, 'WASD / Arrows walk · Shift sprint · Click a corridor to walk there', p.cx, p.y + 368, {
    font: `14.5px ${SANS}`, color: '#8a94b8', align: 'center',
  });
  text(ctx, 'P pause · R restart level · M mute', p.cx, p.y + 392, {
    font: `14.5px ${SANS}`, color: '#8a94b8', align: 'center',
  });

  const pulse = 0.75 + 0.25 * Math.sin(t * 3.4);
  ctx.globalAlpha = pulse;
  ctx.fillStyle = PALETTE.gold;
  rr(ctx, p.cx - 168, p.y + 422, 336, 52, 26); ctx.fill();
  ctx.globalAlpha = 1;
  text(ctx, 'PRESS ENTER TO ENTER', p.cx, p.y + 449, {
    font: `bold 19px ${SANS}`, color: '#3a2a05', align: 'center',
  });
  if (state.bestTime) {
    text(ctx, `Best escape: ${formatTime(state.bestTime)}`, p.cx, p.y + 496, {
      font: `13.5px ${SANS}`, color: PALETTE.textDim, align: 'center',
    });
  }
}

function drawPaused(ctx, state) {
  const p = overlayPanel(ctx, 420, 250);
  text(ctx, 'PAUSED', p.cx, p.y + 62, { font: `bold 38px ${SERIF}`, color: PALETTE.parchment, align: 'center' });
  text(ctx, `Level ${state.levelIndex + 1} — ${LEVELS[state.levelIndex].name}`, p.cx, p.y + 102, {
    font: `15.5px ${SANS}`, color: PALETTE.textDim, align: 'center',
  });
  text(ctx, `Time ${formatTime(state.timeRun)} · Steps ${Math.floor(state.steps)} · Score ${state.score}`, p.cx, p.y + 132, {
    font: `600 16px ${MONO}`, color: PALETTE.text, align: 'center',
  });
  text(ctx, 'P / Esc — resume      R — restart level', p.cx, p.y + 182, {
    font: `15px ${SANS}`, color: '#8a94b8', align: 'center',
  });
  text(ctx, 'The clock is stopped. The wisps wait.', p.cx, p.y + 212, {
    font: `italic 14px ${SERIF}`, color: PALETTE.textDim, align: 'center',
  });
}

function statRows(ctx, p, rows, startY) {
  rows.forEach(([label, value], i) => {
    const y = startY + i * 34;
    text(ctx, label, p.cx - 150, y, { font: `15.5px ${SANS}`, color: PALETTE.textDim });
    text(ctx, value, p.cx + 150, y, { font: `bold 17px ${MONO}`, color: PALETTE.text, align: 'right' });
  });
}

function drawLevelClear(ctx, state, t) {
  const p = overlayPanel(ctx, 520, 430);
  const level = LEVELS[state.levelIndex];
  text(ctx, 'GATE CROSSED!', p.cx, p.y + 56, { font: `bold 36px ${SERIF}`, color: '#b8ffd2', align: 'center' });
  text(ctx, `${level.name} — cleared`, p.cx, p.y + 92, {
    font: `italic 16px ${SERIF}`, color: PALETTE.textDim, align: 'center',
  });
  drawStars(ctx, p.cx, p.y + 138, state.lastStars, 1);
  statRows(ctx, p, [
    ['Level time', `${formatTime(state.lastLevelTime)}  (par ${formatTime(level.par)})`],
    ['Gems found', `${state.gemsThisLevel} / ${state.maze.gems.length}`],
    ['Map explored', `${Math.round(state.explored.size / (state.maze.cols * state.maze.rows) * 100)}%`],
    ['Run time so far', formatTime(state.timeRun)],
    ['Score', String(state.score)],
  ], p.y + 196);
  const pulse = 0.78 + 0.22 * Math.sin(t * 3.4);
  ctx.globalAlpha = pulse;
  ctx.fillStyle = PALETTE.gold;
  rr(ctx, p.cx - 190, p.y + 356, 380, 48, 24); ctx.fill();
  ctx.globalAlpha = 1;
  text(ctx, `ENTER — LEVEL ${state.levelIndex + 2}: ${LEVELS[state.levelIndex + 1].name.toUpperCase()}`, p.cx, p.y + 381, {
    font: `bold 15.5px ${SANS}`, color: '#3a2a05', align: 'center',
  });
}

function drawWin(ctx, state, t) {
  const p = overlayPanel(ctx, 560, 500);
  text(ctx, 'YOU ESCAPED', p.cx, p.y + 60, { font: `bold 42px ${SERIF}`, color: PALETTE.parchment, align: 'center' });
  text(ctx, 'THE LABYRINTH', p.cx, p.y + 104, { font: `bold 42px ${SERIF}`, color: PALETTE.goldBright, align: 'center' });
  text(ctx, 'All five gates crossed, lantern still burning.', p.cx, p.y + 140, {
    font: `italic 16px ${SERIF}`, color: PALETTE.textDim, align: 'center',
  });
  drawStars(ctx, p.cx, p.y + 184, state.winStars, 1.15);
  statRows(ctx, p, [
    ['Total time', formatTime(state.timeRun)],
    ['Total steps', String(Math.floor(state.steps))],
    ['Gems collected', `${state.gemsRun} / ${state.gemsRunTotal}`],
    ['Hearts left', `${state.hearts} / 3`],
    ['Final score', String(state.score)],
  ], p.y + 240);
  if (state.bestTime) {
    text(ctx, `Best escape: ${formatTime(state.bestTime)}`, p.cx, p.y + 404, {
      font: `13.5px ${SANS}`, color: PALETTE.textDim, align: 'center',
    });
  }
  const pulse = 0.78 + 0.22 * Math.sin(t * 3.4);
  ctx.globalAlpha = pulse;
  ctx.fillStyle = PALETTE.gold;
  rr(ctx, p.cx - 170, p.y + 424, 340, 50, 25); ctx.fill();
  ctx.globalAlpha = 1;
  text(ctx, 'ENTER — NEW LABYRINTH', p.cx, p.y + 450, {
    font: `bold 17px ${SANS}`, color: '#3a2a05', align: 'center',
  });
}
