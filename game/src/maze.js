// Procedural maze generation and pathfinding.
//
// The labyrinth is a grid of cells, each with four walls. Generation is a
// recursive-backtracker carve followed by "braiding": a fraction of the
// remaining interior walls are knocked through so the maze has loops to
// flee through instead of only dead ends. The exit sits in the far corner
// region, the brass key is placed at a dead end well off the solution
// path, and gems favour dead ends so exploring pays.
//
// Coordinates: cells are (cx, cy). The rendered tile grid is twice as fine:
// tile (2*cx+1, 2*cy+1) is a cell floor, even coordinates are walls.
// Helpers convert between the two spaces.

import { makeRng, shuffle } from './random.js';

export const DIRS = [
  { dx: 0, dy: -1, wall: 'n', opp: 's' },
  { dx: 1, dy: 0, wall: 'e', opp: 'w' },
  { dx: 0, dy: 1, wall: 's', opp: 'n' },
  { dx: -1, dy: 0, wall: 'w', opp: 'e' },
];

export function cellToTile(cx, cy) {
  return { x: cx * 2 + 1, y: cy * 2 + 1 };
}

/**
 * Generate one level.
 * @returns {{cols:number, rows:number, cells:Array, start:object, exit:object,
 *   key:object, gems:Array, wisps:Array, spikes:Array, solution:Array,
 *   deadEnds:Array, tileW:number, tileH:number, seed:number}}
 */
export function generateMaze(seed, level) {
  const rng = makeRng(seed);
  const { cols, rows } = level;
  const cells = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      cells.push({ x, y, n: true, e: true, s: true, w: true, visited: false });
    }
  }
  const at = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows ? null : cells[y * cols + x]);

  // --- carve with an explicit stack (iterative recursive backtracker) ---
  const stack = [at(0, 0)];
  stack[0].visited = true;
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = DIRS
      .map((d) => ({ d, next: at(cur.x + d.dx, cur.y + d.dy) }))
      .filter((o) => o.next && !o.next.visited);
    if (!options.length) { stack.pop(); continue; }
    const { d, next } = options[Math.floor(rng() * options.length)];
    cur[d.wall] = false;
    next[d.opp] = false;
    next.visited = true;
    stack.push(next);
  }

  // --- braid: knock through some interior walls to create loops ---
  const interior = [];
  for (const c of cells) {
    if (c.x < cols - 1 && c.e) interior.push([c, 'e']);
    if (c.y < rows - 1 && c.s) interior.push([c, 's']);
  }
  shuffle(rng, interior);
  const knock = Math.floor(interior.length * level.braid);
  for (let i = 0; i < knock; i++) {
    const [c, wall] = interior[i];
    const d = DIRS.find((dd) => dd.wall === wall);
    const other = at(c.x + d.dx, c.y + d.dy);
    if (other) { c[wall] = false; other[d.opp] = false; }
  }

  const start = { x: 0, y: rows - 1 };
  const exit = { x: cols - 1, y: 0 };
  const solution = findPath(cells, cols, rows, start, exit) || [];

  const degree = (c) => DIRS.filter((d) => !c[d.wall]).length;
  const deadEnds = cells.filter((c) =>
    degree(c) === 1 &&
    !(c.x === start.x && c.y === start.y) &&
    !(c.x === exit.x && c.y === exit.y));
  shuffle(rng, deadEnds);

  // Key: a dead end far from both start and exit, off the solution path.
  const onSolution = new Set(solution.map((p) => p.y * cols + p.x));
  const distFromStart = bfsDistances(cells, cols, rows, start);
  const keyCandidates = deadEnds
    .filter((c) => !onSolution.has(c.y * cols + c.x))
    .sort((a, b) => distFromStart[b.y * cols + b.x] - distFromStart[a.y * cols + a.x]);
  const keyCell = keyCandidates[0] || deadEnds[0] || at(cols - 1, rows - 1);
  const key = { x: keyCell.x, y: keyCell.y };

  // Gems: dead ends first, then quiet corners, never on start/exit/key.
  const taken = new Set([start.y * cols + start.x, exit.y * cols + exit.x, key.y * cols + key.x]);
  const gems = [];
  const gemSpots = [...deadEnds, ...shuffle(rng, cells.filter((c) => degree(c) === 2))];
  for (const c of gemSpots) {
    if (gems.length >= level.gems) break;
    const id = c.y * cols + c.x;
    if (taken.has(id)) continue;
    taken.add(id);
    gems.push({ x: c.x, y: c.y, taken: false, hue: Math.floor(rng() * 4) });
  }

  // Spikes: corridor cells away from the start, so they guard shortcuts.
  const spikes = [];
  const spikeSpots = shuffle(rng, cells.filter((c) =>
    degree(c) === 2 && distFromStart[c.y * cols + c.x] > 8));
  for (const c of spikeSpots) {
    if (spikes.length >= level.spikes) break;
    const id = c.y * cols + c.x;
    if (taken.has(id)) continue;
    taken.add(id);
    spikes.push({ x: c.x, y: c.y, phase: rng() * Math.PI * 2 });
  }

  // Wisps spawn far from the start so the opening seconds are safe.
  const wisps = [];
  const wispSpots = shuffle(rng, cells.filter((c) => distFromStart[c.y * cols + c.x] > cols * 0.7));
  for (const c of wispSpots) {
    if (wisps.length >= level.wisps) break;
    if (wisps.some((w) => Math.abs(w.x - c.x) + Math.abs(w.y - c.y) < 5)) continue;
    wisps.push({ x: c.x, y: c.y, tx: c.x, ty: c.y, px: c.x * 2 + 1.5, py: c.y * 2 + 1.5, speed: 1.55 + rng() * 0.5, wait: rng() * 0.8 });
  }

  return {
    cols, rows, cells, start, exit, key, gems, wisps, spikes,
    solution, deadEnds, seed,
    tileW: cols * 2 + 1, tileH: rows * 2 + 1,
  };
}

