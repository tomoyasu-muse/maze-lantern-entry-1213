# Lantern Labyrinth

[![make.fun](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/tomoyasu-muse/maze-lantern-entry-1213/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/tomoyasu-muse/maze-lantern-entry-1213/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)

An original maze-escape game for the [make.fun best maze game bounty](https://make.fun/bounty/best-maze-game-20261212-1200).

Five procedurally generated stone mazes, crossed by lantern light. Each
level hides one **brass key** in a dead end; the marked **EXIT gate** stays
barred until the key is in your hand, then grinds open with a green beacon.
The **explored map** on the right fills in cell by cell as you walk — walls,
gems, wisps, key and gate all appear on it — while the HUD keeps the run
**timed and counted**: elapsed time, steps walked, gems, score and hearts.
Gems reward detours into dead ends, violet wisps hunt the corridors, and
spike plates guard the deeper levels. Clear all five gates to escape.

## How to play

- **Walk:** WASD / Arrow keys · **Sprint:** Shift
- **Walk there:** click any corridor and your lantern-bearer pathfinds to it
- **Pause:** P / Esc · **Restart level:** R · **Mute:** M
- **Start / next level:** Enter (or click)

## Rules

- Levels grow from 15×11 to 31×19 cells, with more wisps, gems and spikes.
  Every maze is generated from a seed (recursive-backtracker carve plus
  braided loops), so no two runs share a layout.
- The exit gate is always marked — beacon in the world, EXIT arrow at the
  screen edge, gate icon on the map — but it only opens with the brass key.
- A wisp touch or a raised spike plate costs a heart (3 total). Lose them
  all and your lantern is relit at the level start with a +15s penalty;
  the clock never stops being your enemy.
- Score: gems +100, key +250, gate +500, plus time-under-par and
  all-gems bonuses. Each level awards 1–3 stars for speed and thoroughness.
- Sound is fully synthesized with WebAudio — footsteps, gem chimes, the
  gate grinding open, wisp warnings — no audio files, no network requests.

## Run it

```sh
node serve.ts          # then open http://localhost:8080
```

Or open `game/index.html` through any static file server. The entry program
is `main.ts` (Node 22, standard library only); it copies `game/` and
`screenshots/` to the output directory and writes the judge's
`dossier.json` using the vendored `vendor/makefun-game.ts`:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `game/index.html` — page shell (offline, no external requests)
- `game/src/config.js` — levels, tuning, palette
- `game/src/maze.js` — seeded generation, BFS pathfinding, tile solidity
- `game/src/render.js` — lantern-lit maze view, explored map, HUD, overlays
- `game/src/main.js` — state, input, movement/collision, wisps, run loop
- `game/src/audio.js` — synthesized sound effects and ambient pad
- `game/src/random.js` — deterministic seeded RNG and tile hashing
- `screenshots/` — real renders (`shots.json` lists the staged scenes)
- `serve.ts` — tiny static server for local play

## License

MIT — see [LICENSE](LICENSE).
