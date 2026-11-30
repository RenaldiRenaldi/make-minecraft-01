# EMBERKEEP

[![make.fun bounty](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01)
[![bounty rank](https://make.fun/badge/make-minecraft-01/RenaldiRenaldi/make-minecraft-01/rank.svg)](https://make.fun/bounty/make-minecraft-01)
[![bounty reward](https://make.fun/badge/make-minecraft-01/RenaldiRenaldi/make-minecraft-01/reward.svg)](https://make.fun/bounty/make-minecraft-01)

A first-person voxel survival game built for the **Make Minecraft (with a twist!)** bounty on
[make.fun](https://make.fun/bounty/make-minecraft-01): one keep adrift above nothing, five embers to
gather, a single golden beacon, and an island that keeps falling away under your feet.

![EMBERKEEP over the falling keep](screenshots/1-title.jpg)

## The twist: your island is the health bar

**Island Integrity** is the keep's health, shown as a percentage. Three hearts are your lives: a
void fall costs a heart and puts you back on safe ground, while the keep's collapse still ends the run.

- Rim blocks crack **orange**, glow, hold for a breath, then fall into the void.
- Each collapse strips a top-layer block and takes a bite out of the integrity bar.
- Under 60% integrity the purple sky sinks toward dusk; under 30% it turns wounded magenta and the alarm runs.
- A block placed over a wound repairs the edge and keeps it safe for 12 seconds.
- At 0% the keep is gone. A void fall costs a heart; the third one ends your run.

Surviving forever is not the goal. Mine the five **embers** on the middle isle, bridge the gap,
and press **E** at the golden beacon. The beam is visible from anywhere; the clock is not.

## Under the turf: the gold workings

A stair in the turf leads seven blocks down into a torch-lit tunnel cut through the island's rock —
the one place the crumbling sky cannot reach. Gold seams run through walls, floor and roof; every
seam mined pays **Gold Ore**, shown in the HUD and spent on three one-time keep upgrades:
**Reinforce** restores up to 15% integrity (6 ore), **Swift Pick** doubles mining speed for 20
seconds (12 ore), and **Steady Ground** delays the next edge fall by 2.4 seconds (18 ore). Press
`Z`, `X` or `C` to buy; the HUD lists each cost and whether it is ready. Torchlight here is real:
no sun, fog closing in at twenty blocks, four warm lights carrying the frame — and at the far end
a miner is still burning where the seam caught, flames climbing and embers lifting off him.
The mine is scenery and a risk: the keep overhead keeps falling while you are below.

Ashwalker waves grow every 40 seconds, beginning with one slow creature. Later waves add enemies
and health, with at most six active at once. Ember eyes and floating health bars make combat clear:
select the sword with `9` and hold left click to strike. Every tool can fight, and the sword hits
harder. Enemies spawn at least seven blocks away, wind up before striking, and take at most one
heart per hit with three seconds of shared damage grace. Hearts recover after twelve safe seconds.
The small map marks your position in white, remaining embers in gold, and the beacon with a star.

## Controls

| Action | Input |
| --- | --- |
| Move / sprint | `W` `A` `S` `D` / `Shift` |
| Look | Mouse (click the view to capture it) |
| Jump / double jump | `Space`, then `Space` again in the air |
| Mine / place | Left click / right click |
| Pick a build slot | `1`–`9`, or the mouse wheel |
| Buy gold upgrades | `Z` Reinforce · `X` Swift Pick · `C` Steady Ground |
| Light the beacon / pause | `E` / `Esc` |
| Mute / restart after a run | `M` / `R` |

## Run it

```bash
node serve.ts                 # http://localhost:8080
node tools/capture.mjs        # re-render screenshots/ through headless Chromium (server running)
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`?seed=7` is the keep in the screenshots. Any other word (`?seed=glasskeep`, say) hashes into a
stable keep of its own, so a good run can be shared as a link. `?shot=title|mine|start|end` poses
the four screenshots from live game state, in the order `shots.json` captures them.

Node 22.18 or newer is enough. No dependencies, no build step, no network requests: the game is
plain ES modules plus hand-written WebGL under `game/`, with the interface in DOM and CSS.

- `game/index.html`, `game/style.css` — shell, HUD, and the title / pause / win / lose cards
- `game/src/` — world generation (islands, house, mine), chunk mesher, renderer and point lights,
  player, miner prop, crumble clock, HUD, audio and the game loop
- `main.ts` — hand-in: copies `game/` and `screenshots/` into the output and writes `dossier.json`
- `serve.ts` — the static server used for local play
- `screenshots/` — four real headless-Chromium renders, staged through `?shot=`
- `tools/capture.mjs`, `tools/playtest.mjs` — screenshot capture and a scripted playtest (move,
  mine, place, collapse, win, lose, restart) driven over the DevTools Protocol

## Screens

| The title screen | The burning miner at the gold face |
| --- | --- |
| ![title](screenshots/1-title.jpg) | ![mine](screenshots/2-mine.jpg) |
| **First look at the keep** | **Keep saved — dawn at the beacon** |
| ![start](screenshots/3-start.jpg) | ![win](screenshots/4-end.jpg) |

## Design notes

- **Its own palette and art.** Teal turf, amber loam, slate stone, all generated procedurally at load
  into a 32px atlas; no Minecraft names, textures or assets. Every sound is synthesised WebAudio.
- **Light is a place, not a mode.** The renderer's four point lights and a low ambient come on only
  when the camera is under rock, so the surface is lit by the sun shader and the tunnel by torches.
  One column of blocks decides it, which costs nothing per frame.
- **Crumble front.** Only the top-layer crust of the home and middle isles can fall — never the
  beacon isle, the embers or the trees. The next few cells pulse as a preview, at most four warnings
  at once, so a collapse is always readable before it happens.
- **Bridges are real blocks.** A one-wide plank path is enough, but you start with 22 planks and the
  route needs most of them. Mine turf and slate to top up.
- **Deterministic seeds.** `?seed=7` rebuilds the same keep. `?shot=mine|build|start|end` stages the
  four screenshots from live state and sets `window.__shotReady` for the capture tool.

## License

MIT — see [LICENSE](LICENSE). Built for Freebuff.