/** Open neighbours of a cell, as {x, y} list. */
export function openNeighbours(cells, cols, rows, x, y) {
  const c = cells[y * cols + x];
  const out = [];
  for (const d of DIRS) {
    if (c[d.wall]) continue;
    const nx = x + d.dx, ny = y + d.dy;
    if (nx >= 0 && ny >= 0 && nx < cols && ny < rows) out.push({ x: nx, y: ny });
  }
  return out;
}

/** BFS shortest path between two cells (inclusive), or null. */
export function findPath(cells, cols, rows, from, to) {
  if (from.x === to.x && from.y === to.y) return [{ x: from.x, y: from.y }];
  const prev = new Map();
  const seen = new Set([from.y * cols + from.x]);
  const queue = [{ x: from.x, y: from.y }];
  while (queue.length) {
    const cur = queue.shift();
    for (const n of openNeighbours(cells, cols, rows, cur.x, cur.y)) {
      const id = n.y * cols + n.x;
      if (seen.has(id)) continue;
      seen.add(id);
      prev.set(id, cur);
      if (n.x === to.x && n.y === to.y) {
        const path = [n];
        let p = cur;
        while (p) { path.push(p); p = prev.get(p.y * cols + p.x); }
        return path.reverse();
      }
      queue.push(n);
    }
  }
  return null;
}

/** BFS distance (in cells) from `from` to every cell; -1 if unreachable. */
export function bfsDistances(cells, cols, rows, from) {
  const dist = new Array(cols * rows).fill(-1);
  dist[from.y * cols + from.x] = 0;
  const queue = [{ x: from.x, y: from.y }];
  while (queue.length) {
    const cur = queue.shift();
    for (const n of openNeighbours(cells, cols, rows, cur.x, cur.y)) {
      const id = n.y * cols + n.x;
      if (dist[id] !== -1) continue;
      dist[id] = dist[cur.y * cols + cur.x] + 1;
      queue.push(n);
    }
  }
  return dist;
}

/** Is tile (tx, ty) solid stone? Tiles outside the maze are solid. */
export function isSolidTile(maze, tx, ty) {
  if (tx < 0 || ty < 0 || tx >= maze.tileW || ty >= maze.tileH) return true;
  const oddX = tx % 2 === 1, oddY = ty % 2 === 1;
  if (oddX && oddY) return false;                       // cell floor
  if (!oddX && !oddY) return true;                      // corner pillar
  if (oddX) {                                           // horizontal wall slot
    const cx = (tx - 1) / 2, cyAbove = ty / 2 - 1;
    if (cyAbove < 0) return true;
    return maze.cells[cyAbove * maze.cols + cx].s;
  }
  const cy = (ty - 1) / 2, cxLeft = tx / 2 - 1;         // vertical wall slot
  if (cxLeft < 0) return true;
  return maze.cells[cy * maze.cols + cxLeft].e;
}
