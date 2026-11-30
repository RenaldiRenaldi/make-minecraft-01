// SKYFALL KEEP — the run itself: rules, clock, bag and outcome.
//
// This file owns everything that happens between pressing Play and the end card: the seven build
// slots and the counts behind them, the pickaxe and the hammer, the five embers on the middle
// isle, the gold under the keep, the two ways to lose and the one way to win. Rendering belongs to
// renderer.js, the interface to hud.js and the collapse clock to crumble.js; what lives here is
// only the rules that tie those three together.
//
// Two conventions hold throughout:
//   * every helper takes seconds, never frames, and a stalled tab's delta is clamped before it is
//     used, so a backgrounded page cannot fast-forward a run when the player comes back to it;
//   * a staged screenshot (?shot=) drives the same functions as live play — freeze() stops the
//     clock and nothing else. No frame in this game is drawn from invented state.

import {
  BEACON_EMBERS, BEACON_RANGE, BEST_KEY, BEST_SCORE_KEY, BLOCKS, CRUMBLE, HINT_SECONDS, HOTBAR, ID, ISLES,
  HEARTS, RESPAWN_GRACE, MINE_REPEAT, MINE_TIME, PLACE_REPEAT, PLAYER, START, UPGRADES,
} from './config.js';
import { World, keyOf, raycast } from './world.js';
import { Player } from './player.js';
import { Crumble } from './crumble.js';
import { Pig } from './pig.js';
import { Miner } from './miner.js';
import { Zombie } from './zombie.js';
import { TacticalHud } from './tactical-hud.js';
import { atmosphere, caveAtmosphere } from './atmosphere.js';

/** The longest slice of time one frame may advance: a tab that slept gets one step, not ten. */
const MAX_STEP = 0.05;

/** How far a mining swing can be drawn before the block actually gives way. */
const MINE_STAGES = 4;
/** Seconds between two pickaxe sounds while the button is held (so it does not buzz). */
const MINE_SOUND_GAP = 0.11;

/** The cloud field drifts east and wraps: past this x it re-enters well west of the keep. */
const CLOUD_WRAP_AT = 104;
const CLOUD_RETURN_X = -8;

/** The bag a fresh keep starts with, in hotbar order; every other slot starts empty. */
const STARTING_COUNTS = HOTBAR.map((id) => {
  if (id === ID.PLANK) return START.planks;
  if (id === ID.DIRT) return START.dirt;
  if (id === ID.STONE) return START.stone;
  return 0;
});

/**
 * The best integrity held so far, from the last run that ended. Storage can be denied (private
 * mode, an embedded frame), and a best score is never worth throwing a run away for.
 */
