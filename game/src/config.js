// Lantern Labyrinth — tuning, levels and palette.
// A run is five procedurally generated stone mazes. Each level hides one
// brass key; the exit gate only opens once the key is in hand. Gems are
// optional treasure tucked into dead ends, wisps patrol the corridors,
// and spike plates appear from the third level on.

export const VIEW_W = 1280;
export const VIEW_H = 720;
export const HUD_H = 62;          // top status bar
export const SIDE_W = 312;        // right-hand map panel
export const TILE = 46;           // pixels per maze tile in the main view

export const LEVELS = [
  { name: 'The Outer Court',  cols: 15, rows: 11, gems: 6,  wisps: 1, spikes: 0,  braid: 0.10, par: 75 },
  { name: 'Mossbound Halls',  cols: 19, rows: 13, gems: 8,  wisps: 2, spikes: 0,  braid: 0.12, par: 105 },
  { name: 'The Sunken Arcade', cols: 23, rows: 15, gems: 10, wisps: 3, spikes: 6,  braid: 0.14, par: 140 },
  { name: 'Wispwood Deep',    cols: 27, rows: 17, gems: 12, wisps: 4, spikes: 10, braid: 0.16, par: 180 },
  { name: 'Heart of the Labyrinth', cols: 31, rows: 19, gems: 14, wisps: 5, spikes: 14, braid: 0.18, par: 230 },
];

export const PLAYER_SPEED = 4.6;      // tiles per second
export const SPRINT_SPEED = 6.8;
export const PLAYER_RADIUS = 0.30;    // tiles
export const LANTERN_RADIUS = 4.6;    // tiles of full light
export const EXPLORE_RADIUS = 3.4;    // cells revealed around the player
export const MAX_HEARTS = 3;

export const PALETTE = {
  ink: '#0b0e1a',
  panel: '#141a2e',
  panelEdge: '#2c3757',
  parchment: '#e8d9b0',
  parchmentDim: '#b8a67e',
  gold: '#f2c14e',
  goldBright: '#ffe08a',
  teal: '#3fd9c0',
  exitGreen: '#57e389',
  danger: '#ff6b6b',
  text: '#eef1ff',
  textDim: '#9aa6c7',
};
