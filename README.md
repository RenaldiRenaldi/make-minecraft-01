# SKYFALL KEEP

[![make.fun bounty](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01)
[![bounty rank](https://make.fun/badge/make-minecraft-01/RenaldiRenaldi/make-minecraft-01/rank.svg)](https://make.fun/bounty/make-minecraft-01)
[![bounty reward](https://make.fun/badge/make-minecraft-01/RenaldiRenaldi/make-minecraft-01/reward.svg)](https://make.fun/bounty/make-minecraft-01)

A first-person voxel survival build for the **Make Minecraft (with a twist!)** bounty on
[make.fun](https://make.fun/bounty/make-minecraft-01). One floating keep, three embers, one golden
beacon, and an island that will not stop falling apart.

![The burning miner at the gold face](screenshots/1-mine.jpg)

## The twist: the island is the health bar

There is no health. The **Island Integrity** percentage *is* your health.

- Edge blocks crack **orange**, glow, hold for a breath, then drop into the void.
- Each collapse takes a bite out of the top layer and the integrity bar with it.
- Integrity below 60% turns the sky burnt orange; below 30% it goes blood-red and the alarm starts.
- You can repair an edge by placing a block into the wound. A placed block is safe for 12 seconds.
- At 0% the keep is gone. Fall into the void and you are gone sooner.

The goal is not to survive forever: mine the three **embers** on the middle isle, bridge across,
and press **E** at the golden beacon. The beam is visible from everywhere; the clock is not.

## Down the shaft: the gold workings

A stair in the turf drops seven blocks into a torch-lit tunnel cut through the island's rock, and
it is the one place the crumbling sky cannot reach. Gold seams sit in the walls, floor and roof;
mining one pays in **Gold Ore**, counted in the HUD. Torch light is real here — the sun is gone, the
fog closes in at twenty blocks, and four warm lights carry the frame — and at the far end a miner
is still burning where the seam caught, flames climbing, embers lifting off him. The mine is
scenery and a score, not a hiding place: the keep above keeps falling while you are down there.

## Controls

| Action | Input |
| --- | --- |
| Move / sprint | `W` `A` `S` `D` / `Shift` |
| Look | Mouse (click the view to capture it) |
| Jump / double jump | `Space`, then `Space` again in the air |
| Mine / place | Left click / right click |
| Pick a build slot | `1`–`7`, or the mouse wheel |
| Light the beacon / pause | `E` / `Esc` |
| Mute / restart after a run | `M` / `R` |

## Run it

```bash
node serve.ts                 # http://localhost:8080
node tools/capture.mjs        # re-render screenshots/ through headless Chromium (server running)
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`?seed=7` is the screenshot keep; any other word (`?seed=glasskeep`) is hashed into its own stable
keep, so a good run can be shared as a link. `?shot=mine|build|start|end` stages the four
screenshots from live game state, in the order `shots.json` takes them.

Node 22.18+ is enough; there are no dependencies, no build step and no network requests. The game is
plain ES modules plus hand-written WebGL in `game/`, with the interface in DOM/CSS.

- `game/index.html`, `game/style.css` — shell, HUD, title / pause / win / lose cards
- `game/src/` — world generation (islands, house, mine), chunk mesher, renderer + point lights,
  player, miner prop, crumble clock, HUD, audio, game loop
- `main.ts` — hand-in: copies `game/` and `screenshots/` into the output and writes `dossier.json`
- `serve.ts` — static server for local play
- `screenshots/` — four real headless-Chromium renders staged through `?shot=`
- `tools/capture.mjs`, `tools/playtest.mjs` — screenshot capture and a scripted playtest (move, mine,
  place, collapse, win, lose, restart) over the DevTools Protocol

## Screens

| The gold face, underground | Bridging to the beacon |
| --- | --- |
| ![mining](screenshots/1-mine.jpg) | ![bridge](screenshots/2-build.jpg) |
| **First look at the keep** | **The beacon lit** |
| ![start](screenshots/3-start.jpg) | ![win](screenshots/4-end.jpg) |

## Design notes

- **Own palette and art.** Teal turf, amber loam, slate stone, all textures generated procedurally at
  load into a 32px atlas; no Minecraft names, textures or assets. Sound is synthesised WebAudio.
- **Light is a place, not a mode.** The renderer's four point lights and a low ambient only switch
  on when the camera is under rock, so the surface is lit by the sun shader and the tunnel by its
  torches. One column of blocks decides it, so it costs nothing per frame.
- **Crumble front.** Only top-layer crust of the home and middle isles can fall, never the beacon
  isle, embers or trees. The next few cells are previewed as a pulsing front, at most four warnings
  at a time, so the collapse is always readable.
- **Bridges are real blocks.** A one-wide plank path is enough, but you start with 22 planks and the
  route needs most of them. Mine turf and slate to top up.
- **Deterministic seeds.** `?seed=7` rebuilds the same keep. `?shot=mine|build|start|end` stages the
  four screenshots from live game state and sets `window.__shotReady` for the capture tool.

## License

MIT — see [LICENSE](LICENSE). Built for Freebuff.