function readBest() {
  try {
    const value = Number(localStorage.getItem(BEST_KEY));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function saveBest(value) {
  try {
    localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Nothing to do: the run still ends, the record just does not survive a reload.
  }
}

function readBestScore() {
  try {
    const stored = localStorage.getItem(BEST_SCORE_KEY);
    if (stored === null) return null;
    const value = Number(stored);
    return Number.isFinite(value) && value >= 0 ? value : null;
  } catch {
    return null;
  }
}

function saveBestScore(value) {
  try {
    localStorage.setItem(BEST_SCORE_KEY, String(value));
  } catch {
    // The run still scores when storage is unavailable; only the cross-run record is lost.
  }
}

/** Each score line is a transparent count × rate, so the displayed total always adds up. */
function scoreRun(game) {
  const integrity = Math.round(game.world.integrity());
  const seconds = Math.max(0, 180 - Math.ceil(game.time));
  const parts = [
    { label: 'Embers collected', detail: `${game.embers} × 250`, points: game.embers * 250 },
    { label: 'Integrity held', detail: `${integrity}% × 20`, points: integrity * 20 },
    { label: 'Time bonus', detail: `${seconds}s × 5`, points: seconds * 5 },
    { label: 'Blocks placed', detail: `${game.blocksPlaced} × 15`, points: game.blocksPlaced * 15 },
    { label: 'Blocks mined', detail: `${game.blocksMined} × 10`, points: game.blocksMined * 10 },
    { label: 'Gold earned', detail: `${game.goldEarned} × 25`, points: game.goldEarned * 25 },
  ];
  return { parts, total: parts.reduce((sum, part) => sum + part.points, 0) };
}

/** A win always earns a title; stronger integrity, lives and pace unlock higher tiers. */
function titleForRun(game) {
  const fullCharge = game.embers >= BEACON_EMBERS;
  if (!fullCharge) {
    return { name: 'Cinder Seeker', subtitle: 'The beacon still waits for the last ember.' };
  }
  if (game.world.integrity() >= 90 && game.hearts === HEARTS && game.time <= 120) {
    return { name: 'Crown of Coals', subtitle: 'You brought every flame home with the keep still strong.' };
  }
  if (game.world.integrity() >= 65 && game.hearts >= 2 && game.time <= 180) {
    return { name: 'Beacon Warden', subtitle: 'You carried the last light home through the falling ash.' };
  }
  return { name: 'Last Ember', subtitle: 'When the keep gave way, you still brought its fire through.' };
}

/** Clamp one frame's delta into [0, MAX_STEP]; NaN (a first frame on some browsers) becomes 0. */
function clampStep(dt) {
  const value = Number.isFinite(dt) ? dt : 0;
  return Math.min(MAX_STEP, Math.max(0, value));
}

export class Game {
  constructor({ canvas, renderer, hud, input, sfx, seed = 7 }) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.hud = hud;
    this.input = input;
    this.sfx = sfx;
    this.seed = seed;
    this.tacticalHud = new TacticalHud();

    this.mode = 'title';
    /** True while a screenshot stage is posed: the clock and all input are stopped. */
    this.staging = false;
    /** One clock for clouds, shake, glow and every other cosmetic wobble. */
    this.titleTime = 0;
    this.best = readBest();
    this.bestScore = readBestScore();
    this.clouds = this.makeClouds();

    this.resetRun();
    // resetRun() leaves the run ready to start; the title card is the state until Play is pressed.
    this.mode = 'title';
    this.hud.setHudVisible(false);
    this.hud.showTitle(this.best);
    this.bindUi();
    this.bindInput();
  }

  // -------------------------------------------------------------------------------------------
  // A run

  /**
   * A fresh keep. Everything a run owns is rebuilt here, which is what makes Restart honest: no
   * count, no ember, no falling block and no warning survives from the previous attempt.
   */
  resetRun() {
    this.world = new World(this.seed);
    this.player = new Player(this.world);
    this.crumble = new Crumble(this.world, this.seed);
    this.pig = new Pig(this.world, this.seed);
    // The mine's last shift, still burning at the seam. Scenery: nothing collides with him.
    this.miner = new Miner(this.world);
    this.zombie = new Zombie(this.world);
    this.zombies = [];
    this.wave = 1;
    this.nextWave = 40;
    this.waveBannerUntil = 0;
    this.attackCooldown = 0;
    this.hurtCooldown = 0;
    this.recovery = 0;
    this.renderer.rebuildAll(this.world);

    this.counts = STARTING_COUNTS.slice();
    this.slot = 0;
    this.embers = 0;
    this.hearts = HEARTS;
    this.respawnGrace = 0;
    this.gold = 0;
    this.upgrades = { reinforce: false, swiftPick: false, steadyGround: false };
    this.swiftPickRemaining = 0;
    this.upgradeHintShown = false;
    this.underground = false;

    /** The five ember sites, so a collected one is never counted twice. */
    this.emberSites = this.world.middleEmbers.map((ember) => ({ ...ember, taken: false }));
    this.crustKinds = new Map(this.world.crustCells.map((cell) => [
      keyOf(cell.x, cell.y, cell.z), this.world.get(cell.x, cell.y, cell.z),
    ]));
    /** Every turf cell the island counts as its own: a set, so a placement can test membership. */
    this.crustKeys = new Set(this.world.crustCells.map((cell) => keyOf(cell.x, cell.y, cell.z)));

    this.time = 0;
    this.peakIntegrity = this.world.integrity();
    this.fallen = 0;
    this.repaired = 0;
    this.collapses = 0;
    this.blocksPlaced = 0;
    this.blocksMined = 0;
    this.goldEarned = 0;

    /** The swing in progress: which cell, how far into it, and the pause after a break. */
    this.mining = { key: '', progress: 0, stage: 0, id: 0, cooldown: 0 };
    this.hit = null;
    this.placeCooldown = 0;
    this.mineSound = 0;

    // A staged shot may add its own sky, light column or moon; none of it belongs to the next run.
    this.shotShaft = null;
    this.shotLight = null;
    this.shotSky = null;
    this.shotMoon = null;
    this.shotToast = '';

    this.particles = [];
    this.promptTimer = 0;
    this.promptText = '';
    this.hintTimer = HINT_SECONDS;
    this.outcome = null;
    this.shake = 0;
    this.bagDirty = true;

    /** Onboarding flags: each one silences the hint that taught it. */
    this.moved = false;
    this.placedOnce = false;
    this.minedOnce = false;
    this.jumpedOnce = false;
    this.jumpQueued = false;
    this.beaconCrackle = 0;
  }

  /**
   * The cloud field is cosmetic and never touches the run: fixed count, fixed layering, drifting
   * east and wrapping round. It has its own tiny generator so a run's look does not depend on the
   * order the world happened to draw its own numbers in.
   */
  makeClouds() {
    const clouds = [];
    let state = 0x9e3779b9;
    const rand = () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      state >>>= 0;
      return state / 4294967296;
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

  // -------------------------------------------------------------------------------------------
  // Interface and input wiring

  bindUi() {
    const on = (id, fn) => {
      const node = document.getElementById(id);
      if (node) node.addEventListener('click', fn);
    };
    on('play-btn', () => this.begin());
    on('restart-btn', () => this.begin());
    on('new-world-btn', () => this.newWorld());
    on('resume-btn', () => this.resume());
    on('pause-restart', () => this.begin());
    // A run must not keep crumbling behind another tab: losing the page to the background pauses.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.mode === 'play') this.pause();
    });
  }

  bindInput() {
    this.input.handlers.lockRequest = () => {
      if (this.mode === 'play') this.input.requestLock();
    };
    // Losing the mouse is how a browser says "you are not playing any more"; treat it as a pause
    // rather than as a frozen view, except while a screenshot is being posed.
    this.input.handlers.lockChange = (locked) => {
      if (!locked && this.mode === 'play' && !this.staging) this.pause();
    };
    this.input.handlers.lockError = () => {
      this.hud.toast('Click the view to capture the mouse', 'warn');
    };
  }

  // -------------------------------------------------------------------------------------------
  // The four states: title, play, pause, end

  begin() {
    this.sfx.unlock();
    this.resetRun();
    this.mode = 'play';
    this.staging = false;
    this.hud.el.title.classList.add('hidden');
    this.hud.el.pause.classList.add('hidden');
    this.hud.el.end.classList.add('hidden');
    this.hud.setHudVisible(true);
    this.syncHud();
    this.hud.setBest(this.best);
    this.startWave(1);
    this.hud.toast('Sword: 9 + hold LMB · hearts recover after 12 safe seconds');
    this.hud.toast('Edge blocks glow orange before they fall');
    this.input.requestLock();
  }

  /** Start the same rules on a new deterministic layout with a fresh, distinct seed. */
  newWorld() {
    const random = new Uint32Array(1);
    if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(random);
    else random[0] = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    let seed = random[0] >>> 0;
    seed = seed || 1;
    if (seed === this.seed) seed = ((seed + 1) >>> 0) || 1;
    this.seed = seed;
    this.begin();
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

  /**
   * End the run once. `win` is the beacon, otherwise `reason` says how it went wrong ('void' for a
   * fall, 'collapse' for the island finally going). A best is recorded from the peak integrity the
   * run ever held, so a good early hold is not erased by the ending.
   */
  finish(win, reason = '') {
    if (this.mode === 'end') return;
    this.mode = 'end';
    this.outcome = { win, reason };
    this.input.exitLock();

    if (this.best === null || this.peakIntegrity > this.best) {
      this.best = Math.round(this.peakIntegrity);
      saveBest(this.best);
    }

    const score = win ? scoreRun(this) : null;
    const title = win ? titleForRun(this) : null;
    const newBestScore = Boolean(win && (this.bestScore === null || score.total > this.bestScore));
    if (newBestScore) {
      this.bestScore = score.total;
      saveBestScore(this.bestScore);
    }

    this.hud.showEnd({
      win,
      reason,
      integrity: this.world.integrity(),
      time: this.time,
      embers: this.embers,
      best: this.best,
      score,
      title,
      bestScore: this.bestScore,
      newBestScore,
    });
    if (win) this.sfx.win();
    else this.sfx.lose();
  }

  // -------------------------------------------------------------------------------------------
  // The frame

  update(dt) {
    const step = clampStep(dt);
    this.titleTime += step;
    for (const cloud of this.clouds) {
      cloud.x += cloud.drift * step;
      if (cloud.x > CLOUD_WRAP_AT) cloud.x = CLOUD_RETURN_X;
    }

    if (this.mode === 'title') {
      // The title is a live establishing shot: the pig wanders behind the poster and the camera
      // drifts on a short arc, so the world is already running when the player presses Play.
      if (!this.staging) {
        this.pig.update(step);
        this.updateTitleCamera();
      }
      return;
    }

    if (this.mode === 'pause') {
      // Escape is the key that opened the pause card, so it has to close it again.
      if (this.input.drainActions().includes('Escape')) this.resume();
      return;
    }

    if (this.staging) return;

    if (this.mode === 'end') {
      this.updateParticles(step);
      if (this.input.drainActions().includes('KeyR')) this.begin();
      return;
    }

    const actions = this.input.drainActions();
    this.handleLook();
    this.handleActions(actions);
    // A key in that batch may have paused or ended the run; either way this frame is over.
    if (this.mode !== 'play') return;

    this.time += step;
    this.respawnGrace = Math.max(0, this.respawnGrace - step);
    this.swiftPickRemaining = Math.max(0, this.swiftPickRemaining - step);
    this.hintTimer = Math.max(0, this.hintTimer - step);
    this.updatePlayer(step);
    this.updateMining(step);
    this.updatePlacing(step);
    this.updateParticles(step);
    this.pig.update(step, this.player.pos);
    this.miner.update(step);
    this.updateZombies(step);
    this.underground = this.world.undergroundAt(this.player.eye());
    this.shake = Math.max(0, this.shake - step * 2.4);
    this.updateCrumble(step);

    const integrity = this.world.integrity();
    this.peakIntegrity = Math.max(this.peakIntegrity, integrity);
    this.fallen = this.crumble.collapsed;

    if (integrity <= 0.5) {
      this.finish(false, 'collapse');
      return;
    }
    if (this.player.pos[1] < CRUMBLE.voidY) {
      this.fallIntoVoid();
      if (this.mode !== 'play') return;
    }

    this.updatePrompts();
    this.maybeShowUpgradeHint();
    this.updateHud(integrity);
  }

  /** Bounded waves: distant supports only, no bodies blocking bridges or objectives. */
  startWave(number) {
    this.wave = number;
    this.zombies = this.zombies.filter(z => z.health > 0 && z.age < 65);
    const desired = Math.min(6, number);
    const candidates = this.world.crustCells.map(c => ({ x: c.x + 0.5, y: c.y + 1, z: c.z + 0.5 }));
    for (let x = this.world.mine.x0; x <= this.world.mine.x1; x++) for (const z of [29.5, 31.5]) {
      candidates.push({ x: x + 0.5, y: this.world.mine.floor, z });
    }
    // Rotate a deterministic candidate order each wave; no random replays or impossible spawns.
    const offset = number * 37 % candidates.length;
    for (let i = 0; i < candidates.length && this.zombies.length < desired; i++) {
      const spot = candidates[(i + offset) % candidates.length];
      if (Math.hypot(spot.x - this.player.pos[0], spot.z - this.player.pos[2]) < 7
        || Math.abs(spot.y - this.player.pos[1]) > 1.2
        || this.zombies.some(z => Math.hypot(z.x - spot.x, z.z - spot.z) < 2)) continue;
      const zombie = new Zombie(this.world, spot, number);
      if (zombie.clear(spot.x, spot.y, spot.z)) {
        zombie.spawnDistance = Math.hypot(spot.x - this.player.pos[0], spot.z - this.player.pos[2]);
        this.zombies.push(zombie);
      }
    }
    this.hud.banner(`Wave ${number} · ${number === 1 ? 'A lone ashwalker' : 'The ashwalkers stir'}`, true);
    this.waveBannerUntil = this.time + 2.5;
    this.sfx.wave();
  }

  updateZombies(dt) {
    if (this.time >= this.nextWave) {
      this.startWave(this.wave + 1);
      this.nextWave += 40;
    }
    this.hurtCooldown = Math.max(0, this.hurtCooldown - dt);
    this.recovery += dt;
    if (this.hearts < HEARTS && this.recovery >= 12) {
      this.hearts++; this.recovery = 0;
      this.sfx.ember(); this.hud.toast('A heart recovered');
    }
    this.zombies = this.zombies.filter(z => z.health > 0 && z.age < 65
      && this.world.isSolid(Math.floor(z.x), Math.floor(z.y - 0.1), Math.floor(z.z)));
    for (const zombie of this.zombies) {
      zombie.update(dt, this.player.pos);
      const close = Math.hypot(zombie.x - this.player.pos[0], zombie.z - this.player.pos[2]) < 1.4
        && Math.abs(zombie.y - this.player.pos[1]) < 1;
      // A visible wind-up plus shared grace prevents overlapping enemies taking multiple hearts.
      zombie.windup = close && zombie.stun <= 0 ? zombie.windup + dt : 0;
      if (zombie.age < 3 || zombie.windup < 1 || this.hurtCooldown > 0 || this.respawnGrace > 0) continue;
      this.hearts = Math.max(0, this.hearts - 1);
      this.hurtCooldown = 3; this.recovery = 0; zombie.windup = 0; zombie.stun = 1;
      this.hud.flash(); this.sfx.deny();
      this.hud.banner('Ashwalker hit · back away and strike', true);
      if (this.hearts === 0) { this.updateHud(this.world.integrity()); this.finish(false, 'zombie'); break; }
    }
  }

  strikeZombie(dt) {
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (!this.input.buttons[0]) return false;
    const eye = this.player.eye(), dir = this.player.lookDir();
    const wall = this.target();
    const target = this.zombies.map(z => {
      const delta = [z.x - eye[0], z.y + 1 - eye[1], z.z - eye[2]];
      const along = delta.reduce((sum, n, i) => sum + n * dir[i], 0);
      const across = Math.hypot(...delta.map((n, i) => n - along * dir[i]));
      return { z, along, across };
    }).filter(t => t.z.health > 0 && t.along > 0 && t.along < 3.4 && t.across < 0.65
      && (!wall || wall.distance > t.along - 0.3)).sort((a, b) => a.along - b.along)[0];
    if (!target) return false;
    this.hud.setCrosshair(true);
    if (this.attackCooldown > 0) return true;
    this.attackCooldown = 0.45;
    const zombie = target.z;
    zombie.health = Math.max(0, zombie.health - (HOTBAR[this.slot] === ID.SWORD ? 2 : 1));
    zombie.stun = 0.8; zombie.windup = 0;
    this.hud.swing(); this.sfx.mine(3);
    this.spawnDebris(zombie.x, zombie.y + 1, zombie.z, ID.ZOMBIE_SHIRT, 5, false);
    if (zombie.health === 0) this.hud.toast('Ashwalker defeated');
    return true;
  }

  /** A fall spends one life; preserve the run and find solid, clear ground before returning. */
  fallIntoVoid() {
    if (this.respawnGrace <= 0) {
      this.hearts = Math.max(0, this.hearts - 1);
      this.recovery = 0;
      this.hud.flash();
      this.sfx.deny();
      this.hud.banner(`Heart lost · ${this.hearts} of ${HEARTS} left`, true);
      this.updateHud(this.world.integrity());
      if (this.hearts === 0) {
        this.finish(false, 'void');
        return;
      }
    }
    this.player.spawn();
    const origin = this.player.pos.slice();
    // The original spawn may have been mined or crumbled. Search actual supports, nearest first;
    // the beacon's permanent plaza is the fallback if the home isle has no safe space left.
    const beaconX = Math.round(ISLES.beacon.x);
    const beaconZ = Math.round(ISLES.beacon.z);
    const beaconSupports = [];
    for (let dx = -2; dx <= 2; dx += 1) {
      for (let dz = -2; dz <= 2; dz += 1) {
        if (Math.abs(dx) + Math.abs(dz) <= 3) {
          beaconSupports.push({ x: beaconX + dx, y: ISLES.beacon.top, z: beaconZ + dz });
        }
      }
    }
    const supports = [...this.world.crustCells, ...beaconSupports]
      .sort((a, b) => Math.hypot(a.x + 0.5 - origin[0], a.z + 0.5 - origin[2])
      - Math.hypot(b.x + 0.5 - origin[0], b.z + 0.5 - origin[2]));
    let foundGround = false;
    for (const cell of supports) {
      if (!this.world.isSolid(cell.x, cell.y, cell.z)
        || this.player.collides(cell.x + 0.5, cell.y + 1, cell.z + 0.5)) continue;
      const key = keyOf(cell.x, cell.y, cell.z);
      this.player.pos = [cell.x + 0.5, cell.y + 1, cell.z + 0.5];
      this.world.placedSites.set(key, this.crumble.clock);
      this.crumble.warnings.delete(key);
      foundGround = true;
      break;
    }
    // The beacon's outer flagstones are permanent. This last offset stays clear of its core if
    // earlier candidates were all blocked by the house, tree or surviving scenery.
    if (!foundGround) {
      const x = beaconX - 2;
      const z = beaconZ;
      this.player.pos = [x + 0.5, ISLES.beacon.top + 1, z + 0.5];
    }
    this.player.grounded = true;
    this.player.coyote = 0;
    this.jumpQueued = false;
    this.input.keys.clear();
    this.input.buttons = [false, false];
    this.input.actions = [];
    this.resetMining();
    this.hit = null;
    this.respawnGrace = RESPAWN_GRACE;
    this.underground = this.world.undergroundAt(this.player.eye());
  }

  /**
   * One step of the collapse clock. The hooks are how the clock gets a voice and a camera shake
   * without crumble.js ever learning what a speaker or a screen is.
   */
  updateCrumble(step) {
    this.crumble.update(step, this.player.pos, {
      // The view direction lets the rim the player is watching be the rim that fails first.
      look: this.player.lookDir(),
      onWarn: () => this.sfx.warn(),
      onCollapse: () => {
        this.collapses += 1;
        this.shake = 0.7;
        this.hud.flash();
        this.sfx.collapse();
        if (this.time >= this.waveBannerUntil) this.hud.banner('Edge collapsed', true);
      },
    });
  }

  handleLook() {
    const look = this.input.drainLook();
    if (!look.dx && !look.dy) return;
    this.player.yaw += look.dx * PLAYER.lookSpeed;
    // Pitch stops just short of straight up and straight down: a camera that flips over is a
    // bigger surprise than any collapse.
    this.player.pitch = Math.max(-1.45, Math.min(1.45, this.player.pitch - look.dy * PLAYER.lookSpeed));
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
      } else if (code === 'KeyE') {
        this.tryBeacon();
      } else if (code === 'KeyM') {
        const muted = this.sfx.toggleMute();
        this.hud.toast(muted ? 'Sound off' : 'Sound on');
      } else if (code === 'KeyZ') {
        this.buyUpgrade('reinforce');
      } else if (code === 'KeyX') {
        this.buyUpgrade('swiftPick');
      } else if (code === 'KeyC') {
        this.buyUpgrade('steadyGround');
      } else if (code.startsWith('Digit')) {
        const n = Number(code.slice(5));
        if (n >= 1 && n <= HOTBAR.length && n - 1 !== this.slot) {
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

  // -------------------------------------------------------------------------------------------
  // Picking, mining and placing

  target() {
    return raycast(this.world, this.player.eye(), this.player.lookDir(), PLAYER.reach);
  }

  /** Drop the swing and any post-break pause; used whenever the pickaxe is not on a block. */
  resetMining() {
    this.mining.progress = 0;
    this.mining.key = '';
    this.mining.cooldown = 0;
  }

  updateMining(dt) {
    if (this.strikeZombie(dt)) { this.resetMining(); this.hit = null; return; }
    const hit = this.target();
    this.hit = hit;
    const mining = this.mining;

    if (!hit || !this.input.buttons[0]) {
      this.resetMining();
      this.hud.setCrosshair(false);
      return;
    }

    // Aiming at a different cell starts a fresh swing; aiming at the same one keeps its progress,
    // which is what makes a held button feel like one continuous cut.
    if (mining.key !== keyOf(hit.x, hit.y, hit.z)) {
      mining.key = keyOf(hit.x, hit.y, hit.z);
      mining.progress = 0;
      mining.cooldown = 0;
      mining.id = hit.id;
    }

    this.minedOnce = true;
    this.hud.setCrosshair(true);

    // After a break the pickaxe rests for a moment; a held button must not machine-gun blocks.
    if (mining.cooldown > 0) {
      mining.cooldown -= dt;
      return;
    }

    mining.progress += dt * (this.swiftPickRemaining > 0 ? 2 : 1);
    const stage = Math.min(MINE_STAGES - 1, Math.floor((mining.progress / MINE_TIME) * MINE_STAGES));
    mining.stage = stage;

    this.mineSound -= dt;
    if (this.mineSound <= 0 && mining.progress > 0) {
      this.mineSound = MINE_SOUND_GAP;
      this.sfx.mine(stage);
      this.hud.swing('mine');
    }

    if (mining.progress >= MINE_TIME) {
      this.breakBlock(hit);
      this.resetMining();
      mining.cooldown = MINE_REPEAT;
    }
  }

  /**
   * Take one block out of the world. Embers and gold are collectibles with their own handling;
   * the beacon core refuses; everything else drops the block its definition names.
   */
  breakBlock(hit) {
    const key = keyOf(hit.x, hit.y, hit.z);

    if (hit.id === ID.BEACON) {
      this.hud.toast('The beacon core will not break', 'warn');
      this.sfx.deny();
      return;
    }

    if (hit.id === ID.EMBER) {
      this.world.set(hit.x, hit.y, hit.z, ID.AIR);
      this.blocksMined += 1;
      const site = this.emberSites.find((s) => !s.taken && s.x === hit.x && s.y === hit.y && s.z === hit.z);
      if (site) site.taken = true;
      this.embers = Math.min(BEACON_EMBERS, this.embers + 1);
      this.sfx.ember();
      this.hud.banner(`Ember ${this.embers} of ${BEACON_EMBERS}`, false);
      this.hud.toast(
        this.embers >= BEACON_EMBERS ? 'All five embers charged — light the beacon' : 'Ember taken · find the next one',
        '',
      );
      this.spawnDebris(hit.x, hit.y, hit.z, ID.EMBER, 10, true);
      return;
    }

    if (hit.id === ID.GOLD) {
      // Gold is currency, not a building block: it is counted on the HUD and never enters the bag.
      this.world.set(hit.x, hit.y, hit.z, ID.AIR);
      this.world.placedSites.delete(key);
      this.gold += 1;
      this.goldEarned += 1;
      this.blocksMined += 1;
      this.sfx.gold();
      this.hud.toast('+1 Gold Ore', 'gold');
      this.maybeShowUpgradeHint();
      this.spawnDebris(hit.x, hit.y, hit.z, ID.GOLD, 9, false);
      return;
    }

    const def = BLOCKS[hit.id];
    this.world.set(hit.x, hit.y, hit.z, ID.AIR);
    this.blocksMined += 1;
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

  /** Whether a purchase has an available use right now. */
  canBuyUpgrade(id) {
    if (this.mode !== 'play' || this.upgrades[id]) return false;
    if (id === 'reinforce' && this.world.integrity() >= 100) return false;
    return true;
  }

  /** Teach the shop once, when gold can buy an upgrade that is useful at the current integrity. */
  maybeShowUpgradeHint() {
    if (this.upgradeHintShown) return;
    const available = UPGRADES.some((upgrade) => this.canBuyUpgrade(upgrade.id)
      && this.gold >= upgrade.cost);
    if (!available) return;
    this.upgradeHintShown = true;
    this.hud.toast('Enough gold for an upgrade · press Z, X or C', 'gold');
  }

  /** Spend gold once per upgrade; a failed purchase leaves both ore and state untouched. */
  buyUpgrade(id) {
    const upgrade = UPGRADES.find((item) => item.id === id);
    if (!upgrade || !this.canBuyUpgrade(id)) {
      if (upgrade && this.upgrades[id]) this.hud.toast(`${upgrade.label} already bought`, 'warn');
      else if (upgrade && id === 'reinforce' && this.world.integrity() >= 100) {
        this.hud.toast('The keep is already fully reinforced', 'warn');
      }
      return false;
    }
    if (this.gold < upgrade.cost) {
      this.hud.toast(`${upgrade.label} costs ${upgrade.cost} Gold Ore`, 'warn');
      this.sfx.deny();
      return false;
    }

    let message;
    if (id === 'reinforce') {
      const missing = Math.ceil(this.world.initialCrust * 0.15);
      let restored = 0;
      for (const cell of this.world.crustCells) {
        if (restored >= missing) break;
        if (this.world.get(cell.x, cell.y, cell.z) !== ID.AIR) continue;
        const top = { x: cell.x, y: cell.y, z: cell.z };
        const support = { x: cell.x, y: cell.y - 1, z: cell.z };
        if (this.overlapsPlayer(top) || this.overlapsPlayer(support)) continue;
        if (this.world.get(support.x, support.y, support.z) === ID.AIR) {
          this.world.set(support.x, support.y, support.z, ID.DIRT);
        }
        const key = keyOf(cell.x, cell.y, cell.z);
        this.world.set(cell.x, cell.y, cell.z, this.crustKinds.get(key) ?? ID.GRASS);
        this.world.placedSites.set(key, this.crumble.clock);
        restored += 1;
      }
      if (!restored) {
        this.hud.toast('No safe ground to reinforce yet', 'warn');
        this.sfx.deny();
        return false;
      }
      this.repaired += restored;
      message = `Reinforce · restored ${restored} turf`;
    } else if (id === 'swiftPick') {
      this.swiftPickRemaining = 20;
      message = 'Swift Pick · mining speed doubled for 20s';
    } else {
      this.crumble.delayNextCollapse(2.4);
      message = 'Steady Ground · next edge fall delayed 2.4s';
    }

    this.gold -= upgrade.cost;
    this.upgrades[id] = true;
    this.peakIntegrity = Math.max(this.peakIntegrity, this.world.integrity());
    this.sfx.upgrade();
    this.hud.banner(upgrade.label, false);
    this.hud.toast(message, 'gold');
    this.updateHud(this.world.integrity());
    return true;
  }

  updatePlacing(dt) {
    this.placeCooldown = Math.max(0, this.placeCooldown - dt);
    if (!this.input.buttons[1] || this.placeCooldown > 0) return;
    const hit = this.hit || this.target();
    if (!hit) return;
    this.placeCooldown = PLACE_REPEAT;
    this.attemptPlace(hit);
  }

  /**
   * Put the selected slot's block against the face the crosshair is on. A placement can fail three
   * ways — no room, no block, or a block that would land inside the player — and each failure says
   * so instead of silently doing nothing.
   */
  attemptPlace(hit) {
    const id = HOTBAR[this.slot];
    const cell = {
      x: hit.x + hit.normal[0],
      y: hit.y + hit.normal[1],
      z: hit.z + hit.normal[2],
    };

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
    this.blocksPlaced += 1;
    const placedKey = keyOf(cell.x, cell.y, cell.z);
    // A placed block is safe from the crumble for a grace period, so a repair is worth making.
    this.world.placedSites.set(placedKey, this.crumble.clock);

    // A block on a marked cell cancels the warning outright: the repair is the counter-play, and
    // it should feel immediate rather than merely buying time.
    if (this.crumble.warnings.has(placedKey)) {
      this.crumble.warnings.delete(placedKey);
      this.hud.banner('Edge saved', false);
    }

    // Only a block set back into the island's top layer counts as a repair; a plank out over the
    // void is a bridge, and the HUD's "blocks repaired" should say what it means.
    if (this.crustKeys.has(placedKey)) this.repaired += 1;

    this.placedOnce = true;
    this.sfx.place();
    this.hud.swing('place');
  }

  /** Would a block in this cell intersect the player's body? */
  overlapsPlayer(cell) {
    const r = PLAYER.radius;
    const [px, py, pz] = this.player.pos;
    return (
      px + r > cell.x && px - r < cell.x + 1 &&
      pz + r > cell.z && pz - r < cell.z + 1 &&
      py + PLAYER.height > cell.y && py < cell.y + 1
    );
  }

  // -------------------------------------------------------------------------------------------
  // Debris

  spawnDebris(x, y, z, id, count, glow) {
    for (let i = 0; i < count; i += 1) {
      const spread = glow ? 0.15 : 0.13 + Math.random() * 0.1;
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
        id,
        scale: spread,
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

  // -------------------------------------------------------------------------------------------
  // The beacon and the title camera

  /** Light the beacon, if this is close enough and carries all five embers. */
  tryBeacon() {
    if (!this.nearBeacon(BEACON_RANGE + 1.6)) {
      this.hud.toast('Too far from the beacon core', 'warn');
      return;
    }
    if (this.embers < BEACON_EMBERS) {
      const missing = BEACON_EMBERS - this.embers;
      this.hud.toast(`The beacon needs ${missing} more ember${missing === 1 ? '' : 's'}`, 'warn');
      return;
    }
    this.finish(true, 'beacon');
  }

  /** Flat distance from the player to the beacon core, in blocks. */
  beaconDistance() {
    const beacon = this.world.beacon;
    return Math.hypot(beacon.x + 0.5 - this.player.pos[0], beacon.z + 0.5 - this.player.pos[2]);
  }

  nearBeacon(range = BEACON_RANGE + 2) {
    return this.beaconDistance() < range;
  }

  /**
   * The title screen is an establishing shot: the home isle carrying the poster copy, the middle
   * isle and its embers beyond it, and the beacon beam rising on the open right, with the camera
   * drifting on a short arc so the island is visibly alive before the player touches a key.
   */
  updateTitleCamera() {
    const t = this.titleTime * 0.05;
    const home = ISLES.home;
    // South-west of the keep and a little above it: close enough that the tree, the house, the pig
    // and the broken rim fill the right of the poster at full size, low enough that the purple sky
    // and its stars own the top of the frame behind the name.
    const eye = [
      home.x - 13 + Math.cos(t) * 2.4,
      36 + Math.sin(t * 0.7) * 0.8,
      home.z - 24 + Math.sin(t) * 2.4,
    ];
    this.camera = { eye, dir: this.dirBetween(eye, [home.x + 36, 27, home.z + 7]) };
  }

  /** Unit vector from a to b, with a safe fallback for a zero-length pair. */
  dirBetween(a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    return [dx / len, dy / len, dz / len];
  }

  // -------------------------------------------------------------------------------------------
  // Interface updates

  updateHud(integrity) {
    const sky = atmosphere(integrity);
    this.hud.update({
      mode: this.mode,
      integrity,
      cells: this.countStanding(),
      totalCells: this.world.initialCrust,
      front: this.crumble.warningCount() + this.crumble.front.length,
      nextIn: this.crumble.nextIn(),
      gap: this.crumble.gap,
      beaconDistance: Math.round(this.beaconDistance()),
      embers: this.embers,
      maxEmbers: BEACON_EMBERS,
      hearts: this.hearts,
      wave: this.wave,
      gold: this.gold,
      upgrades: this.upgrades,
      swiftPickRemaining: this.swiftPickRemaining,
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

  /** The world caches this count, so asking every frame costs nothing. */
  countStanding() {
    return this.world.countCrust();
  }

  /**
   * One prompt at a time, in the order a new player actually meets the game: move, mine, jump,
   * place, then the objective. The order matters — the aim is that the very first thing on screen
   * is the one thing worth doing next, not the arrival of a clock.
   */
  updatePrompts() {
    let text = null;
    let go = false;

    if (this.underground) {
      text = 'Gold in the rock — hold <kbd>LMB</kbd> to mine the seam';
    } else if (this.nearBeacon() && this.embers >= BEACON_EMBERS) {
      text = 'Press <kbd>E</kbd> to light the beacon';
      go = true;
    } else if (!this.moved) {
      text = 'Move with <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> — the edge is already cracking';
    } else if (!this.minedOnce) {
      text = 'Hold <kbd>LMB</kbd> to mine the turf';
    } else if (!this.jumpedOnce) {
      text = 'Press <kbd>Space</kbd> again in mid-air to double-jump';
    } else if (!this.placedOnce) {
      text = 'Right-click to place a block · repair the edge';
    } else if (this.embers >= BEACON_EMBERS) {
      text = 'Bridge to the beacon — follow the golden beam';
    } else if (this.time > 8 || this.embers > 0) {
      text = 'Mine the <b>five embers</b> on the middle isle';
    }

    if (this.staging) text = null;
    if (text !== this.promptText) {
      this.promptText = text;
      this.hud.prompt(text, go);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Drawing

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
        // A collapse shakes the camera, not the world: three cheap detuned sines are enough.
        const s = this.shake * 0.09;
        eye = [
          eye[0] + Math.sin(this.titleTime * 61) * s,
          eye[1] + Math.cos(this.titleTime * 47) * s,
          eye[2] + Math.sin(this.titleTime * 53) * s,
        ];
      }
    }

    const renderer = this.renderer;
    renderer.resize(window.innerWidth, window.innerHeight);
    renderer.setCamera(eye, dir);
    renderer.flushDirty(this.world);

    // Light is a place, not a mode: under rock the sun is gone and the wall torches plus the
    // miner's fire carry the frame. The test is one column of blocks, so it costs nothing.
    const cave = this.world.undergroundAt(eye);
    const air = this.shotSky ? this.shotSky : cave ? caveAtmosphere() : atmosphere(integrity);

    const warnings = this.crumble.overlays();
    if (this.mining.progress > 0 && this.hit) {
      // The block being cut wears the same crack overlay as a collapsing one, grown by the swing.
      // It is a swing, not a collapse, so it carries no heat wash of its own.
      warnings.push({
        x: this.hit.x, y: this.hit.y, z: this.hit.z,
        progress: Math.min(1, this.mining.progress / MINE_TIME),
        preview: false,
        mine: true,
      });
    }

    const cubes = this.crumble.fallingCubes();
    cubes.push(...this.pig.cubes());
    cubes.push(...this.zombies.flatMap(zombie => zombie.cubes()));
    const lights = [];

    if (cave) {
      // A staged shot can ask for one extra light of its own — the mine's vent — and it goes in
      // first so the shader's fixed budget can never drop it.
      if (this.shotLight) lights.push(this.shotLight);
      for (const torch of this.world.torchesNear(eye)) {
        cubes.push({
          x: torch.x, y: torch.y, z: torch.z, id: ID.TORCH,
          scale: 1, sx: 0.21, sy: 0.52, sz: 0.21, rx: 0, ry: 0, rz: 0,
        });
        // Warm white rather than orange: gold ore has to stay gold under a torch.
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

    renderer.draw(this.world, {
      time: this.titleTime,
      atmosphere: air,
      cave,
      // Five is the shader's fixed light count; the nearest torches are already first.
      lights: lights.slice(0, 5),
      cubes,
      warnings,
      highlight: this.mode === 'play' && this.hit ? this.hit : null,
      beam,
      shaft: this.shotShaft || null,
      moon: this.shotMoon || null,
      clouds: this.clouds,
    });
    this.tacticalHud.draw(this);
  }

  // -------------------------------------------------------------------------------------------
  // Screenshot and test staging
  //
  // Every helper below changes the live run and nothing else: the shot that comes out of it is the
  // real HUD over the real renderer, and the capture tool is only the shutter.

  /** Stop the clock and drop every held key, so nothing drifts while the frame is composed. */
  freeze() {
    this.staging = true;
    this.input.buttons = [false, false];
    this.input.keys.clear();
    this.input.actions = [];
  }

  /** Stand the player at a spot, looking a given way, feet on the ground unless y is given. */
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

  /**
   * Take the keep down to about `target` percent by removing top-layer cells in a fixed order.
   * `protect` keeps a disc around each {x, z, r} intact, which is how a composed shot keeps the
   * ground under the camera while the rest of the island tells the story.
   */
  shock(target, seedOffset = 0, protect = []) {
    const cells = this.world.crustCells;
    const order = [];
    for (let i = 0; i < cells.length; i += 1) {
      order.push(cells[(i * 37 + seedOffset * 13) % cells.length]);
    }
    for (const cell of order) {
      if (this.world.integrity() <= target) break;
      if (this.world.get(cell.x, cell.y, cell.z) === ID.AIR) continue;
      if (protect.some((p) => Math.hypot(cell.x - p.x, cell.z - p.z) < p.r)) continue;
      this.world.set(cell.x, cell.y, cell.z, ID.AIR);
      // Some bites take the soil under them too, so the rim reads as bitten rather than planed.
      if (Math.random() < 0.4 && this.world.get(cell.x, cell.y - 1, cell.z) !== ID.AIR) {
        this.world.set(cell.x, cell.y - 1, cell.z, ID.AIR);
      }
    }
    this.fallen = this.crumble.collapsed = Math.max(this.crumble.collapsed, 12);
    this.repaired = Math.max(this.repaired, 6);
    this.peakIntegrity = this.world.integrity();
  }

  /** Mark cells as cracking, at a chosen point in their warning, without running the clock. */
  debugWarn(cells, progress = 0.35) {
    for (const cell of cells) {
      this.crumble.warnings.set(keyOf(cell.x, cell.y, cell.z), {
        x: cell.x, y: cell.y, z: cell.z,
        age: progress * CRUMBLE.warning,
        progress,
        id: this.world.get(cell.x, cell.y, cell.z),
      });
    }
  }

  /** Put blocks in the air on their way down; they keep falling once the clock resumes. */
  debugFall(cells) {
    for (const cell of cells) {
      const id = cell.id ?? this.world.get(cell.x, cell.y, cell.z) ?? ID.DIRT;
      this.crumble.spawnFalling(cell.x, cell.y, cell.z, id, -1.2, 1);
    }
  }

  /** Set a block and treat it as freshly placed, so the crumble will leave it alone for a while. */
  debugBlock(x, y, z, id) {
    this.world.set(x, y, z, id);
    this.world.placedSites.set(keyOf(x, y, z), this.crumble.clock);
  }

  /** Place the miner for a staged shot: same live entity, just standing where the frame needs it. */
  setMiner(x, z, yaw) {
    this.miner.x = x;
    this.miner.z = z;
    this.miner.y = this.world.mine.floor;
    this.miner.yaw = yaw;
  }

  /** Place the zombie for a staged shot: same live entity, just standing where the frame needs it. */
  setZombie(x, z, yaw) {
    this.zombie.x = x;
    this.zombie.z = z;
    this.zombie.y = this.world.mine.floor;
    this.zombie.yaw = yaw;
    this.zombie.phase = 0.7;
    this.zombies = [this.zombie];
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
