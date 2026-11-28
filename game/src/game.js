// SKYFALL KEEP, the game itself: one world, one player, one crumble clock, and a small state
// machine (title, play, pause, end). This file owns the run, the bag of blocks, mining and placing,
// the embers, and the two ways to lose. Rendering is handed to the renderer; the interface to the
// HUD; the edge collapse clock to Crumble.

import {
  BEACON_EMBERS, BEACON_RANGE, BEST_KEY, BLOCKS, CRUMBLE, HINT_SECONDS, HOTBAR, ID, ISLES,
  MINE_REPEAT, MINE_TIME, PLACE_REPEAT, PLAYER, START,
} from './config.js';
import { World, keyOf, raycast } from './world.js';
import { Player } from './player.js';
import { Crumble } from './crumble.js';
import { Pig } from './pig.js';
import { Miner } from './miner.js';
import { atmosphere, caveAtmosphere } from './atmosphere.js';

const START_COUNTS = HOTBAR.map((id) => {
  if (id === ID.PLANK) return START.planks;
  if (id === ID.DIRT) return START.dirt;
  if (id === ID.STONE) return START.stone;
  return 0;
});

const readBest = () => {
  try {
    const value = Number(localStorage.getItem(BEST_KEY));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
};

export class Game {
  constructor({ canvas, renderer, hud, input, sfx, seed = 7 }) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.hud = hud;
    this.input = input;
    this.sfx = sfx;
    this.seed = seed;
    this.mode = 'title';
    this.staging = false;
    this.titleTime = 0;
    this.best = readBest();
    this.clouds = this.makeClouds();

    this.resetRun();
    this.mode = 'title';
    this.hud.setHudVisible(false);
    this.hud.showTitle(this.best);
    this.bindUi();
    this.bindInput();
  }

  /** A fresh keep. Everything a run owns is rebuilt, so restart is honest. */
  resetRun() {
    this.world = new World(this.seed);
    this.player = new Player(this.world);
    this.crumble = new Crumble(this.world, this.seed);
    this.pig = new Pig(this.world, this.seed);
    // The mine's last shift, still burning at the seam. Scenery: nothing collides with him.
    this.miner = new Miner(this.world);
    this.renderer.rebuildAll(this.world);
    this.counts = START_COUNTS.slice();
    this.slot = 0;
    this.embers = 0;
    this.gold = 0;
    this.underground = false;
    this.emberSites = this.world.middleEmbers.map((ember) => ({ ...ember, taken: false }));
    this.time = 0;
    this.peakIntegrity = this.world.integrity();
    this.fallen = 0;
    this.repaired = 0;
    this.collapses = 0;
    this.mining = { key: '', progress: 0, stage: 0, id: 0, cooldown: 0 };
    this.placeCooldown = 0;
    this.particles = [];
    this.promptTimer = 0;
    this.promptText = '';
    this.hintTimer = HINT_SECONDS;
    this.outcome = null;
    this.shake = 0;
    this.mineSound = 0;
    this.bagDirty = true;
    this.moved = false;
    this.placedOnce = false;
    this.minedOnce = false;
    this.jumpedOnce = false;
    this.beaconCrackle = 0;
  }

  makeClouds() {
    const clouds = [];
    let s = 0x9e3779b9;
    const rand = () => {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 26; i += 1) {
      clouds.push({
        x: 8 + rand() * 80,
        y: 34 + rand() * 26,
        z: 6 + rand() * 84,
        size: 12 + rand() * 22,
        alpha: 0.25 + rand() * 0.4,
        drift: 0.35 + rand() * 0.6,
        bob: rand() * 6.28,
      });
    }
    return clouds;
  }

  bindUi() {
    const on = (id, fn) => {
      const node = document.getElementById(id);
      if (node) node.addEventListener('click', fn);
    };
    on('play-btn', () => this.begin());
    on('restart-btn', () => this.begin());
    on('resume-btn', () => this.resume());
    on('pause-restart', () => this.begin());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.mode === 'play') this.pause();
    });
  }

  bindInput() {
    this.input.handlers.lockRequest = () => {
      if (this.mode === 'play') this.input.requestLock();
    };
    this.input.handlers.lockChange = (locked) => {
      if (!locked && this.mode === 'play' && !this.staging) this.pause();
    };
    this.input.handlers.lockError = () => {
      this.hud.toast('Click the view to capture the mouse', 'warn');
    };
  }

  begin() {
    this.sfx.unlock();
    this.resetRun();
    this.mode = 'play';
    this.staging = false;
    this.hud.el.title.classList.add('hidden');
    this.hud.el.pause.classList.add('hidden');
    this.hud.el.end.classList.add('hidden');
    this.hud.setHudVisible(true);
    this.hud.setBest(this.best);
    this.hud.banner('Hold the keep', false);
    this.hud.toast('Edge blocks glow orange before they fall');
    this.input.requestLock();
  }

  pause() {
    if (this.mode !== 'play') return;
    this.mode = 'pause';
    this.hud.showPause(true);
    this.input.exitLock();
  }

  resume() {
    if (this.mode !== 'pause') return;
    this.mode = 'play';
    this.hud.showPause(false);
    this.input.requestLock();
  }

  finish(win, reason = '') {
    if (this.mode === 'end') return;
    this.mode = 'end';
    this.outcome = { win, reason };
    this.input.exitLock();
    const integrity = this.world.integrity();
    if (this.best === null || this.peakIntegrity > this.best) {
      this.best = Math.round(this.peakIntegrity);
      try {
        localStorage.setItem(BEST_KEY, String(this.best));
      } catch {
        // Storage can be denied; the run still ends normally.
      }
    }
    this.hud.showEnd({
      win,
      reason,
      integrity,
      time: this.time,
      embers: this.embers,
      best: this.best,
    });
    if (win) this.sfx.win();
    else this.sfx.lose();
  }

  update(dt) {
    const step = Math.min(0.05, Math.max(0, dt));
    this.titleTime += step;
    for (const cloud of this.clouds) {
      cloud.x += cloud.drift * step;
      if (cloud.x > 104) cloud.x = -8;
    }

    if (this.mode === 'title') {
      this.pig.update(step);
      this.updateTitleCamera();
      return;
    }
    if (this.mode === 'pause') {
      // Escape is the same key that opened the pause card, so it has to close it again.
      if (this.input.drainActions().includes('Escape')) this.resume();
      return;
    }
    if (this.staging) return;
    if (this.mode === 'end') {
      if (!this.staging) this.updateParticles(step);
      if (this.input.drainActions().includes('KeyR')) this.begin();
      return;
    }

    const actions = this.input.drainActions();
    this.handleLook();
    this.handleActions(actions);
    if (this.mode !== 'play') return;

    this.time += step;
    this.hintTimer = Math.max(0, this.hintTimer - step);
    this.updatePlayer(step);
    this.updateMining(step);
    this.updatePlacing(step);
    this.updateParticles(step);
    this.pig.update(step, this.player.pos);
    this.miner.update(step);
    this.underground = this.world.undergroundAt(this.player.eye());
    this.shake = Math.max(0, this.shake - step * 2.4);

    if (!this.staging) {
      this.crumble.update(step, this.player.pos, {
        // Handing the crumble the view direction lets it mark the rim the player is facing, so a
        // collapse is normally one they can see coming rather than one behind their back.
        look: this.player.lookDir(),
        onWarn: () => this.sfx.warn(),
        onCollapse: () => {
          this.collapses += 1;
          this.shake = 0.7;
          this.hud.flash();
          this.sfx.collapse();
          this.hud.banner('Edge collapsed', true);
        },
      });
    }

    const integrity = this.world.integrity();
    this.peakIntegrity = Math.max(this.peakIntegrity, integrity);
    this.fallen = this.crumble.collapsed;

    if (this.player.pos[1] < CRUMBLE.voidY) {
      this.finish(false, 'void');
      return;
    }
    if (integrity <= 0.5) {
      this.finish(false, 'collapse');
      return;
    }

    this.updatePrompts();
    this.updateHud(integrity);
  }

  handleLook() {
    const look = this.input.drainLook();
    if (look.dx || look.dy) {
      this.player.yaw += look.dx * PLAYER.lookSpeed;
      this.player.pitch = Math.max(-1.45, Math.min(1.45, this.player.pitch - look.dy * PLAYER.lookSpeed));
      this.looked = true;
    }
  }

  handleActions(actions) {
    for (const code of actions) {
      if (code === 'Escape') {
        if (this.mode === 'play') this.pause();
        else if (this.mode === 'pause') this.resume();
        continue;
      }
      if (this.mode !== 'play') continue;
      if (code === 'Space') {
        this.jumpQueued = true;
        this.jumped = true;
      } else if (code === 'KeyE') {
        this.tryBeacon();
      } else if (code === 'KeyM') {
        const muted = this.sfx.toggleMute();
        this.hud.toast(muted ? 'Sound off' : 'Sound on');
      } else if (code.startsWith('Digit')) {
        const n = Number(code.slice(5));
        if (n >= 1 && n <= HOTBAR.length) {
          this.slot = n - 1;
          this.hud.swing('place');
        }
      }
    }
    const wheel = this.input.drainWheel();
    if (wheel !== 0 && this.mode === 'play') {
      this.slot = (this.slot + (wheel > 0 ? 1 : HOTBAR.length - 1)) % HOTBAR.length;
    }
  }

  updatePlayer(dt) {
    const keys = this.input.keys;
    const controls = {
      forward: keys.has('KeyW') || keys.has('ArrowUp'),
      back: keys.has('KeyS') || keys.has('ArrowDown'),
      left: keys.has('KeyA') || keys.has('ArrowLeft'),
      right: keys.has('KeyD') || keys.has('ArrowRight'),
      sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
      jumpQueued: Boolean(this.jumpQueued),
    };
    this.jumpQueued = false;
    if (controls.forward || controls.back || controls.left || controls.right) this.moved = true;
    const events = [];
    this.player.update(dt, controls, events);
    for (const event of events) {
      if (event === 'jump') this.sfx.jump();
      else if (event === 'doubleJump') {
        this.sfx.doubleJump();
        this.jumpedOnce = true;
      } else if (event === 'land') this.sfx.place();
    }
  }

  target() {
    const eye = this.player.eye();
    return raycast(this.world, eye, this.player.lookDir(), PLAYER.reach);
  }

  updateMining(dt) {
    const hit = this.target();
    this.hit = hit;
    const mining = this.mining;
    const holds = this.input.buttons[0];
    if (!hit || !holds) {
      mining.progress = 0;
      mining.key = '';
      mining.cooldown = 0;
      this.hud.setCrosshair(false);
      return;
    }
    if (mining.key !== keyOf(hit.x, hit.y, hit.z)) {
      mining.key = keyOf(hit.x, hit.y, hit.z);
      mining.progress = 0;
      mining.cooldown = 0;
      mining.id = hit.id;
    }
    this.minedOnce = true;
    this.hud.setCrosshair(true);
    if (mining.cooldown > 0) {
      mining.cooldown -= dt;
      return;
    }
    mining.progress += dt;
    const stage = Math.min(3, Math.floor((mining.progress / MINE_TIME) * 4));
    this.mineSound -= dt;
    if (this.mineSound <= 0 && mining.progress > 0) {
      this.mineSound = 0.11;
      this.sfx.mine(stage);
      this.hud.swing('mine');
    }
    if (mining.progress >= MINE_TIME) {
      this.breakBlock(hit);
      mining.progress = 0;
      mining.cooldown = MINE_REPEAT;
      mining.key = '';
    }
  }

  breakBlock(hit) {
    const key = keyOf(hit.x, hit.y, hit.z);
    if (hit.id === ID.BEACON) {
      this.hud.toast('The beacon core will not break', 'warn');
      this.sfx.deny();
      return;
    }
    if (hit.id === ID.EMBER) {
      this.world.set(hit.x, hit.y, hit.z, ID.AIR);
      const site = this.emberSites.find((s) => !s.taken && s.x === hit.x && s.y === hit.y && s.z === hit.z);
      if (site) site.taken = true;
      this.embers = Math.min(BEACON_EMBERS, this.embers + 1);
      this.sfx.ember();
      this.hud.banner(`Ember ${this.embers} of ${BEACON_EMBERS}`, false);
      this.hud.toast(this.embers >= BEACON_EMBERS ? 'All three embers charged — light the beacon' : 'Ember taken · find the next one', '');
      this.spawnDebris(hit.x, hit.y, hit.z, ID.EMBER, 10, true);
      return;
    }
    if (hit.id === ID.GOLD) {
      // Gold is a collectible, not a build block: it never enters the hotbar, it is counted.
      this.world.set(hit.x, hit.y, hit.z, ID.AIR);
      this.world.placedSites.delete(key);
      this.gold += 1;
      this.sfx.gold();
      this.hud.toast('+1 Gold Ore', 'gold');
      this.spawnDebris(hit.x, hit.y, hit.z, ID.GOLD, 9, false);
      return;
    }
    const def = BLOCKS[hit.id];
    this.world.set(hit.x, hit.y, hit.z, ID.AIR);
    this.world.placedSites.delete(key);
    if (def && def.drop) {
      const index = HOTBAR.indexOf(def.drop);
      if (index >= 0) {
        this.counts[index] += 1;
        this.hud.toast(`+1 ${BLOCKS[def.drop].name}`, '');
      }
    }
    this.spawnDebris(hit.x, hit.y, hit.z, hit.id, 7, false);
  }

  updatePlacing(dt) {
    this.placeCooldown = Math.max(0, this.placeCooldown - dt);
    if (!this.input.buttons[1] || this.placeCooldown > 0) return;
    const hit = this.hit || this.target();
    if (!hit) return;
    this.placeCooldown = PLACE_REPEAT;
    this.attemptPlace(hit);
  }

  attemptPlace(hit) {
    const id = HOTBAR[this.slot];
    const cell = { x: hit.x + hit.normal[0], y: hit.y + hit.normal[1], z: hit.z + hit.normal[2] };
    if (!this.world.inside(cell.x, cell.y, cell.z) || this.world.isSolid(cell.x, cell.y, cell.z)) return;
    if (this.overlapsPlayer(cell)) {
      this.hud.toast('Too close to place there', 'warn');
      this.sfx.deny();
      return;
    }
    if (this.counts[this.slot] <= 0) {
      this.hud.toast(`No ${BLOCKS[id].name} left — mine some turf`, 'bad');
      this.hud.denySlot(this.slot);
      this.sfx.deny();
      return;
    }
    this.world.set(cell.x, cell.y, cell.z, id);
    this.counts[this.slot] -= 1;
    this.world.placedSites.set(keyOf(cell.x, cell.y, cell.z), this.crumble.clock);
    const savedKey = keyOf(cell.x, cell.y, cell.z);
    if (this.crumble.warnings.has(savedKey)) {
      this.crumble.warnings.delete(savedKey);
      this.hud.banner('Edge saved', false);
    }
    if (this.world.islandAtTop(cell.x, cell.z)) this.repaired += 1;
    this.placedOnce = true;
    this.sfx.place();
    this.hud.swing('place');
  }

  overlapsPlayer(cell) {
    const r = PLAYER.radius;
    const [px, py, pz] = this.player.pos;
    return (
      px + r > cell.x && px - r < cell.x + 1 &&
      pz + r > cell.z && pz - r < cell.z + 1 &&
      py + PLAYER.height > cell.y && py < cell.y + 1
    );
  }

  spawnDebris(x, y, z, id, count, glow) {
    for (let i = 0; i < count; i += 1) {
      this.particles.push({
        x: x + 0.2 + Math.random() * 0.6,
        y: y + 0.2 + Math.random() * 0.6,
        z: z + 0.2 + Math.random() * 0.6,
        vx: (Math.random() - 0.5) * 3.2,
        vy: 1.2 + Math.random() * 3.4,
        vz: (Math.random() - 0.5) * 3.2,
        rx: Math.random() * 6,
        ry: Math.random() * 6,
        life: 0.9 + Math.random() * 0.8,
        id, scale: glow ? 0.15 : 0.13 + Math.random() * 0.1,
        glow: Boolean(glow),
      });
    }
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.vy -= 17 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rx += dt * 3;
      p.ry += dt * 2;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
  }

  tryBeacon() {
    const beacon = this.world.beacon;
    const dx = beacon.x + 0.5 - this.player.pos[0];
    const dz = beacon.z + 0.5 - this.player.pos[2];
    const flat = Math.hypot(dx, dz);
    if (flat > BEACON_RANGE + 1.6) {
      this.hud.toast('Too far from the beacon core', 'warn');
      return;
    }
    if (this.embers < BEACON_EMBERS) {
      this.hud.toast(`The beacon needs ${BEACON_EMBERS - this.embers} more ember${BEACON_EMBERS - this.embers === 1 ? '' : 's'}`, 'warn');
      return;
    }
    this.finish(true, 'beacon');
  }

  nearBeacon() {
    const beacon = this.world.beacon;
    return Math.hypot(beacon.x + 0.5 - this.player.pos[0], beacon.z + 0.5 - this.player.pos[2]) < BEACON_RANGE + 2;
  }

  /**
   * The title screen is an establishing shot: home isle in the near left, the middle isle and its
   * embers beyond it, and the beacon beam on the right, with the camera drifting on a short arc.
   */
  updateTitleCamera() {
    const t = this.titleTime * 0.05;
    const middle = ISLES.middle;
    // South of the keep, level with the island tops: home isle behind the poster copy, the middle
    // isle in the middle, and the beacon beam rising on the open right.
    const eye = [
      middle.x + Math.cos(t) * 3.5,
      31 + Math.sin(t * 0.7) * 1.0,
      middle.z - 36 + Math.sin(t) * 3.5,
    ];
    const target = [middle.x + 20, 27, middle.z + 8];
    this.camera = { eye, dir: this.dirBetween(eye, target) };
  }

  dirBetween(a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    return [dx / len, dy / len, dz / len];
  }

  updateHud(integrity) {
    const sky = atmosphere(integrity);
    const beacon = this.world.beacon;
    const dist = Math.round(Math.hypot(
      beacon.x + 0.5 - this.player.pos[0],
      beacon.z + 0.5 - this.player.pos[2],
    ));
    this.hud.update({
      mode: this.mode,
      integrity,
      cells: this.countStanding(),
      totalCells: this.world.initialCrust,
      front: this.crumble.warningCount() + this.crumble.front.length,
      nextIn: this.crumble.nextIn(),
      gap: this.crumble.gap,
      beaconDistance: dist,
      embers: this.embers,
      maxEmbers: BEACON_EMBERS,
      gold: this.gold,
      underground: this.underground,
      slot: this.slot,
      counts: this.counts,
      time: this.time,
      fallen: this.fallen,
      repaired: this.repaired,
      showHint: this.hintTimer > 0,
      alarm: sky.alarm,
    });
  }

  countStanding() {
    // The world keeps this count cached; the HUD can ask every frame for free.
    return this.world.countCrust();
  }

  updatePrompts() {
    let text = null;
    let go = false;
    const near = this.nearBeacon();
    if (this.underground) {
      text = 'Gold in the rock — hold <kbd>LMB</kbd> to mine the seam';
    } else if (near && this.embers >= BEACON_EMBERS) {
      text = 'Press <kbd>E</kbd> to light the beacon';
      go = true;
    } else if (this.embers >= BEACON_EMBERS) {
      text = 'Bridge to the beacon — follow the golden beam';
    } else if (this.time > 20 || this.embers > 0) {
      text = 'Mine the <b>three embers</b> on the middle isle';
    } else if (this.time > 14 && !this.placedOnce) {
      text = 'Right-click to place a block · repair the edge';
    } else if (this.time > 9 && !this.jumpedOnce) {
      text = 'Press <kbd>Space</kbd> again in mid-air to double-jump';
    } else if (this.time > 4 && !this.minedOnce) {
      text = 'Hold <kbd>LMB</kbd> to mine the turf';
    } else if (!this.moved) {
      text = 'Move with <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> — the edge is already cracking';
    }
    if (this.staging) text = null;
    if (text !== this.promptText) {
      this.promptText = text;
      this.hud.prompt(text, go);
    }
  }
  render() {
    const integrity = this.world.integrity();
    let eye;
    let dir;
    if (this.mode === 'title') {
      eye = this.camera ? this.camera.eye : [40, 40, 40];
      dir = this.camera ? this.camera.dir : [0, -0.5, 0];
    } else {
      eye = this.player.eye();
      dir = this.player.lookDir();
      if (this.shake > 0.01) {
        const s = this.shake * 0.09;
        eye = [
          eye[0] + Math.sin(this.titleTime * 61) * s,
          eye[1] + Math.cos(this.titleTime * 47) * s,
          eye[2] + Math.sin(this.titleTime * 53) * s,
        ];
      }
    }

    this.renderer.resize(window.innerWidth, window.innerHeight);
    this.renderer.setCamera(eye, dir);
    this.renderer.flushDirty(this.world);

    // Light is a place, not a mode: under rock the sun is gone, and the wall torches and the
    // miner's fire carry the frame. The check is one column of blocks, so it costs nothing.
    const cave = this.world.undergroundAt(eye);
    const air = cave ? caveAtmosphere() : atmosphere(integrity);
    const torches = cave ? this.world.torchesNear(eye) : [];

    const warnings = this.crumble.overlays();
    if (this.mining.progress > 0 && this.hit) {
      warnings.push({
        x: this.hit.x, y: this.hit.y, z: this.hit.z,
        progress: Math.min(1, this.mining.progress / MINE_TIME), preview: false,
      });
    }

    const cubes = this.crumble.fallingCubes();
    cubes.push(...this.pig.cubes());
    const lights = [];
    if (cave) {
      for (const torch of torches) {
        cubes.push({
          x: torch.x, y: torch.y, z: torch.z, id: ID.TORCH,
          scale: 1, sx: 0.21, sy: 0.52, sz: 0.21, rx: 0, ry: 0, rz: 0,
        });
        // A torch is warm white, not orange: gold ore has to stay gold under it.
        lights.push({ x: torch.x, y: torch.y + 0.2, z: torch.z, range: 7.4, color: [1.0, 0.78, 0.5] });
      }
      cubes.push(...this.miner.cubes());
      lights.push(this.miner.light());
    }
    for (const p of this.particles) {
      cubes.push({
        x: p.x, y: p.y, z: p.z, id: p.id,
        scale: p.scale * Math.min(1, p.life * 2),
        rx: p.rx, ry: p.ry, rz: 0,
      });
    }

    const beacon = this.world.beacon;
    const charged = this.embers >= BEACON_EMBERS;
    const beam = {
      x: beacon.x,
      y: beacon.y,
      z: beacon.z,
      height: charged ? 46 : 30,
      alpha: (charged ? 0.92 : 0.55) + Math.sin(this.titleTime * 2.4) * 0.08,
    };

    this.renderer.draw(this.world, {
      time: this.titleTime,
      atmosphere: air,
      cave,
      lights: lights.slice(0, 4),
      cubes,
      warnings,
      highlight: this.mode === 'play' && this.hit ? this.hit : null,
      beam,
      clouds: this.clouds,
    });
  }

  /**
   * Screenshot and test staging. Every helper here changes the live run so the shot matches the
   * real HUD and the real renderer; nothing is drawn twice or faked in an overlay.
   */
  freeze() {
    this.staging = true;
    this.input.buttons = [false, false];
    this.input.keys.clear();
    this.input.actions = [];
  }

  teleport(x, z, yaw, pitch = -0.14, y = null) {
    let top = y;
    if (top === null) {
      top = this.world.sy - 4;
      while (top > 0 && !this.world.isSolid(Math.floor(x), top, Math.floor(z))) top -= 1;
      top += 1;
    }
    this.player.pos = [x, top, z];
    this.player.vel = [0, 0, 0];
    this.player.grounded = true;
    this.player.yaw = yaw;
    this.player.pitch = pitch;
  }

  /** Remove top-layer cells until the integrity bar reads about `target` percent. */
  shock(target, seedOffset = 0, protect = []) {
    const cells = this.world.crustCells;
    const order = [];
    for (let i = 0; i < cells.length; i += 1) {
      const cell = cells[(i * 37 + seedOffset * 13) % cells.length];
      order.push(cell);
    }
    for (const cell of order) {
      if (this.world.integrity() <= target) break;
      if (this.world.get(cell.x, cell.y, cell.z) === ID.AIR) continue;
      if (protect.some((p) => Math.hypot(cell.x - p.x, cell.z - p.z) < p.r)) continue;
      this.world.set(cell.x, cell.y, cell.z, ID.AIR);
      if (Math.random() < 0.4 && this.world.get(cell.x, cell.y - 1, cell.z) !== ID.AIR) {
        this.world.set(cell.x, cell.y - 1, cell.z, ID.AIR);
      }
    }
    this.fallen = this.crumble.collapsed = Math.max(this.crumble.collapsed, 12);
    this.repaired = Math.max(this.repaired, 6);
    this.peakIntegrity = this.world.integrity();
  }

  debugWarn(cells, progress = 0.35) {
    for (const cell of cells) {
      this.crumble.warnings.set(keyOf(cell.x, cell.y, cell.z), {
        x: cell.x, y: cell.y, z: cell.z, age: progress * CRUMBLE.warning,
        progress, id: this.world.get(cell.x, cell.y, cell.z),
      });
    }
  }

  debugFall(cells) {
    for (const cell of cells) {
      const id = this.world.get(cell.x, cell.y, cell.z) || ID.DIRT;
      this.crumble.spawnFalling(cell.x, cell.y, cell.z, id, -1.2, 1);
    }
  }

  debugBlock(x, y, z, id) {
    this.world.set(x, y, z, id);
    this.world.placedSites.set(keyOf(x, y, z), this.crumble.clock);
  }

  /** Place the pig for a staged shot: same live entity, just standing where the frame needs it. */
  setPig(x, z, yaw) {
    this.pig.x = x;
    this.pig.z = z;
    this.pig.yaw = yaw;
    this.pig.targetX = x;
    this.pig.targetZ = z;
    this.pig.speed = 0;
    this.pig.timer = 2;
    this.pig.phase = 0;
  }

  /** Refresh the HUD from the current staged state without advancing the run clock. */
  syncHud() {
    const integrity = this.world.integrity();
    this.peakIntegrity = Math.max(this.peakIntegrity, integrity);
    this.fallen = this.crumble.collapsed;
    this.updateHud(integrity);
  }
}
